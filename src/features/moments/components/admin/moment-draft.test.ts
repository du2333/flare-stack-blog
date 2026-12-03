import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import type {
  MomentVideoAttachment,
  PublicMoment,
} from "@/features/moments/schema/moments.schema";
import type {
  DraftAttachment,
  DraftVideo,
  MomentDraft,
  StripItem,
} from "./moment-draft";
import {
  addLimitOf,
  appendImages,
  appendVideo,
  attachmentsLocked,
  createInputOf,
  draftOfMoment,
  draftProblem,
  draftProblemMessage,
  draftTextLength,
  draftIsEmpty,
  EMPTY_DRAFT,
  isEditConflict,
  momentErrorMessage,
  moveAttachment,
  removeAttachment,
  replaceVideo,
  settledOf,
  settleUpload,
  tileKeys,
  updateInputOf,
  videoInputOf,
  withVideoMeta,
} from "./moment-draft";
import { m } from "@/paraglide/messages";

const image = (key: string) => ({
  key,
  url: `/images/${key}`,
  width: 10,
  height: 20,
});
const imageItem = (key: string): DraftAttachment => ({
  type: "image",
  image: image(key),
});
const imageAttachment = (key: string) => ({
  type: "image" as const,
  ...image(key),
});
const imageInput = (key: string) => ({
  type: "image" as const,
  url: `/images/${key}`,
});

const DIRECT = {
  src: "https://video.example/clip.mp4",
  pageUrl: "https://video.example/watch/1",
  title: "A clip",
  cover: "https://video.example/poster.jpg",
  duration: 95,
};
const directVideo: DraftVideo = { kind: "direct", video: DIRECT };
const directItem = (src = DIRECT.src): DraftAttachment => ({
  type: "video",
  video: { kind: "direct", video: { ...DIRECT, src } },
});

const YOUTUBE = {
  provider: "youtube",
  videoId: "dQw4w9WgXcQ",
  page: null,
  start: 5,
} as const;

/** A stored Direct Video, as a Moment read from the server holds it. */
function storedDirect(src: string): MomentVideoAttachment {
  return {
    type: "video",
    provider: "direct",
    videoId: null,
    page: null,
    start: null,
    title: DIRECT.title,
    cover: DIRECT.cover,
    duration: DIRECT.duration,
    src,
    pageUrl: DIRECT.pageUrl,
  };
}

function moment(change: Partial<PublicMoment>): PublicMoment {
  return {
    id: 1,
    text: "",
    attachments: [],
    postedAt: new Date(0),
    updatedAt: new Date(0),
    commentCount: 0,
    ...change,
  };
}

function draft(change: Partial<MomentDraft>): MomentDraft {
  return { ...EMPTY_DRAFT, ...change };
}

const pending = (id: number): StripItem => ({
  type: "pending",
  id,
  preview: null,
});

