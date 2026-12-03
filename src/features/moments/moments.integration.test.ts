import { eq } from "drizzle-orm";
import { createAdminTestContext, createTestContext } from "tests/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { purgeWorkersCache } from "@/features/cache/workers-cache";
import * as MediaRepo from "@/features/media/data/media.data";
import * as MediaService from "@/features/media/service/media.service";
import * as MomentRepo from "@/features/moments/data/moments.data";
import type {
  MomentAttachment,
  MomentAttachmentInput,
} from "@/features/moments/schema/moments.schema";
import * as MomentService from "@/features/moments/services/moments.service";
import * as PostMediaRepo from "@/features/posts/data/post-media.data";
import { fetchVideoMeta } from "@/features/posts/services/video-meta.service";
import {
  MomentImagesTable,
  MomentsTable,
  MomentVideosTable,
} from "@/lib/db/schema";
import { unwrap } from "@/lib/errors";

vi.mock("@/features/posts/services/video-meta.service", () => ({
  fetchVideoMeta: vi.fn(),
}));

const lookUpVideo = vi.mocked(fetchVideoMeta);

const BILIBILI_META = {
  title: "A Bilibili video",
  cover: "https://i0.hdslb.com/bfs/archive/cover.jpg",
  duration: 321,
};

async function seedMedia(
  key: string,
  size?: { width: number; height: number },
) {
  const { db } = createAdminTestContext();
  return await MediaRepo.insertMedia(db, {
    key,
    url: `/images/${key}`,
    fileName: key,
    mimeType: "image/png",
    sizeInBytes: 10,
    width: size?.width,
    height: size?.height,
  });
}

function post(input: Parameters<typeof MomentService.createMoment>[1]) {
  return MomentService.createMoment(createAdminTestContext(), input);
}

function edit(input: Parameters<typeof MomentService.updateMoment>[1]) {
  return MomentService.updateMoment(createAdminTestContext(), input);
}

function reader() {
  return createTestContext();
}

const img = (key: string): MomentAttachmentInput => ({
  type: "image",
  url: `/images/${key}`,
});
const directVideo = (name: string): MomentAttachmentInput => ({
  type: "video",
  src: `https://video.example/${name}.mp4`,
});
const YOUTUBE: MomentAttachmentInput = {
  type: "video",
  url: "https://youtu.be/dQw4w9WgXcQ",
};

/** Each attachment as a short label: the image's key or the video's file or id. */
function labels(attachments: Array<MomentAttachment>) {
  return attachments.map((attachment) =>
    attachment.type === "image"
      ? attachment.key
      : (attachment.src ?? attachment.videoId),
  );
}

async function storedRows(momentId: number) {
  const { db } = createAdminTestContext();
  const [images, videos, [moment]] = await Promise.all([
    db
      .select()
      .from(MomentImagesTable)
      .where(eq(MomentImagesTable.momentId, momentId)),
    db
      .select()
      .from(MomentVideosTable)
      .where(eq(MomentVideosTable.momentId, momentId)),
    db.select().from(MomentsTable).where(eq(MomentsTable.id, momentId)),
  ]);
  return { images, videos, legacyVideo: moment?.video ?? null };
}

beforeEach(() => {
  lookUpVideo.mockReset();
  lookUpVideo.mockResolvedValue(BILIBILI_META);
  vi.mocked(purgeWorkersCache).mockClear();
});

