import { buffer } from "node:stream/consumers";

const formats = new Map([
  ["image/jpeg", "jpeg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

async function validImage(body: Buffer, format: string) {
  const { default: sharp } = await import("sharp");
  try {
    const image = sharp(body, {
      animated: true,
      failOn: "warning",
      limitInputPixels: 32_000_000,
    });
    const info = await image.metadata();
    const pixels = info.width * (info.pageHeight ?? info.height);
    if (
      info.format !== format ||
      pixels > 16_800_000 ||
      pixels * (info.pages ?? 1) > 32_000_000
    ) {
      return false;
    }
    // Reading metadata alone does not detect missing pixel data.
    await image.stats();
    return true;
  } catch {
    return false;
  }
}

const format = formats.get(process.argv[2] ?? "");
process.exitCode =
  format && (await validImage(await buffer(process.stdin), format)) ? 0 : 2;
