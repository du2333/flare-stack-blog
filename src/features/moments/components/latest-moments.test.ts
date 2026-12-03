// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { PublicMoment } from "@/features/moments/schema/moments.schema";
import { m } from "@/paraglide/messages";
import { LatestMoments } from "./latest-moments";

const latest = vi.hoisted(() => ({ moments: [] as Array<unknown> }));
vi.mock("@/features/moments/queries", () => ({ latestMomentsQuery: {} }));
vi.mock("@tanstack/react-query", () => ({
  useSuspenseQuery: () => ({ data: latest.moments }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) =>
    createElement("a", null, children),
}));
vi.mock("@/features/moments/components/moment-time", () => ({
  MomentTimeText: () => null,
}));

afterEach(cleanup);

const POSTER = "https://video.example/poster.jpg";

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

it("shows the video's cover with the play mark for a Moment with a video, then images", () => {
  latest.moments = [
    moment({
      attachments: [
        {
          type: "video",
          provider: "direct",
          videoId: null,
          page: null,
          start: null,
          title: "A clip",
          cover: POSTER,
          duration: 95,
          src: "https://video.example/clip.mp4",
          pageUrl: null,
        },
        {
          type: "image",
          key: "a.png",
          url: "/images/a.png",
          width: 4,
          height: 3,
        },
        {
          type: "image",
          key: "b.png",
          url: "/images/b.png",
          width: 4,
          height: 3,
        },
      ],
    }),
  ];
  const { container } = render(createElement(LatestMoments));

  const thumbnail = screen.getByTitle(m.moments_video_badge());
  expect(thumbnail.querySelector("img")?.getAttribute("src")).toBe(POSTER);
  expect(container.querySelector('img[src*="/images/a.png"]')).toBeNull();
  // The count is of every attachment.
  expect(
    screen.getByTitle(m.moments_media_count({ count: 3 })).textContent,
  ).toBe("3");
  // Without text, the entry is named by its video, as a video-only one is.
  expect(screen.getByText(m.moments_video_only())).toBeTruthy();
});

it("shows the first image when the list starts with one, counting the videos too", () => {
  latest.moments = [
    moment({
      attachments: [
        {
          type: "image",
          key: "a.png",
          url: "/images/a.png",
          width: 4,
          height: 3,
        },
        {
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
        },
      ],
    }),
  ];
  const { container } = render(createElement(LatestMoments));

  expect(container.querySelector('img[src*="/images/a.png"]')).toBeTruthy();
  expect(screen.queryByTitle(m.moments_video_badge())).toBeNull();
  expect(
    screen.getByTitle(m.moments_media_count({ count: 2 })).textContent,
  ).toBe("2");
  expect(screen.getByText(m.moments_image_only())).toBeTruthy();
});

it("shows a lone image without a count", () => {
  latest.moments = [
    moment({
      text: "words",
      attachments: [
        {
          type: "image",
          key: "a.png",
          url: "/images/a.png",
          width: 4,
          height: 3,
        },
      ],
    }),
  ];
  render(createElement(LatestMoments));
  expect(screen.queryByTitle(m.moments_media_count({ count: 1 }))).toBeNull();
});
