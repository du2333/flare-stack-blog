import { useLoaderData, useRouteContext } from "@tanstack/react-router";
import { fillFooterNoteText } from "@/features/config/utils/footer-notes";
import { cn } from "@/lib/utils";

const NOTE_LINK =
  "inline-flex min-w-0 items-center gap-1.5 rounded-sm underline-offset-2 transition-colors hover:text-(--theme-accent) hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--theme-accent)";

/**
 * The Footer Notes of the Site Config, where each form of the footer put the
 * copyright: a list in the text style the form gives it (`className`), so
 * the notes take that place's alignment and small type. Nothing when the
 * list is empty.
 *
 * From `sm` up a note is one box, its icon before its text and, unless it is
 * the last, a middle dot after it. Lines break between boxes only, so a dot
 * ends a line and never starts one, whatever the alignment; a note longer
 * than the line wraps inside its box. On a phone several notes stand one to
 * a line, without dots, aligned by the form (`max-sm:items-*`); the list is
 * a column there. One note is one box at every width.
 */
export function FooterNotes({ className }: { className?: string }) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  const { currentYear } = useLoaderData({ from: "__root__" });
  const notes = siteConfig.footerNotes;
  if (notes.length === 0) return null;
  const several = notes.length > 1;

  return (
    <ul
      className={cn(
        "wrap-anywhere",
        several && "max-sm:flex max-sm:flex-col",
        className,
      )}
    >
      {notes.map((note, index) => {
        const content = (
          <>
            {note.icon ? (
              <img
                src={note.icon}
                alt=""
                width={16}
                height={16}
                decoding="async"
                className="size-4 max-w-none shrink-0 object-contain"
              />
            ) : null}
            <span className="min-w-0">
              {fillFooterNoteText(note.text, {
                year: currentYear,
                author: siteConfig.author,
              })}
            </span>
          </>
        );
        return (
          <li
            // The notes have no id; their order is all that tells them apart.
            key={index}
            // Top-aligned: on the baseline, a note that starts with its icon
            // would sit on the icon's foot, higher than one without.
            className="inline-flex max-w-full items-center gap-x-1.5 align-top sm:not-last:me-1.5"
          >
            {note.href ? (
              <a
                href={note.href}
                target="_blank"
                rel="noopener"
                className={NOTE_LINK}
              >
                {content}
              </a>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                {content}
              </span>
            )}
            {index < notes.length - 1 ? (
              // Drawn, not the "·" glyph, which sits low in CJK fonts: a
              // dot in the middle of the text's height, in its colour.
              <span
                aria-hidden="true"
                data-separator=""
                className="size-0.75 shrink-0 rounded-full bg-current max-sm:hidden"
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
