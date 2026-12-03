import type { PublicMoment } from "@/features/moments/schema/moments.schema";
import { splitMomentText } from "@/features/moments/utils/moment-text";
import {
  absolute,
  linkFeedHtml,
  videoFeedHtml,
} from "@/features/posts/utils/feed-html";
import { escapeCodeHtml as escape } from "@/lib/plain-code-html";

/*
 * A Moment as the HTML a feed reader shows, written as a post body is
 * (`renderFeedHtml`): the text with its line breaks and links, then the
 * attachments in their order, images with absolute addresses.
 */

function textHtml(text: string, origin: string) {
  return splitMomentText(text)
    .map((part) =>
      part.type === "link"
        ? linkFeedHtml({ href: part.value }, origin, escape(part.value))
        : escape(part.value).replace(/\r\n?|\n/g, "<br>"),
    )
    .join("");
}

export function renderMomentFeedHtml(
  moment: Pick<PublicMoment, "text" | "attachments">,
  origin: string,
): string {
  const html: Array<string> = [];
  if (moment.text.trim()) html.push(`<p>${textHtml(moment.text, origin)}</p>`);
  for (const attachment of moment.attachments) {
    html.push(
      attachment.type === "video"
        ? videoFeedHtml(attachment)
        : `<p><img src="${escape(absolute(attachment.url, origin))}" alt=""></p>`,
    );
  }
  return html.join("");
}
