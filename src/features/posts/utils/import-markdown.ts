import type { JSONContent } from "@tiptap/core";
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_FILE_SIZE,
  type MediaInvalidDetail,
} from "@/features/media/media.schema";
import {
  importedMediaName,
  normalizeImageType,
} from "@/features/media/utils/media.utils";
import { parseMarkdown } from "@/features/posts/editor/markdown/parse-markdown";
import { err, ok, type Result } from "@/lib/errors";
import { isPostTitleFormat, POST_TITLE_MAX_LENGTH } from "./post-fields";
import { isPostMarkdownImage, videoOfLine } from "./post-markdown";

type ImageSource = File | string;

/** Why a file is refused before it is sent. */
export type ImageProblem = Extract<
  MediaInvalidDetail,
  "TYPE_MISMATCH" | "EMPTY" | "TOO_LARGE"
>;

/** `src` is the address of the image as the article writes it. */
export type ImportMarkdownError =
  | { reason: "DOCUMENT_INVALID" }
  | { reason: "SEVERAL_DOCUMENTS" }
  | { reason: "DOCUMENT_NOT_UTF8" }
  | { reason: "IMAGE_MISSING"; src: string }
  | { reason: "IMAGE_REFUSED"; src: string; detail: ImageProblem }
  | { reason: "IMAGE_UPLOAD_FAILED"; src: string; cause: unknown };

export interface UnsavedImage {
  src: string;
  cause: unknown;
}

export interface ImportedMarkdown {
  post: { title: string; contentJson: JSONContent };
  /** Remote images the library did not take; the post shows them from afar. */
  unsavedImages: Array<UnsavedImage>;
}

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
  /** The embedded images read so far, by address, each to be sent once. */
  embedded: Map<string, File>;
  /** The chosen folder; empty when files were chosen. */
  root: string;
  /** The folder the post is in. */
  directory: string;
}

function findLocalImage(src: string, { files, root, directory }: ChosenFiles) {
  const written = src.replaceAll("\\", "/");
  const rooted = written.startsWith("/");
  // A `?` or `#` may be part of the file's name (`c#.png`) or start a query or
  // fragment, and a file can be named as its path is written, escapes and all.
  const paths = [written, written.replace(/[?#].*$/, "")].flatMap((path) => [
    decodePath(path),
    path,
  ]);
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
    const known = chosen.embedded.get(src);
    if (known) return known;
    // Data that cannot be read is an image of no type, refused as one.
    const blob = await fetch(src)
      .then((response) => response.blob())
      .catch(() => new Blob());
    const type = normalizeImageType(blob.type);
    const image = new File([blob], importedMediaName("", type), { type });
    chosen.embedded.set(src, image);
    return image;
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(src)) {
    return isPostMarkdownImage(src) ? new URL(src).href : undefined;
  }
  return findLocalImage(src, chosen);
}

/**
 * `file` without its path in the chosen folder, which a browser would send as
 * the file's name.
 */
function withoutFolder(file: File) {
  return file.webkitRelativePath
    ? new File([file], file.name, { type: file.type })
    : file;
}

function imageProblem(image: File): ImageProblem | undefined {
  if (!ACCEPTED_IMAGE_TYPES.includes(image.type)) return "TYPE_MISMATCH";
  if (!image.size) return "EMPTY";
  return image.size > MAX_FILE_SIZE ? "TOO_LARGE" : undefined;
}

export async function importMarkdown(
  files: Array<File>,
  upload: (source: ImageSource) => Promise<{ url: string }>,
  origin: string,
): Promise<Result<ImportedMarkdown, ImportMarkdownError>> {
  const documents = files.filter((file) => /\.md$/i.test(file.name));
  if (documents.length > 1) return err({ reason: "SEVERAL_DOCUMENTS" });
  const file = documents.at(0);
  if (!file) return err({ reason: "DOCUMENT_INVALID" });

  // `file.text()` would turn each byte that is not UTF-8 into U+FFFD and give a
  // garbled draft; a leading byte order mark is dropped by the decoder.
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return err({ reason: "DOCUMENT_NOT_UTF8" });
  }

  const { title: written, content } = parseMarkdown(text, {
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
    return err({ reason: "DOCUMENT_INVALID" });
  }

  const postPath = `/${file.webkitRelativePath || file.name}`;
  const chosen: ChosenFiles = {
    embedded: new Map(),
    files: new Map(
      files.map((item) => [`/${item.webkitRelativePath || item.name}`, item]),
    ),
    root: postPath.slice(0, Math.max(0, postPath.indexOf("/", 1))),
    directory: postPath.slice(0, postPath.lastIndexOf("/")),
  };
  const pending = new Map<ImageSource, Array<JSONContent>>();
  // Resolve every local reference before the first write to the library.
  for (const node of images(content)) {
    let src: string = node.attrs?.src ?? "";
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
    if (!source) {
      if (isMedia) continue;
      return err({ reason: "IMAGE_MISSING", src });
    }
    const detail =
      typeof source === "string" ? undefined : imageProblem(source);
    if (detail) return err({ reason: "IMAGE_REFUSED", src, detail });
    const group = pending.get(source) ?? [];
    group.push(node);
    pending.set(source, group);
  }
  const unsavedImages: Array<UnsavedImage> = [];
  for (const [source, nodes] of pending) {
    try {
      const { url } = await upload(
        typeof source === "string" ? source : withoutFolder(source),
      );
      for (const node of nodes) node.attrs = { ...node.attrs, src: url };
    } catch (cause) {
      const src: string = nodes[0].attrs?.src;
      // Only a remote image still has an address to show it from.
      if (typeof source !== "string") {
        return err({ reason: "IMAGE_UPLOAD_FAILED", src, cause });
      }
      unsavedImages.push({ src, cause });
    }
  }
  if (!content.length) content.push({ type: "paragraph" });
  return ok({
    post: { title, contentJson: { type: "doc", content } },
    unsavedImages,
  });
}
