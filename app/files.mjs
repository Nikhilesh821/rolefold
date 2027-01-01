import { limit, packBackup, unpackBackup, validAlias } from "./backup.mjs";
import { deriveKey, randomSalt, seal, unseal } from "./vault.mjs";

export async function readFile(file) {
  if (file.size > 5 * 1024 * 1024) throw Error("Choose a file under 5 MB.");
  let text = "";
  if (/\.docx$/i.test(file.name)) {
    const Zip = (await import("jszip")).default,
      zip = await Zip.loadAsync(await file.arrayBuffer());
    const doc = zip.file("word/document.xml");
    if (!doc || doc._data?.uncompressedSize > 4000000)
      throw Error("This Word document cannot be read.");
    const xml = new DOMParser().parseFromString(
      await doc.async("string"),
      "application/xml",
    );
    text = Array.from(xml.getElementsByTagNameNS("*", "p"))
      .map((p) =>
        Array.from(p.getElementsByTagNameNS("*", "t"))
          .map((t) => t.textContent)
          .join(""),
      )
      .join("\n");
  } else if (/\.pdf$/i.test(file.name)) {
    const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const doc = await pdf.getDocument({
      data: await file.arrayBuffer(),
      isEvalSupported: false,
    }).promise;
    try {
      if (doc.numPages > 15) throw Error("Choose a resume under 16 pages.");
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i),
          content = await page.getTextContent();
        let y;
        for (const chunk of content.items) {
          if (chunk.str == null) continue;
          if (y !== undefined && Math.abs(chunk.transform[5] - y) > 4)
            text += "\n";
          y = chunk.transform[5];
          text += chunk.str + (chunk.hasEOL ? "\n" : " ");
        }
        text += "\n";
      }
    } finally {
      await doc.destroy();
    }
  } else throw Error("Choose PDF or DOCX.");
  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n[\n ]*/g, "\n")
    .trim();
  if (text.length < 40 || text.length > 60000)
    throw Error("Text could not be read reliably. Paste your resume instead.");
  return text;
}

let session = null;
export const protectedMode = () => !!session;
export function lock() { session = null; }
export const bookmarkKey = "rolefold.saved.v1";

// Keep the compare and write together. Expensive file conversion and encryption
// run outside IndexedDB transactions, which can auto-close between awaits.
function exchange(key, expected, next, migrate) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("rolefold-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("workspaces");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("workspaces", next ? "readwrite" : "readonly");
      const store = tx.objectStore("workspaces");
      const req = store.get(key);
      let conflict = false;
      function cancel() { conflict = true; tx.abort(); }
      if (next) req.onsuccess = () => {
        if ((req.result?.revision ?? 0) !== expected || req.result?.locked) return cancel();
        if (migrate !== undefined) {
          const legacy = store.get("personal");
          legacy.onsuccess = () => {
            if ((legacy.result?.revision ?? 0) !== migrate || legacy.result?.locked) return cancel();
            store.put({ locked: true, revision: migrate + 1 }, "personal");
            store.add(next, key);
          };
        } else if (expected === 0 && key.startsWith("vault:")) store.add(next, key);
        else store.put(next, key);
      };
      tx.oncomplete = () => { db.close(); resolve(next || req.result); };
      tx.onabort = () => {
        db.close();
        reject(conflict ? Error("Another tab changed the profile. Reload before saving.") : tx.error);
      };
    };
  });
}

export async function requiresUnlock() {
  return !!(await exchange("personal"))?.locked;
}

export async function enterVault(alias, passphrase, create) {
  if (session) throw Error("Lock the current workspace first.");
  const name = "vault:" + alias.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(name.slice(6))) throw Error("Use a short alias of letters, digits, hyphens or underscores.");
  const existing = await exchange(name);
  if (!!existing === create) throw Error("Check your local alias or choose another one.");
  const salt = existing?.salt || randomSalt();
  const candidate = { name, salt, key: await deriveKey(passphrase, salt) };
  if (create) {
    const legacy = await exchange("personal");
    const migrate = !legacy?.locked;
    const record = migrate ? { ...legacy, revision: 1 } : { revision: 1 };
    if (migrate) {
      const ids = JSON.parse(localStorage.getItem(bookmarkKey) || "[]");
      record.saved = Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
    }
    const envelope = await seal(record, candidate);
    await unseal(envelope, candidate);
    await exchange(name, 0, envelope, migrate ? legacy?.revision ?? 0 : undefined);
    if (migrate) {
      localStorage.removeItem(bookmarkKey);
      localStorage.setItem("rolefold.lock", crypto.randomUUID());
    }
  } else {
    try { await unseal(existing, candidate); }
    catch { throw Error("Could not unlock. Check the alias and passphrase."); }
  }
  session = candidate;
}

