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
 * A note is one box, its icon before its text and, unless it is the last,
 * the middle dot after it. Lines break between boxes only, so a dot ends a
 * line and never starts one, whatever the alignment; a note longer than the
 * line wraps inside its box.
 */
export function FooterNotes({ className }: { className?: string }) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  const { currentYear } = useLoaderData({ from: "__root__" });
  const notes = siteConfig.footerNotes;
  if (notes.length === 0) return null;

  return (
    <ul className={cn("wrap-anywhere", className)}>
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
            className="inline-flex max-w-full items-center gap-x-1.5 not-last:me-1.5"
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
              <span aria-hidden="true" className="shrink-0">
                ·
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
