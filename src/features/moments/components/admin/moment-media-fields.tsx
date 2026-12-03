import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Pencil,
  Play,
  X,
} from "lucide-react";
import type { DragEvent } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { FloatingPopover } from "@/components/ui/floating-popover";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { ImageSourcePicker } from "@/features/media/components/media-library/components";
import type { ImageSourceTab } from "@/features/media/components/media-library/components/image-source-picker";
import type { useMediaPicker } from "@/features/media/components/media-library/hooks";
import type { MediaAsset } from "@/features/media/components/media-library/types";
import { getPublicImageSrc } from "@/features/media/utils/media.utils";
import type { MomentImage } from "@/features/moments/schema/moments.schema";
import { MOMENT_ATTACHMENTS_MAX } from "@/features/moments/utils/moment-rules";
import { videoProviderName } from "@/features/posts/components/content/video-embed";
import type { ResolveDirectVideo } from "@/features/posts/editor/extensions/video/use-direct-video-lookup";
import { VideoEditorPanel } from "@/features/posts/editor/extensions/video/video-editor-panel";
import type {
  DirectVideo,
  VideoSource,
} from "@/features/posts/utils/video-source";
import {
  videoCoverUrl,
  videoPageUrl,
  videoThumbnailUrl,
} from "@/features/posts/utils/video-source";
import { orpcClient } from "@/lib/orpc";
import { cn } from "@/lib/utils";
import { m } from "@/paraglide/messages";
import type {
  DraftAttachment,
  DraftVideo,
  ReadableDraftVideo,
  StripItem,
} from "./moment-draft";
import { tileKeys } from "./moment-draft";

/** A Media item, library or just uploaded, as an image of a Moment. */
export function momentImageOf(asset: MomentImage): MomentImage {
  return {
    key: asset.key,
    url: asset.url,
    width: asset.width,
    height: asset.height,
  };
}

/** Where an upload is: waiting for its turn or sending. */
export type UploadState = "queued" | "uploading";

/** Marks a drag of one of the strip's own tiles; dropped files carry no such type. */
const MOMENT_TILE_DRAG_TYPE = "application/x-moment-attachment";

const TILE_BUTTON_CLASS =
  "size-6 bg-black/45 text-white hover:bg-black/60 hover:text-white";

/** The last part of an address, which tells one file from another. */
function addressTail(address: string) {
  try {
    const url = new URL(address);
    const last = url.pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : url.hostname;
  } catch {
    return address;
  }
}

/**
 * What a video tile shows of a video: its still and the name to tell it by,
 * its title or, until the server has looked one up, a short form of its
 * address (the provider and the video, or the file).
 */
function videoTileOf(video: DraftVideo) {
  if (video.kind === "unreadable") {
    return {
      thumbnail: null,
      title: m.moment_admin_attachment_video_unreadable(),
    };
  }
  if (video.kind === "provider") {
    const { source, meta } = video;
    return {
      thumbnail: meta.cover
        ? videoCoverUrl(meta.cover, 240)
        : videoThumbnailUrl(source),
      title:
        meta.title ?? `${videoProviderName(source.provider)} ${source.videoId}`,
    };
  }
  const { video: direct } = video;
  return {
    thumbnail: direct.cover,
    title: direct.title ?? addressTail(direct.pageUrl ?? direct.src),
  };
}

/** What names an item to a screen reader: its place and kind. */
function itemName(item: DraftAttachment, index: number) {
  return item.type === "image"
    ? m.moment_admin_attachment_image_name({ index: index + 1 })
    : m.moment_admin_attachment_video_name({
        index: index + 1,
        title: videoTileOf(item.video).title,
      });
}

/**
 * The draft's attachments as one strip, in the order the Moment will show
 * them: images and videos as tiles of one size. A video tile carries its
 * still, a play mark and its title or address; a file still uploading holds
 * its place with its own state. A tile is dragged to where it should be, or
 * moved a place at a time with the buttons on it, past tiles of the other
 * kind too, and each tile has its own remove button. A video tile that can
 * be read also opens the video panel, filled with it: by a click on the tile
 * or by the edit button on it.
 */
