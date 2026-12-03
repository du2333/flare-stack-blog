import { z } from "zod";
import { MAX_PAGE_NUMBER } from "@/lib/constants";
import type { MomentVideo } from "@/lib/db/schema";
import { atLeastOneField } from "@/lib/orpc/changes";
import { coercedDate } from "@/lib/orpc/dates";
import { PathIdSchema } from "@/lib/orpc/path-ids";
import {
  LATEST_MOMENTS_COUNT,
  MOMENT_ATTACHMENTS_MAX,
  MOMENT_TEXT_MAX_LENGTH,
  MOMENT_VIDEOS_MAX,
  MOMENTS_PER_PAGE,
} from "@/features/moments/utils/moment-rules";

// ==================== what readers get ====================

export const MomentImageSchema = z.object({
  type: z.literal("image"),
  key: z
    .string()
    .describe(
      "The Media key. Its path, /images/{key}, is how a write names the image.",
    ),
  url: z
    .string()
    .describe(
      "Address of the image file, the Media's url: /images/{key}, with a v query once the file was replaced.",
    ),
  width: z.number().int().nullable().describe("Pixels. Null when unknown."),
  height: z.number().int().nullable().describe("Pixels. Null when unknown."),
});

export const MomentVideoSchema = z
  .object({
    type: z.literal("video"),
    provider: z
      .enum(["bilibili", "youtube", "direct"])
      .describe(
        "bilibili or youtube, played in that site's player from videoId; direct for a Direct Video, a video file at src played by the browser itself.",
      ),
    videoId: z
      .string()
      .nullable()
      .describe(
        "A Bilibili BV or av ID, or an 11-character YouTube ID. Null for a Direct Video.",
      ),
    page: z
      .number()
      .int()
      .nullable()
      .describe(
        "The Bilibili part (分P), from 2; null for the first part, YouTube and a Direct Video.",
      ),
    start: z
      .number()
      .int()
      .nullable()
      .describe(
        "Where playback starts, in seconds, from the link's t or start; null for the start.",
      ),
    title: z.string().nullable(),
    cover: z
      .string()
      .nullable()
      .describe(
        "The cover: Bilibili's, on its image CDN, or a Direct Video's poster. Null when there is none; a YouTube video's still has a fixed address from videoId.",
      ),
    duration: z
      .number()
      .int()
      .nullable()
      .describe("Length in seconds. Null when unknown."),
    src: z
      .string()
      .nullable()
      .describe(
        "A Direct Video's file, an https address. Null for Bilibili and YouTube.",
      ),
    pageUrl: z
      .string()
      .nullable()
      .describe(
        "The https page a Direct Video was found on, linked under the player. Null when there is none.",
      ),
  })
  .describe(
    "A video, with the attributes of a video block in a post body. The title, cover and length of a Bilibili or YouTube video were looked up when it was written.",
  ) satisfies z.ZodType<MomentVideo & { type: "video" }>;

export const MomentAttachmentSchema = z.discriminatedUnion("type", [
  MomentImageSchema,
  MomentVideoSchema,
]);

export const PublicMomentSchema = z.object({
  id: z.number().int(),
  text: z
    .string()
    .describe(
      "Plain text, possibly several lines; empty when the Moment is only attachments. Readers see web addresses in it as links.",
    ),
  attachments: z
    .array(MomentAttachmentSchema)
    .describe(
      `The images and videos, in the order readers see them after the text, told apart by type; empty when it has none. At most ${MOMENT_ATTACHMENTS_MAX}, of them at most ${MOMENT_VIDEOS_MAX} videos.`,
    ),
  postedAt: coercedDate.describe(
    "When the Moment was first posted. Edits never change it.",
  ),
  updatedAt: coercedDate.describe("When the Moment was last written."),
  commentCount: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "Published Comments on the Moment, roots and replies; deleted ones are not counted.",
    ),
});

export const MomentSaveTokenSchema = z
  .string()
  .describe(
    "Opaque token that every save of the Moment replaces. State it as saveToken when saving so the save is refused with 409 EDIT_CONFLICT if the Moment was saved since you read it.",
  );

export const AdminMomentSchema = PublicMomentSchema.extend({
  saveToken: MomentSaveTokenSchema,
});

export const MomentListInputSchema = z.object({
  page: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_NUMBER)
    .default(1)
    .describe(
      "The page, from 1. A page past the last answers the last page, as page says.",
    ),
});

export const MomentListResponseSchema = z.object({
  items: z.array(PublicMomentSchema),
  page: z
    .number()
    .int()
    .positive()
    .describe("The page answered: the one asked for, or the last."),
  totalPages: z
    .number()
    .int()
    .positive()
    .describe(`Pages of ${MOMENTS_PER_PAGE}; 1 when there are no Moments.`),
});

export const LatestMomentsSchema = z
  .array(PublicMomentSchema)
  .max(LATEST_MOMENTS_COUNT);

export const MomentsExistSchema = z.object({
  exists: z.boolean().describe("True once at least one Moment exists."),
});

export const MomentIdInputSchema = z.strictObject({ id: PathIdSchema });

// ==================== what the Admin writes ====================

