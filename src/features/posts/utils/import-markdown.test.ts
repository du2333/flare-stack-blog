import { describe, expect, it, vi } from "vitest";
import { MAX_FILE_SIZE } from "@/features/media/media.schema";
import { importMarkdown } from "./import-markdown";

const origin = "https://blog.example";
const upload = () => vi.fn(async () => ({ url: "/images/saved.png?v=1" }));

function article(text: string) {
  return new File([text], "Article.MD");
}

/** `file` as a folder picker gives it, with its path from the chosen folder. */
function at(path: string, file: File) {
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}

/** An image at `path` whose contents are that path, to tell which was sent. */
function png(path: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return at(path, new File([path], name, { type: "image/png" }));
}

/** The contents of the images `send` was given. */
function sentContents(send: ReturnType<typeof upload>) {
  const calls = send.mock.calls as unknown as Array<[File]>;
  return Promise.all(calls.map(([file]) => file.text()));
}

describe("Markdown file import", () => {
  it("resolves nested files relative to the post and uploads each image once", async () => {
    const post = article(
      "---\r\nlayout: post\r\n---\r\n# My **post**\n\n## Section\n\n![first](../img/a%20b.png)\n\n> ![second][ref]\n\n[ref]: ../img/a%20b.png",
    );
    Object.defineProperty(post, "webkitRelativePath", {
      value: "root/docs/Article.MD",
    });
    const image = png("root/img/a b.png");
    const send = upload();
    const result = await importMarkdown([post, image], send, origin);
    expect(await sentContents(send)).toEqual(["root/img/a b.png"]);
    expect(result.data?.post).toMatchObject({
      title: "My post",
      contentJson: {
        content: [
          { type: "heading", attrs: { level: 2 } },
          {
            type: "image",
            attrs: { src: "/images/saved.png?v=1", alt: "first" },
          },
          {
            type: "blockquote",
            content: [
              {
                type: "image",
                attrs: { src: "/images/saved.png?v=1", alt: "second" },
              },
            ],
          },
        ],
      },
    });
  });

  it("uses the filename, skips code and existing media, and imports remote images", async () => {
    const send = upload();
    const post = article(
      "`![example](missing.png)`\n\n![](/images/a.png)\n\n![](https://blog.example/images/b.png)\n\n![](https://other.example/images/c.png)",
    );
    const result = await importMarkdown([post], send, origin);
    expect(result.data?.post.title).toBe("Article");
    expect(send).toHaveBeenCalledExactlyOnceWith(
      "https://other.example/images/c.png",
    );
  });

  it("uploads repeated embedded images once", async () => {
    const send = upload();
    const image = "![](data:image/png;base64,YQ==)";
    await importMarkdown([article(`${image}\n\n${image}`)], send, origin);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: "image/png", size: 1 }),
    );
  });

  it("detects missing local images before uploading anything", async () => {
    const send = upload();
    const post = article("![](https://example.org/a.png)\n\n![](missing.png)");
    expect(await importMarkdown([post], send, origin)).toEqual({
      data: null,
      error: { reason: "IMAGE_MISSING", src: "missing.png" },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("returns no draft when an upload fails, and keeps why", async () => {
    const cause = new Error("upload failed");
    const send = upload().mockRejectedValue(cause);
    const image = png("site/a.png");
    const post = at("site/Article.MD", article("![](a.png)"));
    expect(await importMarkdown([post, image], send, origin)).toEqual({
      data: null,
      error: { reason: "IMAGE_UPLOAD_FAILED", src: "a.png", cause },
    });
  });

  it("keeps the address of a remote image that was not saved, and says why", async () => {
    const cause = new Error("not found");
    const send = vi.fn(async (source: File | string) => {
      if (typeof source === "string" && source.includes("dead")) {
        throw cause;
      }
      return { url: "/images/saved.png" };
    });
    const post = article(
      "![](https://a.example/dead图.png)\n\n![](//a.example/dead.png)\n\n![](https://a.example/ok.png)",
    );
    const { data } = await importMarkdown([post], send, origin);
    const kept = ["https://a.example/dead图.png", "https://a.example/dead.png"];
    expect(data?.post.contentJson.content?.map((n) => n.attrs?.src)).toEqual([
      ...kept,
      "/images/saved.png",
    ]);
    expect(data?.unsavedImages).toEqual(kept.map((src) => ({ src, cause })));
  });

  it.each([
    ["TYPE_MISMATCH", new File(["x"], "a.bmp", { type: "image/bmp" })],
    ["EMPTY", new File([], "a.png", { type: "image/png" })],
    [
      "TOO_LARGE",
      new File([new Uint8Array(MAX_FILE_SIZE + 1)], "a.png", {
        type: "image/png",
      }),
    ],
  ])(
    "says a local image is refused before uploading: %s",
    async (detail, image) => {
      const send = upload();
      const post = article(`![](${image.name})`);
      expect(await importMarkdown([post, image], send, origin)).toEqual({
        data: null,
        error: { reason: "IMAGE_REFUSED", src: image.name, detail },
      });
      expect(send).not.toHaveBeenCalled();
    },
  );

  it("refuses an embedded image that cannot be read", async () => {
    const src = "data:image/png;base64,%%%";
    expect(
      await importMarkdown([article(`![](${src})`)], upload(), origin),
    ).toEqual({
      data: null,
      error: { reason: "IMAGE_REFUSED", src, detail: "TYPE_MISMATCH" },
    });
  });

  it.each(["", ";charset=utf-8"])(
    "names an embedded SVG image.svg (parameters: %j)",
    async (parameters) => {
      const send = upload();
      const src = `data:image/svg+xml${parameters},%3Csvg/%3E`;
      await importMarkdown([article(`![](${src})`)], send, origin);
      expect(send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ name: "image.svg", type: "image/svg+xml" }),
      );
    },
  );

  it("tells several articles in a folder from no usable article", async () => {
    const reason = async (files: Array<File>) =>
      (await importMarkdown(files, upload(), origin)).error?.reason;
    expect(await reason([])).toBe("DOCUMENT_INVALID");
    expect(await reason([article("  ")])).toBe("DOCUMENT_INVALID");
    expect(await reason([article("one"), article("two")])).toBe(
      "SEVERAL_DOCUMENTS",
    );
  });

  describe("a document that is not UTF-8", () => {
    // "# 中文标题" saved as GBK: the bytes are not valid UTF-8.
    const gbk = new Uint8Array([
      0x23, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0xb1, 0xea, 0xcc, 0xe2, 0x0a, 0x0a,
      0xd5, 0xfd, 0xce, 0xc4, 0x0a,
    ]);
    const bytes = (data: Uint8Array<ArrayBuffer>) => new File([data], "gbk.md");

    it("is refused before any image is sent", async () => {
      const send = upload();
      const withImage = new Uint8Array([
        ...gbk,
        ...new TextEncoder().encode("\n![](https://a.example/a.png)\n"),
      ]);
      const result = await importMarkdown([bytes(withImage)], send, origin);
      expect(result.error).toEqual({ reason: "DOCUMENT_NOT_UTF8" });
      expect(result.data).toBeNull();
      expect(send).not.toHaveBeenCalled();
    });

    it("is judged after the number of articles", async () => {
      const reason = async (files: Array<File>) =>
        (await importMarkdown(files, upload(), origin)).error?.reason;
      expect(await reason([bytes(gbk), article("two")])).toBe(
        "SEVERAL_DOCUMENTS",
      );
      expect(await reason([new File([gbk], "gbk.txt")])).toBe(
        "DOCUMENT_INVALID",
      );
    });

    it("takes a UTF-8 byte order mark off the title and the body", async () => {
      const text = new TextEncoder().encode("# 中文标题\n\n正文");
      const file = bytes(new Uint8Array([0xef, 0xbb, 0xbf, ...text]));
      const result = await importMarkdown([file], upload(), origin);
      expect(result.data?.post.title).toBe("中文标题");
      expect(JSON.stringify(result.data?.post.contentJson)).not.toContain(
        "\uFEFF",
      );
      expect(result.data?.post.contentJson.content?.[0]).toMatchObject({
        content: [{ text: "正文" }],
      });
    });

    it("leaves UTF-8 without a mark as it is", async () => {
      const result = await importMarkdown(
        [bytes(new TextEncoder().encode("# 中文标题\n\n正文 ✓"))],
        upload(),
        origin,
      );
      expect(result.data?.post.title).toBe("中文标题");
    });
  });

  it.each([
    ["plain", "title: Hello world", "Hello world"],
    ["a trailing comment", "title: C# notes # draft", "C# notes"],
    ["a colon", "title: Hugo: a tour", "Hugo: a tour"],
    [
      "double quotes",
      String.raw`title: "Say \"hi\" # 1" # draft`,
      'Say "hi" # 1',
    ],
    ["single quotes", "title: 'It''s here'", "It's here"],
  ])(
    "takes the front matter title as the title: %s",
    async (_, line, title) => {
      for (const eol of ["\n", "\r\n"]) {
        const text = ["---", "date: 2024-01-01", line, "tags: [a]", "---"];
        const post = article(`\uFEFF${[...text, "", "Body"].join(eol)}`);
        const result = await importMarkdown([post], upload(), origin);
        expect(result.data?.post).toEqual({
          title,
          contentJson: {
            type: "doc",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "Body" }] },
            ],
          },
        });
      }
    },
  );

  it.each([
    "title: >\n  Folded",
    "title: |-\n  Kept",
    "title: [a, b]",
    "title:\n  - a",
    "title: one\n  two",
    'title: "open',
    "title: # nothing",
    "title:",
    "seo:\n  title: Nested",
    "subtitle: Other",
  ])(
    "falls back to the file name when the front matter holds %j",
    async (line) => {
      const post = article(`---\n${line}\n---\nBody`);
      const result = await importMarkdown([post], upload(), origin);
      expect(result.data?.post.title).toBe("Article");
    },
  );

  it("prefers a leading H1 to the front matter title", async () => {
    const post = article("---\ntitle: Front\n---\n# Heading\n\nBody");
    const result = await importMarkdown([post], upload(), origin);
    expect(result.data?.post.title).toBe("Heading");
  });

  it.each([
    ["the chosen folder", "site/img/a.png", "/img/a.png"],
    ["Hexo's source folder", "site/source/img/a.png", "/img/a.png"],
    ["Hugo's static folder", "site/static/images/a.png", "/images/a.png"],
  ])("finds a root path in %s", async (_, path, src) => {
    const post = at("site/source/_posts/Article.MD", article(`![](${src})`));
    const send = upload();
    const files = [post, png(path), png("site/other/b.png")];
    await importMarkdown(files, send, origin);
    expect(await sentContents(send)).toEqual([path]);
  });

  it("prefers the file at the chosen folder's root to one deeper", async () => {
    const post = at("site/Article.MD", article("![](/a.png)"));
    const send = upload();
    const files = [post, png("site/old/a.png"), png("site/a.png")];
    await importMarkdown(files, send, origin);
    expect(await sentContents(send)).toEqual(["site/a.png"]);
  });

  it.each([
    ["c#.png", "c#.png"],
    ["what?.png", "what?.png"],
    ["a%20#1.png", "a #1.png"],
    ["a.png?v=1", "a.png"],
    ["a.png#x", "a.png"],
  ])("finds the image %s stored as %s in a folder", async (src, name) => {
    for (const address of [src, `/img/${src}`]) {
      const send = upload();
      const post = at("site/img/Article.MD", article(`![](${address})`));
      await importMarkdown([post, png(`site/img/${name}`)], send, origin);
      expect(await sentContents(send)).toEqual([`site/img/${name}`]);
    }
  });

  it("prefers the address as written to the one without its query", async () => {
    const send = upload();
    const post = at("site/Article.MD", article("![](a.png#x.png)"));
    const files = [post, png("site/a.png"), png("site/a.png#x.png")];
    await importMarkdown(files, send, origin);
    expect(await sentContents(send)).toEqual(["site/a.png#x.png"]);
  });

  it("does not take an embedded image for a file at a root path", async () => {
    const send = upload();
    const embedded = "data:image/svg+xml,%3Csvg/%3E/img/a.png";
    const post = at(
      "site/Article.MD",
      article(`![](${embedded})\n\n![](/img/a.png)`),
    );
    expect(await importMarkdown([post], send, origin)).toEqual({
      data: null,
      error: { reason: "IMAGE_MISSING", src: "/img/a.png" },
    });
  });

  it("leaves a media library image that is not in the folder as it is", async () => {
    const send = upload();
    const src = "/images/existing.png";
    const post = at("site/Article.MD", article(`![](${src})`));
    const files = [post, png("site/images/other.png")];
    const { data } = await importMarkdown(files, send, origin);
    expect(data?.post.contentJson.content).toMatchObject([{ attrs: { src } }]);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends an image from a folder under its own file name", async () => {
    const send = upload();
    const post = at("site/Article.MD", article("![](assets/chart.png)"));
    await importMarkdown([post, png("site/assets/chart.png")], send, origin);
    const [sent] = (send.mock.calls as unknown as Array<[File]>)[0];
    // A browser puts this path, not the name, in the form it sends.
    expect(sent.webkitRelativePath).toBeFalsy();
    expect(sent).toMatchObject({ name: "chart.png", type: "image/png" });
    expect(await sent.text()).toBe("site/assets/chart.png");
  });

  it("names a root path that is in neither the folder nor the media library", async () => {
    for (const src of ["/img/a.png", "/images/2024/a.png"]) {
      const send = upload();
      const post = at("site/Article.MD", article(`![](${src})`));
      // Two files could be meant, so neither is.
      const files = [post, png("site/x/img/a.png"), png("site/y/img/a.png")];
      expect(await importMarkdown(files, send, origin)).toEqual({
        data: null,
        error: { reason: "IMAGE_MISSING", src },
      });
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("reads an address without a scheme as a remote image", async () => {
    const send = upload();
    const post = at("host/Article.MD", article("![](//host/a.png)"));
    await importMarkdown([post, png("host/a.png")], send, origin);
    expect(send).toHaveBeenCalledExactlyOnceWith("https://host/a.png");
  });

  it.each([
    ["100%.png", "100%.png"],
    ["a%20100%.png", "a 100%.png"],
    ["a%20b.png", "a%20b.png"],
  ])("finds the image %s stored as %s", async (src, name) => {
    const send = upload();
    const image = new File(["png"], name, { type: "image/png" });
    await importMarkdown([article(`![](${src})`), image], send, origin);
    expect(send).toHaveBeenCalledExactlyOnceWith(image);
  });
});