describe("what can be posted", () => {
  it("is never empty", () => {
    expect(draftProblem(EMPTY_DRAFT)).toBe("empty");
    expect(draftProblem(draft({ text: "  \n\t " }))).toBe("empty");
    expect(draftProblem(draft({ text: "hi" }))).toBeNull();
    expect(
      draftProblem(draft({ attachments: [imageItem("a.png")] })),
    ).toBeNull();
    expect(draftProblem(draft({ attachments: [directItem()] }))).toBeNull();
  });

  it("counts the trimmed text in code points against 1000", () => {
    expect(draftTextLength(draft({ text: `  ${"😀".repeat(3)} \n` }))).toBe(3);
    expect(draftProblem(draft({ text: "😀".repeat(1000) }))).toBeNull();
    expect(draftProblem(draft({ text: `${"a".repeat(1000)}  ` }))).toBeNull();
    expect(draftProblem(draft({ text: "字".repeat(1001) }))).toBe(
      "text_too_long",
    );
  });

  it("refuses control and format characters but not line breaks", () => {
    expect(draftProblem(draft({ text: "one\ntwo\tthree" }))).toBeNull();
    expect(draftProblem(draft({ text: "a\u0000b" }))).toBe("text_invalid");
    expect(draftProblem(draft({ text: "a​b" }))).toBe("text_invalid");
  });

  it("holds at most 50 attachments, images and videos together", () => {
    const fifty = Array.from({ length: 50 }, (_, i) => imageItem(`${i}.png`));
    expect(draftProblem(draft({ attachments: fifty }))).toBeNull();
    expect(
      draftProblem(draft({ attachments: [...fifty, imageItem("x.png")] })),
    ).toBe("too_many_attachments");

    // A video counts as one of the fifty, as the server counts it.
    const mixed = [...fifty.slice(0, 49), directItem()];
    expect(draftProblem(draft({ attachments: mixed }))).toBeNull();
    expect(
      draftProblem(draft({ attachments: [...mixed, directItem("x")] })),
    ).toBe("too_many_attachments");
  });

  it("holds at most 9 videos, among any number of images", () => {
    const videos = (count: number) =>
      Array.from({ length: count }, (_, i) => directItem(`https://v/${i}`));
    expect(draftProblem(draft({ attachments: videos(9) }))).toBeNull();
    expect(draftProblem(draft({ attachments: videos(10) }))).toBe(
      "too_many_videos",
    );
    expect(
      draftProblem(draft({ attachments: [...videos(9), imageItem("a.png")] })),
    ).toBeNull();
    expect(
      draftProblem(draft({ attachments: [imageItem("a.png"), ...videos(10)] })),
    ).toBe("too_many_videos");
  });

  it("states both counting problems with the messages of the server's two errors", () => {
    expect(draftProblemMessage("too_many_attachments", 0)).toBe(
      m.moment_admin_error_too_many_attachments({ limit: 50 }),
    );
    expect(draftProblemMessage("too_many_videos", 0)).toBe(
      m.moment_admin_error_too_many_videos({ limit: 9 }),
    );
    expect(draftProblemMessage("text_too_long", 3)).toBe(
      m.moment_admin_text_too_long({ over: 3 }),
    );
    expect(draftProblemMessage("empty", 0)).toBeNull();
    expect(draftProblemMessage(null, 0)).toBeNull();
  });
});

describe("the write that posts a Moment", () => {
  it("names only what the draft has", () => {
    expect(createInputOf(draft({ text: " hello \n" }))).toEqual({
      text: "hello",
    });
    expect(
      createInputOf(
        draft({ attachments: [imageItem("b.png"), imageItem("a.png")] }),
      ),
    ).toEqual({ attachments: [imageInput("b.png"), imageInput("a.png")] });
  });

  it("states the list in the draft's order, images and videos as they come", () => {
    const attachments = [
      imageItem("a.png"),
      directItem("https://v/1"),
      imageItem("b.png"),
      directItem("https://v/2"),
    ];
    const input = createInputOf(draft({ text: "all", attachments }));
    expect(input).toEqual({
      text: "all",
      attachments: [
        imageInput("a.png"),
        videoInputOf({
          kind: "direct",
          video: { ...DIRECT, src: "https://v/1" },
        }),
        imageInput("b.png"),
        videoInputOf({
          kind: "direct",
          video: { ...DIRECT, src: "https://v/2" },
        }),
      ],
    });
  });

  it("states a provider video by its link, keeping the part and start", () => {
    const input = createInputOf(
      draft({
        attachments: [
          {
            type: "video",
            video: {
              kind: "provider",
              source: YOUTUBE,
              meta: { title: null, cover: null, duration: null },
            },
          },
        ],
      }),
    );
    expect(input).toEqual({
      attachments: [
        {
          type: "video",
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s",
        },
      ],
    });
  });

  it("states a Direct Video with the length read from the file, when there is one", () => {
    expect(videoInputOf(directVideo)).toEqual({
      type: "video",
      src: DIRECT.src,
      poster: DIRECT.cover,
      title: "A clip",
      page: DIRECT.pageUrl,
      duration: 95,
    });
    expect(
      videoInputOf({ kind: "direct", video: { ...DIRECT, duration: null } }),
    ).not.toHaveProperty("duration");
  });
});

