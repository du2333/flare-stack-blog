import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  sql,
  type SQL,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  CommentsTable,
  MediaTable,
  MomentImagesTable,
  MomentsTable,
  MomentVideosTable,
  newSaveToken,
  type Moment,
  type MomentVideo,
} from "@/lib/db/schema";

export type MomentImageRow = {
  type: "image";
  mediaId: number;
  key: string;
  url: string;
  width: number | null;
  height: number | null;
};

export type MomentVideoRow = { type: "video"; video: MomentVideo };

/** One of a Moment's attachments as stored. */
export type MomentAttachmentRow = MomentImageRow | MomentVideoRow;

export type MomentRow = Moment & {
  attachments: Array<MomentAttachmentRow>;
  commentCount: number;
};

/** An attachment as a write names it: an image by its Media id, or a video. */
export type MomentAttachmentWrite =
  | { type: "image"; mediaId: number }
  | { type: "video"; video: MomentVideo };

/**
 * A Moment's published Comments, roots and replies, as a Post's public count
 * is made (ADR 0014): deleted placeholders are not counted. The Moment's id
 * is written out with its table: a query on one table leaves its columns
 * unqualified, and a bare `id` here would be the Comment's.
 */
const publishedCommentCount =
  sql<number>`(SELECT count(*) FROM ${CommentsTable} WHERE ${CommentsTable.momentId} = ${sql.identifier("moments")}.${sql.identifier("id")} AND ${CommentsTable.status} = 'published')`.mapWith(
    Number,
  );

const momentColumns = {
  ...getTableColumns(MomentsTable),
  commentCount: publishedCommentCount,
};

/** What a write sets: the fields it states, the attachments in order. */
export type MomentWrite = {
  text?: string;
  attachments?: Array<MomentAttachmentWrite>;
};

const imageColumns = {
  momentId: MomentImagesTable.momentId,
  position: MomentImagesTable.position,
  mediaId: MediaTable.id,
  key: MediaTable.key,
  url: MediaTable.url,
  width: MediaTable.width,
  height: MediaTable.height,
};

/**
 * `moments` with their attachments: the rows of both tables merged by
 * position, the one sequence they share (ADR 0040).
 */
async function withAttachments<TMoment extends Moment>(
  db: DB,
  moments: Array<TMoment>,
): Promise<Array<TMoment & { attachments: Array<MomentAttachmentRow> }>> {
  if (moments.length === 0) return [];
  const ids = moments.map((moment) => moment.id);
  const [images, videos] = await Promise.all([
    db
      .select(imageColumns)
      .from(MomentImagesTable)
      .innerJoin(MediaTable, eq(MediaTable.id, MomentImagesTable.mediaId))
      .where(inArray(MomentImagesTable.momentId, ids)),
    db
      .select()
      .from(MomentVideosTable)
      .where(inArray(MomentVideosTable.momentId, ids)),
  ]);
  const placed: Array<{
    momentId: number;
    position: number;
    attachment: MomentAttachmentRow;
  }> = [
    ...images.map(({ momentId, position, ...image }) => ({
      momentId,
      position,
      attachment: { type: "image" as const, ...image },
    })),
    ...videos.map(({ momentId, position, video }) => ({
      momentId,
      position,
      attachment: { type: "video" as const, video },
    })),
  ];
  placed.sort((a, b) => a.position - b.position);
  const byMoment = new Map<number, Array<MomentAttachmentRow>>();
  for (const { momentId, attachment } of placed) {
    const attachments = byMoment.get(momentId) ?? [];
    attachments.push(attachment);
    byMoment.set(momentId, attachments);
  }
  return moments.map((moment) => ({
    ...moment,
    attachments: byMoment.get(moment.id) ?? [],
  }));
}

/**
 * Whether the first attachment of the Moment in the query's `moments` row is
 * a video, for a query that names a Moment without text after it: some video
 * comes before every image. Written with aliases of its own, as a query on
 * one table leaves its columns unqualified (`publishedCommentCount`).
 */
export const momentStartsWithVideo =
  sql<number>`exists (select 1 from ${MomentVideosTable} as ${sql.identifier("first_video")} where ${sql.identifier("first_video")}.${sql.identifier("moment_id")} = ${sql.identifier("moments")}.${sql.identifier("id")} and ${sql.identifier("first_video")}.${sql.identifier("position")} < coalesce((select min(${sql.identifier("image")}.${sql.identifier("position")}) from ${MomentImagesTable} as ${sql.identifier("image")} where ${sql.identifier("image")}.${sql.identifier("moment_id")} = ${sql.identifier("moments")}.${sql.identifier("id")}), ${sql.identifier("first_video")}.${sql.identifier("position")} + 1))`.mapWith(
    Boolean,
  );

