import { copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(import.meta.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs"));
await copyFile(source, new URL("../public/pdf.worker.min.mjs", import.meta.url));