describe("the draft of a Moment being edited", () => {
  const list = moment({
    text: "kept",
    attachments: [
      imageAttachment("a.png"),
      storedDirect("https://v/a"),
      imageAttachment("b.png"),
      storedDirect("https://v/b"),
    ],
  });

  it("holds the list as it is, every video and the order", () => {
    const loaded = draftOfMoment(list);
    expect(loaded.attachments.map((item) => item.type)).toEqual([
      "image",
      "video",
      "image",
      "video",
    ]);
    expect(tileKeys(loaded.attachments)).toEqual([
      "image-a.png",
      "video-https://v/a",
      "image-b.png",
      "video-https://v/b",
    ]);
  });

  it("keeps both videos and the order when an image is removed", () => {
    // The data-loss path of the stopgap, which kept the first video only.
    const loaded = draftOfMoment(list);
    const withoutFirstImage = {
      ...loaded,
      attachments: removeAttachment(loaded.attachments, 0),
    };
    const input = updateInputOf(loaded, withoutFirstImage);
    expect(input).toEqual({
      attachments: [
        videoInputOf({
          kind: "direct",
          video: { ...DIRECT, src: "https://v/a" },
        }),
        imageInput("b.png"),
        videoInputOf({
          kind: "direct",
          video: { ...DIRECT, src: "https://v/b" },
        }),
      ],
    });

    const withoutSecondImage = {
      ...loaded,
      attachments: removeAttachment(loaded.attachments, 2),
    };
    expect(updateInputOf(loaded, withoutSecondImage)?.attachments).toEqual([
      imageInput("a.png"),
      expect.objectContaining({ src: "https://v/a" }),
      expect.objectContaining({ src: "https://v/b" }),
    ]);
  });
});

describe("the write that edits a Moment", () => {
  const initial = draftOfMoment(
    moment({
      text: "kept",
      attachments: [imageAttachment("a.png"), imageAttachment("b.png")],
    }),
  );

  it("is nothing when nothing changed", () => {
    expect(updateInputOf(initial, { ...initial })).toBeNull();
    expect(updateInputOf(initial, { ...initial, text: "kept  " })).toBeNull();
  });

  it("states only the fields that changed, the attachments as the whole list", () => {
    expect(updateInputOf(initial, { ...initial, text: "new" })).toEqual({
      text: "new",
    });
    expect(
      updateInputOf(initial, {
        ...initial,
        attachments: [initial.attachments[1]],
      }),
    ).toEqual({ attachments: [imageInput("b.png")] });
    expect(
      updateInputOf(initial, {
        ...initial,
        attachments: [initial.attachments[1], initial.attachments[0]],
      }),
    ).toEqual({ attachments: [imageInput("b.png"), imageInput("a.png")] });
  });

  it("states the list when only its order changed, and nothing for it when only the text did", () => {
    const list = draftOfMoment(
      moment({
        text: "kept",
        attachments: [
          imageAttachment("a.png"),
          storedDirect("https://v/a"),
          imageAttachment("b.png"),
        ],
      }),
    );
    expect(updateInputOf(list, { ...list, text: "new" })).toEqual({
      text: "new",
    });
    const reordered = {
      ...list,
      attachments: moveAttachment(list.attachments, 1, 0),
    };
    const input = updateInputOf(list, reordered);
    expect(input).not.toHaveProperty("text");
    expect(input?.attachments).toEqual([
      expect.objectContaining({ src: "https://v/a" }),
      imageInput("a.png"),
      imageInput("b.png"),
    ]);
    // Both at once state both.
    expect(updateInputOf(list, { ...reordered, text: "new" })).toMatchObject({
      text: "new",
      attachments: expect.any(Array),
    });
  });

  it("states a video added to the end", () => {
    const withVideo = {
      ...initial,
      attachments: [...initial.attachments, directItem()],
    };
    expect(updateInputOf(initial, withVideo)).toEqual({
      attachments: [
        imageInput("a.png"),
        imageInput("b.png"),
        videoInputOf(directVideo),
      ],
    });
  });

  it("leaves an unchanged video out, so the server keeps what it looked up", () => {
    const withProvider = draftOfMoment(
      moment({
        text: "x",
        attachments: [
          {
            type: "video",
            provider: "youtube",
            videoId: YOUTUBE.videoId,
            page: null,
            start: 5,
            title: "Looked up",
            cover: null,
            duration: 212,
            src: null,
            pageUrl: null,
          },
        ],
      }),
    );
    expect(withProvider.attachments[0]).toMatchObject({
      type: "video",
      video: {
        kind: "provider",
        meta: { title: "Looked up", duration: 212 },
      },
    });
    expect(updateInputOf(withProvider, { ...withProvider })).toBeNull();
    expect(updateInputOf(withProvider, { ...withProvider, text: "y" })).toEqual(
      { text: "y" },
    );
  });
});

