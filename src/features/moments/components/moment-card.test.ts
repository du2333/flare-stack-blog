// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { PublicMoment } from "@/features/moments/schema/moments.schema";
import { m } from "@/paraglide/messages";
import { MomentCard } from "./moment-card";

vi.mock("@tanstack/react-router", () => ({
  useRouteContext: () => ({ siteConfig: { author: "Author" } }),
}));
// The card's other parts have tests of their own.
vi.mock("@/features/moments/hooks/use-is-admin", () => ({
  useIsAdmin: () => false,
}));
vi.mock("@/features/moments/components/admin", () => ({
  MomentAdminActions: () => null,
  MomentEditor: () => null,
}));
vi.mock("@/features/moments/components/moment-avatar", () => ({
  MomentAvatar: () => null,
}));
vi.mock("@/features/moments/components/moment-time", () => ({
  MomentTime: () => null,
}));
vi.mock("@/features/moments/components/moment-comment-link", () => ({
  MomentCommentLink: () => null,
}));
vi.mock("@/features/moments/components/moment-share-button", () => ({
  MomentShareButton: () => null,
}));
vi.mock("@/features/posts/components/content/photo-swipe", async () => ({
  ...(await vi.importActual("@/features/posts/components/content/photo-swipe")),
  usePhotoSwipeGallery: () => {},
}));

afterEach(cleanup);

const VIDEO = {
  type: "video" as const,
  provider: "direct" as const,
  videoId: null,
  page: null,
  start: null,
  title: "Clip",
  cover: null,
  duration: null,
  src: "https://video.example/clip.mp4",
  pageUrl: null,
};
const IMAGE = {
  type: "image" as const,
  key: "a.png",
  url: "/images/a.png",
  width: 4,
  height: 3,
};

function moment(change: Partial<PublicMoment>): PublicMoment {
  return {
    id: 1,
    text: "first words",
    attachments: [],
    postedAt: new Date(0),
    updatedAt: new Date(0),
    commentCount: 0,
    ...change,
  };
}

const follows = (a: Node, b: Node) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

it("shows the text, then the attachments as one grid in their order", () => {
  render(
    createElement(MomentCard, {
      moment: moment({ attachments: [IMAGE, VIDEO] }),
    }),
  );
  const text = screen.getByText("first words");
  const image = screen.getByAltText(
    m.moments_image_alt({ index: 1, count: 2 }),
  );
  const video = screen.getByRole("link", {
    name: m.post_video_play_direct_title({ title: "Clip" }),
  });
  expect(follows(text, image)).toBe(true);
  expect(follows(image, video)).toBe(true);
});

it("shows a lone video as its player under the text", () => {
  render(
    createElement(MomentCard, { moment: moment({ attachments: [VIDEO] }) }),
  );
  const text = screen.getByText("first words");
  const play = screen.getByRole("button", {
    name: m.post_video_play_direct_title({ title: "Clip" }),
  });
  expect(follows(text, play)).toBe(true);
});
