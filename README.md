# Rolefold

Find technology jobs in India and save openings you want to revisit. The Next.js app reads public employer listings. You can browse without adding a résumé or signing in.

## Run locally

Use Node.js 24, npm and a writable local directory.

```sh
npm ci
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). To check a production build, run `npm run build` followed by `npm start`. Both development and build commands copy the matching PDF.js worker from the installed package.

## Phase 2 · Job discovery

- **Jobs** reads 15 Greenhouse and 5 Ashby boards listed in [boards.mjs](app/boards.mjs). The first visit requests the catalog and starts a check for boards that need one. The server needs internet access for live results.
- **Search** combines keywords across the title, company, description and city. Try `Python Bangalore` to include Bengaluru. Filter by employer or work mode and sort by update time or company. Roles with no stated work mode appear under All work modes.
- **Save** bookmarks the posting ID in this browser. Saved shows only currently available openings. View posting opens the employer’s page. Rolefold does not submit applications.
- **Board status** shows each source, last check and available role count. Failed boards can be checked again after one minute. Successful results are reused for ten minutes. Refresh jobs checks boards whose cooldown has expired.

The server keeps public snapshots in `.rolefold/listings.sqlite`. Each board has an independent last successful scan. A failure hides its jobs without recording false closures. Results older than 36 hours are hidden. A genuinely new posting receives a New label for 48 hours after first detection. The first scan establishes the baseline.

### Local API

| Request | Result |
| --- | --- |
| `GET /api/discovery` | Saved jobs, counts and employer status |
| `GET /api/discovery?summary=1` | Counts and status without descriptions |
| `POST /api/discovery` | Check due boards, save results and return the catalog |

Send the refresh request from the same origin with the header `X-Rolefold-Refresh: 1` and no body. The route only reads configured public boards. This standalone version is intended for local use. The refresh header is not authentication. A public deployment needs access controls and persistent storage.

### Verification

`npm test` uses synthetic postings, simulated requests and disposable SQLite databases. It covers provider formats, listing filters, duplicate suppression, failed boards, cache timing, readback, and the profile tests. No employer or mailbox access is required.

## Phase 1 · Profile and résumé

Open **Profile** to upload a text-based PDF or DOCX (up to 5 MB), or paste résumé text. Review the extracted fields, enter preferences and select **Verify and save**. The browser stores the profile and document in IndexedDB. Clearing site data removes the profile and bookmarks. Search and refresh do not send this information to the server. Results are general openings, with no personalized eligibility screening in this phase.
