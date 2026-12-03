import { z } from "zod";
import { MOMENT_ATTACHMENTS_MAX } from "@/features/moments/utils/moment-rules";
import type { MomentDraft } from "./moment-draft";
import { draftIsEmpty } from "./moment-draft";

/** Where the unsent text and attachments of a new Moment are kept. */
export const MOMENT_DRAFT_STORAGE_KEY = "moment-draft";

const nullableInt = z.number().int().nullable();

const StoredImageSchema = z.object({
  key: z.string().min(1),
  url: z.string(),
  width: nullableInt,
  height: nullableInt,
});

const StoredVideoSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("provider"),
    source: z.object({
      provider: z.enum(["bilibili", "youtube"]),
      videoId: z.string().min(1),
      page: nullableInt,
      start: nullableInt,
    }),
    meta: z.object({
      title: z.string().nullable(),
      cover: z.string().nullable(),
      duration: z.number().nullable(),
    }),
  }),
  z.object({
    kind: z.literal("direct"),
    video: z.object({
      src: z.string().min(1),
      pageUrl: z.string().nullable(),
      title: z.string().nullable(),
      cover: z.string().nullable(),
      duration: z.number().nullable(),
    }),
  }),
]);

/** The draft as it is kept now: text and one ordered list. */
const StoredDraftSchema = z.object({
  text: z.string(),
  attachments: z
    .array(
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("image"), image: StoredImageSchema }),
        z.object({ type: z.literal("video"), video: StoredVideoSchema }),
      ]),
    )
    .max(MOMENT_ATTACHMENTS_MAX),
});

/**
 * The draft as earlier versions kept it: images and a video apart. It loads
 * as a list with the video first, as such a Moment was shown.
 */
const EarlierStoredDraftSchema = z
  .object({
    text: z.string(),
    images: z.array(StoredImageSchema),
    video: StoredVideoSchema.nullable().optional(),
  })
  .transform(({ text, images, video }) => ({
    text,
    attachments: [
      ...(video ? [{ type: "video" as const, video }] : []),
      ...images.map((image) => ({ type: "image" as const, image })),
    ],
  }))
  .pipe(StoredDraftSchema);

const AnyStoredDraftSchema = z.union([
  StoredDraftSchema,
  EarlierStoredDraftSchema,
]);

/** The browser's storage, or `null` where it is missing or refuses access. */
function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The draft left behind by the last unsent Moment, or `null` when there is
 * none or what is stored cannot be read. The images are Media paths and the
 * videos their data, never files. A draft kept by an earlier version as
 * images and a video loads as one list, the video first.
 */
export function loadStoredDraft(
  storage: Pick<Storage, "getItem"> | null = browserStorage(),
): MomentDraft | null {
  try {
    const raw = storage?.getItem(MOMENT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = AnyStoredDraftSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || draftIsEmpty(parsed.data)) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

/** Keeps the draft for the next visit; an empty one removes what was kept. */
export function saveStoredDraft(
  draft: MomentDraft,
  storage: Pick<Storage, "setItem" | "removeItem"> | null = browserStorage(),
) {
  try {
    if (draftIsEmpty(draft)) {
      storage?.removeItem(MOMENT_DRAFT_STORAGE_KEY);
    } else {
      storage?.setItem(MOMENT_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    }
  } catch {
    // Storage that is full or blocked only costs the Admin the restore.
  }
}

/** Forgets the draft, once its Moment is posted. */
export function clearStoredDraft(
  storage: Pick<Storage, "removeItem"> | null = browserStorage(),
) {
  try {
    storage?.removeItem(MOMENT_DRAFT_STORAGE_KEY);
  } catch {
    // Nothing kept, nothing to forget.
  }
}