describe("what a Moment may hold", () => {
  it("is never empty", async () => {
    expect((await post({})).error?.reason).toBe("MOMENT_EMPTY");
    expect((await post({ text: "  \n " })).error?.reason).toBe("MOMENT_EMPTY");
    expect((await post({ text: "", attachments: [] })).error?.reason).toBe(
      "MOMENT_EMPTY",
    );
  });

  it("holds at most 1000 characters, counted in code points, trimmed", async () => {
    const emoji = unwrap(await post({ text: "😀".repeat(1000) }));
    expect(emoji.text).toBe("😀".repeat(1000));

    const trimmed = unwrap(await post({ text: `  ${"a".repeat(1000)}\n` }));
    expect(trimmed.text).toBe("a".repeat(1000));

    const long = await post({ text: "字".repeat(1001) });
    expect(long.error).toEqual({
      reason: "MOMENT_TEXT_TOO_LONG",
      limit: 1000,
      length: 1001,
    });
  });

  it("keeps line breaks and tabs but refuses other control and format characters", async () => {
    const lines = unwrap(await post({ text: "one\ntwo\tthree" }));
    expect(lines.text).toBe("one\ntwo\tthree");
    for (const text of ["a\u0000b", "a​b", "a‮b"]) {
      expect((await post({ text })).error?.reason, text).toBe(
        "MOMENT_TEXT_INVALID",
      );
    }
  });

  it("holds up to 50 attachments, of them up to 9 videos, in order, and writes nothing past either", async () => {
    const keys = await Promise.all(
      Array.from({ length: 51 }, (_, i) =>
        seedMedia(`many-${i}.png`).then((media) => media.key),
      ),
    );
    const images = keys.map(img);
    const videos = Array.from({ length: 10 }, (_, i) => directVideo(`v${i}`));
    const before = await MomentRepo.countMoments(createAdminTestContext().db);

    expect((await post({ attachments: images })).error).toEqual({
      reason: "MOMENT_TOO_MANY_ATTACHMENTS",
      limit: 50,
      count: 51,
    });
    expect((await post({ attachments: videos })).error).toEqual({
      reason: "MOMENT_TOO_MANY_VIDEOS",
      limit: 9,
      count: 10,
    });
    expect(
      (await post({ attachments: [...videos, ...images.slice(0, 41)] })).error
        ?.reason,
    ).toBe("MOMENT_TOO_MANY_ATTACHMENTS");
    expect(await MomentRepo.countMoments(createAdminTestContext().db)).toBe(
      before,
    );

    const fifty = unwrap(
      await post({ attachments: images.slice(0, 50).reverse() }),
    );
    expect(labels(fifty.attachments)).toEqual(keys.slice(0, 50).reverse());

    // Nine videos among fifty, interleaved with the images.
    const mixed = images.slice(0, 41);
    videos.slice(0, 9).forEach((video, i) => mixed.splice(i * 5, 0, video));
    const nine = unwrap(await post({ attachments: mixed }));
    expect(nine.attachments).toHaveLength(50);
    expect(
      nine.attachments.filter((item) => item.type === "video"),
    ).toHaveLength(9);
    expect(labels(nine.attachments)).toEqual(
      mixed.map((item) =>
        "url" in item ? item.url.slice("/images/".length) : item.src,
      ),
    );

    // An edit past a limit is refused and keeps the list as it was.
    expect(
      (await edit({ id: nine.id, data: { attachments: videos } })).error
        ?.reason,
    ).toBe("MOMENT_TOO_MANY_VIDEOS");
    const kept = await MomentService.findMomentById(
      createAdminTestContext(),
      nine.id,
    );
    expect(labels(kept!.attachments)).toEqual(labels(nine.attachments));
  });

  it("names images by Media path, alone or on the blog's own address", async () => {
    await seedMedia("path.png", { width: 640, height: 480 });
    const moment = unwrap(
      await post({
        attachments: [
          img("path.png"),
          { type: "image", url: "https://example.com/images/path.png?v=2" },
        ],
      }),
    );
    const shown = {
      type: "image",
      key: "path.png",
      url: "/images/path.png",
      width: 640,
      height: 480,
    };
    expect(moment.attachments).toEqual([shown, shown]);

    const external = await post({
      attachments: [
        { type: "image", url: "https://elsewhere.example/images/path.png" },
        { type: "image", url: "path.png" },
      ],
    });
    expect(external.error).toEqual({
      reason: "MOMENT_IMAGE_INVALID",
      images: ["https://elsewhere.example/images/path.png", "path.png"],
    });

    const missing = await post({ attachments: [img("nowhere.png")] });
    expect(missing.error).toEqual({
      reason: "MOMENT_IMAGE_NOT_FOUND",
      images: ["/images/nowhere.png"],
    });
  });

  it("keeps images and videos in the order given, through every read", async () => {
    await seedMedia("one.png");
    await seedMedia("two.png");
    const moment = unwrap(
      await post({
        text: "mixed",
        attachments: [
          img("one.png"),
          YOUTUBE,
          img("two.png"),
          directVideo("b"),
        ],
      }),
    );
    const order = [
      "one.png",
      "dQw4w9WgXcQ",
      "two.png",
      "https://video.example/b.mp4",
    ];
    expect(labels(moment.attachments)).toEqual(order);
    expect(moment.attachments[1]).toMatchObject({
      type: "video",
      provider: "youtube",
      ...BILIBILI_META,
    });
    expect(
      labels(
        (await MomentService.findMomentById(
          createAdminTestContext(),
          moment.id,
        ))!.attachments,
      ),
    ).toEqual(order);
    expect(
      labels(
        (await MomentService.getMomentById(reader(), moment.id))!.attachments,
      ),
    ).toEqual(order);
    expect(
      labels(
        (await MomentService.getMomentsPage(reader(), 1)).items[0].attachments,
      ),
    ).toEqual(order);
    expect(
      labels((await MomentService.getLatestMoments(reader()))[0].attachments),
    ).toEqual(order);

    // The two tables share one sequence of positions.
    const rows = await storedRows(moment.id);
    expect(
      rows.images.map((row) => row.position).sort((a, b) => a - b),
    ).toEqual([0, 2]);
    expect(
      rows.videos.map((row) => row.position).sort((a, b) => a - b),
    ).toEqual([1, 3]);
  });

  it("looks up a Bilibili or YouTube video's title, cover and length once", async () => {
    const moment = unwrap(
      await post({
        text: "看这个",
        attachments: [
          {
            type: "video",
            url: "https://www.bilibili.com/video/BV1fK4y1s7Qf/?p=2&t=90",
          },
        ],
      }),
    );
    expect(moment.attachments).toEqual([
      {
        type: "video",
        provider: "bilibili",
        videoId: "BV1fK4y1s7Qf",
        page: 2,
        start: 90,
        ...BILIBILI_META,
        src: null,
        pageUrl: null,
      },
    ]);
    expect(lookUpVideo).toHaveBeenCalledTimes(1);

    // The same video stated again keeps what was found, without asking.
    const again = unwrap(
      await edit({
        id: moment.id,
        data: {
          attachments: [
            {
              type: "video",
              url: "https://www.bilibili.com/video/BV1fK4y1s7Qf?p=2",
            },
          ],
        },
      }),
    );
    expect(again.attachments[0]).toMatchObject({
      ...BILIBILI_META,
      start: null,
    });
    expect(lookUpVideo).toHaveBeenCalledTimes(1);
  });

  it("keeps the videos already on a Moment without a second lookup, and looks up a new one once however often it is listed", async () => {
    await seedMedia("kept.png");
    const moment = unwrap(
      await post({ attachments: [YOUTUBE, img("kept.png")] }),
    );
    expect(lookUpVideo).toHaveBeenCalledTimes(1);

    const bilibili: MomentAttachmentInput = {
      type: "video",
      url: "https://www.bilibili.com/video/BV1fK4y1s7Qf/",
    };
    const moved = unwrap(
      await edit({
        id: moment.id,
        data: {
          attachments: [img("kept.png"), bilibili, YOUTUBE, bilibili],
        },
      }),
    );
    expect(lookUpVideo).toHaveBeenCalledTimes(2);
    expect(lookUpVideo).toHaveBeenLastCalledWith(
      expect.objectContaining({ provider: "bilibili" }),
    );
    expect(labels(moved.attachments)).toEqual([
      "kept.png",
      "BV1fK4y1s7Qf",
      "dQw4w9WgXcQ",
      "BV1fK4y1s7Qf",
    ]);
  });

  it("leaves a video's details empty when the lookup fails", async () => {
    lookUpVideo.mockRejectedValue(new Error("refused"));
    const moment = unwrap(
      await post({
        attachments: [
          { type: "video", url: "https://youtu.be/dQw4w9WgXcQ?t=5" },
        ],
      }),
    );
    expect(moment.attachments).toEqual([
      {
        type: "video",
        provider: "youtube",
        videoId: "dQw4w9WgXcQ",
        page: null,
        start: 5,
        title: null,
        cover: null,
        duration: null,
        src: null,
        pageUrl: null,
      },
    ]);
  });

  it("keeps a Direct Video as given, requesting nothing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const moment = unwrap(
      await post({
        attachments: [
          {
            type: "video",
            src: "https://video.example/clip.mp4",
            poster: "https://video.example/poster.jpg",
            title: "  A clip  ",
            page: "https://video.example/watch/1",
          },
        ],
      }),
    );
    expect(moment.attachments).toEqual([
      {
        type: "video",
        provider: "direct",
        videoId: null,
        page: null,
        start: null,
        title: "A clip",
        cover: "https://video.example/poster.jpg",
        duration: null,
        src: "https://video.example/clip.mp4",
        pageUrl: "https://video.example/watch/1",
      },
    ]);
    const asked = fetchSpy.mock.calls.map(([target]) =>
      String(target instanceof Request ? target.url : target),
    );
    expect(asked.filter((url) => url.includes("video.example"))).toEqual([]);
    expect(lookUpVideo).not.toHaveBeenCalled();
  });

  it("stores the length of a Direct Video as given and keeps it while the file stays", async () => {
    const src = "https://video.example/clip.mp4";
    const video = (fields: object = {}): Array<MomentAttachmentInput> => [
      { type: "video", src, ...fields },
    ];
    const moment = unwrap(await post({ attachments: video({ duration: 95 }) }));
    expect(moment.attachments[0]).toMatchObject({ duration: 95 });

    const retitled = unwrap(
      await edit({
        id: moment.id,
        data: { attachments: video({ title: "A clip" }) },
      }),
    );
    expect(retitled.attachments[0]).toMatchObject({
      title: "A clip",
      duration: 95,
    });

    const remeasured = unwrap(
      await edit({
        id: moment.id,
        data: { attachments: video({ duration: 96 }) },
      }),
    );
    expect(remeasured.attachments[0]).toMatchObject({ duration: 96 });

    const another = unwrap(
      await edit({
        id: moment.id,
        data: { attachments: [directVideo("other")] },
      }),
    );
    expect(another.attachments[0]).toMatchObject({ duration: null });
  });

  it("refuses a video that is no Bilibili or YouTube video, or not at https addresses", async () => {
    expect(
      (
        await post({
          attachments: [{ type: "video", url: "https://vimeo.com/1" }],
        })
      ).error,
    ).toEqual({
      reason: "MOMENT_VIDEO_INVALID",
      detail: "UNSUPPORTED_LINK",
      addresses: ["https://vimeo.com/1"],
    });
    expect(
      (
        await post({
          attachments: [{ type: "video", url: "https://b23.tv/abc" }],
        })
      ).error,
    ).toMatchObject({ detail: "SHORT_LINK" });
    expect(
      (
        await post({
          attachments: [
            directVideo("fine"),
            {
              type: "video",
              src: "http://video.example/clip.mp4",
              poster: "javascript:alert(1)",
            },
          ],
        })
      ).error,
    ).toEqual({
      reason: "MOMENT_VIDEO_INVALID",
      detail: "NOT_HTTPS",
      addresses: ["http://video.example/clip.mp4", "javascript:alert(1)"],
    });
    // A refused video looks nothing up for the valid ones beside it.
    expect(
      (
        await post({
          attachments: [YOUTUBE, { type: "video", url: "https://vimeo.com/1" }],
        })
      ).error?.reason,
    ).toBe("MOMENT_VIDEO_INVALID");
    expect(lookUpVideo).not.toHaveBeenCalled();
  });
});

