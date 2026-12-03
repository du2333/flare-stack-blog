import { Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MOMENT_VIDEO_TILE_ATTRIBUTE,
  momentVideoLightbox,
} from "@/features/moments/components/moment-lightbox";
import { MomentVideo } from "@/features/moments/components/moment-video";
import type { MomentAttachment } from "@/features/moments/schema/moments.schema";
import type {
  MomentTile,
  MomentVideoTile,
} from "@/features/moments/utils/moment-tiles";
import {
  momentGridLayout,
  momentTiles,
  singleImageBox,
} from "@/features/moments/utils/moment-tiles";
import {
  getPublicImageSrc,
  getPublicImageSrcSet,
} from "@/features/media/utils/media.utils";
import { usePhotoSwipeGallery } from "@/features/posts/components/content/photo-swipe";
import { videoProviderName } from "@/features/posts/components/content/video-embed";
import { zoomableImageLinkProps } from "@/features/posts/components/content/zoomable-image";
import { formatVideoDuration } from "@/features/posts/utils/video-source";
import { cn } from "@/lib/utils";
import { m } from "@/paraglide/messages";

const LINK_CLASS =
  "relative block select-none overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--theme-accent)";

/** Bilibili covers are cut for a tile at most this many pixels wide. */
const TILE_COVER_WIDTH = 640;
const TILE_IMAGE_WIDTH = 400;

/** What a video tile's link is called: what opening it does. */
export function videoTileLabel(tile: MomentVideoTile) {
  if (tile.source) {
    const provider = videoProviderName(tile.source.provider);
    return tile.title
      ? m.post_video_play_title({ provider, title: tile.title })
      : m.post_video_play({ provider });
  }
  return tile.title
    ? m.post_video_play_direct_title({ title: tile.title })
    : m.post_video_play_direct();
}

/**
 * A Moment's images and videos, in its order. One image is shown large
 * keeping its ratio, one video as its player; two or more make one grid,
 * two to four in two columns, five to nine in three, and past nine the first
 * nine with +N on the ninth. Any tile opens the lightbox over the whole
 * list at that attachment, the ones past nine included, which sit hidden in
 * the gallery; a video plays there. Every tile is a link that works before
 * the page hydrates: an image's file, a video's page or a Direct Video's file.
 */
export function MomentMedia({
  momentId,
  attachments,
}: {
  momentId: number;
  attachments: ReadonlyArray<MomentAttachment>;
}) {
  const tiles = momentTiles(attachments, TILE_COVER_WIDTH);
  const galleryRef = useRef<HTMLDivElement>(null);
  const tilesRef = useRef(tiles);
  useEffect(() => {
    tilesRef.current = tiles;
  });
  const hasVideo = tiles.some((tile) => tile.type === "video");
  const extend = useMemo(
    () =>
      hasVideo
        ? momentVideoLightbox((index) => {
            const tile = tilesRef.current[index];
            return tile?.type === "video" ? tile.video : undefined;
          })
        : undefined,
    [hasVideo],
  );
  // Rebinds whenever the list changes: an edit in place can turn a lone
  // video (no gallery element) into a grid, or the grid into one video.
  const galleryKey = `${momentId}:${tiles.map(tileKey).join(",")}`;
  usePhotoSwipeGallery(galleryRef, galleryKey, extend);

  const [first] = tiles;
  if (!first) return null;
  if (tiles.length === 1 && first.type === "video") {
    return <MomentVideo video={first.video} />;
  }
  const { columns, shown, more } = momentGridLayout(tiles.length);

  return (
    <div ref={galleryRef}>
      {first.type === "image" && tiles.length === 1 ? (
        <SingleImage image={first.image} alt={imageAlt(0, 1)} />
      ) : (
        <div
          className={cn(
            "grid max-w-xl gap-1.5",
            columns === 2 ? "grid-cols-2" : "grid-cols-3",
          )}
        >
          {tiles.slice(0, shown).map((tile, index) => (
            <GridTile
              key={tileKey(tile, index)}
              tile={tile}
              index={index}
              count={tiles.length}
              columns={columns === 2 ? 2 : 3}
              more={more > 0 && index === shown - 1 ? more : 0}
            />
          ))}
        </div>
      )}
      {/* The attachments past the grid: in the gallery for the lightbox, not on the page. */}
      {tiles.slice(shown).map((tile, offset) => {
        const index = shown + offset;
        return tile.type === "image" ? (
          <a
            key={tileKey(tile, index)}
            {...zoomableImageLinkProps(
              tile.image.url,
              tile.image.width,
              tile.image.height,
            )}
            hidden
            target="_blank"
            rel="noreferrer"
          >
            {imageAlt(index, tiles.length)}
          </a>
        ) : (
          <a
            key={tileKey(tile, index)}
            href={tile.tile.href}
            {...{ [MOMENT_VIDEO_TILE_ATTRIBUTE]: index }}
            hidden
            target="_blank"
            rel="noreferrer"
          >
            {videoTileLabel(tile.tile)}
          </a>
        );
      })}
    </div>
  );
}

