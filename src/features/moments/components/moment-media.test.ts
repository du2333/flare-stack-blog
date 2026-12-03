// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { MomentAttachment } from "@/features/moments/schema/moments.schema";
import { m } from "@/paraglide/messages";
import { MomentMedia } from "./moment-media";

const gallery = vi.hoisted(() => ({ extend: undefined as unknown }));
vi.mock("@/features/posts/components/content/photo-swipe", async () => ({
  ...(await vi.importActual("@/features/posts/components/content/photo-swipe")),
  usePhotoSwipeGallery: (_ref: unknown, _key: unknown, extend: unknown) => {
    gallery.extend = extend;
  },
}));

afterEach(cleanup);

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
  title: "Clip",
};
const BARE = {
  ...VIDEO,
  provider: "direct" as const,
  src: "https://video.example/bare.webm",
};
const image = (key: string, width: number | null = 4, height = 3) => ({
  type: "image" as const,
  key,
  url: `/images/${key}`,
  width,
  height: width === null ? null : height,
});

function show(attachments: Array<MomentAttachment>) {
  return render(createElement(MomentMedia, { momentId: 1, attachments }))
    .container;
}

/** The gallery's links in order: what the lightbox walks through. */
function links(container: HTMLElement) {
  return [
    ...container.querySelectorAll<HTMLAnchorElement>(
      "a[data-zoomable-image], a[data-moment-video]",
    ),
  ];
}

it("reserves the final box on a single image with known size", () => {
  const link = links(show([image("a", 1200, 600)]))[0];
  expect(link.style.aspectRatio).toBe("1200 / 600");
  expect(link.style.width).toBe("min(100%, 48rem, 1200px)");
});

it("reserves a 4:3 box when a single image's size is unknown", () => {
  const link = links(show([image("a", null)]))[0];
  expect(link.style.aspectRatio).toBe("4 / 3");
  expect(link.style.width).toBe("100%");
});

it("shows a lone video as its player, with no lightbox", () => {
  const container = show([DIRECT]);
  expect(
    screen.getByRole("button", {
      name: m.post_video_play_direct_title({ title: "Clip" }),
    }),
  ).toBeTruthy();
  expect(links(container)).toHaveLength(0);
});

it("lays two or more attachments out as one grid in list order", () => {
  const container = show([BILIBILI, image("a"), DIRECT, image("b")]);
  const grid = container.querySelector(".grid");
  expect(grid?.className).toContain("grid-cols-2");
  const tiles = links(container);
  expect(tiles.map((tile) => tile.getAttribute("href"))).toEqual([
    "https://www.bilibili.com/video/BV1fK4y1s7Qf/",
    expect.stringContaining("/images/a"),
    "https://video.example/clip.mp4",
    expect.stringContaining("/images/b"),
  ]);
  // Videos are told apart by their place in the list.
  expect(tiles[0].getAttribute("data-moment-video")).toBe("0");
  expect(tiles[2].getAttribute("data-moment-video")).toBe("2");
  // The ones that open with videos need the lightbox's video slides.
  expect(gallery.extend).toBeTypeOf("function");
});

it("gives a lightbox without video slides to a grid of images", () => {
  show([image("a"), image("b")]);
  expect(gallery.extend).toBeUndefined();
});

it("draws each kind of video tile with its cover, play mark and length", () => {
  const container = show([BILIBILI, YOUTUBE, DIRECT, BARE, image("a")]);
  expect(container.querySelector(".grid")?.className).toContain("grid-cols-3");
  const [bilibili, youtube, direct, bare] = links(container);

  expect(bilibili.querySelector("img")?.getAttribute("src")).toBe(
    "https://i0.hdslb.com/bfs/archive/cover.jpg@640w_360h_1c.webp",
  );
  expect(bilibili.getAttribute("aria-label")).toBe(
    m.post_video_play_title({
      provider: m.video_provider_bilibili(),
      title: "A part",
    }),
  );
  expect(bilibili.textContent).toContain("1:35");
  expect(bilibili.querySelector("svg")).toBeTruthy();

  expect(youtube.querySelector("img")?.getAttribute("src")).toBe(
    "https://i.ytimg.com/vi/5gIf0_xpFPI/mqdefault.jpg",
  );
  expect(youtube.getAttribute("aria-label")).toBe(
    m.post_video_play({ provider: m.video_provider_youtube() }),
  );

  expect(direct.querySelector("img")?.getAttribute("src")).toBe(
    "https://video.example/poster.jpg",
  );

  // Without a poster: the first frame, from metadata only.
  const frame = bare.querySelector("video");
  expect(frame?.getAttribute("src")).toBe(
    "https://video.example/bare.webm#t=0.1",
  );
  expect(frame?.getAttribute("preload")).toBe("metadata");
  expect(bare.getAttribute("aria-label")).toBe(m.post_video_play_direct());
  // A file that does not load leaves the plain tile with its play mark.
  fireEvent.error(frame!);
  expect(bare.querySelector("video")).toBeNull();
  expect(bare.querySelector("svg")).toBeTruthy();
});

it("shows nine of twelve with +3 on the ninth, the rest hidden in the gallery", () => {
  const list: Array<MomentAttachment> = Array.from({ length: 12 }, (_, i) =>
    i % 4 === 3 ? YOUTUBE : image(String(i)),
  );
  const container = show(list);
  const grid = container.querySelector(".grid")!;
  expect(grid.children).toHaveLength(9);
  const ninth = grid.children[8] as HTMLElement;
  expect(ninth.textContent).toContain("+3");
  expect(ninth.getAttribute("aria-label")).toBe(
    m.moments_media_view_all({ count: 12 }),
  );
  const all = links(container);
  expect(all).toHaveLength(12);
  expect(all.slice(9).every((link) => link.hidden)).toBe(true);
  // The video past the grid opens in the lightbox at its place.
  expect(all[11].getAttribute("data-moment-video")).toBe("11");
});