describe("editing a Moment", () => {
  it("keeps the time it was posted and the attachments when only the text is stated", async () => {
    await seedMedia("kept.png");
    const moment = unwrap(
      await post({
        text: "before",
        attachments: [YOUTUBE, img("kept.png"), directVideo("c")],
      }),
    );
    lookUpVideo.mockClear();
    const edited = unwrap(
      await edit({ id: moment.id, data: { text: "after" } }),
    );
    expect(edited.text).toBe("after");
    expect(edited.attachments).toEqual(moment.attachments);
    expect(edited.postedAt).toEqual(moment.postedAt);
    expect(edited.saveToken).not.toBe(moment.saveToken);
    expect(lookUpVideo).not.toHaveBeenCalled();
  });

  it("replaces the whole list when attachments are stated", async () => {
    await seedMedia("a.png");
    await seedMedia("b.png");
    const moment = unwrap(
      await post({
        attachments: [img("a.png"), directVideo("v"), img("b.png")],
      }),
    );

    const reordered = unwrap(
      await edit({
        id: moment.id,
        data: { attachments: [directVideo("v"), img("b.png"), img("a.png")] },
      }),
    );
    expect(labels(reordered.attachments)).toEqual([
      "https://video.example/v.mp4",
      "b.png",
      "a.png",
    ]);

    const fewer = unwrap(
      await edit({ id: moment.id, data: { attachments: [img("b.png")] } }),
    );
    expect(labels(fewer.attachments)).toEqual(["b.png"]);
    const rows = await storedRows(moment.id);
    expect(rows.videos).toEqual([]);
    expect(rows.images.map((row) => row.position)).toEqual([0]);

    // A list emptied with text left is allowed; with nothing left, it is not.
    const words = unwrap(
      await edit({ id: moment.id, data: { text: "words", attachments: [] } }),
    );
    expect(words.attachments).toEqual([]);
    expect(
      (await edit({ id: moment.id, data: { text: "" } })).error?.reason,
    ).toBe("MOMENT_EMPTY");
    expect(
      (await edit({ id: moment.id, data: { text: "", attachments: [] } })).error
        ?.reason,
    ).toBe("MOMENT_EMPTY");
    expect(
      (await MomentService.findMomentById(createAdminTestContext(), moment.id))
        ?.text,
    ).toBe("words");
  });

  it("refuses a save after someone else's and writes neither table", async () => {
    await seedMedia("first.png");
    await seedMedia("mine.png");
    const moment = unwrap(
      await post({ text: "first", attachments: [img("first.png")] }),
    );
    const other = unwrap(
      await edit({ id: moment.id, data: { text: "other" } }),
    );
    const before = await storedRows(moment.id);

    const stale = await edit({
      id: moment.id,
      data: {
        text: "mine",
        attachments: [directVideo("mine"), img("mine.png")],
      },
      saveToken: moment.saveToken,
    });
    expect(stale.error).toEqual({
      reason: "EDIT_CONFLICT",
      saveToken: other.saveToken,
    });
    const after = await MomentService.findMomentById(
      createAdminTestContext(),
      moment.id,
    );
    expect(after?.text).toBe("other");
    expect(labels(after!.attachments)).toEqual(["first.png"]);
    expect(await storedRows(moment.id)).toEqual(before);

    // A save without a token overwrites.
    expect(
      unwrap(await edit({ id: moment.id, data: { text: "mine" } })).text,
    ).toBe("mine");
  });

  it("writes nothing for a save that changes nothing, but a stale token still conflicts", async () => {
    await seedMedia("same.png");
    const moment = unwrap(
      await post({ text: "same", attachments: [YOUTUBE, img("same.png")] }),
    );
    const unchanged = unwrap(
      await edit({
        id: moment.id,
        data: { text: "same", attachments: [YOUTUBE, img("same.png")] },
        saveToken: moment.saveToken,
      }),
    );
    expect(unchanged.saveToken).toBe(moment.saveToken);

    unwrap(await edit({ id: moment.id, data: { text: "moved on" } }));
    unwrap(await edit({ id: moment.id, data: { text: "same" } }));
    const stale = await edit({
      id: moment.id,
      data: { text: "same" },
      saveToken: moment.saveToken,
    });
    expect(stale.error?.reason).toBe("EDIT_CONFLICT");
  });

  it("answers MOMENT_NOT_FOUND for a Moment that is gone", async () => {
    const moment = unwrap(await post({ text: "gone" }));
    unwrap(await MomentService.deleteMoment(createAdminTestContext(), moment));
    expect((await edit({ id: moment.id, data: { text: "x" } })).error).toEqual({
      reason: "MOMENT_NOT_FOUND",
    });
    expect(
      (await MomentService.deleteMoment(createAdminTestContext(), moment))
        .error,
    ).toEqual({ reason: "MOMENT_NOT_FOUND" });
  });
});

