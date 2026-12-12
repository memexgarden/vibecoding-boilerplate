import { buffer } from "node:stream/consumers";

async function validPdf(body: Buffer) {
  if (
    !/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(body.toString("latin1", 0, 9)) ||
    !/%%EOF[\0\t\n\f\r ]*$/.test(body.subarray(-1024).toString("latin1"))
  ) {
    return false;
  }
  const { PDFDocument } = await import("mupdf");
  let document;
  try {
    document = new PDFDocument(body);
    const pages = document.countPages();
    if (document.needsPassword() || pages < 1 || pages > 500) {
      return false;
    }
    for (let index = 0; index < pages; index++) {
      const page = document.loadPage(index);
      try {
        page.toDisplayList().destroy();
      } finally {
        page.destroy();
      }
    }
    return !document.wasRepaired();
  } catch {
    return false;
  } finally {
    document?.destroy();
  }
}

process.exitCode = (await validPdf(await buffer(process.stdin))) ? 0 : 2;