export async function countMoments(db: DB) {
  const [row] = await db.select({ total: count() }).from(MomentsTable);
  return Number(row?.total ?? 0);
}

export async function hasMoments(db: DB) {
  const [row] = await db
    .select({ id: MomentsTable.id })
    .from(MomentsTable)
    .limit(1);
  return row !== undefined;
}

/** Moments newest first, as the public list and the home sidebar show them. */
export async function findMoments(
  db: DB,
  options: { limit: number; offset?: number },
) {
  const moments = await db
    .select(momentColumns)
    .from(MomentsTable)
    .orderBy(desc(MomentsTable.postedAt), desc(MomentsTable.id))
    .limit(options.limit)
    .offset(options.offset ?? 0);
  return withAttachments(db, moments);
}

export async function findMomentById(
  db: DB,
  id: number,
): Promise<MomentRow | null> {
  const [moment] = await db
    .select(momentColumns)
    .from(MomentsTable)
    .where(eq(MomentsTable.id, id))
    .limit(1);
  if (!moment) return null;
  const [row] = await withAttachments(db, [moment]);
  return row;
}

/**
 * What a Moment's Comments need of it: that it exists, and what names it in
 * notifications (its text, and whether its first attachment is a video).
 */
export async function findMomentHeadingById(db: DB, id: number) {
  const [row] = await db
    .select({
      id: MomentsTable.id,
      text: MomentsTable.text,
      startsWithVideo: momentStartsWithVideo,
    })
    .from(MomentsTable)
    .where(eq(MomentsTable.id, id))
    .limit(1);
  return row ?? null;
}

/** The sitemap's rows: the ids after `cursor` in id order, with when each was last written. */
export async function findMomentsForSitemapBatch(
  db: DB,
  options: { cursor?: number; limit: number },
) {
  return db
    .select({ id: MomentsTable.id, updatedAt: MomentsTable.updatedAt })
    .from(MomentsTable)
    .where(
      options.cursor === undefined
        ? undefined
        : gt(MomentsTable.id, options.cursor),
    )
    .orderBy(asc(MomentsTable.id))
    .limit(options.limit);
}

export async function findMomentSaveToken(db: DB, id: number) {
  const [row] = await db
    .select({ saveToken: MomentsTable.saveToken })
    .from(MomentsTable)
    .where(eq(MomentsTable.id, id))
    .limit(1);
  return row?.saveToken ?? null;
}

/** The Media with `keys`, for a write to name its images by. */
export async function findMediaByKeys(db: DB, keys: Array<string>) {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return [];
  return db
    .select({
      id: MediaTable.id,
      key: MediaTable.key,
    })
    .from(MediaTable)
    .where(inArray(MediaTable.key, unique));
}

/**
 * Records `attachments` as the list of the Moment `moment` selects, once the
 * write before them in the batch has given that Moment its new token: each
 * image in `moment_images` and each video in `moment_videos`, at its place in
 * the list (ADR 0040). Each table's rows travel as one JSON array of
 * `[position, value]`, so 50 attachments are at most two statements with a
 * single bound value each. Each Media id is looked up in `media` again, and
 * one deleted since fails the whole batch on `moment_images.media_id` NOT
 * NULL (`isMomentImageGone`). Deleting Media is one statement that refuses
 * Media in `moment_images` (`media.data.ts`), so either the write commits
 * first and the delete refuses, or the delete commits first and the write
 * fails.
 */
