import test from "node:test";
import assert from "node:assert/strict";
import { deriveKey, randomSalt, seal, unseal } from "../app/vault.mjs";

const salt = randomSalt();
const session = { name: "vault:example", salt, key: await deriveKey("local example passphrase", salt) };
const workspace = {
  revision: 12, saved: ["stripe-1"],
  p: { verified: "Example portfolio", file: new File(["profile"], "source.pdf", { type: "application/pdf" }) },
  apps: [{ blob: new Blob(["version 1"]), job: { id: "a" }, timeline: [] }],
};

test("protected storage round-trips profile, bookmarks, packet and source file", async () => {
  const envelope = await seal(workspace, session);
  assert.deepEqual(Object.keys(envelope).sort(), ["data", "iv", "revision", "salt", "version"]);
  const decoded = await unseal(envelope, session);
  assert.deepEqual(decoded.saved, workspace.saved);
  assert.equal(decoded.p.verified, workspace.p.verified);
  assert.equal(decoded.p.file.name, "source.pdf");
  assert.equal(await decoded.p.file.text(), "profile");
  assert.equal(await decoded.apps[0].blob.text(), "version 1");
});

test("a workspace only opens under the correct passphrase, alias and revision", async () => {
  const data = await seal(workspace, session);
  await assert.rejects(unseal(data, { ...session, name: "vault:other" }));
  await assert.rejects(unseal({ ...data, revision: 13 }, session));
  const wrong = await deriveKey("different example passphrase", salt);
  await assert.rejects(unseal(data, { ...session, key: wrong }));
});

test("empty protected workspaces can reopen and each save gets a fresh IV", async () => {
  const empty = { revision: 1 };
  const first = await seal(empty, session);
  const second = await seal(empty, session);
  assert.notDeepEqual(first.iv, second.iv);
  assert.deepEqual((await unseal(first, session)).apps, []);
  await assert.rejects(deriveKey("short", salt));
});