describe("the video column of moments (ADR 0040)", () => {
  it("holds the list's first video, or null, after every write to the list", async () => {
    await seedMedia("a.png");
    const moment = unwrap(
      await post({
        attachments: [img("a.png"), directVideo("first"), YOUTUBE],
      }),
    );
    expect((await storedRows(moment.id)).legacyVideo).toMatchObject({
      provider: "direct",
      src: "https://video.example/first.mp4",
    });

    unwrap(
      await edit({
        id: moment.id,
        data: { attachments: [YOUTUBE, directVideo("first")] },
      }),
    );
    expect((await storedRows(moment.id)).legacyVideo).toMatchObject({
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
    });

    // Text alone leaves it as it is.
    unwrap(await edit({ id: moment.id, data: { text: "words" } }));
    expect((await storedRows(moment.id)).legacyVideo).toMatchObject({
      provider: "youtube",
    });

    unwrap(
      await edit({ id: moment.id, data: { attachments: [img("a.png")] } }),
    );
    expect((await storedRows(moment.id)).legacyVideo).toBeNull();

    const imagesOnly = unwrap(await post({ attachments: [img("a.png")] }));
    expect((await storedRows(imagesOnly.id)).legacyVideo).toBeNull();
  });

  it("is read by nothing", async () => {
    const moment = unwrap(await post({ text: "no video" }));
    const { db } = createAdminTestContext();
    await db
      .update(MomentsTable)
      .set({
        video: {
          provider: "direct",
          videoId: null,
          page: null,
          start: null,
          title: "stale",
          cover: null,
          duration: null,
          src: "https://video.example/stale.mp4",
          pageUrl: null,
        },
      })
      .where(eq(MomentsTable.id, moment.id));
    expect(
      (await MomentService.findMomentById(createAdminTestContext(), moment.id))
        ?.attachments,
    ).toEqual([]);
    expect(
      (await MomentRepo.findMomentHeadingById(db, moment.id))?.startsWithVideo,
    ).toBe(false);
  });
});

