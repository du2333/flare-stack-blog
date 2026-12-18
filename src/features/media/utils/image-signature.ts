export type SniffedImageType =
  | "image/jpeg"
  | "image/png"
  | "image/gif"
  | "image/webp"
  | "image/svg+xml";

/**
 * The accepted image type a file's bytes are, or undefined when they are none.
 * A raster format is recognized by its file signature; an SVG must be text
 * with an `<svg` root. The type a file declares is only what its name or its
 * sender says: an image is stored and served as what its bytes are, and bytes
 * that are no image (text declared as PNG) are refused at upload.
 */
export function sniffImageType(
  buffer: ArrayBuffer,
): SniffedImageType | undefined {
  const bytes = new Uint8Array(buffer);
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (
    startsWith(bytes, ascii("GIF87a")) ||
    startsWith(bytes, ascii("GIF89a"))
  ) {
    return "image/gif";
  }
  if (
    startsWith(bytes, ascii("RIFF")) &&
    startsWith(bytes.subarray(8), ascii("WEBP"))
  ) {
    return "image/webp";
  }
  if (isSvgText(bytes)) return "image/svg+xml";
  return undefined;
}

function ascii(text: string) {
  return Array.from(text, (char) => char.charCodeAt(0));
}

function startsWith(bytes: Uint8Array, signature: Array<number>) {
  return (
    bytes.length >= signature.length &&
    signature.every((byte, index) => bytes[index] === byte)
  );
}

function isSvgText(bytes: Uint8Array) {
  // Binary data has NUL bytes early on; UTF-8 SVG text has none.
  if (bytes.subarray(0, 1024).includes(0)) return false;
  const text = new TextDecoder().decode(bytes);
  // Before the root element only a BOM, an XML declaration, comments,
  // processing instructions and a doctype may appear.
  const prolog =
    /^\uFEFF?(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>)*/i;
  const rest = text.slice(prolog.exec(text)?.[0].length ?? 0);
  return /^<svg[\s>/]/i.test(rest);
}
