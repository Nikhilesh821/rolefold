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
// A revision-only record survives deletion, so an older tab cannot restore a
// cleared résumé. Compare and write in the same IndexedDB transaction.
export function storage(key, profile, expectedRevision, transform) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("rolefold-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("workspaces");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const writing = profile !== undefined || !!transform;
      const tx = db.transaction("workspaces", writing ? "readwrite" : "readonly");
      const store = tx.objectStore("workspaces");
      const req = store.get(key);
      let next, conflict = false, failure;
      if (writing) req.onsuccess = () => {
        const revision = req.result?.revision ?? 0;
        if (revision !== expectedRevision) {
          conflict = true;
          tx.abort();
          return;
        }
        next = { ...req.result, revision: revision + 1 };
        if (transform) {
          try {
            if (!next.p) throw Error("Save your profile first.");
            next.apps = transform(next.apps || []);
          } catch (error) {
            failure = error;
            tx.abort();
            return;
          }
        } else if (profile === null) {
          delete next.p;
          delete next.apps;
        } else if (next.apps?.length && next.p?.email.toLowerCase() !== profile.email.toLowerCase()) {
          failure = Error("Download your packets and clear the old profile before switching email.");
          tx.abort();
          return;
        } else next.p = profile;
        store.put(next, key);
      };
      tx.oncomplete = () => {
        db.close();
        resolve(writing ? next : req.result);
      };
      tx.onabort = () => {
        db.close();
        reject(conflict
          ? new Error("Another tab changed the profile. Reload before saving.")
          : failure || tx.error);
      };
    };
  });
}

export async function updateApps(revision, transform) {
  const record = await storage("personal", undefined, revision, transform);
  try {
    localStorage.setItem("rolefold.profile.revision", String(record.revision));
  } catch {
    // A revision check still prevents a conflicting save in another tab.
  }
  return record;
}