function tileKey(tile: MomentTile, index: number) {
  return tile.type === "image"
    ? `image-${tile.image.key}`
    : `video-${index}-${tile.tile.href}`;
}

function imageAlt(index: number, count: number) {
  return m.moments_image_alt({ index: index + 1, count });
}

function SingleImage({
  image,
  alt,
}: {
  image: Extract<MomentTile, { type: "image" }>["image"];
  alt: string;
}) {
  const single = singleImageBox(image.width, image.height, "24rem");
  return (
    <a
      {...zoomableImageLinkProps(image.url, image.width, image.height)}
      target="_blank"
      rel="noreferrer"
      style={single.style}
      className={cn(
        LINK_CLASS,
        "max-w-full cursor-zoom-in rounded-xl bg-(--theme-tonal-bg)",
        !single.known && "max-w-xl",
      )}
    >
      <img
        src={getPublicImageSrc(image.url, 800)}
        srcSet={getPublicImageSrcSet(image.url, [800, 1600])}
        sizes="(min-width: 768px) 40rem, 100vw"
        alt={alt}
        width={image.width ?? undefined}
        height={image.height ?? undefined}
        loading="lazy"
        decoding="async"
        className="block size-full object-contain"
      />
    </a>
  );
}

function GridTile({
  tile,
  index,
  count,
  columns,
  more,
}: {
  tile: MomentTile;
  index: number;
  count: number;
  columns: 2 | 3;
  /** Attachments past the grid, counted on this tile; 0 when none. */
  more: number;
}) {
  const box = columns === 2 ? "aspect-4/3" : "aspect-square";
  const sizes =
    columns === 2
      ? "(min-width: 768px) 20rem, 50vw"
      : "(min-width: 768px) 13rem, 33vw";
  const viewAll = more > 0 ? m.moments_media_view_all({ count }) : undefined;
  const cover = more > 0 ? <MoreCover more={more} /> : null;

  if (tile.type === "image") {
    const { image } = tile;
    return (
      <a
        {...zoomableImageLinkProps(image.url, image.width, image.height)}
        target="_blank"
        rel="noreferrer"
        aria-label={viewAll}
        className={cn(LINK_CLASS, "group cursor-zoom-in", box)}
      >
        <img
          src={getPublicImageSrc(image.url, TILE_IMAGE_WIDTH)}
          srcSet={getPublicImageSrcSet(image.url, [
            TILE_IMAGE_WIDTH,
            TILE_IMAGE_WIDTH * 2,
          ])}
          sizes={sizes}
          alt={imageAlt(index, count)}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        {cover}
      </a>
    );
  }

  const video = tile.tile;
  return (
    <a
      href={video.href}
      {...{ [MOMENT_VIDEO_TILE_ATTRIBUTE]: index }}
      target="_blank"
      rel="noreferrer"
      aria-label={viewAll ?? videoTileLabel(video)}
      className={cn(LINK_CLASS, "group cursor-pointer bg-neutral-800", box)}
    >
      {video.cover ? (
        <img
          src={video.cover}
          alt=""
          loading="lazy"
          decoding="async"
          // Bilibili's image CDN refuses other sites' referrers, and a
          // Direct Video's poster host has no business learning the page.
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : video.firstFrame ? (
        <FirstFrame src={video.firstFrame} />
      ) : null}
      <span
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center"
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform group-hover:scale-110">
          <Play className="ml-0.5 size-4" fill="currentColor" strokeWidth={0} />
        </span>
      </span>
      {video.duration ? (
        <span
          aria-hidden="true"
          className="absolute right-1.5 bottom-1.5 rounded bg-black/55 px-1.5 py-0.5 text-xs leading-4 font-medium text-white tabular-nums"
        >
          {formatVideoDuration(video.duration)}
        </span>
      ) : null}
      {cover}
    </a>
  );
}

function MoreCover({ more }: { more: number }) {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-0 flex items-center justify-center bg-black/55 text-2xl font-bold text-white"
    >
      +{more}
    </span>
  );
}

/**
 * A Direct Video without a poster: the file's first frame, loading only
 * its metadata; the plain tile when the file does not load.
 */
function FirstFrame({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  // An error before hydration fired with no handler attached yet.
  useEffect(() => {
    if (ref.current?.error) setFailed(true);
  }, []);
  if (failed) return null;
  return (
    <video
      ref={ref}
      src={src}
      preload="metadata"
      muted
      playsInline
      disablePictureInPicture
      tabIndex={-1}
      aria-hidden="true"
      onError={() => setFailed(true)}
      className="pointer-events-none absolute inset-0 size-full object-cover"
    />
  );
}
