# Rolefold

Rolefold helps job seekers in India find openings, check eligibility, tailor a résumé and track applications. You can browse without signing in. The standalone app covers **100 employers** through 96 automatic feeds and four reviewed web imports. Review and submit a packet on the employer’s website, or use an explicitly enabled employer integration.

**Next.js · React · Node.js · SQLite · IndexedDB**

## Quick start

Use Node.js 24 and npm in a writable checkout. The server needs internet access for fresh listings.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Start with **Jobs** to browse or **Dashboard → Show example** to explore eight fictional applications. Example edits disappear when you exit. Save a profile to see personalized results.

For a production build, run `npm run check` and then `npm start`. Development and build commands copy the PDF.js worker from the installed package.

## Phase 1 · Profile and résumé

Open **Profile** to upload a text-based PDF or DOCX (up to 5 MB), or paste résumé text. Review the extracted fields, enter preferences and select **Verify and save**. The browser stores the profile and document in IndexedDB. Clearing site data removes the profile and bookmarks. Search and refresh do not send this information to the server.

## Phase 2 · Job discovery

- **Jobs** reads 53 Greenhouse, 11 Ashby, 12 Lever and 17 SmartRecruiters boards, plus Amazon, Google and Capgemini career results. See [boards.mjs](app/boards.mjs). The first visit requests the catalog and starts a check for boards that need one. The server needs internet access for live results.
- **Search** combines keywords across the title, company, description and city. Try `Python Bangalore` to include Bengaluru. Filter by employer or work mode and sort by update time or company. Roles with no stated work mode appear under All work modes.
- **Save** bookmarks the posting ID in this browser. Saved shows only currently available openings. View posting opens the employer’s page. Browsing and saving do not apply for jobs.
- **Board status** shows each source, last check and available role count. Failed boards can be checked again after one minute. Successful results are reused for ten minutes. Refresh jobs checks boards whose cooldown has expired.

The server keeps public snapshots in `.rolefold/listings.sqlite`. Each board has an independent last successful scan. Only the current results window is saved. A failure hides its jobs without recording false closures. Results older than 36 hours are hidden. A genuinely new posting receives a New label for 48 hours after first detection. The first scan establishes the baseline.

### Refreshing and importing listings

Run `npm run refresh` for a one-time check against the same database as the app. A failed automatic feed gives a nonzero exit status. For daily checks, keep `npm run daily` running alongside the app or schedule the one-time command in the project directory. It checks immediately and every 24 hours while running. Daily mode retries once after a minute if an automatic feed fails. The JSON log and Board status separate automatic attempts, successful reads, failures, boards skipped during cooldown and local import checks. A cached result can show available jobs even when the run attempted zero automatic feeds. Starting the web server alone does not install a background task.

Open **Board status → Refresh history** for up to 30 recent runs. History includes browser reads that checked sources, scheduled runs, command runs and retries. A cached command with zero attempts is labelled separately. History is local to the SQLite database. A completed run can still contain feed failures.

Some company search pages and SmartRecruiters return a limited results window. A listing disappearing from that window does not prove the job closed. Review the original employer page before submitting. The first lookup can take several minutes on slow networks. A cold start shows early results when available.

Microsoft, Accenture, Cognizant and Meta use reviewed search results. They are marked **Import needed** until a current file is available. Place one UTF-8 file per employer under `.rolefold/` named `microsoft.json`, `accenture.json`, `cognizant.json` or `meta.json`. Use the actual UTC verification timestamp and 1–40 public India listings for that company. An example of the format with fictional data follows.

```json
{
  "reviewedAt": "2026-01-01T08:00:00Z",
  "rows": [{
    "title": "Software Engineer",
    "city": "Pune, India",
    "link": "https://www.accenture.com/in-en/careers/jobdetails?id=EXAMPLE_12345",
    "summary": "Example listing for format illustration only."
  }]
}
```

Keep personal information out of this directory. The server publishes listings to all browsers using this instance. [Feed rules](app/feeds.mjs) check the employer link format. Imports expire 36 hours after review even when the server rereads the file. Recheck the actual posting yourself. Saving a packet for a summary requires separate confirmation. For automatic pickup of externally reviewed data, set any of `ROLEFOLD_IMPORT_MICROSOFT`, `ROLEFOLD_IMPORT_ACCENTURE`, `ROLEFOLD_IMPORT_COGNIZANT` and `ROLEFOLD_IMPORT_META` to trusted HTTPS JSON feed URLs in the server environment. Supply these variables separately to the CLI process. The same format, size, country, link and original review age checks apply. A configured URL takes priority over a local file. Missing or invalid reviews remain unavailable. The app does not perform general search-engine queries.

