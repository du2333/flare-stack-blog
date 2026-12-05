// @vitest-environment jsdom
import { cleanup, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME_RECIPE } from "@/features/theme/theme-recipe";
import { m } from "@/paraglide/messages";
import { COPYRIGHT, NOTE_TEXTS, NOTES, renderFooter, SITE } from "./test-utils";

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the footer", () => {
  it("is a caption outside a provider and under the default recipe", async () => {
    const bare = (await renderFooter()).innerHTML;
    cleanup();
    const caption = (await renderFooter({ form: "caption" })).innerHTML;

    expect(DEFAULT_THEME_RECIPE.footer).toBe("caption");
    expect(caption).toBe(bare);
    expect(bare).toContain(m.footer_powered_by());
  });

  it("is the form the recipe picks", async () => {
    const caption = await renderFooter({ form: "caption" });
    expect(caption.querySelector("footer")).toBeNull();
    cleanup();

    const band = await renderFooter({ form: "band" });
    expect(band.firstElementChild!.tagName).toBe("FOOTER");
    expect(band.textContent).not.toContain(m.footer_powered_by());
  });

  // The signature and the colophon end in one small print (small-print.tsx):
  // each places it, neither restyles it.
  it("ends the signature and the colophon in the same links and the same copyright", async () => {
    const smallPrint = async (form: "signature" | "colophon") => {
      const host = await renderFooter({ form });
      const links = within(host)
        .getAllByRole("link")
        .filter((link) => link.getAttribute("target") === "_blank");
      const copyright = within(host).getByRole("list");
      expect(copyright.textContent).toBe(COPYRIGHT);
      const parts = {
        links: links.map((link) => link.outerHTML),
        linksInk: [...links[0]!.parentElement!.classList].filter((name) =>
          name.startsWith("fuwari-text-"),
        ),
        copyrightInk: [...copyright.classList].filter((name) =>
          name.startsWith("fuwari-text-"),
        ),
        copyrightSize: [...copyright.classList].filter((name) =>
          /^text-(xs|sm|base)$/.test(name),
        ),
      };
      cleanup();
      return parts;
    };

    const signature = await smallPrint("signature");
    const colophon = await smallPrint("colophon");

    expect(signature.links).toHaveLength(2);
    expect(colophon).toEqual(signature);
    expect(signature.copyrightInk).toEqual(["fuwari-text-50"]);
  });
});

const FORMS = ["caption", "band", "signature", "colophon"] as const;

// A Theme cannot leave them out (docs/adr/0041): a filing number has to
// stay whatever the Theme.
describe.each(FORMS)("the Footer Notes of the %s", (form) => {
  it("shows the default copyright note when the Site Config saved none", async () => {
    const host = await renderFooter({ form });
    const list = within(host).getByRole("list");

    expect(list.textContent).toBe(COPYRIGHT);
    expect(within(list).queryByRole("link")).toBeNull();
  });

  it("shows every note in order, its placeholders filled in and its text as text", async () => {
    const host = await renderFooter({
      form,
      site: { ...SITE, footerNotes: NOTES },
    });
    const items = within(within(host).getByRole("list")).getAllByRole(
      "listitem",
    );

    expect(items.map((item) => item.textContent)).toEqual(NOTE_TEXTS);
    expect(host.querySelector("b")).toBeNull();
  });

  it("links a note in a new tab, with its icon before the text and saying nothing", async () => {
    const host = await renderFooter({
      form,
      site: { ...SITE, footerNotes: NOTES },
    });
    const [first, second, third] = within(
      within(host).getByRole("list"),
    ).getAllByRole("listitem");
    const filing = within(first!).getByRole("link");

    expect(filing.getAttribute("href")).toBe("https://beian.example/");
    expect(filing.getAttribute("target")).toBe("_blank");
    expect(filing.getAttribute("rel")).toBe("noopener");
    const icon = filing.firstElementChild!;
    expect(icon.tagName).toBe("IMG");
    expect(icon.getAttribute("src")).toBe("/images/asset/footer/emblem.png");
    expect(icon.getAttribute("alt")).toBe("");
    expect([icon.getAttribute("width"), icon.getAttribute("height")]).toEqual([
      "16",
      "16",
    ]);
    expect(filing.textContent).toBe(NOTE_TEXTS[0]);

    const licence = within(second!).getByRole("link");
    expect(licence.getAttribute("rel")).toBe("noopener");
    expect(licence.querySelector("img")).toBeNull();
    expect(within(third!).queryByRole("link")).toBeNull();
    expect(third!.querySelector("img")).toBeNull();
  });

  // From sm up, lines break between notes only, and the dot ends the note
  // before it, so no line starts with one.
  it("separates the notes by a middle dot that closes each note but the last", async () => {
    const host = await renderFooter({
      form,
      site: { ...SITE, footerNotes: NOTES },
    });
    const items = within(within(host).getByRole("list")).getAllByRole(
      "listitem",
    );

    for (const item of items.slice(0, -1)) {
      const dot = item.lastElementChild!;
      expect(dot.hasAttribute("data-separator")).toBe(true);
      expect(dot.getAttribute("aria-hidden")).toBe("true");
      expect(dot.textContent).toBe("");
      expect(item.classList).toContain("inline-flex");
    }
    expect(items.at(-1)!.querySelector("[data-separator]")).toBeNull();
  });

  // On a phone each note takes a line, and a dot would dangle at its end.
  it("stands several notes one to a line on a phone, without dots", async () => {
    const host = await renderFooter({
      form,
      site: { ...SITE, footerNotes: NOTES },
    });
    const list = within(host).getByRole("list");

    expect([...list.classList]).toEqual(
      expect.arrayContaining(["max-sm:flex", "max-sm:flex-col"]),
    );
    for (const dot of list.querySelectorAll("[data-separator]"))
      expect(dot.classList).toContain("max-sm:hidden");
  });

  it("leaves one note as it is on a phone, with no separator", async () => {
    const host = await renderFooter({ form });
    const list = within(host).getByRole("list");

    expect(list.className).not.toContain("max-sm:flex");
    expect(list.querySelector("[data-separator]")).toBeNull();
  });

  it("shows no note, and no separator for one, when the list is empty", async () => {
    const host = await renderFooter({
      form,
      site: { ...SITE, footerNotes: [] },
    });

    expect(within(host).queryByRole("list")).toBeNull();
    expect(host.textContent).not.toContain("©");
    expect(host.textContent).not.toMatch(/^\s*\//);
    expect(host.textContent).toContain("RSS");
  });
});
