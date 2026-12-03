import { describe, expect, it } from "vitest";
import { findFileDropReads } from "./check-file-drops.ts";

const reads = (text: string) =>
  findFileDropReads("a.tsx", text).map((read) => read.what);

describe("findFileDropReads", () => {
  it("finds the media library's old drop handlers", () => {
    expect(
      reads(`
        const a = (event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
        };
        const b = (event) => handleFiles(event.dataTransfer.files);
      `),
    ).toEqual(['the "Files" drag type', "dataTransfer.files"]);
  });

  it("finds the Moment composer's old helper", () => {
    expect(
      reads(`
        function carriesFiles(event: DragEvent) {
          return Array.from(event.dataTransfer.types).includes("Files");
        }
        attachFiles(Array.from(event.dataTransfer.files));
      `),
    ).toEqual(['the "Files" drag type', "dataTransfer.files"]);
  });

  it("finds optional chaining, element access and destructuring", () => {
    expect(
      reads(`
        a(event.dataTransfer?.files);
        b(event.nativeEvent.dataTransfer!["files"]);
        const { files } = event.dataTransfer;
        const { files: dropped } = dataTransfer;
      `),
    ).toEqual([
      "dataTransfer.files",
      'dataTransfer["files"]',
      "files taken out of dataTransfer",
      "files taken out of dataTransfer",
    ]);
  });

  it("leaves other files alone", () => {
    expect(
      reads(`
        const a = event.target.files;
        const b = event.clipboardData.files;
        const c = event.dataTransfer.types;
        const d = event.dataTransfer.setData("text/plain", "Files list");
        const { types } = event.dataTransfer;
      `),
    ).toEqual([]);
  });

  it("allows a read with a written reason, on its line or the line above", () => {
    expect(
      reads(`
        // file-drops:allow this is a test double, not a drop zone
        const a = event.dataTransfer.files;
        const b = event.dataTransfer.files; // file-drops:allow reads the clipboard drag of a native widget
      `),
    ).toEqual([]);
  });

  it("does not take an exception without a reason", () => {
    expect(
      reads(`
        const a = event.dataTransfer.files; // file-drops:allow
      `),
    ).toEqual(["dataTransfer.files"]);
  });

  it("reports the line", () => {
    expect(
      findFileDropReads("a.ts", `\n\nconst a = e.dataTransfer.files;\n`),
    ).toEqual([{ line: 3, what: "dataTransfer.files" }]);
  });
});
