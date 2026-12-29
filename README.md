# Rolefold

Rolefold helps job seekers in India find openings, check eligibility, tailor a résumé and track applications. You can browse without signing in. The standalone app reads **20 public employer boards**. You review the packet and submit it on the employer’s website.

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

- **Jobs** reads 15 Greenhouse and 5 Ashby boards listed in [boards.mjs](app/boards.mjs). The first visit requests the catalog and starts a check for boards that need one. The server needs internet access for live results.
- **Search** combines keywords across the title, company, description and city. Try `Python Bangalore` to include Bengaluru. Filter by employer or work mode and sort by update time or company. Roles with no stated work mode appear under All work modes.
- **Save** bookmarks the posting ID in this browser. Saved shows only currently available openings. View posting opens the employer’s page. Rolefold does not submit applications.
- **Board status** shows each source, last check and available role count. Failed boards can be checked again after one minute. Successful results are reused for ten minutes. Refresh jobs checks boards whose cooldown has expired.

The server keeps public snapshots in `.rolefold/listings.sqlite`. Each board has an independent last successful scan. A failure hides its jobs without recording false closures. Results older than 36 hours are hidden. A genuinely new posting receives a New label for 48 hours after first detection. The first scan establishes the baseline.

## Phase 3 · Eligibility and job matching

Save a profile, then return to **Jobs**. Matching runs locally in the browser. The discovery API receives no résumé, profile, or search terms. Without a profile, the general listing view remains available.

- **Eligible** contains roles that pass the checks below or whose remaining conditions you have confirmed. This is a screening aid. The employer determines actual eligibility.
- **Needs review** separates missing profile details from unclear posting requirements. Open the posting and check the full description before confirming. You can undo a review. Manual confirmations are temporary and reset when the list reloads. They cannot override missing profile evidence or a detected conflict.
- **Excluded** explains conflicts with minimum experience, graduation year, CGPA on a 10-point scale, job title keywords, strict city choices, work mode or posting freshness. Bookmarks keep their current eligibility label.
- **Best match** uses your city order, then résumé coverage, then listing recency. Expand the percentage to see supporting lines. For example, evidence for Python and SQL out of three recognized skills gives 67% coverage. Preferred skills count toward coverage. Adding a confirmed skill can resolve a required skill check without changing the résumé score.

Only simple, structured descriptions can pass automatically. Free-form descriptions, ambiguous alternatives, education, work authorization, availability and compensation may require manual checks. If you disable undisclosed compensation and set a minimum, verify the relevant amounts yourself. The parser uses a fixed skill vocabulary and can miss or misinterpret wording. An empty skill list has no score. No application is submitted.

## Phase 4 · Résumé tailoring

Open an eligible role and choose **Tailor résumé**. Compare the original and suggested versions, inspect gaps and verify the exported document. Correct inaccurate claims in Profile. The coverage percentage reflects evidence found by Rolefold. It cannot predict an employer’s screening result.

## Phase 5 · Application review

1. Choose **Review application packet**, select a résumé and edit the answers. Editing clears earlier approval.
2. Approve the packet. Rolefold rechecks the posting and eligibility before saving it. If the posting changed, review it again.
3. In **Applications**, download the ZIP containing your résumé and `answers.txt`. Complete the employer’s form yourself.
4. Confirm submission in **Applications** only after sending the form. A prepared packet does not count as an application.

## Phase 6 · Email updates and optional Gmail access

With a saved packet, open **Applications → Review email updates**. Paste a message or import an `.eml` file without connecting Google. Review suggestions before accepting them. You can undo an incorrect email update.

### Set up Gmail for the standalone app

1. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in your Google Cloud project. Configure Google Auth Platform for the intended audience. Add your account as a test user if required.
2. Create a [Web application OAuth client](https://console.cloud.google.com/auth/clients). Add the exact JavaScript origin, including the port for local development (`http://localhost:3000`). Use your own HTTPS origin for a deployment.
3. Enter the **public web client ID** under **Optional Gmail scan**. Alternatively, set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in an untracked `.env.local` before starting or building. Never put a client secret or token in a public variable or commit one.
4. Click **Load Google sign-in**, then **Authorize and scan Gmail**. Review Google's consent screen. This action starts a scan after approval.

The [Gmail read-only scope](https://developers.google.com/workspace/gmail/api/auth/scopes) allows reading the entire mailbox. The app limits its search to tracked companies over 90 days and requests headers and snippets for up to 60 messages. Tokens stay in memory during the scan. There is no background synchronization or email sending. You can [remove Google access](https://myaccount.google.com/connections).

## Phase 7 · Workspace protection

Save your edits before enabling optional passphrase protection. Protected workspaces encrypt saved records and attachments locally. Workspace names remain visible. Lock the workspace when finished. Reloading or 15 minutes of inactivity also locks it.

**There is no passphrase recovery or cloud backup.** Clearing browser data can erase your records. Downloaded packets remain outside workspace protection. Use a private device and protect exported files.

## Phase 8 · Dashboard and follow-ups

Filter confirmed applications by all time, 30 days or 90 days using India Standard Time. Response rate counts applications that reached assessment, interview, offer or rejection, once per application. Receipts alone do not count. With no confirmed submissions the rate displays a dash.

Use **Plan** to schedule a follow-up or record interview rounds. A suggested reminder appears seven days after submission while awaiting a reply. The task list includes active applications across all reporting periods. Reminders appear in the app only.

## Architecture and checks

The server stores public listing snapshots in SQLite. Profile matching, document processing and application tracking run in the browser. The standalone app is intended for personal use. A hosted deployment may use a different source catalog and connection setup.

### Local API

| Request | Result |
| --- | --- |
| `GET /api/discovery` | Saved jobs, counts and employer status |
| `GET /api/discovery?summary=1` | Counts and status without descriptions |
| `POST /api/discovery` | Check due boards, save results and return the catalog |
| `GET /api/posting?board=…&id=…` | Recheck one configured employer posting before handoff |

Send the refresh request from the same origin with the header `X-Rolefold-Refresh: 1` and no body. The route only reads configured public boards. This standalone version is intended for local use. The refresh header is not authentication. A public deployment needs access controls and persistent storage.

### Verification

| Command | Checks |
| --- | --- |
| `npm test` | Automated tests using synthetic inputs, simulated requests and temporary databases |
| `npm run lint` | Static checks with warnings treated as errors |
| `npm run check` | Lint, tests and production build |

The Phase 8 release passed 112 automated tests. The suite does not require mailbox access. Test live Google consent separately with an authorized account before relying on the integration.
