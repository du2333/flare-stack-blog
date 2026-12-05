import { Link, useRouteContext } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import type { FooterFormProps } from "./footer-form";
import { FooterNotes } from "./footer-notes";
import { FeedLinks, SMALL_NOTES } from "./small-print";
import "./signature.css";

/**
 * The footer as a signature (Theme Recipe, footer: "signature"): the
 * sign-off of a printed page, flat under a rule and as wide as the shell
 * lets its footer region be. At one end the author's name in the heading
 * face, on a short stroke of the accent, over the tagline or else the
 * description; at the other the feed and sitemap links over the Footer Note
 * in small, or, when there are several, the links alone and the notes on a
 * line of their own under both ends. It lists no navigation and has no brand mark, no social links and
 * no credit: a Theme picks it when its first screen and the profile card
 * already say who writes here. On a narrow screen the two ends stack.
 */
export function FooterSignature(_props: FooterFormProps) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  const line = siteConfig.tagline || siteConfig.description;
  const several = siteConfig.footerNotes.length > 1;

  return (
    <footer
      className={cn(
        "fuwari-footer-signature flex flex-col gap-x-10 gap-y-5 border-t border-(--theme-rule,var(--fuwari-divider)) pt-7 pb-9 [border-top-style:var(--theme-rule-style)] sm:flex-row sm:justify-between",
        // Only the line of the notes wraps; the two ends share theirs.
        several && "sm:flex-wrap",
      )}
    >
      {/* Beside several notes, the name's end starts from nothing and grows,
          so it never pushes the links off its line. */}
      <div
        className={cn("min-w-0 sm:max-w-md", several && "sm:grow sm:basis-0")}
      >
        <Link
          to="/"
          className="fuwari-heading fuwari-footer-signature-name w-fit max-w-full rounded-md text-2xl leading-8 font-bold wrap-anywhere fuwari-text-90 transition-colors hover:text-(--theme-accent)"
        >
          {siteConfig.author}
        </Link>
        {line ? (
          <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed wrap-anywhere fuwari-text-50">
            {line}
          </p>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-y-2.5 sm:items-end">
        {/* As tall as the name, so the two ends share their first line. */}
        <FeedLinks className="sm:h-8" />
        {several ? null : (
          <FooterNotes className={cn(SMALL_NOTES, "sm:text-right")} />
        )}
      </div>
      {/* Several notes would squeeze the name's end: they take a line of
          their own under both ends, at the end still; on a phone they stay
          as close under the links as one note is. */}
      {several ? (
        <FooterNotes
          className={cn(
            SMALL_NOTES,
            "max-sm:-mt-2.5 sm:basis-full sm:text-right",
          )}
        />
      ) : null}
    </footer>
  );
}
