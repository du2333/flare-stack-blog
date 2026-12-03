import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { MomentVideo } from "@/features/moments/components/moment-video";
import type { MomentVideoAttachment } from "@/features/moments/schema/moments.schema";
import "./moment-lightbox.css";

/*
 * The video slides of a Moment's lightbox, loaded as it opens
 * (`momentVideoLightbox`). Each slide element holds a React root of its own
 * with the card's inline player in it.
 */

const slides = new Map<
  HTMLElement,
  { root: Root; video: MomentVideoAttachment }
>();

/** Whether `element` already shows a player or its poster. */
export function isShown(element: HTMLElement) {
  return slides.has(element);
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
  slides.get(element)?.root.unmount();
  const root = createRoot(element);
  slides.set(element, { root, video });
  flushSync(() => root.render(createElement(MomentVideo, { video, playing })));
}

/** Empties `element`, as PhotoSwipe drops its slide. */
export function remove(element: HTMLElement) {
  slides.get(element)?.root.unmount();
  slides.delete(element);
}

/** Puts every slide's poster back, as the lightbox closes. */
export function stopAll() {
  for (const [element, { video }] of slides) show(element, video, false);
}
