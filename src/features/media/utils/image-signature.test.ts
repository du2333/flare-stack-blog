import { describe, expect, it } from "vitest";
import { sniffImageType } from "./image-signature";

function bytes(...parts: Array<string | Array<number>>) {
  const out: Array<number> = [];
  for (const part of parts) {
    if (typeof part === "string") {
      out.push(...Array.from(part, (char) => char.charCodeAt(0)));
    } else {
      out.push(...part);
    }
  }
  return new Uint8Array(out).buffer;
}

const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "IHDR");
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], "JFIF");
const GIF = bytes("GIF89a", [1, 0, 1, 0]);
const WEBP = bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 ");
const BOM = String.fromCharCode(0xfeff);
const text = (value: string) => new TextEncoder().encode(value).buffer;

describe("sniffImageType", () => {
  it("names each raster format by its signature", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(GIF)).toBe("image/gif");
    expect(sniffImageType(bytes("GIF87a"))).toBe("image/gif");
    expect(sniffImageType(WEBP)).toBe("image/webp");
  });

  it("finds no image in text or in another RIFF file", () => {
    expect(sniffImageType(text("not an image"))).toBeUndefined();
    expect(sniffImageType(bytes("RIFF", [0, 0, 0, 0], "WAVE"))).toBeUndefined();
  });

  it("finds no image in an empty or truncated file", () => {
    expect(sniffImageType(new ArrayBuffer(0))).toBeUndefined();
    expect(sniffImageType(bytes([0x89, 0x50]))).toBeUndefined();
  });

  it("names SVG text whose root element is svg", () => {
    expect(
      sniffImageType(text('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    ).toBe("image/svg+xml");
    expect(
      sniffImageType(
        text(
          BOM +
            '<?xml version="1.0"?>\n<!-- drawn by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg width="1" height="1"></svg>',
        ),
      ),
    ).toBe("image/svg+xml");
  });

  it("finds no SVG in other markup", () => {
    expect(sniffImageType(text("<html></html>"))).toBeUndefined();
    expect(sniffImageType(text("<p><svg/></p>"))).toBeUndefined();
  });
});
