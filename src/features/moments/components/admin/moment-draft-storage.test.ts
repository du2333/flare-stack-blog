import { describe, expect, it, vi } from "vitest";
import type { MomentDraft } from "./moment-draft";
import { EMPTY_DRAFT } from "./moment-draft";
import {
  clearStoredDraft,
  loadStoredDraft,
  MOMENT_DRAFT_STORAGE_KEY,
  saveStoredDraft,
} from "./moment-draft-storage";

/** A storage that keeps strings, as the browser's does. */
function memory(initial?: string) {
  const items = new Map<string, string>();
  if (initial !== undefined) items.set(MOMENT_DRAFT_STORAGE_KEY, initial);
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

const imageA = { key: "a.png", url: "/images/a.png", width: 4, height: 3 };
const imageB = {
  key: "b.png",
  url: "/images/b.png",
  width: null,
  height: null,
};
const direct = {
  kind: "direct" as const,
  video: {
    src: "https://video.example/clip.mp4",
    pageUrl: null,
    title: "A clip",
    cover: null,
    duration: 95,
  },
};
const provider = {
  kind: "provider" as const,
  source: {
    provider: "youtube" as const,
    videoId: "dQw4w9WgXcQ",
    page: null,
    start: 5,
  },
  meta: { title: null, cover: null, duration: null },
};

const withImages: MomentDraft = {
  text: "words",
  attachments: [{ type: "image", image: imageA }],
};

const withVideo: MomentDraft = {
  text: "",
  attachments: [{ type: "video", video: direct }],
};

describe("the stored draft of a new Moment", () => {
  it("comes back as it was kept, images as Media paths and videos as data", () => {
    const storage = memory();
    saveStoredDraft(withImages, storage);
    expect(loadStoredDraft(storage)).toEqual(withImages);

    saveStoredDraft(withVideo, storage);
    expect(loadStoredDraft(storage)).toEqual(withVideo);

    saveStoredDraft(
      { text: "", attachments: [{ type: "video", video: provider }] },
      storage,
    );
    expect(loadStoredDraft(storage)?.attachments[0]).toMatchObject({
      type: "video",
      video: { kind: "provider" },
    });
  });

  it("keeps the list in order, images and videos interleaved", () => {
    const storage = memory();
    const list: MomentDraft = {
      text: "mixed",
      attachments: [
        { type: "image", image: imageA },
        { type: "video", video: direct },
        { type: "image", image: imageB },
        { type: "video", video: provider },
        { type: "video", video: direct },
      ],
    };
    saveStoredDraft(list, storage);
    expect(loadStoredDraft(storage)).toEqual(list);
  });

  it("reloads a draft an earlier version kept, the video first", () => {
    // Kept as images only, as a video only, and as images with one video.
    expect(
      loadStoredDraft(
        memory(
          '{"text":"words","images":[{"key":"a.png","url":"/images/a.png","width":4,"height":3}],"video":null}',
        ),
      ),
    ).toEqual(withImages);
    expect(
      loadStoredDraft(
        memory(
          '{"text":"","images":[],"video":{"kind":"direct","video":{"src":"https://video.example/clip.mp4","pageUrl":null,"title":"A clip","cover":null,"duration":95}}}',
        ),
      ),
    ).toEqual(withVideo);
    expect(
      loadStoredDraft(
        memory(
          JSON.stringify({
            text: "both",
            images: [imageA, imageB],
            video: direct,
          }),
        ),
      ),
    ).toEqual({
      text: "both",
      attachments: [
        { type: "video", video: direct },
        { type: "image", image: imageA },
        { type: "image", image: imageB },
      ],
    });
  });

  it("is removed when the draft is emptied or posted", () => {
    const storage = memory();
    saveStoredDraft(withImages, storage);
    saveStoredDraft(EMPTY_DRAFT, storage);
    expect(storage.items.size).toBe(0);

    saveStoredDraft(withImages, storage);
    clearStoredDraft(storage);
    expect(loadStoredDraft(storage)).toBeNull();
  });

  it("is ignored when what is stored fits no shape", () => {
    expect(loadStoredDraft(memory())).toBeNull();
    expect(loadStoredDraft(memory("not json"))).toBeNull();
    expect(loadStoredDraft(memory('{"text":1}'))).toBeNull();
    expect(loadStoredDraft(memory(JSON.stringify(EMPTY_DRAFT)))).toBeNull();
    // An earlier draft with nothing in it, and lists of items that are none.
    expect(
      loadStoredDraft(memory('{"text":"","images":[],"video":null}')),
    ).toBeNull();
    expect(
      loadStoredDraft(
        memory('{"text":"x","attachments":[{"type":"audio","src":"a"}]}'),
      ),
    ).toBeNull();
    expect(
      loadStoredDraft(
        memory(
          JSON.stringify({
            text: "x",
            attachments: [{ type: "image", image: { key: "" } }],
          }),
        ),
      ),
    ).toBeNull();
    expect(
      loadStoredDraft(
        memory(
          JSON.stringify({
            text: "x",
            attachments: Array.from({ length: 51 }, () => ({
              type: "video",
              video: direct,
            })),
          }),
        ),
      ),
    ).toBeNull();
    expect(loadStoredDraft(null)).toBeNull();
  });

  it("never throws where storage is full or blocked", () => {
    const refusing = {
      getItem: vi.fn(() => {
        throw new Error("blocked");
      }),
      setItem: vi.fn(() => {
        throw new Error("quota");
      }),
      removeItem: vi.fn(() => {
        throw new Error("blocked");
      }),
    };
    expect(() => saveStoredDraft(withImages, refusing)).not.toThrow();
    expect(() => saveStoredDraft(EMPTY_DRAFT, refusing)).not.toThrow();
    expect(() => clearStoredDraft(refusing)).not.toThrow();
    expect(loadStoredDraft(refusing)).toBeNull();
  });
});
