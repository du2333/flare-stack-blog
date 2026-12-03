import { ORPCError } from "@orpc/client";
import type {
  CreateMomentInput,
  MomentImage,
  MomentVideoInput,
  PublicMoment,
  UpdateMomentInput,
} from "@/features/moments/schema/moments.schema";
import {
  attachmentsInputOf,
  firstVideoOf,
  imagesOf,
} from "@/features/moments/utils/moment-attachments-interim";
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

/** What the form holds: text, images and a video, in any combination. */
export interface MomentDraft {
  text: string;
  images: Array<MomentImage>;
  video: DraftVideo | null;
}

export const EMPTY_DRAFT: MomentDraft = { text: "", images: [], video: null };

/** Whether the draft holds nothing at all, not even whitespace. */
export function draftIsEmpty(draft: MomentDraft) {
  return draft.text === "" && draft.images.length === 0 && draft.video === null;
}

/**
 * `images` with the one at `from` moved to `to`; the order of the images is
 * the order they are published in. Out-of-range positions leave it as it is.
 */
export function moveImage<T>(
  images: ReadonlyArray<T>,
  from: number,
  to: number,
) {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= images.length ||
    to >= images.length
  ) {
    return [...images];
  }
  const next = [...images];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** The draft of a Moment being edited. */
export function draftOfMoment(moment: PublicMoment): MomentDraft {
  const stored = firstVideoOf(moment.attachments);
  let video: DraftVideo | null = null;
  if (stored) {
    const source = videoSourceOf(stored);
    const direct = directVideoOf(stored);
    if (source) {
      video = { kind: "provider", source, meta: videoMetaOf(stored) };
    } else if (direct) {
      video = { kind: "direct", video: direct };
    }
  }
  const images = imagesOf(moment.attachments).map(
    ({ type: _type, ...image }) => image,
  );
  return { text: moment.text, images, video };
}

/** What stops a draft from being posted, if anything. */
export type DraftProblem =
  | "empty"
  | "text_too_long"
  | "text_invalid"
  | "too_many_images";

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
  if (draft.images.length > MOMENT_ATTACHMENTS_MAX) return "too_many_images";
  if (text === "" && draft.images.length === 0 && draft.video === null) {
    return "empty";
  }
  return null;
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

/** The attachments a draft states: its video, then its images. */
function attachmentsOf(draft: MomentDraft) {
  return attachmentsInputOf(
    draft.video ? videoInputOf(draft.video) : null,
    draft.images,
  );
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
 * changed, and the server leaves the other as it is; a video the list keeps
 * keeps what the server looked up.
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
