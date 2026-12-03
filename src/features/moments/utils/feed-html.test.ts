import { describe, expect, it } from "vitest";
import type {
  MomentImageAttachment,
  MomentVideoAttachment,
} from "@/features/moments/schema/moments.schema";
import { renderMomentFeedHtml } from "./feed-html";

const ORIGIN = "https://blog.example";

const bilibili: MomentVideoAttachment = {
  type: "video",
  provider: "bilibili",
  videoId: "BV1fK4y1s7Qf",
  page: 2,
  start: 90,
  title: "A <Bilibili> video",
  cover: "https://i0.hdslb.com/bfs/archive/cover.jpg",
  duration: 321,
  src: null,
  pageUrl: null,
};

const direct: MomentVideoAttachment = {
  type: "video",
  provider: "direct",
  videoId: null,
  page: null,
  start: null,
  title: "Clip",
  cover: "https://video.example/poster.jpg",
  duration: null,
  src: "https://video.example/clip.mp4",
  pageUrl: null,
};

function image(
  key: string,
  url = `/images/${key}`,
  size: number | null = 1,
): MomentImageAttachment {
  return { type: "image", key, url, width: size, height: size };
}

const BILIBILI_HTML =
  '<p><a href="https://www.bilibili.com/video/BV1fK4y1s7Qf/?p=2&amp;t=90">A &lt;Bilibili&gt; video</a></p>';
const DIRECT_HTML =
  '<video controls preload="none" src="https://video.example/clip.mp4" poster="https://video.example/poster.jpg"></video><p><a href="https://video.example/clip.mp4">Clip</a></p>';
const imageHtml = (path: string) =>
  `<p><img src="https://blog.example${path}" alt=""></p>`;

describe("renderMomentFeedHtml", () => {
  it("escapes the text and keeps its line breaks", () => {
    expect(
      renderMomentFeedHtml(
        { text: "a <b> & c\nd\r\ne", attachments: [] },
        ORIGIN,
      ),
    ).toBe("<p>a &lt;b&gt; &amp; c<br>d<br>e</p>");
  });

  it("links web addresses as the public page opens links", () => {
    const html = renderMomentFeedHtml(
      { text: 'go https://a.example/x?y=1&z="2". ok', attachments: [] },
      ORIGIN,
    );
    expect(html).toBe(
      '<p>go <a href="https://a.example/x?y=1&amp;z=" target="_blank" rel="noopener noreferrer nofollow">https://a.example/x?y=1&amp;z=</a>&quot;2&quot;. ok</p>',
    );
  });

  it("writes images with absolute addresses after the text", () => {
    const html = renderMomentFeedHtml(
      {
        text: "pics",
        attachments: [
          image("a.png"),
          image("b.png", "/images/b.png?v=2", null),
        ],
      },
      ORIGIN,
    );
    expect(html).toBe(
      `<p>pics</p>${imageHtml("/images/a.png")}${imageHtml("/images/b.png?v=2")}`,
    );
  });

  it("has no text paragraph for a Moment without text", () => {
    expect(
      renderMomentFeedHtml({ text: "", attachments: [image("a.png")] }, ORIGIN),
    ).toBe(imageHtml("/images/a.png"));
  });

  it("writes a Bilibili video as a link to its page, as a post body does", () => {
    expect(
      renderMomentFeedHtml({ text: "", attachments: [bilibili] }, ORIGIN),
    ).toBe(BILIBILI_HTML);
  });

  it("writes a Direct Video as a video that loads nothing until played", () => {
    expect(
      renderMomentFeedHtml({ text: "", attachments: [direct] }, ORIGIN),
    ).toBe(DIRECT_HTML);
  });

  it("writes the text, then the attachments in their order", () => {
    expect(
      renderMomentFeedHtml(
        {
          text: "mixed",
          attachments: [image("a.png"), bilibili, image("b.png"), direct],
        },
        ORIGIN,
      ),
    ).toBe(
      `<p>mixed</p>${imageHtml("/images/a.png")}${BILIBILI_HTML}${imageHtml("/images/b.png")}${DIRECT_HTML}`,
    );
  });
});