describe("what a refused write says", () => {
  function refused(code: string) {
    return new ORPCError(code, { status: 400 });
  }

  it("names the rule each refusal broke", () => {
    expect(momentErrorMessage(refused("MOMENT_EMPTY"))).toBe(
      m.moment_admin_error_empty(),
    );
    expect(momentErrorMessage(refused("MOMENT_TEXT_TOO_LONG"))).toBe(
      m.moment_admin_error_text_too_long({ limit: 1000 }),
    );
    expect(momentErrorMessage(refused("MOMENT_TOO_MANY_ATTACHMENTS"))).toBe(
      m.moment_admin_error_too_many_attachments({ limit: 50 }),
    );
    expect(momentErrorMessage(refused("MOMENT_TOO_MANY_VIDEOS"))).toBe(
      m.moment_admin_error_too_many_videos({ limit: 9 }),
    );
    expect(momentErrorMessage(refused("MOMENT_IMAGE_NOT_FOUND"))).toBe(
      m.moment_admin_error_image_not_found(),
    );
    expect(momentErrorMessage(refused("MOMENT_VIDEO_INVALID"))).toBe(
      m.moment_admin_error_video_invalid(),
    );
    expect(momentErrorMessage(refused("MOMENT_NOT_FOUND"))).toBe(
      m.moment_admin_error_not_found(),
    );
  });

  it("falls back for anything else, a lost connection included", () => {
    expect(momentErrorMessage(new Error("Failed to fetch"))).toBe(
      m.moment_admin_error_failed(),
    );
    expect(momentErrorMessage(refused("INTERNAL_SERVER_ERROR"))).toBe(
      m.moment_admin_error_failed(),
    );
  });

  it("tells an Edit Conflict apart", () => {
    expect(isEditConflict(refused("EDIT_CONFLICT"))).toBe(true);
    expect(isEditConflict(refused("MOMENT_EMPTY"))).toBe(false);
    expect(isEditConflict(new Error("EDIT_CONFLICT"))).toBe(false);
  });
});