## Phase 3 · Eligibility and job matching

Save a profile, then return to **Jobs**. Matching runs locally in the browser. The discovery API receives no résumé, profile, or search terms. Without a profile, the general listing view remains available.

- **Eligible** contains roles that pass the checks below or whose remaining conditions you have confirmed. This is a screening aid. The employer determines actual eligibility.
- **Needs review** separates missing profile details from unclear posting requirements. Open the posting and check the full description before confirming. You can undo a review. Manual confirmations are temporary and reset when the list reloads. They cannot override missing profile evidence or a detected conflict.
- **Excluded** explains conflicts with minimum experience, graduation year, CGPA on a 10-point scale, job title keywords, strict city choices, work mode or posting freshness. Bookmarks keep their current eligibility label.
- **Early career first** brings postings with a zero-year minimum, internships and early-career titles to the top. This is the default order in Needs review for a profile with zero years of experience. These clues affect sorting only. A summary or unclear requirement still needs review.
- **Best match** uses your city order, then résumé coverage, then listing recency. Expand the percentage to see supporting lines. For example, evidence for Python and SQL out of three recognized skills gives 67% coverage. Preferred skills count toward coverage. Adding a confirmed skill can resolve a required skill check without changing the résumé score.

Only simple, structured descriptions can pass automatically. A standalone line such as “Experience: 0–1 years” checks both ends of the range. Senior titles and conditions in titles trigger additional review. Free-form descriptions, ambiguous alternatives, education, work authorization, availability and compensation may require manual checks. Clearly labelled CTC and fixed pay in LPA, monthly INR stipends and ISO start dates such as `2027-09-01` are checked against the profile. Disclosed maximums below your minimum block approval even if you allow undisclosed compensation. A range crossing your minimum requires review. Check other wording manually. The parser uses a fixed skill vocabulary and can miss or misinterpret wording. An empty skill list has no score. No application is submitted.

## Phase 4 · Résumé tailoring

Open an eligible role and choose **Tailor résumé**. Compare the original and suggested versions, inspect gaps and verify the exported document. Correct inaccurate claims in Profile. The coverage percentage reflects evidence found by Rolefold. It cannot predict an employer’s screening result.

## Phase 5 · Application review

1. Choose **Review application packet**, select a résumé and edit the answers. Editing clears earlier approval.
2. Approve the packet. Rolefold rechecks the current source record and eligibility before saving it. For imported summaries this checks the latest local import, so you must also verify the original page. If the posting, publication date or source identity changed, refresh Jobs and review it again. Failed rechecks clear approval.
3. In **Applications**, download the ZIP containing your résumé and `answers.txt`. Complete the employer’s form yourself.
4. Confirm submission in **Applications** only after sending the form. A prepared packet does not count as an application. Tracked posting IDs and links are hidden from Jobs while their records exist in Applications.

### Optional direct delivery

