# Rolefold

## Phase 1 · Profile and résumé

A local job-search profile built with Next.js and React. Upload a text-based PDF or DOCX (up to 5 MB), or paste résumé text. Review the extracted fields, enter job preferences, and select **Verify and save**.

The form stores the document and profile in IndexedDB in this browser. Clearing site data removes them. Use synthetic information on shared devices. This phase has no employer or email integrations.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). To check a production build, run `npm run build` followed by `npm start`. The development and build commands copy the matching PDF.js worker from the installed package.
