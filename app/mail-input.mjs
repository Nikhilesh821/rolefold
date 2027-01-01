const scope = "https://www.googleapis.com/auth/gmail.readonly";
const endpoint = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
import { validClient } from "./google-config.mjs";
export { validClient };
export const gmailQuery = (apps, days = 90) => {
  const companies = [
    ...new Set(
      apps
        .map((a) =>
          a.job.company
            .replace(/[^\p{L}\p{N} .&-]/gu, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 55),
        )
        .filter((x) => x.length > 1),
    ),
  ];
  if (!companies.length)
    throw Error("Track an application before searching Gmail.");
  return (
    "newer_than:" +
    ([7, 30, 90].includes(days) ? days : 90) +
    "d -in:spam -in:trash -in:sent -in:drafts -category:promotions {" +
    companies.map((x) => '"' + x + '"').join(" ") +
    '} {application applying candidate assessment interview hiring offer rejection shortlisted "coding test" "next steps" "moving forward" "move forward"}'
  );
};
let sdk;
export async function loadGoogle() {
  if (globalThis.google?.accounts?.oauth2) return;
  if (!sdk)
    sdk = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      const timer = setTimeout(fail, 15000);
      function fail() {
        clearTimeout(timer);
        tag.remove();
        sdk = undefined;
        reject(
          Error(
            "Google sign-in could not load. Try again or import a message.",
          ),
        );
      }
      tag.src = "https://accounts.google.com/gsi/client";
      tag.async = true;
      tag.referrerPolicy = "no-referrer";
      tag.onload = () => {
        clearTimeout(timer);
        if (globalThis.google?.accounts?.oauth2) resolve();
        else fail();
      };
      tag.onerror = fail;
      document.head.appendChild(tag);
    });
  return sdk;
}
export function authorize(clientId, signal = new AbortController().signal) {
  return new Promise((accept, fail) => {
    if (signal.aborted) return fail(signal.reason);
    const timer = setTimeout(
      () => reject(Error("Google sign-in timed out. Try again.")), 120000,
    );
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    function settle(fn, value) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      fn(value);
    }
    const resolve = (token) => settle(accept, token);
    function reject(error) { settle(fail, error); }
    if (!validClient(clientId))
      return reject(Error("Enter a Google web client ID."));
    const api = globalThis.google?.accounts?.oauth2;
    if (!api) return reject(Error("Load Google sign-in first."));
    try {
      const client = api.initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        prompt: "select_account",
        callback: (r) => {
          if (!r?.access_token || r.error || !api.hasGrantedAllScopes(r, scope)) {
            reject(Error("Gmail read access was not granted."));
            return;
          }
          resolve(r.access_token);
        },
        error_callback: () =>
          reject(
            Error(
              "Sign-in was cancelled or blocked. Allow pop-ups or import a message.",
            ),
          ),
      });
      client.requestAccessToken();
    } catch {
      reject(Error("Google sign-in could not start. Check the web client ID."));
    }
  });
}
// Verify access independently of searching for messages. Never read message
// subjects or addresses in the connection test.
export async function checkGoogle(token, signal, request = fetch) {
  if (!token) throw Error("Sign in to Google first.");
  const r = await request(
    "https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX?fields=id",
    {
      method: "GET",
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      redirect: "error",
    },
  );
  if (r.status === 403)
    throw Error(
      "Check that the Gmail API is enabled and your account has read access.",
    );
  if (!r.ok || (await r.json())?.id !== "INBOX")
    throw Error("Google did not verify access. Please sign in again.");
  return true;
}
export async function readGmail(
  token,
  apps,
  signal,
  request = fetch,
  days = 90,
) {
  if (!token) throw Error("Connect Gmail to continue.");
  // A worker failure must end the whole scan, including sibling requests.
  const stop = new AbortController();
  signal = AbortSignal.any([signal, stop.signal]);
  const get = async (path, search) => {
    signal.throwIfAborted();
    const res = await request(
      endpoint + path + "?" + new URLSearchParams(search),
      {
        method: "GET",
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        redirect: "error",
      },
    );
    signal.throwIfAborted();
    if (res.status === 401)
      throw Error("Google access expired. Sign in again.");
    if (res.status === 403)
      throw Error(
        "Google denied this read. Check Gmail API access and consent.",
      );
    if (res.status === 429)
      throw Error("Gmail is busy. Wait before checking again.");
    if (!res.ok) throw Error("Could not read Gmail. No statuses were changed.");
    const data = await res.json();
    signal.throwIfAborted();
    if (!data || typeof data !== "object" || data.error || Array.isArray(data))
      throw Error("Invalid Gmail response.");
    return data;
  };
  const names = new Map(apps.map((a) => [a.job.company, a]));
  const groups = [...names.values()];
  if (!groups.length) throw Error("Track an application first.");
  const batches = [];
  let limited = groups.length > 60;
  for (let i = 0; i < Math.min(groups.length, 60); i += 15) {
    const r = await get("", {
      q: gmailQuery(groups.slice(i, i + 15), days),
      maxResults: 60,
      fields: "messages(id),nextPageToken,resultSizeEstimate",
    });
    if (r.nextPageToken) limited = true;
    if (!Array.isArray(r.messages) && r.resultSizeEstimate !== 0)
      throw Error("Incomplete Gmail results. Try again later.");
    const batch = [];
    for (const m of r.messages || []) {
      if (typeof m?.id !== "string" || !/^[\da-z_-]{1,96}$/i.test(m.id))
        throw Error("Unexpected Gmail message ID.");
      batch.push(m.id);
    }
    batches.push(batch);
  }
  // Interleave the result sets so a busy employer group cannot crowd out
  // later groups. Deduplicate overlapping matches before fetching metadata.
  const ids = new Set();
  for (let i = 0; i < Math.max(...batches.map((b) => b.length)); i++) {
    for (const batch of batches) if (batch[i]) ids.add(batch[i]);
    if (ids.size > 60) break;
  }
  const rows = [];
  const queue = [...ids].slice(0, 60);
  async function worker() {
    while (queue.length) {
      const id = queue.shift();
      const m = await get("/" + id, [
        ["format", "metadata"],
        ["fields", "id,internalDate,snippet,payload(headers)"],
        ...["From", "Subject", "Message-ID", "Date"].map((name) => [
          "metadataHeaders",
          name,
        ]),
      ]);
      const h = m.payload?.headers;
      if (m.id !== id || !Array.isArray(h))
        throw Error("Gmail could not read all messages. No changes made.");
      const field = (key) =>
        h.find((x) => x.name.toLowerCase() === key)?.value || "";
      rows.push({
        source: "Gmail",
        id,
        messageId: field("message-id"),
        from: field("from"),
        subject: field("subject"),
        date: Number(m.internalDate) || Date.parse(field("date")),
        text: m.snippet || "",
      });
    }
  }
  try {
    await Promise.all([worker(), worker(), worker()]);
    signal.throwIfAborted();
  } catch (error) {
    stop.abort();
    throw error;
  }
  return { rows, limited: limited || ids.size > 60 };
}
export async function parseEmail(file) {
  if (!/\.eml$/i.test(file.name) || file.size > 5 * 1024 * 1024)
    throw Error("Use an .eml file of up to 5 MB.");
  const { default: PostalMime } = await import("postal-mime");
  const m = await PostalMime.parse(await file.arrayBuffer(), {
    maxNestingDepth: 16,
    maxHeadersSize: 128 * 1024,
    rfc822Attachments: true,
  });
  const text =
    m.text ||
    String(m.html || "")
      .slice(0, 50000)
      .replace(/<(script|style|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]{0,2000}>/g, " ")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&#39;|&apos;/gi, "'");
  const from = [m.from?.name, m.from?.address].filter(Boolean).join(" ");
  if (
    !from ||
    !m.date ||
    !Number.isFinite(Date.parse(m.date)) ||
    (!m.subject && !text.trim())
  )
    throw Error(
      "Use the original downloaded message or paste its text and date.",
    );
  return {
    source: "Imported email",
    messageId: m.messageId,
    from,
    subject: m.subject || "",
    text: text.slice(0, 12000),
    date: Date.parse(m.date),
  };
}