describe("the attachments of a draft", () => {
  it("move to a place, and keep their order for places that do not exist", () => {
    const list = ["a", "b", "c", "d"];
    expect(moveAttachment(list, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveAttachment(list, 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveAttachment(list, 1, 1)).toEqual(list);
    expect(moveAttachment(list, -1, 2)).toEqual(list);
    expect(moveAttachment(list, 1, 4)).toEqual(list);
    // The input is not changed.
    expect(list).toEqual(["a", "b", "c", "d"]);
  });

  it("move past attachments of the other kind", () => {
    const list = [
      imageItem("a.png"),
      directItem("https://v/1"),
      imageItem("b.png"),
    ];
    expect(moveAttachment(list, 0, 2).map((item) => item.type)).toEqual([
      "video",
      "image",
      "image",
    ]);
    expect(tileKeys(moveAttachment(list, 2, 0))[0]).toBe("image-b.png");
  });

  it("are removed one at a time", () => {
    const list = ["a", "b", "c"];
    expect(removeAttachment(list, 1)).toEqual(["a", "c"]);
    expect(removeAttachment(list, 5)).toEqual(list);
    expect(list).toEqual(["a", "b", "c"]);
  });

  it("make a draft empty only when nothing is held, whitespace included", () => {
    expect(draftIsEmpty(EMPTY_DRAFT)).toBe(true);
    expect(draftIsEmpty({ ...EMPTY_DRAFT, text: " " })).toBe(false);
    expect(
      draftIsEmpty({ ...EMPTY_DRAFT, attachments: [imageItem("a")] }),
    ).toBe(false);
    expect(draftIsEmpty({ ...EMPTY_DRAFT, attachments: [directItem()] })).toBe(
      false,
    );
  });

  it("have keys that follow them, a repeated video told by its count", () => {
    const list = [
      directItem("https://v/1"),
      imageItem("a.png"),
      directItem("https://v/1"),
      pending(3),
    ];
    const keys = tileKeys(list);
    expect(keys).toEqual([
      "video-https://v/1",
      "image-a.png",
      "video-https://v/1-2",
      "pending-3",
    ]);
    expect(new Set(keys).size).toBe(4);
  });
});

describe("adding to the list", () => {
  it("appends images after what is there, videos included, and leaves out one already in", () => {
    const start: Array<StripItem> = [imageItem("a.png"), directItem()];
    const added = appendImages(start, [
      image("b.png"),
      image("a.png"),
      image("b.png"),
    ]);
    expect(added.items.map((item) => item.type)).toEqual([
      "image",
      "video",
      "image",
    ]);
    expect(added.duplicates).toBe(2);
    expect(added.leftOut).toBe(0);
    expect(start).toHaveLength(2);
  });

  it("keeps what fits of a batch of images and counts the rest", () => {
    const forty: Array<StripItem> = Array.from({ length: 40 }, (_, i) =>
      i % 2 === 0 ? imageItem(`${i}.png`) : directItem(`https://v/${i}`),
    );
    const batch = Array.from({ length: 15 }, (_, i) => image(`new-${i}.png`));
    const added = appendImages(forty, batch);
    expect(added.items).toHaveLength(50);
    expect(added.leftOut).toBe(5);
    expect(added.items.at(-1)).toEqual({ type: "image", image: batch[9] });

    // Nothing fits in a full list.
    const other = Array.from({ length: 15 }, (_, i) => image(`other-${i}.png`));
    const full = appendImages(added.items, other);
    expect(full.items).toHaveLength(50);
    expect(full.leftOut).toBe(15);
    // What is already in is a duplicate, not left out.
    expect(appendImages(added.items, batch)).toMatchObject({
      duplicates: 10,
      leftOut: 5,
    });
  });

  it("appends videos one after another, up to nine, and refuses the tenth", () => {
    let items: Array<StripItem> = [imageItem("a.png")];
    for (let i = 0; i < 9; i++) {
      const next = appendVideo(items, {
        kind: "direct",
        video: { ...DIRECT, src: `https://v/${i}` },
      });
      expect(next).not.toBeNull();
      items = next ?? items;
    }
    expect(items).toHaveLength(10);
    expect(addLimitOf(items, "video")).toBe("videos");
    // Images still go in; only videos are held at nine.
    expect(addLimitOf(items, "image")).toBeNull();
    expect(appendVideo(items, directVideo)).toBeNull();
  });

  it("stops everything at 50, uploads under way included", () => {
    const items: Array<StripItem> = [
      ...Array.from({ length: 49 }, (_, i) => imageItem(`${i}.png`)),
      pending(1),
    ];
    expect(addLimitOf(items, "image")).toBe("attachments");
    expect(addLimitOf(items, "video")).toBe("attachments");
    expect(appendVideo(items, directVideo)).toBeNull();
    expect(addLimitOf(items.slice(1), "video")).toBeNull();
  });
});

describe("an upload in the list", () => {
  it("keeps its place when what is around it changes, and takes the image in that place", () => {
    const items: Array<StripItem> = [
      imageItem("a.png"),
      pending(1),
      pending(2),
    ];
    // A video is added and an image removed while the files are uploading.
    const changed = moveAttachment(
      [...removeAttachment(items, 0), directItem()],
      2,
      0,
    );
    expect(changed.map((item) => item.type)).toEqual([
      "video",
      "pending",
      "pending",
    ]);

    const settled = settleUpload(changed, 1, image("up.png"));
    expect(settled.duplicate).toBe(false);
    expect(settled.items.map((item) => item.type)).toEqual([
      "video",
      "image",
      "pending",
    ]);
    // Only what is settled is posted.
    expect(settledOf(changed)).toHaveLength(1);
    expect(settledOf(settled.items)).toHaveLength(2);
  });

  it("gives its place up when the upload fails or the image is already in the list", () => {
    const items: Array<StripItem> = [
      imageItem("a.png"),
      pending(1),
      pending(2),
    ];
    expect(settleUpload(items, 1, null).items.map((item) => item.type)).toEqual(
      ["image", "pending"],
    );
    const duplicate = settleUpload(items, 2, image("a.png"));
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.items.map((item) => item.type)).toEqual([
      "image",
      "pending",
    ]);
    // An upload that is no longer there changes nothing.
    expect(settleUpload(items, 9, image("z.png")).items).toEqual(items);
  });
});

describe("changing a video in place", () => {
  it("replaces the video at its place and nothing else", () => {
    const items: Array<StripItem> = [
      imageItem("a.png"),
      directItem("https://v/1"),
      imageItem("b.png"),
      directItem("https://v/2"),
    ];
    const other: DraftVideo = {
      kind: "direct",
      video: { ...DIRECT, src: "https://v/new", title: "New title" },
    };
    const next = replaceVideo(items, 1, other);
    expect(next?.map((item) => item.type)).toEqual([
      "image",
      "video",
      "image",
      "video",
    ]);
    expect(next?.[1]).toEqual({ type: "video", video: other });
    expect(next?.[3]).toEqual(items[3]);
    // Not an image, not a place that is not there.
    expect(replaceVideo(items, 0, other)).toBeNull();
    expect(replaceVideo(items, 9, other)).toBeNull();
  });

  it("states the changed video in the same place when the list is saved", () => {
    const initial = draftOfMoment(
      moment({
        text: "x",
        attachments: [
          imageAttachment("a.png"),
          storedDirect("https://v/1"),
          imageAttachment("b.png"),
        ],
      }),
    );
    const edited = {
      ...initial,
      attachments: replaceVideo(initial.attachments, 1, {
        kind: "direct",
        video: {
          ...DIRECT,
          src: "https://v/1",
          title: "Retitled",
          cover: null,
        },
      })!,
    } as MomentDraft;
    expect(updateInputOf(initial, edited)?.attachments).toEqual([
      imageInput("a.png"),
      expect.objectContaining({ src: "https://v/1", title: "Retitled" }),
      imageInput("b.png"),
    ]);
  });
});

describe("a video's title and cover looked up for display", () => {
  const source = {
    provider: "bilibili",
    videoId: "BV1xx411c7mD",
    page: null,
    start: null,
  } as const;
  const empty: DraftVideo = {
    kind: "provider",
    source,
    meta: { title: null, cover: null, duration: null },
  };
  const found = {
    title: "Found",
    cover: "https://i0.hdslb.com/c.jpg",
    duration: 60,
  };

  it("goes to the first such video that has none, and to no other", () => {
    const items: Array<StripItem> = [
      { type: "video", video: empty },
      imageItem("a.png"),
      { type: "video", video: empty },
    ];
    const next = withVideoMeta(items, source, found);
    expect(next?.[0]).toMatchObject({ video: { meta: found } });
    expect(next?.[2]).toEqual(items[2]);
    // The video was removed or changed while the lookup ran.
    expect(withVideoMeta([imageItem("a.png")], source, found)).toBeNull();
    expect(
      withVideoMeta(next?.slice(0, 1) ?? [], source, {
        ...found,
        title: "Later",
      }),
    ).toBeNull();
  });

  it("changes nothing that is written", () => {
    const withMeta = draft({
      attachments: [{ type: "video", video: { ...empty, meta: found } }],
    });
    expect(createInputOf(withMeta)).toEqual(
      createInputOf(draft({ attachments: [{ type: "video", video: empty }] })),
    );
    expect(createInputOf(withMeta)).toEqual({
      attachments: [
        { type: "video", url: "https://www.bilibili.com/video/BV1xx411c7mD/" },
      ],
    });
  });
});

describe("a video this client cannot read", () => {
  // An address that is not https: no write can state it.
  const unreadable = { ...storedDirect("http://insecure.example/a.mp4") };
  const list = moment({
    text: "kept",
    attachments: [
      imageAttachment("a.png"),
      unreadable,
      imageAttachment("b.png"),
    ],
  });

  it("stays in the draft, in its place, and is never dropped", () => {
    const loaded = draftOfMoment(list);
    expect(loaded.attachments.map((item) => item.type)).toEqual([
      "image",
      "video",
      "image",
    ]);
    expect(loaded.attachments[1]).toEqual({
      type: "video",
      video: { kind: "unreadable" },
    });
    // It counts as a video, as the server counts it.
    expect(addLimitOf(loaded.attachments, "video")).toBeNull();
  });

  it("is not stated, so a save never writes a list without it", () => {
    const loaded = draftOfMoment(list);
    // Text alone is saved; the list is left out.
    expect(updateInputOf(loaded, { ...loaded, text: "new" })).toEqual({
      text: "new",
    });
    expect(attachmentsLocked(loaded, { ...loaded, text: "new" })).toBe(false);

    // Any change to the list is refused while the video is there.
    const without = {
      ...loaded,
      attachments: removeAttachment(loaded.attachments, 0),
    };
    expect(updateInputOf(loaded, without)).toBeNull();
    expect(attachmentsLocked(loaded, without)).toBe(true);
    const moved = {
      ...loaded,
      attachments: moveAttachment(loaded.attachments, 0, 2),
    };
    expect(updateInputOf(loaded, moved)).toBeNull();
    expect(attachmentsLocked(loaded, moved)).toBe(true);
    expect(updateInputOf(loaded, { ...without, text: "new" })).toEqual({
      text: "new",
    });
  });

  it("can be removed on purpose, which states the list without it", () => {
    const loaded = draftOfMoment(list);
    const removed = {
      ...loaded,
      attachments: removeAttachment(loaded.attachments, 1),
    };
    expect(attachmentsLocked(loaded, removed)).toBe(false);
    expect(updateInputOf(loaded, removed)).toEqual({
      attachments: [imageInput("a.png"), imageInput("b.png")],
    });
  });
});
