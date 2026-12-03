// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { MomentAttachment } from "@/features/moments/schema/moments.schema";
import { MomentMedia } from "./moment-media";

// The real gallery hook over a lightbox that records what it is bound to.
const lightboxes = vi.hoisted(
  () =>
    [] as Array<{
      gallery: HTMLElement;
      options: Record<string, unknown>;
      live: boolean;
    }>,
);
vi.mock("photoswipe/lightbox", () => ({
  default: class {
    record: (typeof lightboxes)[number];
    options: Record<string, unknown>;
    constructor(options: Record<string, unknown>) {
      this.options = options;
      this.record = {
        gallery: options.gallery as HTMLElement,
        options,
        live: false,
      };
      lightboxes.push(this.record);
    }
    addFilter() {}
    on() {}
    init() {
      this.record.live = true;
    }
    destroy() {
      this.record.live = false;
    }
  },
}));

afterEach(() => {
  cleanup();
  lightboxes.length = 0;
});

const VIDEO = {
  type: "video" as const,
  provider: "youtube" as const,
  videoId: "5gIf0_xpFPI",
  page: null,
  start: null,
  title: null,
  cover: null,
  duration: null,
  src: null,
  pageUrl: null,
};
const image = (key: string) => ({
  type: "image" as const,
  key,
  url: `/images/${key}`,
  width: 4,
  height: 3,
});

function media(attachments: Array<MomentAttachment>) {
  return createElement(MomentMedia, { momentId: 1, attachments });
}

/** The lightboxes listening now, by the element each listens on. */
const bound = () =>
  lightboxes.filter((lightbox) => lightbox.live).map((l) => l.gallery);

it("binds the grid an edit in place turns a lone video into", async () => {
  const { container, rerender } = render(media([VIDEO]));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(bound()).toEqual([]);

  rerender(media([VIDEO, image("a")]));
  await waitFor(() => expect(bound()).toEqual([container.firstElementChild]));
  expect(lightboxes.at(-1)?.options.children).toContain("data-moment-video");
});

it("lets go of the grid an edit turns into a lone video", async () => {
  const { container, rerender } = render(media([VIDEO, image("a")]));
  await waitFor(() => expect(bound()).toEqual([container.firstElementChild]));

  rerender(media([VIDEO]));
  await waitFor(() => expect(bound()).toEqual([]));
});

it("rebinds a grid whose list changes, with video slides once it has a video", async () => {
  const { container, rerender } = render(media([image("a"), image("b")]));
  await waitFor(() => expect(bound()).toHaveLength(1));
  expect(lightboxes[0].options.children).not.toContain("data-moment-video");

  rerender(media([image("a"), VIDEO, image("c")]));
  await waitFor(() =>
    expect(lightboxes.at(-1)?.options.children).toContain("data-moment-video"),
  );
  await waitFor(() => expect(bound()).toEqual([container.firstElementChild]));
});
