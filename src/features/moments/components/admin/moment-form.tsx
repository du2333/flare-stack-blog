import { ImagePlus, Video } from "lucide-react";
import type {
  ClipboardEvent,
  DragEvent,
  KeyboardEvent,
  ReactNode,
} from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Textarea } from "@/components/ui/input";
import { StatusText } from "@/components/ui/status-text";
import {
  useMediaPicker,
  useMediaUpload,
} from "@/features/media/components/media-library/hooks";
import type { MediaAsset } from "@/features/media/components/media-library/types";
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_FILE_SIZE,
} from "@/features/media/media.schema";
import { MomentAvatar } from "@/features/moments/components/moment-avatar";
import type { MomentImage } from "@/features/moments/schema/moments.schema";
import {
  MOMENT_ATTACHMENTS_MAX,
  MOMENT_TEXT_MAX_LENGTH,
  MOMENT_VIDEOS_MAX,
} from "@/features/moments/utils/moment-rules";
import { EMPTY_VIDEO_META } from "@/features/posts/utils/video-source";
import type {
  DirectVideo,
  VideoMeta,
  VideoSource,
} from "@/features/posts/utils/video-source";
import { useThemeRecipe } from "@/features/theme/components/theme-recipe";
import { orpcClient } from "@/lib/orpc";
import { cn } from "@/lib/utils";
import { m } from "@/paraglide/messages";
import type {
  MomentDraft,
  ReadableDraftVideo,
  StripItem,
} from "./moment-draft";
import {
  addLimitOf,
  appendImages,
  appendVideo,
  attachmentRoom,
  attachmentsLocked,
  draftProblem,
  draftProblemMessage,
  draftTextLength,
  moveAttachment,
  removeAttachment,
  replaceVideo,
  settledOf,
  settleUpload,
  tileKeys,
  updateInputOf,
  withVideoMeta,
} from "./moment-draft";
import type { UploadState } from "./moment-media-fields";
import {
  MomentAttachmentStrip,
  MomentImagePopover,
  MomentVideoPopover,
  momentImageOf,
} from "./moment-media-fields";

type Panel = "images" | "video" | null;

/** The text and the strip, uploads included, as the box holds them. */
interface FormState {
  text: string;
  items: Array<StripItem>;
}

/** The count appears this close to the limit, so it is not noise before then. */
const COUNT_SHOWN_FROM = 900;

/** Whether the upload takes `file`: an accepted image type, within the size limit. */
function isUploadable(file: File) {
  return ACCEPTED_IMAGE_TYPES.includes(file.type) && file.size <= MAX_FILE_SIZE;
}

