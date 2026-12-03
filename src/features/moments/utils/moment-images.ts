import type {
  MomentAttachment,
  MomentImageAttachment,
  MomentVideoAttachment,
} from "@/features/moments/schema/moments.schema";
import type {
  DirectVideo,
  VideoSource,
} from "@/features/posts/utils/video-source";
import {
  directVideoOf,
  videoCoverUrl,
  videoMetaOf,
  videoPageUrl,
  videoSourceOf,
  videoThumbnailUrl,
} from "@/features/posts/utils/video-source";
import type { MomentVideo } from "@/lib/db/schema";

/** Tiles a Moment's grid shows; the rest open in the lightbox only. */
export const MOMENT_GRID_IMAGES_MAX = 9;

export interface MomentImageLayout {
  /** Columns of the grid: 1 is one large image keeping its ratio. */
  columns: 1 | 2 | 3;
  /** Tiles drawn in the grid. */
  shown: number;
  /** Attachments past the grid, counted as +N on the last tile drawn. */
  more: number;
}

/**
 * How `count` attachments are laid out: one large, two to four in two
 * columns, five to nine in three, and past nine the first nine with the rest
 * counted. Images and videos count alike.
 */
export function momentImageLayout(count: number): MomentImageLayout {
  const shown = Math.min(count, MOMENT_GRID_IMAGES_MAX);
  const columns = shown <= 1 ? 1 : shown <= 4 ? 2 : 3;
  return { columns, shown, more: count - shown };
}

/** Fallback ratio of a single image whose size is unknown. */
export const MOMENT_IMAGE_FALLBACK_RATIO = "4 / 3";

export interface SingleImageBox {
  /** Reserves the final box before the image loads. */
  style: { aspectRatio: string; width: string };
  /** Whether the real ratio is known; unknown ones sit in a 4:3 box. */
  known: boolean;
}

/**
 * The box a lone image occupies, set before it loads so the card does not
 * grow when it arrives. Known sizes keep their ratio, capped at `maxHeight`
 * (a CSS length), the container width and the natural width (never upscaled); unknown sizes take the container
 * width as a 4:3 box, the image contained inside it.
 */
export function singleImageBox(
  width: number | null | undefined,
  height: number | null | undefined,
  maxHeight: string,
): SingleImageBox {
  if (!width || !height || width < 0 || height < 0) {
    return {
      style: { aspectRatio: MOMENT_IMAGE_FALLBACK_RATIO, width: "100%" },
      known: false,
    };
  }
  return {
    style: {
      aspectRatio: `${width} / ${height}`,
      width: `min(100%, calc(${maxHeight} * ${width} / ${height}), ${width}px)`,
    },
    known: true,
  };
}

/** What a grid tile or a thumbnail shows for a video. */
export interface MomentVideoTile {
  /** Set for Bilibili and YouTube. */
  source: VideoSource | null;
  /** Set for a Direct Video. */
  direct: DirectVideo | null;
  /**
   * Where the tile goes before the lightbox takes it over: the video's page
   * on its site, or a Direct Video's file.
   */
  href: string;
  /**
   * Its picture: Bilibili's cover cropped to 16:9 at `coverWidth`, YouTube's
   * still without bars, a Direct Video's poster; null when it has none.
   */
  cover: string | null;
  /**
   * A Direct Video without a poster: its file, addressed at its start, so a
   * `<video>` that loads only metadata shows the first frame.
   */
  firstFrame: string | null;
  title: string | null;
  /** Seconds, when known. */
  duration: number | null;
}

/**
 * `video` as a tile, or null when no player can read it (a Moment's inline
 * player shows nothing for such a video either).
 */
export function momentVideoTile(
  video: MomentVideo,
  coverWidth: number,
): MomentVideoTile | null {
  const source = videoSourceOf(video);
  if (source) {
    const meta = videoMetaOf(video);
    return {
      source,
      direct: null,
      href: videoPageUrl(source),
      cover: meta.cover
        ? videoCoverUrl(meta.cover, coverWidth)
        : videoThumbnailUrl(source, "medium"),
      firstFrame: null,
      title: meta.title,
      duration: meta.duration,
    };
  }
  const direct = directVideoOf(video);
  if (!direct) return null;
  return {
    source: null,
    direct,
    href: direct.src,
    cover: direct.cover,
    // `#t=` makes Safari draw the frame; others draw the first one anyway.
    firstFrame: direct.cover
      ? null
      : direct.src.includes("#")
        ? direct.src
        : `${direct.src}#t=0.1`,
    title: direct.title,
    duration: direct.duration,
  };
}

/** One attachment as the grid and the lightbox show it. */
export type MomentTile =
  | { type: "image"; image: MomentImageAttachment }
  | {
      type: "video";
      video: MomentVideoAttachment;
      tile: MomentVideoTile;
    };

/**
 * The attachments a reader sees, in order: every image, and every video a
 * player can read.
 */
export function momentTiles(
  attachments: ReadonlyArray<MomentAttachment>,
  coverWidth: number,
): Array<MomentTile> {
  const tiles: Array<MomentTile> = [];
  for (const attachment of attachments) {
    if (attachment.type === "image") {
      tiles.push({ type: "image", image: attachment });
      continue;
    }
    const tile = momentVideoTile(attachment, coverWidth);
    if (tile) tiles.push({ type: "video", video: attachment, tile });
  }
  return tiles;
}
