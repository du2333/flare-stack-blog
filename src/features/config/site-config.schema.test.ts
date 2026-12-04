import { describe, expect, it } from "vitest";
import { resolveSiteConfig } from "./config.resolve";
import {
  createSiteConfigInputFormSchema,
  SiteConfigInputSchema,
} from "./site-config.schema";

function parseLinks(navLinks: Array<Record<string, unknown>>) {
  return createSiteConfigInputFormSchema().safeParse({ navLinks });
}

function issuePaths(navLinks: Array<Record<string, unknown>>) {
  const result = parseLinks(navLinks);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join("."));
}

describe("the navigation links form", () => {
  it("submits a group as its links, without an address", () => {
    const result = parseLinks([
      { label: " About ", href: "/post/about" },
      {
        label: "Elsewhere",
        href: "/left-over",
        children: [{ label: " GitHub ", href: "github.com/du2333" }],
      },
      { label: "Plain", href: "/plain", children: [] },
    ]);
    expect(result.success && result.data.navLinks).toEqual([
      { label: "About", href: "/post/about" },
      {
        label: "Elsewhere",
        children: [{ label: "GitHub", href: "https://github.com/du2333" }],
      },
      { label: "Plain", href: "/plain" },
    ]);
  });

  it("checks each link of a group where it stands", () => {
    expect(
      issuePaths([
        {
          label: "",
          children: [
            { label: "", href: "/a" },
            { label: "B", href: "" },
            { label: "C", href: "nope" },
          ],
        },
      ]),
    ).toEqual([
      "navLinks.0.label",
      "navLinks.0.children.0.label",
      "navLinks.0.children.1.href",
      "navLinks.0.children.2.href",
    ]);
  });

  it("rejects a link with neither links nor an address, and too many links", () => {
    expect(issuePaths([{ label: "Nowhere", href: "", children: [] }])).toEqual([
      "navLinks.0.href",
    ]);
    expect(
      parseLinks([
        {
          label: "Many",
          children: Array.from({ length: 7 }, (_, index) => ({
            label: `C${index}`,
            href: "/c",
          })),
        },
      ]).success,
    ).toBe(false);
  });
});

describe("Footer Notes", () => {
  const note = (fields: Record<string, unknown> = {}) => ({
    text: "京ICP备12345678号",
    href: "https://beian.miit.gov.cn/",
    icon: "/images/asset/footer/a.png?v=1",
    ...fields,
  });
  const accepts = (footerNotes: unknown) =>
    SiteConfigInputSchema.safeParse({ footerNotes }).success;

  it("reads as the default copyright note when the field is absent, and as none when the list is empty", () => {
    const copyright = [{ text: "© {year} {author}" }];
    expect(resolveSiteConfig({ site: { title: "Saved" } }).footerNotes).toEqual(
      copyright,
    );
    expect(resolveSiteConfig(null).footerNotes).toEqual(copyright);
    expect(
      resolveSiteConfig({ site: { footerNotes: [] } }).footerNotes,
    ).toEqual([]);
    expect(
      resolveSiteConfig({ site: { footerNotes: [note({ text: " Hi " })] } })
        .footerNotes,
    ).toEqual([note({ text: "Hi" })]);
  });

  it("takes up to five notes of 120 characters, each with an optional http(s) link and icon", () => {
    expect(accepts([])).toBe(true);
    expect(accepts([{ text: "CC BY-NC-SA 4.0" }])).toBe(true);
    expect(accepts(Array.from({ length: 5 }, () => note()))).toBe(true);
    expect(accepts([note({ text: "x".repeat(120) })])).toBe(true);
    expect(accepts([note({ href: "http://example.com" })])).toBe(true);
  });

  it("rejects a sixth note, blank or overlong text, a link that is not http(s) and an icon off the site", () => {
    expect(accepts(Array.from({ length: 6 }, () => note()))).toBe(false);
    expect(accepts([note({ text: "   " })])).toBe(false);
    expect(accepts([note({ text: "x".repeat(121) })])).toBe(false);
    expect(accepts([note({ href: "javascript:alert(1)" })])).toBe(false);
    expect(accepts([note({ href: "/about" })])).toBe(false);
    expect(accepts([note({ icon: "https://example.com/a.png" })])).toBe(false);
    expect(accepts([note({ icon: "//example.com/a.png" })])).toBe(false);
  });

  it("is checked by the form row by row, and saves a row without its empty link and icon", () => {
    const parse = (footerNotes: Array<Record<string, unknown>>) =>
      createSiteConfigInputFormSchema().safeParse({ footerNotes });
    const result = parse([
      { text: " © {year} {author} ", href: "", icon: "" },
      { text: "Filing", href: "beian.miit.gov.cn", icon: "/images/a.png" },
    ]);
    expect(result.success && result.data.footerNotes).toEqual([
      { text: "© {year} {author}" },
      {
        text: "Filing",
        href: "https://beian.miit.gov.cn",
        icon: "/images/a.png",
      },
    ]);

    const invalid = parse([
      { text: "  ", href: "" },
      { text: "x".repeat(121), href: "javascript:alert(1)" },
    ]);
    expect(
      invalid.success
        ? []
        : invalid.error.issues.map((issue) => issue.path.join(".")),
    ).toEqual([
      "footerNotes.0.text",
      "footerNotes.1.text",
      "footerNotes.1.href",
    ]);
    expect(
      parse(Array.from({ length: 6 }, () => ({ text: "Note" }))).success,
    ).toBe(false);
  });
});
