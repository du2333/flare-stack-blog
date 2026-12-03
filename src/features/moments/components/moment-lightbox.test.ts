// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import type { MomentVideoAttachment } from "@/features/moments/schema/moments.schema";
import { m } from "@/paraglide/messages";
import {
  MOMENT_GALLERY_ITEMS,
  momentVideoLightbox,
  VIDEO_SLIDE_SIZE,
  videoSlidePadding,
} from "./moment-lightbox";

// What the browser shows is checked in a browser; this is the wiring.
const slides = vi.hoisted(() => ({
  show: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("./moment-video-slide", () => ({
  show: slides.show,
  remove: slides.remove,
}));

const VIDEO: MomentVideoAttachment = {
  type: "video",
  provider: "youtube",
  videoId: "5gIf0_xpFPI",
  page: null,
  start: null,
  title: null,
  cover: null,
  duration: null,
  src: null,
  pageUrl: null,
};

type Handler = (event: Record<string, unknown>) => void;

/** The part of PhotoSwipeLightbox the extension touches. */
function fakeLightbox() {
  const handlers: Record<string, Array<Handler>> = {};
  const filters: Record<string, (...args: Array<unknown>) => unknown> = {};
  const lightbox = {
    options: {} as Record<string, unknown>,
    on: (name: string, fn: Handler) => {
      (handlers[name] ??= []).push(fn);
    },
    addFilter: (name: string, fn: (...args: Array<unknown>) => unknown) => {
      filters[name] = fn;
    },
  };
  momentVideoLightbox((index) => (index === 1 ? VIDEO : undefined))(
    lightbox as never,
  );
  const fire = (name: string, data: Record<string, unknown> = {}) => {
    let prevented = false;
    for (const fn of handlers[name] ?? []) {
      fn({ ...data, preventDefault: () => (prevented = true) });
    }
    return prevented;
  };
  return { options: lightbox.options, filters, fire };
}

function videoContent(index: number) {
  return { index, data: { momentVideo: VIDEO }, element: undefined as unknown };
}

beforeEach(() => {
  vi.clearAllMocks();
});

it("opens images and video tiles alike, with arrows that name neither", () => {
  const { options } = fakeLightbox();
  expect(options.children).toBe(MOMENT_GALLERY_ITEMS);
  expect(MOMENT_GALLERY_ITEMS).toContain("a[data-moment-video]");
  expect(options.mainClass).toBe("pswp--moment-videos");
  expect(options.arrowPrevTitle).toBe(m.moments_lightbox_prev());
  expect(options.arrowNextTitle).toBe(m.moments_lightbox_next());
});

it("leaves room around a video slide only", () => {
  const { options } = fakeLightbox();
  const padding = options.paddingFn as (
    viewport: { x: number; y: number },
    data: object,
  ) => object;
  expect(padding({ x: 390, y: 844 }, {})).toEqual({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  });
  expect(padding({ x: 390, y: 844 }, { momentVideo: VIDEO })).toEqual(
    videoSlidePadding({ x: 390, y: 844 }),
  );
  // Beside the arrows on a wide screen; under them on a phone.
  expect(videoSlidePadding({ x: 1440, y: 900 }).left).toBeGreaterThanOrEqual(
    75,
  );
  expect(videoSlidePadding({ x: 390, y: 844 }).bottom).toBeGreaterThan(
    videoSlidePadding({ x: 1440, y: 900 }).bottom,
  );
});

it("makes a video tile a 16:9 video slide and leaves image tiles alone", () => {
  const { filters } = fakeLightbox();
  const tile = document.createElement("a");
  tile.setAttribute("data-moment-video", "1");
  expect(filters.domItemData({ src: "x" }, tile, tile)).toEqual({
    src: "x",
    type: "moment-video",
    momentVideo: VIDEO,
    ...VIDEO_SLIDE_SIZE,
  });
  const picture = document.createElement("a");
  expect(filters.domItemData({ src: "y" }, picture, picture)).toEqual({
    src: "y",
  });
});

it("plays the video opened from its tile, and one reached later only on a click", async () => {
  const { options, fire } = fakeLightbox();
  options.index = 1;
  await (options.openPromise as () => Promise<void>)();
  fire("beforeOpen");

  const opened = videoContent(1);
  expect(fire("contentLoad", { content: opened })).toBe(true);
  const element = opened.element as HTMLElement;
  expect(element.className).toContain("moment-video-slide");
  fire("contentActivate", { content: opened });
  expect(slides.show).toHaveBeenLastCalledWith(element, VIDEO, true);

  // Activated again (PhotoSwipe does), it keeps playing.
  fire("contentActivate", { content: opened });
  expect(slides.show).toHaveBeenCalledTimes(1);

  // Leaving puts the poster back.
  fire("contentDeactivate", { content: opened });
  expect(slides.show).toHaveBeenLastCalledWith(element, VIDEO, false);

  // A neighbour shows its poster and waits.
  const neighbour = videoContent(3);
  fire("contentLoad", { content: neighbour });
  fire("contentAppend", { content: neighbour });
  fire("contentActivate", { content: neighbour });
  expect(slides.show).toHaveBeenLastCalledWith(neighbour.element, VIDEO, false);
  expect(
    slides.show.mock.calls.filter(
      ([element, , playing]) => element === neighbour.element && playing,
    ),
  ).toEqual([]);

  // Dropped while open, it is unmounted.
  fire("contentDestroy", { content: neighbour });
  expect(slides.remove).toHaveBeenCalledWith(neighbour.element);
});

it("stops every slide as it closes and unmounts them all when destroyed", async () => {
  const { options, fire } = fakeLightbox();
  options.index = 1;
  await (options.openPromise as () => Promise<void>)();
  fire("beforeOpen");
  const opened = videoContent(1);
  const neighbour = videoContent(3);
  for (const content of [opened, neighbour]) {
    fire("contentLoad", { content });
    fire("contentAppend", { content });
  }
  fire("contentActivate", { content: opened });
  slides.show.mockClear();

  fire("close");
  expect(slides.show.mock.calls).toEqual([
    [opened.element, VIDEO, false],
    [neighbour.element, VIDEO, false],
  ]);

  // PhotoSwipe stops listening before it destroys its slides, so this is
  // the last word: no root outlives the lightbox.
  fire("destroy");
  expect(slides.remove.mock.calls).toEqual([
    [opened.element],
    [neighbour.element],
  ]);
});

it("lets the arrow keys seek on a Direct Video's controls, and Escape close", () => {
  const { fire } = fakeLightbox();
  const slide = document.createElement("div");
  slide.className = "moment-video-slide";
  const video = document.createElement("video");
  slide.appendChild(video);
  const key = (name: string, target: EventTarget) =>
    fire("keydown", { originalEvent: { key: name, target } });
  expect(key("ArrowRight", video)).toBe(true);
  expect(key("ArrowLeft", video)).toBe(true);
  expect(key("Escape", video)).toBe(false);
  expect(key("ArrowRight", slide)).toBe(false);
});

it("leaves image slides to PhotoSwipe", async () => {
  const { options, fire } = fakeLightbox();
  await (options.openPromise as () => Promise<void>)();
  const content = { index: 0, data: { src: "a.jpg" }, element: undefined };
  expect(fire("contentLoad", { content })).toBe(false);
  fire("contentActivate", { content });
  expect(slides.show).not.toHaveBeenCalled();
});

it("starts no swipe on the player, and does elsewhere", () => {
  const { fire } = fakeLightbox();
  const slide = document.createElement("div");
  slide.className = "moment-video-slide";
  slide.innerHTML = "<figure><button>play</button></figure>";
  const play = slide.querySelector("button");
  expect(fire("pointerDown", { originalEvent: { target: play } })).toBe(true);
  expect(fire("pointerDown", { originalEvent: { target: slide } })).toBe(false);
});
