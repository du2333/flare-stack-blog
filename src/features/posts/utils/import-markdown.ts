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

/** `path` from the root, with its `.` and `..` resolved. */
function normalizePath(path: string) {
  const parts: Array<string> = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/** `path` with its escapes decoded; a `%` that starts none stays (`100%.png`). */
function decodePath(path: string) {
  return path.replace(/(?:%[\da-f]{2})+/gi, (escaped) => {
    try {
      return decodeURIComponent(escaped);
    } catch {
      return escaped;
    }
  });
}

/** The chosen files by path, and where the post's own paths start from. */
interface ChosenFiles {
  files: Map<string, File>;
  /** The chosen folder; empty when files were chosen. */
  root: string;
  /** The folder the post is in. */
  directory: string;
}

function findLocalImage(src: string, { files, root, directory }: ChosenFiles) {
  const written = src.replaceAll("\\", "/").replace(/[?#].*$/, "");
  const rooted = written.startsWith("/");
  // A file can also be named as its path is written, escapes and all.
  const paths = [decodePath(written), written];
  for (const path of paths) {
    const file = files.get(
      normalizePath(`${rooted ? root : directory}/${path}`),
    );
    if (file) return file;
  }
  if (!rooted) return undefined;
  // Hexo serves source/ and Hugo static/ as the site's root, so the file may
  // be deeper; with two that fit there is no telling which one is meant.
  for (const path of paths) {
    const suffix = normalizePath(path);
    const matches = [...files].filter(([key]) => key.endsWith(suffix));
    if (matches.length === 1) return matches[0][1];
  }
  return undefined;
}

async function resolveImage(
  src: string,
  chosen: ChosenFiles,
): Promise<ImageSource | undefined> {
  if (/^data:image\//i.test(src)) {
    const known = chosen.files.get(src);
    if (known) return known;
    const blob = await (await fetch(src)).blob();
    const image = new File([blob], `image.${blob.type.split("/")[1]}`, {
      type: blob.type,
    });
    chosen.files.set(src, image);
    return image;
  }
  if (/^https?:/i.test(src)) return new URL(src).href;
  if (/^[a-z][a-z\d+.-]*:/i.test(src)) return undefined;
  return findLocalImage(src, chosen);
}

export async function importMarkdown(
  files: Array<File>,
  upload: (source: ImageSource) => Promise<{ url: string }>,
  origin: string,
) {
  const documents = files.filter((file) => /\.md$/i.test(file.name));
  const [file] = documents;
  if (documents.length !== 1) return { error: "document" } as const;

  const { title: written, content } = parseMarkdown(await file.text(), {
    extractTitle: true,
    acceptsImage: () => true,
    headings: "keep",
    autolinkLine: videoOfLine,
  });
  const title = written || file.name.slice(0, -3).trim();
  if (
    (!written && !content.length) ||
    !title ||
    title.length > POST_TITLE_MAX_LENGTH ||
    !isPostTitleFormat(title)
  ) {
    return { error: "document" } as const;
  }

  const postPath = `/${file.webkitRelativePath || file.name}`;
  const chosen: ChosenFiles = {
    files: new Map(
      files.map((item) => [`/${item.webkitRelativePath || item.name}`, item]),
    ),
    root: postPath.slice(0, Math.max(0, postPath.indexOf("/", 1))),
    directory: postPath.slice(0, postPath.lastIndexOf("/")),
  };
  const pending = new Map<ImageSource, Array<JSONContent>>();
  let src = "";
  try {
    // Resolve every local reference before the first write to the library.
    for (const node of images(content)) {
      src = node.attrs?.src ?? "";
      if (src.startsWith("//")) {
        // Only a page gives such an address its scheme; a stored body has none.
        src = `https:${src}`;
        node.attrs = { ...node.attrs, src };
      }
      const own = src.startsWith(`${origin}/`);
      const path = own ? src.slice(origin.length) : src;
      const isMedia = path.startsWith("/images/") && isPostMarkdownImage(path);
      if (own && isMedia) continue;
      const source = await resolveImage(src, chosen);
      if (!source && isMedia) continue;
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
