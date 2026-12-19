import type { JSONContent } from "@tiptap/core";
import {
  AUTOLINK_FLAG,
  getMarkdownManager,
} from "@/features/posts/editor/markdown/markdown-manager";

const MIN_HEADING_LEVEL = 2;
const MAX_HEADING_LEVEL = 4;

const FRONT_MATTER = /^﻿?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/**
 * A top-level `title:` with its value on the same line; a value that goes on
 * in an indented line is not one.
 */
const TITLE_LINE = /^title[ \t]*:[ \t]+(\S.*)$(?!\r?\n[ \t]+\S)/m;
const DOUBLE_QUOTED = /^("(?:[^"\\]|\\.)*")(?:[ \t]+#.*|[ \t]*)$/;
const SINGLE_QUOTED = /^'((?:[^']|'')*)'(?:[ \t]+#.*|[ \t]*)$/;
/** What starts a list, a block scalar, an alias or another YAML construct. */
const NOT_PLAIN = /^(?:["'[\]{}|>&*!%@`,#]|[-?:](?:[ \t]|$)|~$)/;

/**
 * The one front matter field that is read, without a YAML parser: a title
 * written any other way than these three counts as none.
 */
function frontMatterTitle(markdown: string): string | undefined {
  const block = FRONT_MATTER.exec(markdown)?.[0] ?? "";
  const value = TITLE_LINE.exec(block)?.[1];
  if (!value) return undefined;
  const double = DOUBLE_QUOTED.exec(value);
  if (double) {
    try {
      // JSON has the escapes a title uses; YAML's others are not worth a table.
      return String(JSON.parse(double[1])).trim();
    } catch {
      return undefined;
    }
  }
  const single = SINGLE_QUOTED.exec(value);
  if (single) return single[1].replaceAll("''", "'").trim();
  if (NOT_PLAIN.test(value)) return undefined;
  return value.replace(/[ \t]+#.*$/, "").trim();
}

export interface ParseMarkdownOptions {
  /**
   * Use a leading H1, or else the front matter's title, as the post title. The
   * H1 leaves the body before heading levels are adjusted.
   */
  extractTitle?: boolean;
  /** Whether an image may stay an image; the others are kept as text. */
  acceptsImage: (src: string) => boolean;
  /**
   * `fit` moves every heading so the highest is H2, as for a paste of a
   * document with its own title. `keep` lowers them one level only when
   * there is an H1, so H2 to H4 come back as they were written.
   */
  headings: "fit" | "keep";
  /**
   * What a paragraph holding nothing but an autolink, a bare address or one
   * in `<>`, becomes, given the address as written; null keeps the
   * paragraph. A `[text](address)` link is never one, and a list item's
   * opening paragraph stays. Without it every such paragraph stays.
   */
  autolinkLine?: (text: string) => JSONContent | null;
}

export interface ParsedMarkdown {
  title?: string;
  content: Array<JSONContent>;
  /** Sources of the refused images, kept as `![alt](src)` text. */
  refusedImages: Array<string>;
}

function imageAsText(node: JSONContent): JSONContent {
  const alt = node.attrs?.alt ?? "";
  const src = node.attrs?.src ?? "";
  return { type: "text", text: `![${alt}](${src})` };
}

function minHeadingLevel(nodes: Array<JSONContent>): number {
  return nodes.reduce((min, node) => {
    const own =
      node.type === "heading"
        ? (node.attrs?.level ?? min)
        : Number.POSITIVE_INFINITY;
    return Math.min(min, own, minHeadingLevel(node.content ?? []));
  }, Number.POSITIVE_INFINITY);
}

interface NormalizeContext {
  acceptsImage: (src: string) => boolean;
  autolinkLine?: (text: string) => JSONContent | null;
  headingOffset: number;
  refusedImages: Array<string>;
}

function acceptImage(node: JSONContent, context: NormalizeContext) {
  const src = node.attrs?.src ?? "";
  if (context.acceptsImage(src)) return true;
  context.refusedImages.push(src);
  return false;
}

function normalizeInline(
  nodes: Array<JSONContent>,
  context: NormalizeContext,
): Array<JSONContent> {
  return nodes.map((node) => {
    if (node.type !== "image") return node;
    acceptImage(node, context);
    return imageAsText(node);
  });
}

/** Images are blocks in the editor, so a paragraph splits around them. */
function splitParagraph(
  paragraph: JSONContent,
  context: NormalizeContext,
): Array<JSONContent> {
  const content = paragraph.content ?? [];
  if (!content.some((node) => node.type === "image")) return [paragraph];

  const blocks: Array<JSONContent> = [];
  let run: Array<JSONContent> = [];
  const flush = () => {
    if (run.some((node) => node.type !== "text" || node.text?.trim())) {
      blocks.push({ ...paragraph, content: run });
    }
    run = [];
  };

  for (const node of content) {
    if (node.type !== "image") {
      run.push(node);
    } else if (acceptImage(node, context)) {
      flush();
      blocks.push(node);
    } else {
      run.push(imageAsText(node));
    }
  }
  flush();
  return blocks;
}

function isAutolink(mark: { type: string; attrs?: Record<string, unknown> }) {
  return mark.type === "link" && mark.attrs?.[AUTOLINK_FLAG] === true;
}

/** The address of a paragraph that holds nothing but an autolink. */
function autolinkLineText(paragraph: JSONContent): string | null {
  const [only, ...rest] = paragraph.content ?? [];
  if (!only || rest.length > 0 || only.type !== "text") return null;
  const marks = only.marks ?? [];
  return marks.length === 1 && isAutolink(marks[0]) ? (only.text ?? "") : null;
}

function normalizeBlocks(
  blocks: Array<JSONContent>,
  context: NormalizeContext,
  parentType?: string,
): Array<JSONContent> {
  return blocks.flatMap((block, index): Array<JSONContent> => {
    switch (block.type) {
      case "image":
        if (acceptImage(block, context)) return [block];
        return [{ type: "paragraph", content: [imageAsText(block)] }];
      case "paragraph": {
        const text =
          parentType === "listItem" && index === 0
            ? null
            : autolinkLineText(block);
        const line = text === null ? null : context.autolinkLine?.(text);
        return line ? [line] : splitParagraph(block, context);
      }
      case "heading": {
        const level =
          (block.attrs?.level ?? MIN_HEADING_LEVEL) + context.headingOffset;
        return [
          {
            ...block,
            attrs: {
              ...block.attrs,
              level: Math.min(
                Math.max(level, MIN_HEADING_LEVEL),
                MAX_HEADING_LEVEL,
              ),
            },
            content: normalizeInline(block.content ?? [], context),
          },
        ];
      }
      case "codeBlock":
        return [block];
      default: {
        if (!block.content) return [block];
        const content = normalizeBlocks(block.content, context, block.type);
        if (block.type === "listItem" && content[0]?.type !== "paragraph") {
          content.unshift({ type: "paragraph" });
        }
        return [{ ...block, content }];
      }
    }
  });
}

/** `nodes` with the autolink flag gone from their links. */
function withoutAutolinkFlags(nodes: Array<JSONContent>): Array<JSONContent> {
  return nodes.map((node) => {
    const next = { ...node };
    if (node.marks?.some(isAutolink)) {
      next.marks = node.marks.map((mark) => {
        if (!isAutolink(mark)) return mark;
        const { [AUTOLINK_FLAG]: _flag, ...attrs } = mark.attrs ?? {};
        return { ...mark, attrs };
      });
    }
    if (node.content) next.content = withoutAutolinkFlags(node.content);
    return next;
  });
}

function headingOffset(
  minLevel: number,
  headings: ParseMarkdownOptions["headings"],
) {
  if (!Number.isFinite(minLevel)) return 0;
  if (headings === "fit") return MIN_HEADING_LEVEL - minLevel;
  return minLevel < MIN_HEADING_LEVEL ? MIN_HEADING_LEVEL - minLevel : 0;
}

/**
 * Markdown as editor content: front matter is dropped, headings stay within
 * H2 to H4, images become blocks of their own, and what the editor has no
 * node for (task lists, footnotes, HTML it does not know) is kept as text.
 */
export function parseMarkdown(
  markdown: string,
  options: ParseMarkdownOptions,
): ParsedMarkdown {
  const parsed = getMarkdownManager().parse(markdown.replace(FRONT_MATTER, ""));
  const content = parsed.content ?? [];
  const first = content[0];
  const heading =
    options.extractTitle &&
    first?.type === "heading" &&
    first.attrs?.level === 1
      ? first.content
          ?.map((node) => node.text ?? node.attrs?.alt)
          .join("")
          .trim()
      : undefined;
  if (heading) content.shift();
  const title =
    heading || (options.extractTitle ? frontMatterTitle(markdown) : undefined);
  const context: NormalizeContext = {
    acceptsImage: options.acceptsImage,
    autolinkLine: options.autolinkLine,
    headingOffset: headingOffset(minHeadingLevel(content), options.headings),
    refusedImages: [],
  };

  return {
    ...(title && { title }),
    content: withoutAutolinkFlags(normalizeBlocks(content, context)),
    refusedImages: context.refusedImages,
  };
}
