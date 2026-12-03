import type { MomentAttachment } from "@/features/moments/schema/moments.schema";
import {
  directVideoOf,
  videoMetaOf,
  videoSourceOf,
  videoThumbnailUrl,
} from "@/features/posts/utils/video-source";
import type { MomentVideo } from "@/lib/db/schema";
import { m } from "@/paraglide/messages";
import type { Locale } from "@/paraglide/runtime";

/**
 * Whether a Moment's first attachment is a video: what names a Moment without
 * text (视频动态 rather than 图片动态).
 */
export function startsWithVideo(moment: {
  attachments: ReadonlyArray<Pick<MomentAttachment, "type">>;
}) {
  return moment.attachments[0]?.type === "video";
}

/**
 * The name of a Moment without text, after its first attachment, in `locale`
 * (the request's when left out).
 */
export function momentKindName(
  moment: { attachments: ReadonlyArray<Pick<MomentAttachment, "type">> },
  locale?: Locale,
) {
  const options = locale ? { locale } : undefined;
  return startsWithVideo(moment)
    ? m.moments_video_only({}, options)
    : m.moments_image_only({}, options);
}

/**
 * A video's picture at full size: a Bilibili cover, a YouTube video's still,
 * a Direct Video's poster; null when it has none.
 */
export function momentVideoCover(video: MomentVideo) {
  const source = videoSourceOf(video);
  if (source) return videoMetaOf(video).cover ?? videoThumbnailUrl(source);
  return directVideoOf(video)?.cover ?? null;
}

/**
 * The address of the first picture among `attachments`, as a share card
 * shows the Moment: an image's url (a path on the site), or a video's cover.
 */
export function firstPictureUrl(attachments: ReadonlyArray<MomentAttachment>) {
  for (const attachment of attachments) {
    const url =
      attachment.type === "image"
        ? attachment.url
        : momentVideoCover(attachment);
    if (url) return url;
  }
  return null;
}
