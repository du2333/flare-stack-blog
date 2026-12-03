import type {
  MomentAttachment,
  MomentAttachmentInput,
  MomentImage,
  MomentImageAttachment,
  MomentVideoAttachment,
  MomentVideoInput,
} from "@/features/moments/schema/moments.schema";

/*
 * A bridge for the components that still show and compose a Moment as images
 * plus one video, until the grid (T2) and the composer (T3) take the list as
 * it is. Delete this file with its last caller.
 */

/** The images among `attachments`, in order. */
export function imagesOf(
  attachments: ReadonlyArray<MomentAttachment>,
): Array<MomentImageAttachment> {
  return attachments.filter(
    (attachment): attachment is MomentImageAttachment =>
      attachment.type === "image",
  );
}

/** The first video among `attachments`, or null. */
export function firstVideoOf(
  attachments: ReadonlyArray<MomentAttachment>,
): MomentVideoAttachment | null {
  return (
    attachments.find(
      (attachment): attachment is MomentVideoAttachment =>
        attachment.type === "video",
    ) ?? null
  );
}

/** The list a write states for a video and images: the video, then the images. */
export function attachmentsInputOf(
  video: MomentVideoInput | null,
  images: ReadonlyArray<Pick<MomentImage, "key">>,
): Array<MomentAttachmentInput> {
  return [
    ...(video ? [video] : []),
    ...images.map((image) => ({
      type: "image" as const,
      url: `/images/${image.key}`,
    })),
  ];
}