/** The picture the browser can show of a file before it is uploaded. */
function previewOf(file: File) {
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function revokePreview(preview: string | null) {
  if (!preview) return;
  try {
    URL.revokeObjectURL(preview);
  } catch {
    // A preview that cannot be released is only held until the page closes.
  }
}

/** Whether a drag is carrying files from outside the page. */
function carriesFiles(event: DragEvent) {
  return Array.from(event.dataTransfer.types).includes("Files");
}

/**
 * The box that writes a Moment, for a new one and for editing one: the
 * Admin's avatar, then text that grows as it is typed, one strip of the
 * attachments in the order the Moment will show them, a row of icon buttons
 * for images and videos, and Post. Each image or video added goes to the end
 * of the strip. Images can also be pasted into the text or dropped on the
 * box, and are uploaded and attached; an upload holds its place in the strip
 * until it is done.
 *
 * The draft is its own; `onSubmit` gets it once it can be posted. Post stays
 * off while the draft is empty or invalid, while images upload and, with
 * `requireChange`, until something differs from `initial`. A `collapsible`
 * box shrinks to one line while it is empty and unfocused.
 */
export function MomentForm({
  label,
  initial,
  submitLabel,
  submitting,
  requireChange = false,
  locked = false,
  loading = false,
  collapsible = false,
  autoFocus = false,
  error,
  notice,
  onSubmit,
  onCancel,
  onDraftChange,
}: {
  /** Names the box for screen readers. */
  label: string;
  initial: MomentDraft;
  submitLabel: string;
  submitting: boolean;
  requireChange?: boolean;
  /** Keeps Post off for a reason the notice explains. */
  locked?: boolean;
  /** Shows the draft but takes no input yet, while what it edits is read. */
  loading?: boolean;
  /** Shrinks to one line while empty and unfocused. */
  collapsible?: boolean;
  /** Puts the cursor at the end of the text when it appears. */
  autoFocus?: boolean;
  /** Why the last attempt failed, shown above the buttons. */
  error?: string | null;
  /** Shown above the buttons, such as an Edit Conflict. */
  notice?: ReactNode;
  onSubmit: (draft: MomentDraft) => void;
  onCancel?: () => void;
  /** Told of every change to the draft, to keep it for a later visit. */
  onDraftChange?: (draft: MomentDraft) => void;
}) {
  const [form, setFormState] = useState<FormState>(() => ({
    text: initial.text,
    items: initial.attachments,
  }));
  // Uploads and imports land after the render that started them.
  const latest = useRef(form);
  // Where each upload under way is; its place in `form.items` is a PendingImage.
  const [uploads, setUploads] = useState<ReadonlyMap<number, UploadState>>(
    new Map(),
  );
  const nextPendingId = useRef(0);
  // What is posted: the text and the attachments that are settled.
  const draft = useMemo<MomentDraft>(
    () => ({ text: form.text, attachments: settledOf(form.items) }),
    [form],
  );
  const [panel, setPanel] = useState<Panel>(null);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const [expanded, setExpanded] = useState(false);
  const [fileDrags, setFileDrags] = useState(0);
  const [imagesAnchor, setImagesAnchor] = useState<HTMLElement | null>(null);
  const [videoAnchor, setVideoAnchor] = useState<HTMLElement | null>(null);
  // The video panel changes this tile's video, anchored to it, when set.
  const [editing, setEditing] = useState<{
    key: string;
    tile: HTMLElement;
  } | null>(null);
  const rootRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const library = useMediaPicker(panel === "images");
  const { uploadFiles } = useMediaUpload();

  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  useEffect(() => {
    onDraftChangeRef.current?.(draft);
  }, [draft]);

  useEffect(() => {
    const field = textRef.current;
    if (!autoFocus || !field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [autoFocus]);

  // The previews are the browser's to hold only as long as the box is.
  useEffect(
    () => () => {
      for (const item of latest.current.items) {
        if (item.type === "pending") revokePreview(item.preview);
      }
    },
    [],
  );

  const setForm = (next: FormState) => {
    latest.current = next;
    setFormState(next);
  };
  const setItems = (items: Array<StripItem>) =>
    setForm({ ...latest.current, items });
  const setUpload = (id: number, state: UploadState | null) =>
    setUploads((current) => {
      const next = new Map(current);
      if (state === null) next.delete(id);
      else next.set(id, state);
      return next;
    });

  const isEmpty = (state: FormState) =>
    state.text === "" && state.items.length === 0;
  const collapsed = collapsible && !expanded && panel === null && isEmpty(form);

  // Back to one line once focus has gone and nothing is left in the box.
  const collapseIfIdle = () => {
    if (!collapsible) return;
    if (rootRef.current?.contains(document.activeElement)) return;
    if (panelRef.current !== null) return;
    if (!isEmpty(latest.current)) return;
    setExpanded(false);
  };
  useEffect(() => {
    if (panel !== null) return;
    const timer = window.setTimeout(collapseIfIdle, 0);
    return () => window.clearTimeout(timer);
  }, [panel]);

  /** Says how many images were left out, when not all of them fit. */
  const warnLeftOut = (leftOut: number) => {
    if (leftOut <= 0) return;
    toast.warning(
      m.moment_admin_attachments_truncated({
        limit: MOMENT_ATTACHMENTS_MAX,
        left: leftOut,
      }),
    );
  };

  /** Images from the library or a link, appended to the strip. */
  const addImages = (assets: ReadonlyArray<MomentImage>) => {
    const added = appendImages(latest.current.items, assets);
    if (added.duplicates > 0) toast.info(m.moment_admin_image_duplicate());
    warnLeftOut(added.leftOut);
    setItems(added.items);
  };

  const uploadImages = async (files: Array<File>) => {
    // Room is counted over the files that will be sent. The others still go to
    // the upload, which says why each is refused, and take no place.
    const sendable = files.filter(isUploadable);
    const fits = sendable.slice(0, attachmentRoom(latest.current.items));
    warnLeftOut(sendable.length - fits.length);
    const batch = [...fits, ...files.filter((file) => !isUploadable(file))];
    if (batch.length === 0) return;
    setExpanded(true);

    const ids = new Map<File, number>();
    await uploadFiles(batch, {
      quietSuccess: true,
      onFileState: (file, state, media) => {
        if (state === "queued") {
          // The upload takes its place at the end of the list, where the
          // image will be, and keeps it however the list changes meanwhile.
          const id = nextPendingId.current++;
          ids.set(file, id);
          setUpload(id, "queued");
          setItems([
            ...latest.current.items,
            { type: "pending", id, preview: previewOf(file) },
          ]);
          return;
        }
        const id = ids.get(file);
        if (id === undefined) return;
        if (state === "uploading") {
          setUpload(id, "uploading");
          return;
        }
        const own = latest.current.items.find(
          (item) => item.type === "pending" && item.id === id,
        );
        if (own?.type === "pending") revokePreview(own.preview);
        setUpload(id, null);
        const settled = settleUpload(
          latest.current.items,
          id,
          state === "done" && media ? momentImageOf(media) : null,
        );
        if (settled.duplicate) toast.info(m.moment_admin_image_duplicate());
        setItems(settled.items);
      },
    });
  };

  const idle = !submitting && !loading;

  /** Images from the clipboard or a drop: uploaded and attached. */
  const attachFiles = (files: Array<File>) => {
    if (!idle) return;
    void uploadImages(files);
  };

  const pickImage = (asset: MediaAsset) => addImages([momentImageOf(asset)]);

  const closeVideoPanel = () => {
    setPanel(null);
    setEditing(null);
  };

  /** Looks a new link's title and cover up, to tell it from the others; for display only. */
  const lookUpMeta = async (source: VideoSource) => {
    let found: VideoMeta | null = null;
    try {
      found = await orpcClient.posts.admin.videoMeta({
        provider: source.provider,
        videoId: source.videoId,
        page: source.page,
      });
    } catch {
      return;
    }
    if (!found) return;
    const items = withVideoMeta(latest.current.items, source, found);
    if (items) setItems(items);
  };

  /** A video, appended to the strip, or in the place of the one being changed. */
  const applyVideo = (video: ReadableDraftVideo) => {
    if (editing) {
      const at = tileKeys(latest.current.items).indexOf(editing.key);
      const items = replaceVideo(latest.current.items, at, video);
      if (items) setItems(items);
    } else {
      const items = appendVideo(latest.current.items, video);
      if (items) setItems(items);
    }
    closeVideoPanel();
  };
  const applyProvider = (source: VideoSource) => {
    const was = editing
      ? latest.current.items[
          tileKeys(latest.current.items).indexOf(editing.key)
        ]
      : undefined;
    const before = was?.type === "video" ? was.video : null;
    // The same video keeps what it has; a new one is looked up.
    const kept =
      before?.kind === "provider" &&
      before.source.provider === source.provider &&
      before.source.videoId === source.videoId &&
      before.source.page === source.page
        ? before.meta
        : null;
    applyVideo({ kind: "provider", source, meta: kept ?? EMPTY_VIDEO_META });
    if (!kept) void lookUpMeta(source);
  };
  const applyDirect = (video: DirectVideo) =>
    applyVideo({ kind: "direct", video });

  // The video the panel is changing, if it is changing one.
  const editedItem = editing
    ? form.items[tileKeys(form.items).indexOf(editing.key)]
    : undefined;
  const editedVideo =
    editedItem?.type === "video" && editedItem.video.kind !== "unreadable"
      ? editedItem.video
      : null;

  const length = draftTextLength(draft);
  const problem = draftProblem(draft);
  const changed = !requireChange || updateInputOf(initial, draft) !== null;
  const uploading = form.items.some((item) => item.type === "pending");
  // A video this client cannot read cannot be written back with a changed list.
  const listLocked = attachmentsLocked(initial, draft);
  const canSubmit =
    problem === null && changed && !locked && !listLocked && !uploading && idle;
  const dropping = fileDrags > 0;

  const submit = () => {
    if (canSubmit) onSubmit(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  };

  // A screenshot has no text beside it; a table copied from a sheet does, and
  // keeps pasting as text.
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length === 0 || event.clipboardData.getData("text/plain")) return;
    event.preventDefault();
    attachFiles(files);
  };

  const problemText = draftProblemMessage(
    problem,
    length - MOMENT_TEXT_MAX_LENGTH,
  );
  const textError = problem === "text_too_long" || problem === "text_invalid";

  /** A button's name, with why it is off when it is. */
  const nameWith = (name: string, reason: string | null) =>
    reason ? m.moment_admin_button_disabled({ label: name, reason }) : name;
  const imagesLimit = addLimitOf(form.items, "image");
  const videoLimit = addLimitOf(form.items, "video");
  const fullReason = m.moment_admin_attachments_full({
    limit: MOMENT_ATTACHMENTS_MAX,
  });
  const imagesReason = imagesLimit === null ? null : fullReason;
  const videoReason =
    videoLimit === null
      ? null
      : videoLimit === "videos"
        ? m.moment_admin_videos_full({ limit: MOMENT_VIDEOS_MAX })
        : fullReason;
  // Shown beside the buttons, so a touch screen sees why one is off too.
  const limitNote = videoReason ?? imagesReason;

  const row = useThemeRecipe().postCard === "row";

  return (
    <section
      ref={rootRef}
      aria-label={label}
      className={cn(
        // A card, or flat like the Moments where the Theme Recipe lists rows.
        row
          ? "relative flex gap-3 rounded-xl"
          : "fuwari-card-base fuwari-card-item relative flex gap-3 p-4 md:p-5",
        dropping && "ring-2 ring-(--theme-accent)",
      )}
      onClick={() => {
        if (collapsed) textRef.current?.focus();
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && rootRef.current?.contains(next)) return;
        collapseIfIdle();
      }}
      onDragEnter={(event) => {
        if (carriesFiles(event)) setFileDrags((count) => count + 1);
      }}
      onDragOver={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = idle ? "copy" : "none";
      }}
      onDragLeave={(event) => {
        if (carriesFiles(event))
          setFileDrags((count) => Math.max(count - 1, 0));
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setFileDrags(0);
        attachFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <MomentAvatar />
      <form
        className="flex min-w-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Textarea
          ref={textRef}
          bare
          autoGrow
          rows={1}
          value={form.text}
          readOnly={!idle}
          aria-label={m.moment_admin_text_label()}
          aria-invalid={textError ? true : undefined}
          placeholder={m.moment_admin_text_placeholder()}
          className="py-2 text-base leading-relaxed"
          onFocus={() => setExpanded(true)}
          onChange={(event) =>
            setForm({ ...latest.current, text: event.target.value })
          }
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        <div
          inert={collapsed}
          className={cn(
            "grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none",
            collapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
          )}
        >
          {/* The bottom padding leaves room for focus rings while open; collapsed it would hold the top of the toolbar open. */}
          <div
            className={cn(
              "-mx-1 flex min-h-0 flex-col gap-3 overflow-hidden px-1",
              collapsed ? "pb-0" : "-mb-1 pb-1",
            )}
          >
            {form.items.length > 0 ? (
              <MomentAttachmentStrip
                items={form.items}
                uploads={uploads}
                disabled={!idle}
                onRemove={(index) =>
                  setItems(removeAttachment(latest.current.items, index))
                }
                onMove={(from, to) =>
                  setItems(moveAttachment(latest.current.items, from, to))
                }
                onEditVideo={(index, tile) => {
                  const key = tileKeys(latest.current.items)[index];
                  if (key === undefined) return;
                  setEditing({ key, tile });
                  setPanel("video");
                }}
              />
            ) : null}

            {notice}
            {listLocked ? (
              <StatusText error className="text-xs">
                {m.moment_admin_attachments_locked()}
              </StatusText>
            ) : null}
            {problemText ? (
              <StatusText error className="text-xs">
                {problemText}
              </StatusText>
            ) : null}
            {error ? (
              <StatusText error className="text-xs">
                {error}
              </StatusText>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
              <IconButton
                ref={setImagesAnchor}
                label={nameWith(m.moment_admin_add_images(), imagesReason)}
                disabled={!idle || imagesReason !== null}
                aria-haspopup="dialog"
                aria-expanded={panel === "images"}
                onClick={() => setPanel(panel === "images" ? null : "images")}
              >
                <ImagePlus size={18} />
              </IconButton>
              <IconButton
                ref={setVideoAnchor}
                label={nameWith(m.moment_admin_add_video(), videoReason)}
                disabled={!idle || videoReason !== null}
                aria-haspopup="dialog"
                aria-expanded={panel === "video" && editing === null}
                onClick={() => {
                  // Adding, also from the panel that was changing a tile.
                  const closing = panel === "video" && editing === null;
                  setEditing(null);
                  setPanel(closing ? null : "video");
                }}
              >
                <Video size={18} />
              </IconButton>
              {limitNote ? (
                // The buttons' names carry the reason for screen readers.
                <span
                  aria-hidden="true"
                  className="px-1 text-xs fuwari-text-50"
                >
                  {limitNote}
                </span>
              ) : null}
              <div className="ml-auto flex items-center gap-2">
                {length >= COUNT_SHOWN_FROM ? (
                  <span
                    className={cn(
                      "text-xs tabular-nums fuwari-text-50",
                      length > MOMENT_TEXT_MAX_LENGTH &&
                        "text-(--fuwari-danger-fg)",
                    )}
                  >
                    {m.moment_admin_count({
                      count: length,
                      limit: MOMENT_TEXT_MAX_LENGTH,
                    })}
                  </span>
                ) : null}
                {onCancel ? (
                  <Button size="sm" disabled={submitting} onClick={onCancel}>
                    {m.common_cancel()}
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={submitting}
                  disabled={!canSubmit}
                >
                  {submitLabel}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </form>

      <MomentImagePopover
        open={panel === "images"}
        anchor={imagesAnchor}
        library={library}
        full={imagesLimit !== null}
        onFiles={attachFiles}
        onSelect={pickImage}
        onClose={() => setPanel(null)}
      />
      <MomentVideoPopover
        // A panel for another tile, or for adding, starts over.
        key={editing?.key ?? "add"}
        open={panel === "video"}
        anchor={editing?.tile ?? videoAnchor}
        video={editedVideo}
        onApply={applyProvider}
        onApplyDirect={applyDirect}
        onClose={closeVideoPanel}
      />

      {dropping ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[inherit] bg-(--theme-surface)/80 text-sm font-medium text-(--theme-accent)"
        >
          {m.moment_admin_drop_hint()}
        </div>
      ) : null}
    </section>
  );
}