describe("Media a Moment shows", () => {
  it("cannot be deleted while the Moment shows it, and is free once removed", async () => {
    await seedMedia("shown.png");
    await seedMedia("other.png");
    const moment = unwrap(
      await post({
        attachments: [
          directVideo("a"),
          img("shown.png"),
          YOUTUBE,
          img("other.png"),
        ],
      }),
    );
    const admin = createAdminTestContext();

    expect((await MediaService.deleteImage(admin, "shown.png")).error).toEqual({
      reason: "MEDIA_IN_USE",
    });
    expect(await MediaRepo.getUnusedMediaKeys(admin.db)).not.toContain(
      "shown.png",
    );
    expect(await MediaRepo.deleteUnusedMedia(admin.db)).not.toContain(
      "shown.png",
    );
    expect(await PostMediaRepo.isMediaInUse(admin.db, "shown.png")).toBe(true);
    expect(
      await PostMediaRepo.getLinkedMediaKeys(admin.db, ["shown.png"]),
    ).toEqual(["shown.png"]);

    unwrap(
      await edit({
        id: moment.id,
        data: { attachments: [directVideo("a"), img("other.png")] },
      }),
    );
    expect(await PostMediaRepo.isMediaInUse(admin.db, "shown.png")).toBe(false);
    unwrap(await MediaService.deleteImage(admin, "shown.png"));
    expect((await MediaService.deleteImage(admin, "other.png")).error).toEqual({
      reason: "MEDIA_IN_USE",
    });
  });

  it("is counted in the media library, and lists its Moments named after their first attachment", async () => {
    await seedMedia("counted.png");
    await seedMedia("idle.png");
    const twice = unwrap(
      await post({
        attachments: [
          directVideo("first"),
          img("counted.png"),
          directVideo("second"),
          img("counted.png"),
        ],
      }),
    );
    const once = unwrap(
      await post({ attachments: [img("counted.png"), directVideo("after")] }),
    );
    const { db } = createAdminTestContext();

    const { items } = await MediaRepo.getMediaList(db);
    const byKey = new Map(items.map((item) => [item.key, item]));
    expect(byKey.get("counted.png")).toMatchObject({
      postCount: 0,
      revisionOnlyPostCount: 0,
      momentCount: 2,
    });
    expect(byKey.get("idle.png")?.momentCount).toBe(0);

    const unused = await MediaRepo.getMediaList(db, { unusedOnly: true });
    expect(unused.items.map((item) => item.key)).toEqual(["idle.png"]);
    expect((await MediaRepo.getMediaStats(db)).unusedCount).toBe(1);

    const linked = await MediaService.getLinkedMoments(
      createAdminTestContext(),
      "counted.png",
    );
    expect(linked.map(({ id, title }) => ({ id, title }))).toEqual([
      { id: once.id, title: "图片动态" },
      { id: twice.id, title: "视频动态" },
    ]);
  });

  it("deleted before the Moment is written makes the write fail, writing nothing", async () => {
    const media = await seedMedia("raced.png");
    const { db } = createAdminTestContext();
    await MediaRepo.deleteMediaIfUnused(db, media.key);

    const write = MomentRepo.insertMoment(db, {
      text: "",
      attachments: [
        {
          type: "video",
          video: {
            provider: "direct",
            videoId: null,
            page: null,
            start: null,
            title: null,
            cover: null,
            duration: null,
            src: "https://video.example/raced.mp4",
            pageUrl: null,
          },
        },
        { type: "image", mediaId: media.id },
      ],
    });
    await expect(write).rejects.toSatisfy(MomentRepo.isMomentImageGone);
    expect(await MomentRepo.countMoments(db)).toBe(0);
    expect(await db.select().from(MomentVideosTable)).toEqual([]);
  });
});

