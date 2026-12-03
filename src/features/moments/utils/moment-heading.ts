import { momentTextTitle } from "@/features/moments/utils/moment-text";
import { m } from "@/paraglide/messages";
import type { Locale } from "@/paraglide/runtime";

/**
 * The name of a Moment without text, after its first attachment: 视频动态
 * when that is a video, else 图片动态. The one place that decides it, for
 * the readers' pages (`momentKindName`) and for what the server names.
 * `locale` defaults to the request's.
 */
export function momentKindLabel(startsWithVideo: boolean, locale?: Locale) {
  const options = locale ? { locale } : undefined;
  return startsWithVideo
    ? m.moments_video_only({}, options)
    : m.moments_image_only({}, options);
}

/**
 * What names a Moment where a Post would show its title, such as comment
 * notifications and the Admin's reply queue: its first words, as its feed
 * entries' titles (`momentTextTitle`), or, with no text, its first
 * attachment, as its page names it. `locale` defaults to the request's.
 */
export function momentHeading(
  moment: { text: string; startsWithVideo: boolean },
  locale?: Locale,
) {
  return (
    momentTextTitle(moment.text) ??
    momentKindLabel(moment.startsWithVideo, locale)
  );
}
