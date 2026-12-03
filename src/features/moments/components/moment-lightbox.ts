import type { MomentVideoAttachment } from "@/features/moments/schema/moments.schema";
import type { PhotoSwipeExtension } from "@/features/posts/components/content/photo-swipe";
import { ZOOMABLE_IMAGE_SELECTOR } from "@/features/posts/components/content/photo-swipe";
import { m } from "@/paraglide/messages";

/**
 * Marks a grid tile that opens a video slide; its value is the tile's place
 * in the Moment's list.
 */
export const MOMENT_VIDEO_TILE_ATTRIBUTE = "data-moment-video";

/** Everything a Moment's lightbox opens: its images and its videos. */
export const MOMENT_GALLERY_ITEMS = `${ZOOMABLE_IMAGE_SELECTOR}, a[${MOMENT_VIDEO_TILE_ATTRIBUTE}]`;

/** A video slide's frame: 16:9, never larger than this, fitted inside the padding. */
export const VIDEO_SLIDE_SIZE = { width: 1280, height: 720 };

/** The lightbox's root while it shows a Moment whose list holds a video. */
export const MOMENT_VIDEO_LIGHTBOX_CLASS = "pswp--moment-videos";

/** The class of a video slide's element, inside which the player renders. */
export const VIDEO_SLIDE_CLASS = "moment-video-slide";

const NO_PADDING = { top: 0, bottom: 0, left: 0, right: 0 };

/**
 * The room a video slide leaves around its player, `viewport` wide and
 * high. A finger that starts on a Bilibili or YouTube player is the
 * iframe's, so swiping and closing need space of their own: the top bar
 * above, the link to the video's page below it, and on a phone the arrows
 * under that; on wider screens the arrows stand beside it.
 */
export function videoSlidePadding(viewport: { x: number; y: number }) {
  return viewport.x < 600
    ? { top: 64, bottom: 136, left: 16, right: 16 }
    : { top: 72, bottom: 96, left: 88, right: 88 };
}

type VideoSlides = typeof import("./moment-video-slide");

/**
 * Teaches a Moment's lightbox its video slides. Each holds the player the
 * card uses inline; the one opened from its own tile starts playing, one
 * reached from a neighbour waits for a click, and leaving it or closing the
 * lightbox puts its poster back, which stops playback and sound. The slides'
 * code loads as the lightbox opens, so a page whose Moments have no video,
 * and a Post, load nothing for it. `videoAt` reads the video of the tile at
 * a place in the list as it is when the lightbox opens.
 */
export function momentVideoLightbox(
  videoAt: (index: number) => MomentVideoAttachment | undefined,
): PhotoSwipeExtension {
  return (lightbox) => {
    let slides: VideoSlides | null = null;
    let autoPlayIndex = -1;
    const { options } = lightbox;
    // What this lightbox shows, so closing it can stop and drop exactly that.
    const shown = new Map<HTMLElement, MomentVideoAttachment>();
    const show = (
      element: HTMLElement,
      video: MomentVideoAttachment,
      playing: boolean,
    ) => {
      if (!slides) return;
      slides.show(element, video, playing);
      shown.set(element, video);
    };
    const remove = (element: HTMLElement) => {
      slides?.remove(element);
      shown.delete(element);
    };

    options.children = MOMENT_GALLERY_ITEMS;
    options.mainClass = MOMENT_VIDEO_LIGHTBOX_CLASS;
    options.arrowPrevTitle = m.moments_lightbox_prev();
    options.arrowNextTitle = m.moments_lightbox_next();
    options.openPromise = () =>
      import("./moment-video-slide").then((module) => {
        slides = module;
      });
    options.paddingFn = (viewport, itemData) =>
      itemData.momentVideo ? videoSlidePadding(viewport) : NO_PADDING;

    lightbox.addFilter("domItemData", (itemData, _element, link) => {
      const index = link.getAttribute(MOMENT_VIDEO_TILE_ATTRIBUTE);
      const video = index === null ? undefined : videoAt(Number(index));
      if (!video) return itemData;
      return {
        ...itemData,
        type: "moment-video",
        momentVideo: video,
        ...VIDEO_SLIDE_SIZE,
      };
    });

    lightbox.on("beforeOpen", () => {
      autoPlayIndex = options.index ?? -1;
    });

    lightbox.on("contentLoad", (event) => {
      const { content } = event;
      if (!content.data.momentVideo) return;
      event.preventDefault();
      const element = document.createElement("div");
      element.className = `pswp__content ${VIDEO_SLIDE_CLASS}`;
      content.element = element;
    });

    // A neighbour shows its poster while it slides in.
    lightbox.on("contentAppend", ({ content }) => {
      const video = content.data.momentVideo as MomentVideoAttachment;
      if (!video || !content.element) return;
      if (!shown.has(content.element)) show(content.element, video, false);
    });

    lightbox.on("contentActivate", ({ content }) => {
      // The first slide to become active is the one the reader opened.
      const opened = content.index === autoPlayIndex;
      autoPlayIndex = -1;
      const video = content.data.momentVideo as MomentVideoAttachment;
      if (!video || !content.element) return;
      if (opened) show(content.element, video, true);
      else if (!shown.has(content.element)) show(content.element, video, false);
    });

    lightbox.on("contentDeactivate", ({ content }) => {
      const video = content.data.momentVideo as MomentVideoAttachment;
      if (video && content.element) show(content.element, video, false);
    });

    // While open, PhotoSwipe drops slides it no longer keeps.
    lightbox.on("contentDestroy", ({ content }) => {
      if (content.element && shown.has(content.element)) {
        remove(content.element);
      }
    });

    // At once, not after the closing animation.
    lightbox.on("close", () => {
      for (const [element, video] of shown) show(element, video, false);
    });

    // PhotoSwipe stops listening before it destroys its slides, so the
    // handler above never sees them go when the lightbox closes or the
    // gallery unmounts with it open: drop every root here.
    lightbox.on("destroy", () => {
      for (const element of shown.keys()) remove(element);
    });

    // On a Direct Video's controls the arrow keys seek; they do not change
    // the slide. Escape still closes.
    lightbox.on("keydown", (event) => {
      const { key, target } = event.originalEvent;
      if (
        key.startsWith("Arrow") &&
        target instanceof HTMLVideoElement &&
        target.closest(`.${VIDEO_SLIDE_CLASS}`)
      ) {
        event.preventDefault();
      }
    });

    // The player and the link under it take their own pointers, as an
    // iframe does anyway: no swipe starts on them.
    lightbox.on("pointerDown", (event) => {
      const target = event.originalEvent.target;
      if (
        target instanceof Element &&
        target.closest(`.${VIDEO_SLIDE_CLASS} figure`)
      ) {
        event.preventDefault();
      }
    });
  };
}