describe("public reads", () => {
  it("lists Moments newest first, 20 a page, and answers the last page past it", async () => {
    for (let i = 1; i <= 21; i += 1)
      unwrap(await post({ text: `moment ${i}` }));

    const first = await MomentService.getMomentsPage(reader(), 1);
    expect(first.totalPages).toBe(2);
    expect(first.items).toHaveLength(20);
    expect(first.items[0].text).toBe("moment 21");

    const past = await MomentService.getMomentsPage(reader(), 9);
    expect(past.page).toBe(2);
    expect(past.items.map((item) => item.text)).toEqual(["moment 1"]);
  });

  it("answers one page and nothing else when there are no Moments", async () => {
    expect(await MomentService.getMomentsPage(reader(), 1)).toEqual({
      items: [],
      page: 1,
      totalPages: 1,
    });
    expect(await MomentService.getLatestMoments(reader())).toEqual([]);
    expect(await MomentService.momentsExist(reader())).toBe(false);
  });

  it("gets a Moment by id until it is deleted, without its saveToken", async () => {
    const moment = unwrap(await post({ text: "read me" }));
    const read = await MomentService.getMomentById(reader(), moment.id);
    expect(read).toEqual({
      id: moment.id,
      text: "read me",
      attachments: [],
      postedAt: moment.postedAt,
      updatedAt: moment.updatedAt,
      commentCount: 0,
    });

    unwrap(await MomentService.deleteMoment(createAdminTestContext(), moment));
    expect(await MomentService.getMomentById(reader(), moment.id)).toBeNull();
  });

  it("shows the latest three, and that Moments exist", async () => {
    for (let i = 1; i <= 4; i += 1) unwrap(await post({ text: `latest ${i}` }));
    const latest = await MomentService.getLatestMoments(reader());
    expect(latest.map((moment) => moment.text)).toEqual([
      "latest 4",
      "latest 3",
      "latest 2",
    ]);
    expect(await MomentService.momentsExist(reader())).toBe(true);
  });

  it("sees every write at once, through the Public Cache", async () => {
    const moment = unwrap(await post({ text: "cached" }));
    // Fill the cached entries.
    await MomentService.getMomentsPage(reader(), 1);
    await MomentService.getMomentById(reader(), moment.id);
    await MomentService.getLatestMoments(reader());

    unwrap(await edit({ id: moment.id, data: { text: "edited" } }));
    expect(
      (await MomentService.getMomentsPage(reader(), 1)).items[0].text,
    ).toBe("edited");
    expect((await MomentService.getMomentById(reader(), moment.id))?.text).toBe(
      "edited",
    );
    expect((await MomentService.getLatestMoments(reader()))[0].text).toBe(
      "edited",
    );

    unwrap(await MomentService.deleteMoment(createAdminTestContext(), moment));
    expect((await MomentService.getMomentsPage(reader(), 1)).items).toEqual([]);
    expect(await MomentService.getMomentById(reader(), moment.id)).toBeNull();
    expect(await MomentService.momentsExist(reader())).toBe(false);
  });
});

