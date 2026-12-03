import { useEffect, useState } from "react";
import type { DragEvent as ReactDragEvent } from "react";

/**
 * The one place that decides whether a drag is a file drop from outside, and
 * hands over its files. A drop zone (the Moment composer, the media library,
 * the Post editor) never reads `dataTransfer.files` or looks for "Files" in
 * `dataTransfer.types` itself: `bun run lint:file-drops` rejects that.
 *
 * Why not "the drag carries Files": Chromium and Firefox put a picture into
 * the drag as a file when an `<img>` (or a link around one) is dragged from a
 * page, so a drag that began in our own page carries "Files" too, and a zone
 * that trusted it uploaded a second copy of a picture the blog already has. A
 * drag that begins in this document fires `dragstart` in it; one from outside
 * (the operating system, another window or tab) never does. That is the test,
 * and `trackInPageDrags` keeps it.
 */

type DragTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">;

export interface InPageDragTracker {
  /** Whether a drag that began in this page is going on. */
  inPage: () => boolean;
  dispose: () => void;
}

/**
 * Follows the drags that begin in a page, on `target` (the window).
 *
 * The flag is set on `dragstart` and has to come down whichever way the drag
 * ends, or the next drag of files from outside would be taken for ours:
 * - `dragend` fires on the source for a drop anywhere, a drop outside the
 *   window and Escape;
 * - `drop` brings it down for a drop in the page, after the zones have read
 *   it (the window's bubble phase comes last);
 * - a source removed from the page mid-drag gets no `dragend`, so the next
 *   `pointerdown` (never sent during a drag) clears it too;
 * - a `dragstart` that a handler cancels starts no drag at all, and is taken
 *   back once every handler has run.
 */
export function createInPageDragTracker(target: DragTarget): InPageDragTracker {
  let active = false;
  const end = () => {
    active = false;
  };
  const start = (event: Event) => {
    active = true;
    setTimeout(() => {
      if (event.defaultPrevented) active = false;
    }, 0);
  };
  target.addEventListener("dragstart", start, true);
  target.addEventListener("dragend", end, true);
  target.addEventListener("pointerdown", end, true);
  target.addEventListener("drop", end);
  return {
    inPage: () => active,
    dispose: () => {
      target.removeEventListener("dragstart", start, true);
      target.removeEventListener("dragend", end, true);
      target.removeEventListener("pointerdown", end, true);
      target.removeEventListener("drop", end);
      active = false;
    },
  };
}

let shared: { tracker: InPageDragTracker; users: number } | null = null;

/**
 * Starts following the page's own drags, for as long as the returned function
 * has not been called. Zones share one tracker; the hook and the editor's
 * drop plugin call this, nothing else needs to.
 */
export function trackInPageDrags(): () => void {
  if (typeof window === "undefined") return () => {};
  shared ??= { tracker: createInPageDragTracker(window), users: 0 };
  const entry = shared;
  entry.users += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.users -= 1;
    if (entry.users === 0 && shared === entry) {
      entry.tracker.dispose();
      shared = null;
    }
  };
}

/** What a drag event offers, as far as this module reads it. */
type DropEvent = {
  dataTransfer: {
    types: ReadonlyArray<string>;
    files: ArrayLike<File>;
  } | null;
};

/** Whether this drag is files from outside the page (and not one of its own). */
export function carriesExternalFiles(
  event: DropEvent,
  inPage: () => boolean = () => shared?.tracker.inPage() ?? false,
) {
  if (inPage()) return false;
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

/**
 * The files of a drop from outside the page, or null when the drop is not one:
 * a drag that began in this page, or one without files.
 */
export function externalDropFiles(
  event: DropEvent,
  inPage?: () => boolean,
): Array<File> | null {
  if (!carriesExternalFiles(event, inPage)) return null;
  const files = Array.from(event.dataTransfer?.files ?? []);
  return files.length > 0 ? files : null;
}

/**
 * Handlers and highlight state for a box that takes files dropped from
 * outside. `dropping` is true while such a drag is over the box; spread
 * `handlers` on the element. A drag that began in this page is left entirely
 * alone: no highlight, no upload, and no `preventDefault`, so the browser does
 * what it would anyway.
 *
 * `dropEffect` is the cursor over the box: "none" shows that it takes nothing
 * right now, while the drop is still kept from navigating the page away.
 */
export function useExternalFileDrop(
  onFiles: (files: Array<File>) => void,
  { dropEffect = "copy" }: { dropEffect?: "copy" | "none" } = {},
) {
  // dragenter and dragleave fire for every child entered or left.
  const [depth, setDepth] = useState(0);
  useEffect(() => trackInPageDrags(), []);

  const handlers = {
    onDragEnter: (event: ReactDragEvent) => {
      if (!carriesExternalFiles(event.nativeEvent)) return;
      event.preventDefault();
      setDepth((count) => count + 1);
    },
    onDragOver: (event: ReactDragEvent) => {
      if (!carriesExternalFiles(event.nativeEvent)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = dropEffect;
    },
    onDragLeave: (event: ReactDragEvent) => {
      if (!carriesExternalFiles(event.nativeEvent)) return;
      setDepth((count) => Math.max(count - 1, 0));
    },
    onDrop: (event: ReactDragEvent) => {
      if (!carriesExternalFiles(event.nativeEvent)) return;
      event.preventDefault();
      setDepth(0);
      const files = externalDropFiles(event.nativeEvent);
      if (files) onFiles(files);
    },
  };
  return { dropping: depth > 0, handlers };
}
