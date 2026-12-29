// Local-only vaults. No credentials, keys or candidate files go to the server.
const encoder = new TextEncoder();
export const randomSalt = () => crypto.getRandomValues(new Uint8Array(16));

export async function deriveKey(passphrase, salt) {
  if (!globalThis.crypto?.subtle) throw Error("Use HTTPS or localhost to protect this workspace.");
  if (passphrase.length < 12) throw Error("Use at least 12 characters.");
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

function cipher(name, revision, iv) {
  return { name: "AES-GCM", iv, additionalData: encoder.encode(JSON.stringify(["rolefold-v1", name, revision])) };
}

export async function seal(record, session) {
  const Zip = (await import("jszip")).default;
  const zip = new Zip();
  async function store(blob, path) {
    if (!blob) return null;
    zip.file(path, await blob.arrayBuffer());
    return { name: blob.name, type: blob.type, lastModified: blob.lastModified };
  }
  const p = record.p && { ...record.p, file: await store(record.p.file, "profile") };
  const apps = await Promise.all((record.apps || []).map(async (a, i) => ({
    ...a, blob: await store(a.blob, "packet-" + i),
  })));
  zip.file("workspace.json", JSON.stringify({ ...record, p, apps }));
  const bytes = await zip.generateAsync({ type: "uint8array" });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(cipher(session.name, record.revision, iv), session.key, bytes);
  return { revision: record.revision, salt: session.salt, iv, data, version: 1 };
}

export async function unseal(envelope, session) {
  if (envelope?.version !== 1) throw Error("Unsupported or missing workspace.");
  const bytes = await crypto.subtle.decrypt(
    cipher(session.name, envelope.revision, envelope.iv), session.key, envelope.data,
  );
  const Zip = (await import("jszip")).default;
  const zip = await Zip.loadAsync(bytes);
  const record = JSON.parse(await zip.file("workspace.json").async("string"));
  async function restore(meta, path) {
    if (!meta) return undefined;
    const content = await zip.file(path).async("arraybuffer");
    return meta.name ? new File([content], meta.name, meta) : new Blob([content], meta);
  }
  if (record.p) record.p.file = await restore(record.p.file, "profile");
  for (const [i, app] of record.apps.entries()) app.blob = await restore(app.blob, "packet-" + i);
  return record;
}
