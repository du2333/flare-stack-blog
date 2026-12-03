import { describe, expect, it } from "vitest";
import {
  momentImageLayout,
  momentTiles,
  momentVideoTile,
  singleImageBox,
} from "./moment-images";

describe("singleImageBox", () => {
  it("reserves a landscape box capped by height and width", () => {
    expect(singleImageBox(1600, 800, "24rem")).toEqual({
      style: {
        aspectRatio: "1600 / 800",
        width: "min(100%, calc(24rem * 1600 / 800), 1600px)",
      },
      known: true,
    });
  });

  it("reserves portrait and square boxes", () => {
    expect(singleImageBox(600, 900, "11rem").style).toEqual({
      aspectRatio: "600 / 900",
      width: "min(100%, calc(11rem * 600 / 900), 600px)",
    });
    expect(singleImageBox(500, 500, "24rem").style.aspectRatio).toBe(
      "500 / 500",
    );
  });

  it("never upscales a small image past its natural width", () => {
    expect(singleImageBox(300, 200, "24rem").style).toEqual({
      aspectRatio: "300 / 200",
      width: "min(100%, calc(24rem * 300 / 200), 300px)",
    });
  });

  it("falls back to a 4:3 box for unknown sizes", () => {
    for (const [w, h] of [
      [null, null],
      [undefined, 100],
      [0, 0],
    ] as const) {
      expect(singleImageBox(w, h, "24rem")).toEqual({
        style: { aspectRatio: "4 / 3", width: "100%" },
        known: false,
      });
    }
  });
});

describe("momentImageLayout", () => {
  it("shows one image large", () => {
    expect(momentImageLayout(1)).toEqual({ columns: 1, shown: 1, more: 0 });
  });

  it("uses two columns for two to four images", () => {
    for (const count of [2, 3, 4]) {
      expect(momentImageLayout(count)).toEqual({
        columns: 2,
        shown: count,
        more: 0,
      });
    }
  });

  it("uses three columns for five to nine images", () => {
    for (const count of [5, 6, 9]) {
      expect(momentImageLayout(count)).toEqual({
        columns: 3,
        shown: count,
        more: 0,
      });
    }
  });

  it("counts the images past nine", () => {
    expect(momentImageLayout(10)).toEqual({ columns: 3, shown: 9, more: 1 });
    expect(momentImageLayout(50)).toEqual({ columns: 3, shown: 9, more: 41 });
  });
});

const VIDEO = {
  type: "video" as const,
  videoId: null,
  page: null,
  start: null,
  title: null,
  cover: null,
  duration: null,
  src: null,
  pageUrl: null,
};
const BILIBILI = {
  ...VIDEO,
  provider: "bilibili" as const,
  videoId: "BV1fK4y1s7Qf",
  title: "A part",
  cover: "https://i0.hdslb.com/bfs/archive/cover.jpg",
  duration: 95,
};
const YOUTUBE = {
  ...VIDEO,
  provider: "youtube" as const,
  videoId: "5gIf0_xpFPI",
};
const DIRECT = {
  ...VIDEO,
  provider: "direct" as const,
  src: "https://video.example/clip.mp4",
  cover: "https://video.example/poster.jpg",
  pageUrl: "https://video.example/clip",
  duration: 12,
};
const BARE = {
  ...VIDEO,
  provider: "direct" as const,
  src: "https://video.example/bare.webm",
};
const image = (key: string) => ({
  type: "image" as const,
  key,
  url: `/images/${key}`,
  width: 4,
  height: 3,
});

describe("momentVideoTile", () => {
  it("shows a Bilibili cover cut to 16:9 and links the video's page", () => {
    expect(momentVideoTile(BILIBILI, 640)).toMatchObject({
      href: "https://www.bilibili.com/video/BV1fK4y1s7Qf/",
      cover: "https://i0.hdslb.com/bfs/archive/cover.jpg@640w_360h_1c.webp",
      firstFrame: null,
      title: "A part",
      duration: 95,
    });
  });

  it("shows YouTube's still without bars", () => {
    expect(momentVideoTile(YOUTUBE, 640)).toMatchObject({
      href: "https://www.youtube.com/watch?v=5gIf0_xpFPI",
      cover: "https://i.ytimg.com/vi/5gIf0_xpFPI/mqdefault.jpg",
      firstFrame: null,
    });
  });

  it("shows a Direct Video's poster and links its file", () => {
    expect(momentVideoTile(DIRECT, 640)).toMatchObject({
      href: "https://video.example/clip.mp4",
      cover: "https://video.example/poster.jpg",
      firstFrame: null,
      duration: 12,
    });
  });

  it("shows the first frame of a Direct Video without a poster", () => {
    expect(momentVideoTile(BARE, 640)).toMatchObject({
      href: "https://video.example/bare.webm",
      cover: null,
      firstFrame: "https://video.example/bare.webm#t=0.1",
    });
    expect(
      momentVideoTile({ ...BARE, src: "https://video.example/a.webm#t=3" }, 640)
        ?.firstFrame,
    ).toBe("https://video.example/a.webm#t=3");
  });

  it("is null for a video no player can read", () => {
    expect(momentVideoTile({ ...VIDEO, provider: "youtube" }, 640)).toBeNull();
    expect(
      momentVideoTile({ ...BARE, src: "http://video.example/a.mp4" }, 640),
    ).toBeNull();
  });
});

describe("momentTiles", () => {
  it("keeps the list's order across kinds and leaves out unreadable videos", () => {
    const tiles = momentTiles(
      [
        BILIBILI,
        image("a"),
        { ...VIDEO, provider: "youtube" as const },
        BARE,
        image("b"),
      ],
      640,
    );
    expect(
      tiles.map((tile) =>
        tile.type === "image" ? tile.image.key : tile.video.provider,
      ),
    ).toEqual(["bilibili", "a", "direct", "b"]);
  });

  it("lays out mixed lists by their length", () => {
    const mixed = (count: number) =>
      momentTiles(
        Array.from({ length: count }, (_, i) =>
          i % 3 === 1 ? YOUTUBE : image(String(i)),
        ),
        640,
      ).length;
    expect(momentImageLayout(mixed(2))).toEqual({
      columns: 2,
      shown: 2,
      more: 0,
    });
    expect(momentImageLayout(mixed(4)).columns).toBe(2);
    expect(momentImageLayout(mixed(5)).columns).toBe(3);
    expect(momentImageLayout(mixed(9))).toEqual({
      columns: 3,
      shown: 9,
      more: 0,
    });
    expect(momentImageLayout(mixed(12))).toEqual({
      columns: 3,
      shown: 9,
      more: 3,
    });
  });
});
