import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { MomentVideo } from "@/features/moments/components/moment-video";
import type { MomentVideoAttachment } from "@/features/moments/schema/moments.schema";
import "./moment-lightbox.css";

/*
 * The video slides of a Moment's lightbox, loaded as it opens
 * (`momentVideoLightbox`, which also decides when each is shown, stopped and
 * removed). Each slide element holds a React root of its own with the
 * card's inline player in it.
 */

const roots = new Map<HTMLElement, Root>();

/**
 * How many slides hold a root, in every lightbox on the page: none once
 * they have closed (a browser check reads it).
 */
export function shownCount() {
  return roots.size;
}

/**
 * Shows `video` in `element`, playing or as its poster. Whatever played
 * there is gone first, so this is also how a slide stops.
 */
export function show(
  element: HTMLElement,
  video: MomentVideoAttachment,
  playing: boolean,
) {
  roots.get(element)?.unmount();
  const root = createRoot(element);
  roots.set(element, root);
  flushSync(() => root.render(createElement(MomentVideo, { video, playing })));
}

/** Unmounts what `element` shows and forgets it. */
export function remove(element: HTMLElement) {
  roots.get(element)?.unmount();
  roots.delete(element);
}
