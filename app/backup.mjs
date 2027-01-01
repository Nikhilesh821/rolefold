// Portable copy of the saved vault envelope. No decrypted profile is exported.
export const limit = 64 * 1024 * 1024;
const magic = "RFB1";
const header = 4 + 4 + 16 + 12;
export const validAlias = (s) => /^[a-z0-9_-]{2,40}$/.test(s);

export function packBackup(envelope) {
  const { revision, salt, iv, data, version } = envelope;
  if (version !== 1 || !Number.isInteger(revision) || revision < 1 || revision > 0xffffffff ||
      salt?.byteLength !== 16 || iv?.byteLength !== 12 || !data?.byteLength)
    throw Error("Invalid saved workspace.");
  const meta = new Uint8Array(8);
  meta.set(new TextEncoder().encode(magic));
  new DataView(meta.buffer).setUint32(4, revision);
  const blob = new Blob([meta, salt, iv, data], { type: "application/octet-stream" });
  if (blob.size > limit) throw Error("Backup exceeds 64 MB.");
  return blob;
}

export function unpackBackup(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length <= header + 16 || bytes.length > limit ||
      new TextDecoder().decode(bytes.subarray(0, 4)) !== magic) throw Error("Invalid Rolefold backup.");
  const revision = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4);
  if (!revision) throw Error("Invalid backup revision.");
  return { version: 1, revision, salt: bytes.slice(8, 24), iv: bytes.slice(24, header),
    data: bytes.slice(header).buffer };
}

export async function serverCopy(key, body, request = fetch) {
  if (!/^[\w-]{32,128}$/.test(key)) throw Error("Enter the backup access key supplied by your server operator.");
  const response = await request("/api/backup", {
    method: body ? "POST" : "GET", body,
    headers: { Authorization: "Bearer " + key }, cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (response.status === 404) throw Error("No backup saved for this key.");
  if (response.status === 409) throw Error("A newer or different workspace is already saved for this key.");
  if (!response.ok) throw Error("Backup unavailable. Check your server configuration and access key.");
  if (!body) return response.blob();
}
