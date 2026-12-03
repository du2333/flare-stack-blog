import { ORPCError } from "@orpc/client";
import type {
  CreateMomentInput,
  MomentAttachmentInput,
  MomentImage,
  MomentVideoInput,
  PublicMoment,
  UpdateMomentInput,
} from "@/features/moments/schema/moments.schema";
import {
  MOMENT_ATTACHMENTS_MAX,
  MOMENT_TEXT_MAX_LENGTH,
  MOMENT_VIDEOS_MAX,
  isMomentTextFormat,
  momentTextLength,
} from "@/features/moments/utils/moment-rules";
import type {
  DirectVideo,
  VideoMeta,
  VideoSource,
} from "@/features/posts/utils/video-source";
import {
  directVideoOf,
  videoMetaOf,
  videoPageUrl,
  videoSourceOf,
} from "@/features/posts/utils/video-source";
import { m } from "@/paraglide/messages";

/** The video of a Moment being written. */
export type DraftVideo =
  /** Bilibili or YouTube; the server looks up the rest when it is saved. */
  | { kind: "provider"; source: VideoSource; meta: VideoMeta }
  | { kind: "direct"; video: DirectVideo };

/** One attachment of a Moment being written: an image or a video. */
export type DraftAttachment =
  | { type: "image"; image: MomentImage }
  | { type: "video"; video: DraftVideo };

/**
 * What the form holds: text and one ordered list of attachments, images and
 * videos in any order, which is the order the Moment shows them in.
 */
export interface MomentDraft {
  text: string;
  attachments: Array<DraftAttachment>;
}

export const EMPTY_DRAFT: MomentDraft = { text: "", attachments: [] };

/** Whether the draft holds nothing at all, not even whitespace. */
export function draftIsEmpty(draft: MomentDraft) {
  return draft.text === "" && draft.attachments.length === 0;
}

/**
 * A file on its way to becoming an image of the list. It holds the place the
 * image will have, so the strip does not move when the upload is done.
 */
export interface PendingImage {
  type: "pending";
  id: number;
  /** The file as the browser shows it, for a preview before it is Media. */
  preview: string | null;
}

/** What the strip shows: the draft's attachments and the uploads among them. */
export type StripItem = DraftAttachment | PendingImage;

/** The attachments of `items` that are settled, without the uploads. */
export function settledOf(items: ReadonlyArray<StripItem>) {
  return items.filter(
    (item): item is DraftAttachment => item.type !== "pending",
  );
}

/** How many of `items` are videos. */
export function videoCount(items: ReadonlyArray<Pick<StripItem, "type">>) {
  return items.filter((item) => item.type === "video").length;
}

/**
 * Why adding another `kind` is not possible, or null when it is: the list is
 * full, or (for a video) it already holds as many videos as a Moment holds.
 * Uploads count, as they take their place in the list.
 */
export function addLimitOf(
  items: ReadonlyArray<Pick<StripItem, "type">>,
  kind: "image" | "video",
): "attachments" | "videos" | null {
  if (items.length >= MOMENT_ATTACHMENTS_MAX) return "attachments";
  if (kind === "video" && videoCount(items) >= MOMENT_VIDEOS_MAX) {
    return "videos";
  }
  return null;
}

/** How many more attachments the list takes. */
export function attachmentRoom(items: ReadonlyArray<unknown>) {
  return Math.max(MOMENT_ATTACHMENTS_MAX - items.length, 0);
}

/**
 * `images` appended to `items`, those already in it left out (an image is in
 * a Moment once) and as many as fit kept. Says how many of each were left.
 */
export function appendImages(
  items: ReadonlyArray<StripItem>,
  images: ReadonlyArray<MomentImage>,
) {
  const keys = new Set(
    items.flatMap((item) => (item.type === "image" ? [item.image.key] : [])),
  );
  const fresh = images.filter((image) => {
    if (keys.has(image.key)) return false;
    keys.add(image.key);
    return true;
  });
  const added = fresh.slice(0, attachmentRoom(items));
  return {
    items: [
      ...items,
      ...added.map((image): StripItem => ({ type: "image", image })),
    ],
    duplicates: images.length - fresh.length,
    leftOut: fresh.length - added.length,
  };
}