This integration is disabled by default. Use it only for a board where the employer has authorized [Greenhouse Job Board API submission](https://docs.greenhouse.io/job-board.html). Never enter a Greenhouse API key in the browser. For personal installations, keep the server bound to localhost.

1. In the server environment set `ROLEFOLD_GH_<BOARD>` to the authorized employer key. Use the uppercase board token from `app/boards.mjs`. Set `ROLEFOLD_DIRECT_TOKEN` to a separate random owner access token. Generate a token with the command below. Restart the app. Do not commit secrets.
2. Open an eligible Greenhouse role, click **Tailor résumé → Direct submission for authorized employers**, and enter the Rolefold access token. **Check employer form** fetches the current questions. Use the normal manual handoff for unsupported forms, declarations and consent.
3. Review each answer and the attachment. Check the separate approval box and click **Submit application** only to send a real application. The server checks the job and form again. Changed answers or attachments need new approval.
4. A pending record is saved before sending. Confirmed receipts count as applications. In **Applications**, use **Check saved receipt** after an interruption. This checks the local server ledger only. If uncertain, verify with the employer or email. There is no automatic resend.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

One owner can use direct delivery per server. A durable entry in `.rolefold/private.sqlite` reserves each employer and posting before a network call, including failed attempts. Preserve that database when updating or moving the installation. Deleting a browser packet does not remove its reservation. Other installations cannot see the reservation.

## Phase 6 · Email updates and optional Gmail access

With a saved packet, open **Applications → Review email updates**. Paste a message or import an `.eml` file without connecting Google. Review suggestions before accepting them. You can undo an incorrect email update.

### Set up Gmail for the standalone app

1. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in your Google Cloud project. Configure Google Auth Platform for the intended audience. Add your account as a test user if required.
2. Create a [Web application OAuth client](https://console.cloud.google.com/auth/clients). Add the exact JavaScript origin, including the port for local development (`http://localhost:3000`). Use your own HTTPS origin for a deployment.
3. Enter the **public web client ID** under **Optional Gmail scan**. Alternatively, set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in an untracked `.env.local` before starting or building. Never put a client secret or token in a public variable or commit one.
4. Open **Applications → Review email updates → Optional Gmail scan** and use the displayed origin. Click **Load Google sign-in** and **Test connection only** to verify access without searching messages. This works before a packet is saved.
5. With a tracked application, select 7, 30 or 90 days and click **Authorize and scan Gmail**. Review Google’s consent screen. You can cancel a scan, clear results or follow the link to manage access.

The [Gmail read-only scope](https://developers.google.com/workspace/gmail/api/auth/scopes) allows reading the entire mailbox. The app limits its search to tracked companies over the selected period and requests headers and snippets for up to 60 messages. Tokens stay in memory during the scan. Cancellation or a failed message read stops the remaining requests and discards partial results. There is no background synchronization or email sending. You can [remove Google access](https://myaccount.google.com/connections).

## Phase 7 · Workspace protection

Save your edits before enabling optional passphrase protection. Protected workspaces encrypt saved records and attachments locally. Workspace names remain visible. Lock the workspace when finished. Reloading or 15 minutes of inactivity also locks it.

**There is no passphrase recovery.** Clearing browser data can erase your records. Downloaded packets remain outside workspace protection. Use a private device and protect exported files.

### Backup and restore

- In an unlocked protected workspace, select **Backup → Download encrypted backup**. Keep the original alias and passphrase separately. Only saved data is included, up to 64 MB. A backup contains your profile, uploaded résumé, saved jobs, application files and tracking history.
- Choose **Restore backup** on a clean browser or from the lock screen. Supply the original alias and passphrase. Use a new alias when that workspace already exists. Existing records are never merged. Protect existing local data before restoring.
- Optional server storage accepts one independent random access key per workspace. Set `ROLEFOLD_BACKUP_KEYS` to a comma-separated list of distinct tokens generated using the command above, restart the server and choose **Use this server**. Use different keys from the delivery token. The server retains one encrypted snapshot per key in `.rolefold/private.sqlite`. It rejects older revisions, conflicting equal revisions and unrelated vaults. A restored copy under a new alias needs its own key. Make file backups before switching devices. Concurrent edits are not merged.
- Treat the server keys as secrets and never prefix them with `NEXT_PUBLIC_`. Protect both local databases. Server backups require explicit action. They do not enable public user registration, automatic sync or passphrase resets.

## Phase 8 · Dashboard and follow-ups

Filter confirmed applications by all time, 30 days or 90 days using India Standard Time. Response rate counts applications that reached assessment, interview, offer or rejection, once per application. Receipts alone do not count. With no confirmed submissions the rate displays a dash.

Use **Plan** to schedule a follow-up or record interview rounds. A suggested reminder appears seven days after submission while awaiting a reply. The task list includes active applications across all reporting periods. Reminders appear in the app only.

## Architecture and checks

The server separates public listing snapshots from optional encrypted backups and delivery receipts in SQLite. Profile matching, document processing and application tracking run in the browser. The standalone app is intended for personal use. A hosted deployment may use a different source catalog and connection setup.

### Local API

| Request | Result |
| --- | --- |
| `GET /api/discovery` | Saved jobs, counts and employer status |
| `GET /api/discovery?summary=1` | Counts and status without descriptions |
| `POST /api/discovery` | Check due boards, save results and return the catalog |
| `GET /api/posting?board=…&id=…` | Recheck one feed or reviewed import before handoff |
| `GET/POST /api/backup` | Read or save a protected backup with a private key |
| `GET/POST /api/submission` | Check an employer form or receipt, or send one approved application with configured access |

Send the refresh request from the same origin with the header `X-Rolefold-Refresh: 1` and no body. The route only reads configured public boards. This standalone version is intended for local use. The refresh header is not authentication. A public deployment needs access controls and persistent storage.

### Verification

| Command | Checks |
| --- | --- |
| `npm test` | Automated tests using synthetic inputs, simulated requests and temporary databases |
| `npm run lint` | Static checks with warnings treated as errors |
| `npm run check` | Lint, tests and production build |

The release review passed 154 automated tests. The suite does not require mailbox access. Test live Google consent separately with an authorized account before relying on the integration.