function insertAttachments(
  db: DB,
  moment: SQL,
  attachments: Array<MomentAttachmentWrite>,
) {
  const images: Array<[number, number]> = [];
  const videos: Array<[number, MomentVideo]> = [];
  attachments.forEach((attachment, position) => {
    if (attachment.type === "image")
      images.push([position, attachment.mediaId]);
    else videos.push([position, attachment.video]);
  });
  const statements: Array<BatchItem<"sqlite">> = [];
  if (images.length > 0) {
    statements.push(
      db
        .insert(MomentImagesTable)
        .select(
          sql`SELECT ${moment}, json_extract(${sql.raw("image.value")}, '$[0]'), (SELECT ${MediaTable.id} FROM ${MediaTable} WHERE ${MediaTable.id} = json_extract(${sql.raw("image.value")}, '$[1]')) FROM json_each(${JSON.stringify(images)}) AS ${sql.raw("image")} WHERE ${moment} IS NOT NULL`,
        ),
    );
  }
  if (videos.length > 0) {
    statements.push(
      db
        .insert(MomentVideosTable)
        .select(
          sql`SELECT ${moment}, json_extract(${sql.raw("video.value")}, '$[0]'), json_extract(${sql.raw("video.value")}, '$[1]') FROM json_each(${JSON.stringify(videos)}) AS ${sql.raw("video")} WHERE ${moment} IS NOT NULL`,
        ),
    );
  }
  return statements;
}

/**
 * What `moments.video` is set to by a write of `attachments`: the list's first
 * video, or null. Nothing reads the column (ADR 0040); it is written so the
 * previous version's code shows that video after a rollback, and the next
 * major drops the column and this write.
 */
function legacyVideoColumn(attachments: Array<MomentAttachmentWrite>) {
  const first = attachments.find((attachment) => attachment.type === "video");
  return first?.type === "video" ? first.video : null;
}

/** Whether a batch failed because Media one of its images names was deleted. */
export function isMomentImageGone(error: unknown) {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (
      /NOT NULL constraint failed:\s*moment_images\.media_id/i.test(
        current.message,
      )
    ) {
      return true;
    }
  }
  return false;
}

/** Inserts a Moment with its attachments in one batch; returns its id. */
export async function insertMoment(
  db: DB,
  data: { text: string; attachments: Array<MomentAttachmentWrite> },
) {
  const saveToken = newSaveToken();
  const insert = db
    .insert(MomentsTable)
    .values({
      text: data.text,
      video: legacyVideoColumn(data.attachments),
      saveToken,
    })
    .returning({ id: MomentsTable.id });
  const moment = sql`(SELECT ${MomentsTable.id} FROM ${MomentsTable} WHERE ${MomentsTable.saveToken} = ${saveToken})`;
  const statements = insertAttachments(db, moment, data.attachments);
  const [inserted] =
    statements.length > 0
      ? (await db.batch([insert, ...statements]))[0]
      : await insert;
  return inserted.id;
}

/**
 * Writes the stated fields of the Moment `id` and gives it a new saveToken.
 * With `saveToken`, it writes only while the Moment still carries it. A field
 * left out keeps its value; stated attachments replace the whole list, in
 * both tables. Returns the new token, or null when nothing matched: no such
 * Moment, or a newer save, and then neither table is touched.
 */
export async function updateMoment(
  db: DB,
  id: number,
  data: MomentWrite,
  options: { saveToken?: string } = {},
) {
  const saveToken = newSaveToken();
  const update = db
    .update(MomentsTable)
    .set({
      ...(data.text !== undefined && { text: data.text }),
      ...(data.attachments !== undefined && {
        video: legacyVideoColumn(data.attachments),
      }),
      saveToken,
    })
    .where(
      and(
        eq(MomentsTable.id, id),
        options.saveToken === undefined
          ? undefined
          : eq(MomentsTable.saveToken, options.saveToken),
      ),
    )
    .returning({ saveToken: MomentsTable.saveToken });

  const statements: Array<BatchItem<"sqlite">> = [];
  if (data.attachments !== undefined) {
    const written = sql`(SELECT ${MomentsTable.id} FROM ${MomentsTable} WHERE ${MomentsTable.id} = ${id} AND ${MomentsTable.saveToken} = ${saveToken})`;
    statements.push(
      db
        .delete(MomentImagesTable)
        .where(
          and(eq(MomentImagesTable.momentId, id), sql`${written} IS NOT NULL`),
        ),
      db
        .delete(MomentVideosTable)
        .where(
          and(eq(MomentVideosTable.momentId, id), sql`${written} IS NOT NULL`),
        ),
      ...insertAttachments(db, written, data.attachments),
    );
  }
  const [written] =
    statements.length > 0
      ? (await db.batch([update, ...statements]))[0]
      : await update;
  return written?.saveToken ?? null;
}

/** Deletes the Moment and its attachment rows; returns whether it existed. */
export async function deleteMoment(db: DB, id: number) {
  const deleted = await db
    .delete(MomentsTable)
    .where(eq(MomentsTable.id, id))
    .returning({ id: MomentsTable.id });
  return deleted.length > 0;
}
