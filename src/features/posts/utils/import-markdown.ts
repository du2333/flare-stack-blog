import type { JSONContent } from "@tiptap/core";
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_FILE_SIZE,
} from "@/features/media/media.schema";
import { parseMarkdown } from "@/features/posts/editor/markdown/parse-markdown";
import { isPostTitleFormat, POST_TITLE_MAX_LENGTH } from "./post-fields";
import { isPostMarkdownImage, videoOfLine } from "./post-markdown";

type ImageSource = File | string;

function* images(nodes: Array<JSONContent>): Generator<JSONContent> {
  for (const node of nodes) {
    if (node.type === "image") yield node;
    if (node.content) yield* images(node.content);
  }
}

async function resolveImage(src: string, base: URL, files: Map<string, File>) {
  if (/^data:image\//i.test(src)) {
    if (files.has(src)) return files.get(src);
    const blob = await (await fetch(src)).blob();
    const image = new File([blob], `image.${blob.type.split("/")[1]}`, {
      type: blob.type,
    });
    files.set(src, image);
    return image;
  }
  const url = new URL(src.replaceAll("\\", "/"), base);
  if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  if (url.protocol === "local:")
    return files.get(decodeURIComponent(url.pathname));
}

export async function importMarkdown(
  files: Array<File>,
  upload: (source: ImageSource) => Promise<{ url: string }>,
  origin: string,
) {
  const documents = files.filter((file) => /\.md$/i.test(file.name));
  const [file] = documents;
  if (documents.length !== 1) return { error: "document" } as const;

  const { title: heading, content } = parseMarkdown(await file.text(), {
    extractTitle: true,
    acceptsImage: () => true,
    headings: "keep",
    autolinkLine: videoOfLine,
  });
  const title = heading || file.name.slice(0, -3).trim();
  if (
    (!heading && !content.length) ||
    !title ||
    title.length > POST_TITLE_MAX_LENGTH ||
    !isPostTitleFormat(title)
  ) {
    return { error: "document" } as const;
  }

  const local = new Map(
    files.map((item) => [`/${item.webkitRelativePath || item.name}`, item]),
  );
  const base = new URL("local:///");
  base.pathname = file.webkitRelativePath || file.name;
  const pending = new Map<ImageSource, Array<JSONContent>>();
  let src = "";
  try {
    // Resolve every local reference before the first write to the library.
    for (const node of images(content)) {
      src = node.attrs?.src ?? "";
      const path = src.startsWith(`${origin}/`)
        ? src.slice(origin.length)
        : src;
      if (path.startsWith("/images/") && isPostMarkdownImage(path)) continue;
      const source = await resolveImage(src, base, local);
      if (
        !source ||
        (typeof source !== "string" &&
          (!ACCEPTED_IMAGE_TYPES.includes(source.type) ||
            !source.size ||
            source.size > MAX_FILE_SIZE))
      ) {
        return { error: "image", src } as const;
      }
      const group = pending.get(source) ?? [];
      group.push(node);
      pending.set(source, group);
    }
    for (const [source, nodes] of pending) {
      src = nodes[0].attrs?.src;
      const { url } = await upload(source);
      for (const node of nodes) node.attrs = { ...node.attrs, src: url };
    }
  } catch {
    return { error: "image", src } as const;
  }
  if (!content.length) content.push({ type: "paragraph" });
  return { data: { title, contentJson: { type: "doc", content } } };
}