/** `video` appended to `items`, or null when the list takes no more videos. */
export function appendVideo(
  items: ReadonlyArray<StripItem>,
  video: DraftVideo,
) {
  if (addLimitOf(items, "video") !== null) return null;
  return [...items, { type: "video", video } satisfies StripItem];
}

/**
 * `items` with the upload `id` settled: the image takes the upload's place,
 * or, when it is already in the list or the upload failed (`image` null), the
 * place is given up.
 */
export function settleUpload(
  items: ReadonlyArray<StripItem>,
  id: number,
  image: MomentImage | null,
) {
  const index = items.findIndex(
    (item) => item.type === "pending" && item.id === id,
  );
  if (index < 0) return { items: [...items], duplicate: false };
  const duplicate =
    image !== null &&
    items.some((item) => item.type === "image" && item.image.key === image.key);
  const next = [...items];
  if (image === null || duplicate) {
    next.splice(index, 1);
  } else {
    next[index] = { type: "image", image };
  }
  return { items: next, duplicate };
}

/** `items` without the one at `index`; a place that does not exist changes nothing. */
export function removeAttachment<T>(items: ReadonlyArray<T>, index: number) {
  return items.filter((_, at) => at !== index);
}

/**
 * `items` with the one at `from` moved to `to`; the order of the list is the
 * order the Moment shows it in, images and videos alike. Out-of-range
 * positions leave it as it is.
 */