const TEXT_RULES = `Plain text of at most ${MOMENT_TEXT_MAX_LENGTH} characters, counted in Unicode code points (an emoji or a CJK character is one), after leading and trailing whitespace is removed. Line breaks and tabs are kept; any other control or format character (Unicode Cc or Cf, such as NUL, a zero width space or a bidirectional control) answers 400 MOMENT_TEXT_INVALID, except a zero width joiner inside an emoji. Longer text answers 400 MOMENT_TEXT_TOO_LONG. Web addresses are shown as links. An empty string means no text.`;

const MomentTextInputSchema = z.string().describe(TEXT_RULES);

const ImageAttachmentInputSchema = z
  .strictObject({
    type: z.literal("image"),
    url: z
      .string()
      .max(4096)
      .describe(
        "The Media path, /images/{key}, alone or on the blog's own address; an image's url as a Moment answers it is one.",
      ),
  })
  .describe(
    "An image. It must be existing Media, or the save answers 400 MOMENT_IMAGE_NOT_FOUND; anything else, such as an image on another site, answers 400 MOMENT_IMAGE_INVALID. Upload an image as Media first.",
  );

const ProviderVideoInputSchema = z
  .strictObject({
    type: z.literal("video"),
    url: z
      .string()
      .max(4096)
      .describe(
        "A Bilibili or YouTube video's page or player link, such as https://www.bilibili.com/video/BV…/?p=2 or https://youtu.be/…?t=90; the part (p) and start time (t) are kept. A b23.tv short link is refused: open it and give the address it leads to.",
      ),
  })
  .describe(
    "A Bilibili or YouTube video. The server looks up its title, cover and length once, when it is written, and leaves them empty when the site does not answer; a video the Moment already has keeps what was found.",
  );

const DirectVideoInputSchema = z
  .strictObject({
    type: z.literal("video"),
    src: z.string().max(4096).describe("The video file, an https address."),
    poster: z
      .string()
      .max(4096)
      .nullable()
      .optional()
      .describe("The image shown before it plays, an https address."),
    title: z.string().max(4096).nullable().optional(),
    page: z
      .string()
      .max(4096)
      .nullable()
      .optional()
      .describe(
        "The https page the video was found on, linked under the player.",
      ),
    duration: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "The file's length in seconds, as read from the file; the server cannot read it. Stored as given. Left out, the length a video of the Moment with the same src already had is kept, else it is unknown.",
      ),
  })
  .describe(
    "A Direct Video: a video file at any https address, played by the reader's browser. The server requests none of these addresses and stores them as given, so check them first. Every address must be https without a user name or password, or the save answers 400 MOMENT_VIDEO_INVALID.",
  );

const MomentAttachmentInputSchema = z.union([
  ImageAttachmentInputSchema,
  ProviderVideoInputSchema,
  DirectVideoInputSchema,
]);

export const MomentAttachmentsInputSchema = z
  .array(MomentAttachmentInputSchema)
  .describe(
    `The images and videos, in the order readers see them, told apart by type: { type: "image", url } for an image; { type: "video", url } for a Bilibili or YouTube video, or { type: "video", src, poster?, title?, page?, duration? } for a Direct Video. Images and videos mix in any order. At most ${MOMENT_ATTACHMENTS_MAX} (400 MOMENT_TOO_MANY_ATTACHMENTS), of them at most ${MOMENT_VIDEOS_MAX} videos (400 MOMENT_TOO_MANY_VIDEOS). An empty array means none.`,
  );

export const CreateMomentInputSchema = z.strictObject({
  text: MomentTextInputSchema.optional(),
  attachments: MomentAttachmentsInputSchema.optional(),
});

const MomentChangesSchema = atLeastOneField(
  z.strictObject({
    text: MomentTextInputSchema.optional(),
    attachments: MomentAttachmentsInputSchema.optional(),
  }),
);

export const UpdateMomentInputSchema = z.strictObject({
  id: PathIdSchema,
  data: MomentChangesSchema.describe(
    "The fields to change; at least one, or the request answers 400. A field left out keeps its value. attachments, when stated, is the whole new list and replaces the one the Moment has.",
  ),
  saveToken: z
    .string()
    .optional()
    .describe(
      "The saveToken from your latest read or write of this Moment. If it was saved since, nothing is written and the response is 409 EDIT_CONFLICT with the current token in data.saveToken: read it again before deciding what to write. Omit it to write unconditionally.",
    ),
});

export const DeleteMomentResultSchema = z.object({ success: z.boolean() });

export const MomentEditConflictDataSchema = z.object({
  saveToken: z
    .string()
    .describe(
      "The Moment's current saveToken. Read the Moment again to see what changed; state this token only to overwrite it on purpose.",
    ),
});

export type PublicMoment = z.infer<typeof PublicMomentSchema>;
export type AdminMoment = z.infer<typeof AdminMomentSchema>;
export type MomentImageAttachment = z.infer<typeof MomentImageSchema>;
/** An image's fields, without the `type` that marks it in a list. */
export type MomentImage = Omit<MomentImageAttachment, "type">;
export type MomentVideoAttachment = z.infer<typeof MomentVideoSchema>;
export type MomentAttachment = z.infer<typeof MomentAttachmentSchema>;
export type MomentAttachmentInput = z.infer<typeof MomentAttachmentInputSchema>;
export type MomentVideoInput = Extract<
  MomentAttachmentInput,
  { type: "video" }
>;
export type CreateMomentInput = z.infer<typeof CreateMomentInputSchema>;
export type UpdateMomentInput = z.infer<typeof UpdateMomentInputSchema>;
export type MomentListResponse = z.infer<typeof MomentListResponseSchema>;
