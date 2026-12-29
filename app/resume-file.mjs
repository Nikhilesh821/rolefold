import { sectionTitle as header } from "./engine.mjs";
import { readFile } from "./files.mjs";

const esc = (t) =>
  t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
export async function makeDoc(text) {
  const Zip = (await import("jszip")).default,
    z = new Zip();
  z.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  z.file(
    "_rels/.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  const paras = text
    .split("\n")
    .filter((x) => x.trim())
    .map(
      (t, i) =>
        '<w:p><w:pPr><w:spacing w:before="' +
        (header(t) ? 170 : 0) +
        '" w:after="65"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>' +
        (!i || header(t) ? '<w:b/><w:color w:val="182C4A"/>' : "") +
        '<w:sz w:val="' +
        (!i ? 34 : header(t) ? 25 : 22) +
        '"/></w:rPr><w:t xml:space="preserve">' +
        esc(t) +
        "</w:t></w:r></w:p>",
    )
    .join("");
  z.file(
    "word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paras +
      '<w:sectPr><w:pgMar w:left="1000" w:right="1000" w:top="900" w:bottom="900"/></w:sectPr></w:body></w:document>',
  );
  return z.generateAsync({
    type: "blob",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}
export async function prepareFile(text, upload) {
  const blob = upload || await makeDoc(text);
  const back = await readFile(new File([blob], blob.name || "resume.docx"));
  const strip = (t) => t.split(/\r?\n/).map((line) => line.trim().replace(/[ \t]+/g, " ")).filter(Boolean).join("\n");
  if (strip(back) !== strip(text))
    throw Error("File verification failed. Check your resume text and retry.");
  return blob;
}
export function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
