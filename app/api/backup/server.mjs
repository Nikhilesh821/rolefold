import { account, privateDb, reply } from "../../private-server.mjs";
import { limit, unpackBackup } from "../../backup.mjs";

export async function handleBackup(req, keys = process.env.ROLEFOLD_BACKUP_KEYS, database = privateDb) {
  const owner = account(req, keys);
  if (!owner) return reply({}, 403);
  try {
    const db = database();
    db.exec(`CREATE TABLE IF NOT EXISTS vault_backups (
      owner TEXT PRIMARY KEY, salt BLOB NOT NULL, revision INTEGER NOT NULL, payload BLOB NOT NULL
    )`);
    if (req.method === "GET") {
      const row = db.prepare("SELECT payload FROM vault_backups WHERE owner=?").get(owner);
      return row ? new Response(row.payload, { headers: {
        "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store",
      } }) : reply({}, 404);
    }
    const size = Number(req.headers.get("content-length"));
    if (req.method !== "POST" || !Number.isSafeInteger(size) || size <= 0 || size > limit ||
        req.headers.get("content-type") !== "application/octet-stream") return reply({}, 400);
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength !== size) return reply({}, 400);
    let envelope;
    try { envelope = unpackBackup(bytes); } catch { return reply({}, 400); }
    // One key owns one vault. A stale device must not overwrite a newer copy.
    const result = db.prepare(`INSERT INTO vault_backups VALUES(?,?,?,?)
      ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision, payload=excluded.payload
      WHERE salt=excluded.salt AND revision<excluded.revision`)
      .run(owner, envelope.salt, envelope.revision, new Uint8Array(bytes));
    if (result.changes) return reply({ saved: true });
    const same = db.prepare("SELECT 1 FROM vault_backups WHERE owner=? AND payload=?")
      .get(owner, new Uint8Array(bytes));
    return same ? reply({ saved: true }) : reply({}, 409);
  } catch { return reply({}, 503); }
}