export function MomentAttachmentStrip({
  items,
  uploads,
  disabled,
  onRemove,
  onMove,
  onEditVideo,
}: {
  items: ReadonlyArray<StripItem>;
  /** The state of each upload still under way, by the id its place has. */
  uploads: ReadonlyMap<number, UploadState>;
  disabled: boolean;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
  /** Asks to change the video at `index`; `tile` is where to anchor the panel. */
  onEditVideo: (index: number, tile: HTMLElement) => void;
}) {
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const listRef = useRef<HTMLUListElement>(null);
  // Which move button had focus, to give it back once the tile has moved.
  const refocus = useRef<{
    key: string;
    direction: "earlier" | "later";
  } | null>(null);
  const keys = tileKeys(items);

  useLayoutEffect(() => {
    const request = refocus.current;
    if (!request) return;
    refocus.current = null;
    const tile = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? [],
    ).find((element) => element.dataset.tile === request.key);
    const move = (direction: string) =>
      tile?.querySelector<HTMLButtonElement>(
        `[data-move="${direction}"]:not(:disabled)`,
      );
    (
      move(request.direction) ??
      move(request.direction === "earlier" ? "later" : "earlier")
    )?.focus();
  });

  const moveBy = (index: number, step: -1 | 1) => {
    const to = index + step;
    refocus.current = {
      key: keys[index],
      direction: step < 0 ? "earlier" : "later",
    };
    setAnnouncement(m.moment_admin_attachment_moved({ position: to + 1 }));
    onMove(index, to);
  };

  const endDrag = () => {
    setDragKey(null);
    setOverKey(null);
  };

  const dropOn = (event: DragEvent, to: number) => {
    if (dragKey === null) return;
    event.preventDefault();
    const from = keys.indexOf(dragKey);
    if (from >= 0) onMove(from, to);
    endDrag();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <ul ref={listRef} className="flex flex-wrap gap-1.5">
        {items.map((item, index) => {
          const key = keys[index];
          const name = item.type === "pending" ? "" : itemName(item, index);
          const movable = item.type !== "pending" && !disabled;
          const video = item.type === "video" ? videoTileOf(item.video) : null;
          const editable =
            item.type === "video" &&
            item.video.kind !== "unreadable" &&
            !disabled;
          return (
            <li
              key={key}
              data-tile={key}
              draggable={movable}
              // The edit button is the keyboard's way in; a click anywhere
              // else on the tile does the same.
              onClick={(event) => {
                if (!editable) return;
                if ((event.target as Element).closest("button")) return;
                onEditVideo(index, event.currentTarget);
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(MOMENT_TILE_DRAG_TYPE, key);
                setDragKey(key);
              }}
              onDragOver={(event) => {
                if (dragKey === null) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (overKey !== key) setOverKey(key);
              }}
              onDragLeave={() => {
                if (overKey === key) setOverKey(null);
              }}
              onDrop={(event) => dropOn(event, index)}
              onDragEnd={endDrag}
              className={cn(
                // Three to a row on a phone, a fixed size from sm up.
                "group relative aspect-square w-[calc((100%-0.75rem)/3)] shrink-0 overflow-hidden rounded-lg bg-(--theme-tonal-bg) sm:w-24",
                movable && "cursor-grab",
                dragKey === key && "opacity-40",
                overKey === key &&
                  dragKey !== key &&
                  "ring-2 ring-(--theme-accent)",
              )}
            >
              {item.type === "image" ? (
                <img
                  src={getPublicImageSrc(item.image.url, 400)}
                  alt={name}
                  loading="lazy"
                  draggable={false}
                  className="absolute inset-0 size-full object-cover"
                />
              ) : null}
              {video ? (
                <VideoTile cover={video.thumbnail} title={video.title} />
              ) : null}
              {item.type === "pending" ? (
                <PendingTile
                  item={item}
                  state={uploads.get(item.id) ?? "queued"}
                />
              ) : (
                <>
                  <IconButton
                    size="sm"
                    label={m.moment_admin_attachment_remove({ name })}
                    disabled={disabled}
                    onClick={() => onRemove(index)}
                    className={cn("absolute top-1 right-1", TILE_BUTTON_CLASS)}
                  >
                    <X size={14} />
                  </IconButton>
                  {editable ? (
                    <IconButton
                      size="sm"
                      label={m.moment_admin_attachment_edit({ name })}
                      onClick={(event) => {
                        const tile = event.currentTarget.closest("li");
                        if (tile) onEditVideo(index, tile);
                      }}
                      className={cn(
                        "pointer-coarse:opacity-100 absolute top-1 left-1 opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100",
                        TILE_BUTTON_CLASS,
                      )}
                    >
                      <Pencil size={13} />
                    </IconButton>
                  ) : null}
                  {items.length > 1 && !disabled ? (
                    <div className="pointer-coarse:opacity-100 absolute inset-x-1 top-1/2 flex -translate-y-1/2 justify-between opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                      <IconButton
                        size="sm"
                        data-move="earlier"
                        label={m.moment_admin_attachment_move_earlier({ name })}
                        disabled={index === 0}
                        onClick={() => moveBy(index, -1)}
                        className={TILE_BUTTON_CLASS}
                      >
                        <ChevronLeft size={14} />
                      </IconButton>
                      <IconButton
                        size="sm"
                        data-move="later"
                        label={m.moment_admin_attachment_move_later({ name })}
                        disabled={index === items.length - 1}
                        onClick={() => moveBy(index, 1)}
                        className={TILE_BUTTON_CLASS}
                      >
                        <ChevronRight size={14} />
                      </IconButton>
                    </div>
                  ) : null}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}

/** A video: its still, a play mark and the name that tells it from another. */
function VideoTile({ cover, title }: { cover: string | null; title: string }) {
  return (
    <>
      {cover ? (
        <img
          src={cover}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <span className="absolute inset-0 bg-linear-to-br from-(--theme-accent)/40 via-neutral-800 to-neutral-900" />
      )}
      {/* The play mark sits in the corner, clear of the buttons mid-tile. */}
      <span className="pointer-events-none absolute right-1 bottom-1 flex size-5 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
        <Play size={9} fill="currentColor" strokeWidth={0} />
      </span>
      {/* The padding is on the outer span: a clamped span shows a third line in its own. */}
      <span
        title={title}
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent pt-4 pr-7 pb-1 pl-1.5 text-[11px] leading-tight break-all text-white"
      >
        <span className="line-clamp-2">{title}</span>
      </span>
    </>
  );
}

/** A file not yet Media: its own picture, dimmed, with where its upload is. */
function PendingTile({
  item,
  state,
}: {
  item: Extract<StripItem, { type: "pending" }>;
  state: UploadState;
}) {
  const label =
    state === "uploading"
      ? m.moment_admin_image_uploading()
      : m.moment_admin_image_queued();
  return (
    <div
      role="status"
      aria-label={label}
      title={label}
      className="absolute inset-0"
    >
      {item.preview ? (
        <img
          src={item.preview}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full object-cover opacity-50"
        />
      ) : null}
      <span className="absolute inset-0 flex items-center justify-center text-(--theme-accent)">
        {state === "uploading" ? (
          <Spinner size={20} />
        ) : (
          <Clock size={18} aria-hidden="true" />
        )}
      </span>
    </div>
  );
}

/**
 * Upload, import or pick images from an icon's popover. Choosing files or
 * importing a link closes it; the library stays open for picking several.
 */
export function MomentImagePopover({
  open,
  anchor,
  library,
  full,
  onFiles,
  onSelect,
  onClose,
}: {
  open: boolean;
  anchor: HTMLElement | null;
  library: ReturnType<typeof useMediaPicker>;
  /** The draft holds as many attachments as a Moment holds. */
  full: boolean;
  onFiles: (files: Array<File>) => void;
  onSelect: (asset: MediaAsset) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ImageSourceTab>("upload");
  const tabsRef = useRef<HTMLDivElement>(null);
  return (
    <FloatingPopover
      open={open}
      anchor={anchor}
      onDismiss={onClose}
      returnFocusOnEscape
      initialFocus={() =>
        tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]') ??
        null
      }
      role="dialog"
      aria-label={m.moment_admin_add_images()}
      className="flex w-96 max-w-[calc(100vw-1rem)] flex-col gap-2 p-2"
    >
      <ImageSourcePicker
        tabsRef={tabsRef}
        tab={tab}
        onTabChange={setTab}
        library={library}
        uploading={full}
        multiple
        onFiles={(files) => {
          onFiles(files);
          onClose();
        }}
        onSelect={(asset) => {
          onSelect(asset);
          if (tab !== "library") onClose();
        }}
      />
      {full ? (
        <p className="px-1 text-xs fuwari-text-50">
          {m.moment_admin_attachments_full({ limit: MOMENT_ATTACHMENTS_MAX })}
        </p>
      ) : null}
    </FloatingPopover>
  );
}

/** Looks an address up on the server, as the post editor's video block does. */
const resolveDirectVideo: ResolveDirectVideo = (url) =>
  orpcClient.posts.admin.directVideo({ url });

/**
 * The post editor's video panel, outside the editor and in a popover: a
 * Bilibili or YouTube link, or a Direct Video looked up on the server, whose
 * length the panel reads from the file. Empty, it adds a video; filled with
 * `video`, it changes that one, a Direct Video's title and poster included.
 */
export function MomentVideoPopover({
  open,
  anchor,
  video,
  onApply,
  onApplyDirect,
  onClose,
}: {
  open: boolean;
  anchor: HTMLElement | null;
  /** The video being changed, if there is one. */
  video: ReadableDraftVideo | null;
  onApply: (source: VideoSource) => void;
  onApplyDirect: (video: DirectVideo) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const direct = video?.kind === "direct" ? video.video : null;
  const link =
    video?.kind === "provider"
      ? videoPageUrl(video.source)
      : direct
        ? (direct.pageUrl ?? direct.src)
        : "";

  return (
    <FloatingPopover
      open={open}
      anchor={anchor}
      onDismiss={onClose}
      returnFocusOnEscape
      initialFocus={() => inputRef.current}
      role="dialog"
      aria-label={
        video ? m.moment_admin_video_change() : m.moment_admin_add_video()
      }
      className="w-96 max-w-[calc(100vw-1rem)] p-3"
    >
      <VideoEditorPanel
        link={link}
        direct={direct}
        inserted={video === null}
        applyLabel={
          video === null
            ? m.moment_admin_video_add()
            : m.moment_admin_video_update()
        }
        resolveDirectVideo={resolveDirectVideo}
        inputRef={inputRef}
        onApply={onApply}
        onApplyDirect={onApplyDirect}
        onCancel={onClose}
      />
    </FloatingPopover>
  );
}