export function moveAttachment<T>(
  items: ReadonlyArray<T>,
  from: number,
  to: number,
) {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * A key for each of `items` that stays with it as the list changes: an
 * image's key, a video's address, and a count after the first of the same
 * video.
 */
export function tileKeys(items: ReadonlyArray<StripItem>) {
  const seen = new Map<string, number>();
  return items.map((item) => {
    if (item.type === "pending") return `pending-${item.id}`;
    let key: string;
    if (item.type === "image") {
      key = `image-${item.image.key}`;
    } else if (item.video.kind === "provider") {
      const { provider, videoId, page, start } = item.video.source;
      key = `video-${provider}-${videoId}-${page ?? ""}-${start ?? ""}`;
    } else {
      key = `video-${item.video.video.src}`;
    }
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return count === 0 ? key : `${key}-${count + 1}`;
  });
}

/** The draft of a Moment being edited, its attachments as they are, in order. */
export function draftOfMoment(moment: PublicMoment): MomentDraft {
  const attachments: Array<DraftAttachment> = [];
  for (const attachment of moment.attachments) {
    if (attachment.type === "image") {
      const { type: _type, ...image } = attachment;
      attachments.push({ type: "image", image });
      continue;
    }
    const source = videoSourceOf(attachment);
    const direct = directVideoOf(attachment);
    if (source) {
      attachments.push({
        type: "video",
        video: { kind: "provider", source, meta: videoMetaOf(attachment) },
      });
    } else if (direct) {
      attachments.push({
        type: "video",
        video: { kind: "direct", video: direct },
      });
    }
  }
  return { text: moment.text, attachments };
}

/** What stops a draft from being posted, if anything. */
export type DraftProblem =
  | "empty"
  | "text_too_long"
  | "text_invalid"
  | "too_many_attachments"
  | "too_many_videos";

/** The text as the server keeps it: without leading and trailing whitespace. */
export function trimmedText(draft: MomentDraft) {
  return draft.text.trim();
}

/** How many characters the text counts as against the limit. */
export function draftTextLength(draft: MomentDraft) {
  return momentTextLength(trimmedText(draft));
}

export function draftProblem(draft: MomentDraft): DraftProblem | null {
  const text = trimmedText(draft);
  if (momentTextLength(text) > MOMENT_TEXT_MAX_LENGTH) return "text_too_long";
  if (!isMomentTextFormat(text)) return "text_invalid";
  if (draft.attachments.length > MOMENT_ATTACHMENTS_MAX) {
    return "too_many_attachments";
  }
  if (videoCount(draft.attachments) > MOMENT_VIDEOS_MAX) {
    return "too_many_videos";
  }
  if (text === "" && draft.attachments.length === 0) return "empty";
  return null;
}

/**
 * What to tell the Admin of a draft's problem, when it is one the box states
 * (an empty draft is only kept from posting). `textOver` is how many
 * characters the text is over the limit.
 */
export function draftProblemMessage(
  problem: DraftProblem | null,
  textOver: number,
) {
  switch (problem) {
    case "text_too_long":
      return m.moment_admin_text_too_long({ over: textOver });
    case "text_invalid":
      return m.moment_admin_text_invalid();
    case "too_many_attachments":
      return m.moment_admin_error_too_many_attachments({
        limit: MOMENT_ATTACHMENTS_MAX,
      });
    case "too_many_videos":
      return m.moment_admin_error_too_many_videos({ limit: MOMENT_VIDEOS_MAX });
    default:
      return null;
  }
}

/** `video` as a write names it. */
export function videoInputOf(video: DraftVideo): MomentVideoInput {
  if (video.kind === "provider") {
    return { type: "video", url: videoPageUrl(video.source) };
  }
  const { src, cover, title, pageUrl, duration } = video.video;
  return {
    type: "video",
    src,
    poster: cover,
    title,
    page: pageUrl,
    ...(duration === null ? {} : { duration }),
  };
}

/** `attachment` as a write names it. */
export function attachmentInputOf(
  attachment: DraftAttachment,
): MomentAttachmentInput {
  return attachment.type === "image"
    ? { type: "image", url: `/images/${attachment.image.key}` }
    : videoInputOf(attachment.video);
}

/** The attachments a draft states, in its order. */
function attachmentsOf(draft: MomentDraft) {
  return draft.attachments.map(attachmentInputOf);
}

/** The write that posts a new Moment. */
export function createInputOf(draft: MomentDraft): CreateMomentInput {
  const text = trimmedText(draft);
  const attachments = attachmentsOf(draft);
  return {
    ...(text === "" ? {} : { text }),
    ...(attachments.length > 0 ? { attachments } : {}),
  };
}

/**
 * The fields that differ between the Moment as it was read and the draft, or
 * `null` when none does. Text and attachments are each stated only when they
 * changed (the attachments' order included), and the server leaves the other
 * as it is; a video the list keeps keeps what the server looked up.
 */
export function updateInputOf(
  initial: MomentDraft,
  draft: MomentDraft,
): UpdateMomentInput["data"] | null {
  const data: UpdateMomentInput["data"] = {};

  const text = trimmedText(draft);
  if (text !== initial.text.trim()) data.text = text;

  const attachments = attachmentsOf(draft);
  if (JSON.stringify(attachments) !== JSON.stringify(attachmentsOf(initial))) {
    data.attachments = attachments;
  }

  return Object.keys(data).length > 0 ? data : null;
}

/** The code of a refused write, if it was one the Moments API answers. */
export function momentErrorCode(error: unknown) {
  return error instanceof ORPCError ? error.code : null;
}

/** Whether a save was refused because the Moment was saved since it was read. */
export function isEditConflict(error: unknown) {
  return momentErrorCode(error) === "EDIT_CONFLICT";
}

/** Whether a write was refused because the Moment no longer exists. */
export function isMomentGone(error: unknown) {
  return momentErrorCode(error) === "MOMENT_NOT_FOUND";
}

/** What to tell the Admin when a write failed. */
export function momentErrorMessage(error: unknown) {
  switch (momentErrorCode(error)) {
    case "MOMENT_EMPTY":
      return m.moment_admin_error_empty();
    case "MOMENT_TEXT_TOO_LONG":
      return m.moment_admin_error_text_too_long({
        limit: MOMENT_TEXT_MAX_LENGTH,
      });
    case "MOMENT_TEXT_INVALID":
      return m.moment_admin_error_text_invalid();
    case "MOMENT_TOO_MANY_ATTACHMENTS":
      return m.moment_admin_error_too_many_attachments({
        limit: MOMENT_ATTACHMENTS_MAX,
      });
    case "MOMENT_TOO_MANY_VIDEOS":
      return m.moment_admin_error_too_many_videos({
        limit: MOMENT_VIDEOS_MAX,
      });
    case "MOMENT_IMAGE_INVALID":
      return m.moment_admin_error_image_invalid();
    case "MOMENT_IMAGE_NOT_FOUND":
      return m.moment_admin_error_image_not_found();
    case "MOMENT_VIDEO_INVALID":
      return m.moment_admin_error_video_invalid();
    case "MOMENT_NOT_FOUND":
      return m.moment_admin_error_not_found();
    default:
      return m.moment_admin_error_failed();
  }
}
