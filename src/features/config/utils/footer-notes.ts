/**
 * Footer Notes (docs/adr/0041-footer-notes-are-structured-not-html.md): a
 * few lines of plain text the footer of every public page shows, each with
 * an optional link and icon. A plain module, so the public footer reads it
 * without the schemas.
 */
export const FOOTER_NOTES_MAX = 5;
export const FOOTER_NOTE_TEXT_MAX = 120;

export type FooterNote = {
  text: string;
  /** An http(s) URL, opened in a new tab. */
  href?: string;
  /** A site asset address, shown at 16px before the text. */
  icon?: string;
};

/** Whether a note's link is an http(s) URL, the only kind it may have. */
export function isFooterNoteHref(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * A note's text as the footer shows it: `{year}` and `{author}` filled in,
 * every other character as written. The result is text, never markup.
 */
export function fillFooterNoteText(
  text: string,
  values: { year: number | string; author: string },
): string {
  // A function, so a `$&` in the author's name is not a replacement pattern.
  return text.replace(/\{(year|author)\}/g, (_, key: "year" | "author") =>
    key === "year" ? String(values.year) : values.author,
  );
}
