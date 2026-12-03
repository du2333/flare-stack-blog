import { env } from "cloudflare:workers";
import { createAdminTestContext } from "tests/test-utils";
import { describe, expect, it } from "vitest";
import * as MediaRepo from "@/features/media/data/media.data";
import * as MomentService from "@/features/moments/services/moments.service";
import type { MomentVideo } from "@/lib/db/schema";

/**
 * Migration 0034 on a database as it was before it: a Moment's images in
 * `moment_images` and its one video in `moments.video`, never both on one
 * Moment in a released database, and no `moment_videos`.
 */

async function run(query: string, ...params: Array<unknown>) {
  await env.DB.prepare(query)
    .bind(...params)
    .run();
}

function migration() {
  const found = env.TEST_MIGRATIONS.find((item) =>
    item.name.startsWith("0034_"),
  );
  expect(found).toBeDefined();
  return found!;
}

async function applyMigration() {
  for (const query of migration().queries) await env.DB.prepare(query).run();
}

const BILIBILI: MomentVideo = {
  provider: "bilibili",
  videoId: "BV1fK4y1s7Qf",
  page: 2,
  start: 90,
  title: "A Bilibili video",
  cover: "https://i0.hdslb.com/bfs/archive/cover.jpg",
  duration: 321,
  src: null,
  pageUrl: null,
};

const DIRECT: MomentVideo = {
  provider: "direct",
  videoId: null,
  page: null,
  start: null,
  title: "A clip",
  cover: null,
  duration: 95,
  src: "https://video.example/clip.mp4",
  pageUrl: null,
};

async function insertMoment(
  id: number,
  text: string,
  video: MomentVideo | null,
) {
  await run(
    "INSERT INTO moments (id, text, video, save_token) VALUES (?, ?, ?, ?)",
    id,
    text,
    video === null ? null : JSON.stringify(video),
    `token-${id}`,
  );
}

describe("Migration 0034 (a Moment's attachments as one list)", () => {
  it("only adds: no DROP, RENAME or DELETE FROM", () => {
    const sql = migration().queries.join("\n").replace(/--.*$/gm, "");
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|\bDELETE\s+FROM\b/i);
  });

  it("answers every Moment the media it had, in the same order", async () => {
    const admin = createAdminTestContext();
    const media = await Promise.all(
      ["a.png", "b.png", "c.png"].map((key) =>
        MediaRepo.insertMedia(admin.db, {
          key,
          url: `/images/${key}`,
          fileName: key,
          mimeType: "image/png",
          sizeInBytes: 10,
          width: 4,
          height: 3,
        }),
      ),
    );

    await run("DROP TABLE `moment_videos`");
    await insertMoment(1, "images", null);
    for (const [position, index] of [
      [0, 2],
      [1, 0],
      [2, 1],
    ]) {
      await run(
        "INSERT INTO moment_images (moment_id, position, media_id) VALUES (1, ?, ?)",
        position,
        media[index].id,
      );
    }
    await insertMoment(2, "", BILIBILI);
    await insertMoment(3, "a direct video", DIRECT);
    await insertMoment(4, "text only", null);

    await applyMigration();

    const read = async (id: number) =>
      (await MomentService.findMomentById(admin, id))?.attachments;
    const image = (key: string) => ({
      type: "image",
      key,
      url: `/images/${key}`,
      width: 4,
      height: 3,
    });
    expect(await read(1)).toEqual([
      image("c.png"),
      image("a.png"),
      image("b.png"),
    ]);
    expect(await read(2)).toEqual([{ type: "video", ...BILIBILI }]);
    expect(await read(3)).toEqual([{ type: "video", ...DIRECT }]);
    expect(await read(4)).toEqual([]);

    // The column stays as it was, for the previous version after a rollback.
    const { results } = await env.DB.prepare(
      "SELECT id, video FROM moments ORDER BY id",
    ).all<{ id: number; video: string | null }>();
    expect(results.map((row) => row.video && JSON.parse(row.video))).toEqual([
      null,
      BILIBILI,
      DIRECT,
      null,
    ]);

    // Deleting a Moment takes its videos with it.
    await run("DELETE FROM moments WHERE id = 2");
    const { results: left } = await env.DB.prepare(
      "SELECT moment_id FROM moment_videos ORDER BY moment_id",
    ).all<{ moment_id: number }>();
    expect(left).toEqual([{ moment_id: 3 }]);
  });
});
