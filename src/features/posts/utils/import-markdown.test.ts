import { describe, expect, it, vi } from "vitest";
import { importMarkdown } from "./import-markdown";

const origin = "https://blog.example";
const upload = () => vi.fn(async () => ({ url: "/images/saved.png?v=1" }));

function article(text: string) {
  return new File([text], "Article.MD");
}

describe("Markdown file import", () => {
  it("resolves nested files relative to the post and uploads each image once", async () => {
    const post = article(
      "---\r\nlayout: post\r\n---\r\n# My **post**\n\n## Section\n\n![first](../img/a%20b.png)\n\n> ![second][ref]\n\n[ref]: ../img/a%20b.png",
    );
    const image = new File(["png"], "a b.png", { type: "image/png" });
    Object.defineProperty(post, "webkitRelativePath", {
      value: "root/docs/Article.MD",
    });
    Object.defineProperty(image, "webkitRelativePath", {
      value: "root/img/a b.png",
    });
    const send = upload();
    const result = await importMarkdown([post, image], send, origin);
    expect(send).toHaveBeenCalledExactlyOnceWith(image);
    expect(result.data).toMatchObject({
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
    expect(result.data?.title).toBe("Article");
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
      error: "image",
      src: "missing.png",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("returns no draft when an upload fails", async () => {
    const send = upload().mockRejectedValue(new Error("upload failed"));
    const post = article("![](https://example.org/a.png)");
    expect(await importMarkdown([post], send, origin)).toEqual({
      error: "image",
      src: "https://example.org/a.png",
    });
  });

  it("rejects empty documents and ambiguous folders", async () => {
    for (const files of [
      [],
      [article("  ")],
      [article("one"), article("two")],
    ]) {
      expect(await importMarkdown(files, upload(), origin)).toEqual({
        error: "document",
      });
    }
  });
});