describe("Workers Caching purges", () => {
  const purged = () =>
    vi.mocked(purgeWorkersCache).mock.calls.map(([, target]) => target);

  it("purges every page with the navigation when the first Moment is posted and the last deleted", async () => {
    const first = unwrap(await post({ text: "first" }));
    expect(purged()).toEqual([{ tags: ["html"] }]);

    vi.mocked(purgeWorkersCache).mockClear();
    const second = unwrap(await post({ text: "second" }));
    unwrap(await edit({ id: first.id, data: { text: "first, edited" } }));
    unwrap(await MomentService.deleteMoment(createAdminTestContext(), second));
    expect(purged()).toEqual([
      { tags: ["moments", `moment:${second.id}`] },
      { tags: ["moments", `moment:${first.id}`] },
      { tags: ["moments", `moment:${second.id}`] },
    ]);

    vi.mocked(purgeWorkersCache).mockClear();
    unwrap(await MomentService.deleteMoment(createAdminTestContext(), first));
    expect(purged()).toEqual([{ tags: ["html"] }]);
  });

  it("purges nothing for a refused or empty-handed save", async () => {
    const moment = unwrap(await post({ text: "steady" }));
    vi.mocked(purgeWorkersCache).mockClear();

    await post({});
    await edit({ id: moment.id, data: { text: "steady" } });
    await edit({
      id: moment.id,
      data: { text: "lost" },
      saveToken: "stale-token",
    });
    expect(purgeWorkersCache).not.toHaveBeenCalled();
  });
});
