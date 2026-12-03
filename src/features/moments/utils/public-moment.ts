import type {
  MomentAttachmentRow,
  MomentRow,
} from "@/features/moments/data/moments.data";
import type {
  AdminMoment,
  MomentAttachment,
  PublicMoment,
} from "@/features/moments/schema/moments.schema";

function toAttachment(row: MomentAttachmentRow): MomentAttachment {
  if (row.type === "video") return { ...row.video, type: "video" };
  const { key, url, width, height } = row;
  return { type: "image", key, url, width, height };
}

/** A stored Moment as readers see it. */
export function toPublicMoment(row: MomentRow): PublicMoment {
  return {
    id: row.id,
    text: row.text,
    attachments: row.attachments.map(toAttachment),
    postedAt: row.postedAt,
    updatedAt: row.updatedAt,
    commentCount: row.commentCount,
  };
}

/** A stored Moment as the Admin reads it: as readers see it, with its token. */
export function toAdminMoment(row: MomentRow): AdminMoment {
  return { ...toPublicMoment(row), saveToken: row.saveToken };
}
