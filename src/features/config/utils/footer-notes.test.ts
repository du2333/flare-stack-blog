import { describe, expect, it } from "vitest";
import { fillFooterNoteText, isFooterNoteHref } from "./footer-notes";

const values = { year: 2026, author: "Ada" };

describe("fillFooterNoteText", () => {
  it("fills in {year} and {author}, each time they appear", () => {
    expect(fillFooterNoteText("© {year} {author}", values)).toBe("© 2026 Ada");
    expect(fillFooterNoteText("{author}, {year}–{year}", values)).toBe(
      "Ada, 2026–2026",
    );
  });

  it("leaves every other brace as written", () => {
    expect(
      fillFooterNoteText("{Year} {authors} {date} { year } {{year}}", values),
    ).toBe("{Year} {authors} {date} { year } {2026}");
    expect(fillFooterNoteText("{}", values)).toBe("{}");
  });

  it("returns markup as text, and takes the author's name literally", () => {
    expect(fillFooterNoteText("<b>{author}</b>", values)).toBe("<b>Ada</b>");
    expect(
      fillFooterNoteText("© {author}", { year: 2026, author: "$& $1 $$" }),
    ).toBe("© $& $1 $$");
  });
});

describe("isFooterNoteHref", () => {
  it("takes http(s) URLs only", () => {
    expect(isFooterNoteHref("https://beian.miit.gov.cn/")).toBe(true);
    expect(isFooterNoteHref("http://example.com")).toBe(true);
    expect(isFooterNoteHref("javascript:alert(1)")).toBe(false);
    expect(isFooterNoteHref("/about")).toBe(false);
    expect(isFooterNoteHref("mailto:a@example.com")).toBe(false);
  });
});