async function readCurrent(active) {
  const raw = await exchange(active?.name || "personal");
  if (raw?.locked) throw Error("Reload and unlock your workspace.");
  const value = active ? await unseal(raw, active) : raw;
  if (session !== active) throw Error("Workspace changed.");
  return value;
}

async function commit(expected, transform) {
  const active = session;
  const previous = await readCurrent(active);
  if ((previous?.revision ?? 0) !== expected) throw Error("Another tab changed the profile. Reload before saving.");
  const next = { ...previous, revision: expected + 1 };
  transform(next);
  const data = active ? await seal(next, active) : next;
  if (session !== active) throw Error("Workspace changed.");
  await exchange(active?.name || "personal", expected, data);
  try { localStorage.setItem("rolefold.profile.revision", crypto.randomUUID()); }
  catch { /* The atomic revision check still protects other tabs. */ }
  return next;
}

export async function storage(key, profile, revision) {
  if (key !== "personal") throw Error("Unknown workspace.");
  if (profile === undefined) return readCurrent(session);
  return commit(revision, (next) => {
    if (profile === null) {
      delete next.p;
      delete next.apps;
    } else {
      if (next.apps?.length && next.p?.email.toLowerCase() !== profile.email.toLowerCase())
        throw Error("Download your packets and clear the old profile before switching email.");
      next.p = profile;
    }
  });
}

export function updateApps(revision, transform) {
  return commit(revision, (next) => {
    if (!next.p) throw Error("Save your profile first.");
    next.apps = transform(next.apps || []);
  });
}

export function updateBookmarks(revision, saved) {
  if (!session) throw Error("Unlock your workspace first.");
  return commit(revision, (next) => { next.saved = saved; });
}

export async function exportVault() {
  const active = session;
  if (!active) throw Error("Protect and unlock your workspace first.");
  const envelope = await exchange(active.name);
  await unseal(envelope, active);
  if (session !== active) throw Error("Workspace locked.");
  return packBackup(envelope);
}

// Import only after authenticating the entire archive. Use an unused alias,
// and never migrate over an existing unprotected profile or its bookmarks.
export async function restoreVault(file, original, alias, passphrase) {
  if (session || !file?.size || file.size > limit) throw Error("Choose a backup up to 64 MB while signed out.");
  const old = original.trim().toLowerCase(), next = alias.trim().toLowerCase() || old;
  if (!validAlias(old) || !validAlias(next)) throw Error("Check both workspace aliases.");
  const name = "vault:" + next;
  if (await exchange(name)) throw Error("That alias already exists. Choose a new alias to keep both copies.");
  const legacy = await exchange("personal");
  if (!legacy?.locked && (legacy?.p || legacy?.apps?.length || JSON.parse(localStorage.getItem(bookmarkKey) || "[]").length))
    throw Error("Protect your current workspace first. Then lock it and restore this backup.");
  const envelope = unpackBackup(await file.arrayBuffer());
  const key = await deriveKey(passphrase, envelope.salt);
  let record;
  try {
    record = await unseal(envelope, { name: "vault:" + old, key });
    if (record.revision !== envelope.revision || !Array.isArray(record.apps)) throw Error();
  } catch { throw Error("Check the original alias, passphrase and backup file."); }
  const salt = next === old ? envelope.salt : randomSalt();
  const candidate = { name, salt, key: next === old ? key : await deriveKey(passphrase, salt) };
  const data = next === old ? envelope : await seal(record, candidate);
  if (session) throw Error("Workspace changed. Reload before restoring.");
  await exchange(name, 0, data, legacy?.locked ? undefined : legacy?.revision ?? 0);
  session = candidate;
  try { localStorage.setItem("rolefold.lock", crypto.randomUUID()); } catch { /* The vault is already committed. */ }
}
