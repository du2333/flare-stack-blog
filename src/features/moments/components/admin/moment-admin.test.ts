// @vitest-environment jsdom
import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "@/lib/toast";
import type {
  AdminMoment,
  PublicMoment,
} from "@/features/moments/schema/moments.schema";
import { m } from "@/paraglide/messages";
import { MomentCard } from "@/features/moments/components/moment-card";
import { MomentAdminActions, MomentComposer, MomentEditor } from "./index";
import {
  MOMENT_DRAFT_STORAGE_KEY,
  loadStoredDraft,
  saveStoredDraft,
} from "./moment-draft-storage";

// Unmount as soon as something closes; exit motion is not under test.
vi.mock("@/hooks/use-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-motion")>()),
  useMotionPresence: (open: boolean) => open,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const router = vi.hoisted(() => ({ invalidate: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  ClientOnly: ({ children }: { children: ReactNode }) => children,
  // The address a link names is the router's to build; its test is in moment-route.test.ts.
  Link: ({
    to,
    params,
    hash,
    children,
    ...rest
  }: {
    to: string;
    params: Record<string, string>;
    hash?: string;
    children: ReactNode;
  }) =>
    createElement(
      "a",
      {
        ...rest,
        href: `${to.replace("$id", params.id)}${hash ? `#${hash}` : ""}`,
      },
      children,
    ),
  useRouter: () => router,
  useRouteContext: () => ({
    siteConfig: {
      author: "Author",
      avatar: "/avatar.png",
    },
  }),
}));

// The card's other parts have tests of their own.
const admin = vi.hoisted(() => ({ value: true }));
vi.mock("@/features/moments/hooks/use-is-admin", () => ({
  useIsAdmin: () => admin.value,
}));
vi.mock("@/features/moments/components/moment-time", () => ({
  MomentTime: () => null,
}));

// The card's share button builds its address from the site domain.
vi.mock("@/features/config/queries", () => ({
  siteDomainQuery: {
    queryKey: ["site-domain"],
    queryFn: () => "example.com",
    initialData: "example.com",
  },
}));

const api = vi.hoisted(() => ({
  create: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  uploadFiles: vi.fn(),
  videoMeta: vi.fn(),
}));
vi.mock("@/lib/orpc", () => ({
  orpcClient: {
    moments: {
      admin: {
        create: api.create,
        get: api.get,
        update: api.update,
        remove: api.remove,
      },
    },
    posts: { admin: { directVideo: vi.fn(), videoMeta: api.videoMeta } },
  },
}));

// The media library and the video panel have tests of their own; here they
// are two buttons each that hand the form what they would.
vi.mock("@/features/media/components/media-library/hooks", () => ({
  useMediaPicker: () => ({
    mediaItems: [],
    loadMore: vi.fn(),
    hasMore: false,
    isLoadingMore: false,
    isPending: false,
  }),
  useMediaUpload: () => ({
    uploadFiles: api.uploadFiles,
    progress: null,
    isUploading: false,
  }),
}));
vi.mock("@/features/media/components/media-library/components", async () => {
  const { createElement: h } = await import("react");
  return {
    ImageSourcePicker: ({
      onSelect,
      onFiles,
    }: {
      onSelect: (asset: unknown) => void;
      onFiles: (files: Array<File>) => void;
    }) =>
      h(
        "div",
        null,
        h(
          "button",
          {
            type: "button",
            onClick: () =>
              onSelect({
                key: "library.png",
                url: "/images/library.png",
                width: 4,
                height: 3,
              }),
          },
          "pick from library",
        ),
        h(
          "button",
          {
            type: "button",
            onClick: () => onFiles([new File(["x"], "a.png")]),
          },
          "upload files",
        ),
      ),
  };
});
vi.mock(
  "@/features/posts/editor/extensions/video/video-editor-panel",
  async () => {
    const { createElement: h } = await import("react");
    return {
      VideoEditorPanel: ({
        onApply,
        onApplyDirect,
        applyLabel,
        link,
        direct,
      }: {
        onApply: (source: unknown) => void;
        onApplyDirect: (video: unknown) => void;
        applyLabel?: string;
        link: string;
        direct?: { title: string | null } | null;
      }) =>
        h(
          "div",
          null,
          // What the panel starts from: the video being changed, if any.
          h(
            "p",
            { "data-testid": "panel-start" },
            `${link}|${direct?.title ?? ""}`,
          ),
          h(
            "button",
            {
              type: "button",
              onClick: () =>
                onApply({
                  provider: "bilibili",
                  videoId: "BV1xx411c7mD",
                  page: null,
                  start: null,
                }),
            },
            `apply link (${applyLabel})`,
          ),
          h(
            "button",
            {
              type: "button",
              onClick: () =>
                onApplyDirect({
                  src: "https://video.example/clip.mp4",
                  pageUrl: null,
                  title: "A clip",
                  cover: null,
                  duration: 95,
                }),
            },
            "apply direct",
          ),
          h(
            "button",
            {
              type: "button",
              onClick: () =>
                onApplyDirect({
                  src: "https://video.example/other.mp4",
                  pageUrl: null,
                  title: "Another clip",
                  cover: null,
                  duration: 30,
                }),
            },
            "apply other",
          ),
        ),
    };
  },
);

let queryClient: QueryClient;
let invalidated: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  invalidated = vi.spyOn(queryClient, "invalidateQueries");
  router.invalidate.mockResolvedValue(undefined);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  admin.value = true;
  for (const fn of Object.values(api)) fn.mockReset();
});

function renderWithClient(node: ReturnType<typeof createElement>) {
  return render(
    createElement(QueryClientProvider, { client: queryClient }, node),
  );
}

const textbox = () =>
  screen.getByLabelText(m.moment_admin_text_label()) as HTMLTextAreaElement;
const button = (name: string) => screen.getByRole("button", { name });
const postButton = () => button(m.moment_admin_post());
const addImages = () => button(m.moment_admin_add_images());
const addVideo = () => button(m.moment_admin_add_video());

/** A toolbar button's name when it is off, with the reason it is off. */
const off = (label: string, reason: string) =>
  m.moment_admin_button_disabled({ label, reason });

function type(text: string) {
  fireEvent.change(textbox(), { target: { value: text } });
}

function stored(change: Partial<AdminMoment> = {}): AdminMoment {
  return {
    id: 7,
    text: "first words",
    attachments: [],
    postedAt: new Date(0),
    updatedAt: new Date(0),
    commentCount: 0,
    saveToken: "token-1",
    ...change,
  };
}

function refused(code: string, data?: unknown) {
  return new ORPCError(code, { status: 400, data });
}

const media = (key: string) => ({
  key,
  url: `/images/${key}`,
  width: 4,
  height: 3,
});

const imageOf = (key: string) => ({ type: "image" as const, ...media(key) });

/** Uploads that finish at once, each file becoming the next of `medias`. */
function uploadsAs(medias: Array<ReturnType<typeof media>>) {
  api.uploadFiles.mockImplementation(
    async (
      files: Array<File>,
      options?: {
        onFileState?: (file: File, state: string, media?: unknown) => void;
      },
    ) => {
      for (const file of files) options?.onFileState?.(file, "queued");
      const done = [];
      for (const [index, file] of files.entries()) {
        options?.onFileState?.(file, "uploading");
        options?.onFileState?.(file, "done", medias[index]);
        done.push(medias[index]);
      }
      return done;
    },
  );
}

/** Opens the image popover and picks `pick from library` once. */
function pickFromLibrary() {
  fireEvent.click(addImages());
  fireEvent.click(screen.getByText("pick from library"));
}

const tiles = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-tile]"));
const order = () => tiles().map((tile) => tile.dataset.tile);

/** How a tile is named to a screen reader, by its place in the strip. */
const imageName = (index: number) =>
  m.moment_admin_attachment_image_name({ index });
const videoName = (index: number, title = "A clip") =>
  m.moment_admin_attachment_video_name({ index, title });
const removeButton = (name: string) =>
  button(m.moment_admin_attachment_remove({ name }));
const earlierButton = (name: string) =>
  button(m.moment_admin_attachment_move_earlier({ name }));
const laterButton = (name: string) =>
  button(m.moment_admin_attachment_move_later({ name }));

/** Adds the Direct Video the video panel's test double applies. */
function addDirectVideo() {
  fireEvent.click(addVideo());
  fireEvent.click(screen.getByText("apply direct"));
}

it("shows one line while empty and unfocused, and opens on focus", () => {
  renderWithClient(createElement(MomentComposer));

  expect(postButton().closest("[inert]")).not.toBeNull();
  expect(textbox().placeholder).toBe(m.moment_admin_text_placeholder());

  fireEvent.focus(textbox());
  expect(postButton().closest("[inert]")).toBeNull();

  // Nothing typed and focus gone: back to one line.
  fireEvent.blur(textbox());
  expect(postButton().closest("[inert]")).not.toBeNull();

  fireEvent.focus(textbox());
  type("kept open");
  fireEvent.blur(textbox());
  expect(postButton().closest("[inert]")).toBeNull();
});

it("keeps Post off while empty or over the limit, and counts only near the limit", () => {
  renderWithClient(createElement(MomentComposer));
  expect(postButton().hasAttribute("disabled")).toBe(true);

  type("   \n ");
  expect(postButton().hasAttribute("disabled")).toBe(true);

  type("hello");
  expect(screen.queryByText("5 / 1000")).toBeNull();
  expect(postButton().hasAttribute("disabled")).toBe(false);

  type("字".repeat(899));
  expect(screen.queryByText("899 / 1000")).toBeNull();
  type("字".repeat(900));
  expect(screen.getByText("900 / 1000").className).not.toContain(
    "fuwari-danger",
  );

  type("字".repeat(1003));
  expect(screen.getByText("1003 / 1000").className).toContain("fuwari-danger");
  expect(
    screen.getByText(m.moment_admin_text_too_long({ over: 3 })),
  ).toBeTruthy();
  expect(postButton().hasAttribute("disabled")).toBe(true);

  type("a\u0000b");
  expect(screen.getByText(m.moment_admin_text_invalid())).toBeTruthy();
  expect(postButton().hasAttribute("disabled")).toBe(true);
});

it("posts on Ctrl+Enter", async () => {
  api.create.mockResolvedValue(stored({ text: "quick" }));
  renderWithClient(createElement(MomentComposer));

  type("quick");
  fireEvent.keyDown(textbox(), { key: "Enter", ctrlKey: true });

  await waitFor(() =>
    expect(api.create).toHaveBeenCalledWith({ text: "quick" }),
  );
});

it("posts, then clears the form, refreshes the page data and calls onPosted", async () => {
  api.create.mockResolvedValue(stored({ text: "hello" }));
  const onPosted = vi.fn();
  renderWithClient(createElement(MomentComposer, { onPosted }));

  type("  hello \n");
  fireEvent.click(postButton());

  await waitFor(() => expect(onPosted).toHaveBeenCalledTimes(1));
  expect(api.create).toHaveBeenCalledWith({ text: "hello" });
  expect(invalidated).toHaveBeenCalledWith({ queryKey: ["moments"] });
  expect(router.invalidate).toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledWith(m.moment_admin_posted());
  expect(textbox().value).toBe("");
});

it("keeps what was typed and says why when the server refuses", async () => {
  api.create.mockRejectedValue(refused("MOMENT_IMAGE_NOT_FOUND"));
  const onPosted = vi.fn();
  renderWithClient(createElement(MomentComposer, { onPosted }));

  type("kept");
  fireEvent.click(postButton());

  expect(
    await screen.findByText(m.moment_admin_error_image_not_found()),
  ).toBeTruthy();
  expect(textbox().value).toBe("kept");
  expect(onPosted).not.toHaveBeenCalled();
  expect(router.invalidate).not.toHaveBeenCalled();
});

it("posts images in the order they were added, and lets one be removed", async () => {
  api.create.mockResolvedValue(stored());
  uploadsAs([media("up.png")]);
  renderWithClient(createElement(MomentComposer));

  pickFromLibrary();
  // Uploading closes the popover and attaches the file.
  fireEvent.click(addImages());
  fireEvent.click(screen.getByText("upload files"));
  await screen.findByAltText(imageName(2));
  pickFromLibrary();
  expect(toast.info).toHaveBeenCalledWith(m.moment_admin_image_duplicate());
  expect(screen.getAllByRole("img")).toHaveLength(2);

  // Images alone are enough to post.
  expect(postButton().hasAttribute("disabled")).toBe(false);
  fireEvent.click(removeButton(imageName(1)));
  expect(screen.getAllByRole("img")).toHaveLength(1);

  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledWith({
    attachments: [{ type: "image", url: "/images/up.png" }],
  });
});

it("shows each upload on its own and keeps Post off until they are done", async () => {
  let finish: () => void = () => {};
  api.uploadFiles.mockImplementation(
    async (
      files: Array<File>,
      options?: {
        onFileState?: (file: File, state: string, media?: unknown) => void;
      },
    ) => {
      const [first, second] = files;
      options?.onFileState?.(first, "queued");
      options?.onFileState?.(second, "queued");
      options?.onFileState?.(first, "uploading");
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      options?.onFileState?.(first, "done", media("a.png"));
      options?.onFileState?.(second, "uploading");
      options?.onFileState?.(second, "done", media("b.png"));
      return [];
    },
  );
  renderWithClient(createElement(MomentComposer));
  type("with pictures");

  fireEvent.paste(textbox(), {
    clipboardData: {
      files: [
        new File(["a"], "a.png", { type: "image/png" }),
        new File(["b"], "b.png", { type: "image/png" }),
      ],
      getData: () => "",
    },
  });

  expect(
    await screen.findByLabelText(m.moment_admin_image_uploading()),
  ).toBeTruthy();
  expect(screen.getByLabelText(m.moment_admin_image_queued())).toBeTruthy();
  expect(postButton().hasAttribute("disabled")).toBe(true);
  // Each upload holds a tile in the list from the start.
  expect(tiles()).toHaveLength(2);

  // A video added meanwhile goes after them: the images keep their place.
  addDirectVideo();
  expect(tiles()).toHaveLength(3);
  expect(postButton().hasAttribute("disabled")).toBe(true);

  finish();
  await screen.findByAltText(imageName(2));
  expect(screen.queryByLabelText(m.moment_admin_image_uploading())).toBeNull();
  expect(order()).toEqual([
    "image-a.png",
    "image-b.png",
    "video-https://video.example/clip.mp4",
  ]);
  expect(postButton().hasAttribute("disabled")).toBe(false);
});

it("uploads images pasted into the text, but leaves pasted text alone", () => {
  uploadsAs([media("shot.png")]);
  renderWithClient(createElement(MomentComposer));
  const file = new File(["x"], "shot.png", { type: "image/png" });

  // A table copied from a sheet brings a picture and its text.
  const withText = fireEvent.paste(textbox(), {
    clipboardData: { files: [file], getData: () => "a\tb" },
  });
  expect(withText).toBe(true);
  expect(api.uploadFiles).not.toHaveBeenCalled();

  const screenshot = fireEvent.paste(textbox(), {
    clipboardData: { files: [file], getData: () => "" },
  });
  expect(screenshot).toBe(false);
  expect(api.uploadFiles).toHaveBeenCalledWith([file], expect.anything());
});

it("uploads image files dropped on the box, and ignores other drags", async () => {
  uploadsAs([media("drop.png")]);
  renderWithClient(createElement(MomentComposer));
  const box = screen.getByRole("region", {
    name: m.moment_admin_composer_label(),
  });
  const file = new File(["x"], "drop.png", { type: "image/png" });

  fireEvent.drop(box, { dataTransfer: { types: ["text/plain"], files: [] } });
  expect(api.uploadFiles).not.toHaveBeenCalled();

  fireEvent.drop(box, { dataTransfer: { types: ["Files"], files: [file] } });
  await screen.findByAltText(imageName(1));
  expect(api.uploadFiles).toHaveBeenCalledWith([file], expect.anything());
});

it("takes no upload from a picture dragged from the page, then files from outside again", async () => {
  uploadsAs([media("drop.png")]);
  renderWithClient(createElement(MomentComposer));
  const box = screen.getByRole("region", {
    name: m.moment_admin_composer_label(),
  });
  const file = new File(["x"], "drop.png", { type: "image/png" });
  // The browser puts a dragged <img> into the drag as a file.
  const picture = {
    dataTransfer: { types: ["text/html", "Files"], files: [file] },
  };

  fireEvent.dragStart(box, picture);
  expect(fireEvent.dragEnter(box, picture)).toBe(true);
  expect(screen.queryByText(m.moment_admin_drop_hint())).toBeNull();
  expect(fireEvent.drop(box, picture)).toBe(true);
  expect(api.uploadFiles).not.toHaveBeenCalled();

  // The drag is over; the next one carries files from outside.
  const outside = { dataTransfer: { types: ["Files"], files: [file] } };
  fireEvent.dragEnter(box, outside);
  expect(screen.getByText(m.moment_admin_drop_hint())).toBeTruthy();
  fireEvent.drop(box, outside);
  await screen.findByAltText(imageName(1));
  expect(api.uploadFiles).toHaveBeenCalledWith([file], expect.anything());
});

it("appends pasted images after a video", async () => {
  uploadsAs([media("shot.png")]);
  renderWithClient(createElement(MomentComposer));
  addDirectVideo();

  const file = new File(["x"], "shot.png", { type: "image/png" });
  fireEvent.paste(textbox(), {
    clipboardData: { files: [file], getData: () => "" },
  });

  await screen.findByAltText(imageName(2));
  expect(api.uploadFiles).toHaveBeenCalledWith([file], expect.anything());
  expect(order()).toEqual([
    "video-https://video.example/clip.mp4",
    "image-shot.png",
  ]);
});

it("says how many pasted or dropped images were left out, and adds what fits", async () => {
  saveStoredDraft({
    text: "",
    attachments: Array.from({ length: 48 }, (_, i) => ({
      type: "image" as const,
      image: media(`${i}.png`),
    })),
  });
  uploadsAs([media("x1.png"), media("x2.png")]);
  renderWithClient(createElement(MomentComposer));

  const files = ["a", "b", "c", "d"].map(
    (name) => new File([name], `${name}.png`, { type: "image/png" }),
  );
  fireEvent.paste(textbox(), {
    clipboardData: { files, getData: () => "" },
  });

  await waitFor(() => expect(tiles()).toHaveLength(50));
  // Only the two that fit are uploaded; the other two are counted.
  expect(api.uploadFiles).toHaveBeenCalledWith(
    files.slice(0, 2),
    expect.anything(),
  );
  expect(toast.warning).toHaveBeenCalledWith(
    m.moment_admin_attachments_truncated({ limit: 50, left: 2 }),
  );
  expect(order().slice(-2)).toEqual(["image-x1.png", "image-x2.png"]);

  // A full list takes nothing more, and says so.
  fireEvent.paste(textbox(), {
    clipboardData: { files: [files[0]], getData: () => "" },
  });
  expect(api.uploadFiles).toHaveBeenCalledTimes(1);
  expect(toast.warning).toHaveBeenLastCalledWith(
    m.moment_admin_attachments_truncated({ limit: 50, left: 1 }),
  );
});

it("takes images and videos in the order they are added, and removes any one alone", async () => {
  api.create.mockResolvedValue(stored());
  renderWithClient(createElement(MomentComposer));

  pickFromLibrary();
  // Neither button is ever off for the other kind.
  expect(addVideo().hasAttribute("disabled")).toBe(false);
  addDirectVideo();
  expect(addImages().hasAttribute("disabled")).toBe(false);
  // Several videos, one after another; the video button stays on.
  expect(addVideo().hasAttribute("disabled")).toBe(false);
  fireEvent.click(addVideo());
  fireEvent.click(screen.getByText("apply other"));

  expect(order()).toEqual([
    "image-library.png",
    "video-https://video.example/clip.mp4",
    "video-https://video.example/other.mp4",
  ]);
  // A video tile shows its title and a play mark, so two can be told apart.
  expect(screen.getByText("A clip")).toBeTruthy();
  expect(screen.getByText("Another clip")).toBeTruthy();

  fireEvent.click(removeButton(videoName(2)));
  expect(order()).toEqual([
    "image-library.png",
    "video-https://video.example/other.mp4",
  ]);
  expect(screen.queryByText("A clip")).toBeNull();

  fireEvent.click(removeButton(imageName(1)));
  expect(order()).toEqual(["video-https://video.example/other.mp4"]);

  pickFromLibrary();
  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledWith({
    attachments: [
      {
        type: "video",
        src: "https://video.example/other.mp4",
        poster: null,
        title: "Another clip",
        page: null,
        duration: 30,
      },
      { type: "image", url: "/images/library.png" },
    ],
  });
});

it("posts a list of image, video, image, video in that order", async () => {
  api.create.mockResolvedValue(stored());
  saveStoredDraft({
    text: "",
    attachments: [
      { type: "image", image: media("a.png") },
      {
        type: "video",
        video: {
          kind: "direct",
          video: {
            src: "https://video.example/one.mp4",
            pageUrl: null,
            title: "One",
            cover: null,
            duration: null,
          },
        },
      },
      { type: "image", image: media("b.png") },
      {
        type: "video",
        video: {
          kind: "provider",
          source: {
            provider: "bilibili",
            videoId: "BV1xx411c7mD",
            page: null,
            start: null,
          },
          meta: { title: null, cover: null, duration: null },
        },
      },
    ],
  });
  renderWithClient(createElement(MomentComposer));
  expect(order()).toHaveLength(4);

  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledWith({
    attachments: [
      { type: "image", url: "/images/a.png" },
      {
        type: "video",
        src: "https://video.example/one.mp4",
        poster: null,
        title: "One",
        page: null,
      },
      { type: "image", url: "/images/b.png" },
      { type: "video", url: "https://www.bilibili.com/video/BV1xx411c7mD/" },
    ],
  });
});

it("keeps a draft with images and videos across a reload, in order", () => {
  const first = renderWithClient(createElement(MomentComposer));
  type("all kept");
  addDirectVideo();
  pickFromLibrary();
  fireEvent.click(addVideo());
  fireEvent.click(screen.getByText("apply other"));
  first.unmount();

  renderWithClient(createElement(MomentComposer));
  expect(textbox().value).toBe("all kept");
  expect(order()).toEqual([
    "video-https://video.example/clip.mp4",
    "image-library.png",
    "video-https://video.example/other.mp4",
  ]);
});

it("loads a draft an earlier version kept as images and a video, the video first", () => {
  localStorage.setItem(
    MOMENT_DRAFT_STORAGE_KEY,
    JSON.stringify({
      text: "earlier",
      images: [media("a.png"), media("b.png")],
      video: {
        kind: "direct",
        video: {
          src: "https://video.example/clip.mp4",
          pageUrl: null,
          title: "A clip",
          cover: null,
          duration: 95,
        },
      },
    }),
  );
  renderWithClient(createElement(MomentComposer));

  expect(textbox().value).toBe("earlier");
  expect(order()).toEqual([
    "video-https://video.example/clip.mp4",
    "image-a.png",
    "image-b.png",
  ]);
});

it("moves tiles with the buttons on them and by dragging, past the other kind, and posts that order", async () => {
  api.create.mockResolvedValue(stored());
  saveStoredDraft({
    text: "",
    attachments: [
      { type: "image", image: media("a.png") },
      {
        type: "video",
        video: {
          kind: "direct",
          video: {
            src: "https://video.example/clip.mp4",
            pageUrl: null,
            title: "A clip",
            cover: null,
            duration: null,
          },
        },
      },
      { type: "image", image: media("c.png") },
    ],
  });
  renderWithClient(createElement(MomentComposer));
  const VIDEO = "video-https://video.example/clip.mp4";
  expect(order()).toEqual(["image-a.png", VIDEO, "image-c.png"]);

  // The first cannot go earlier, the last cannot go later.
  expect(earlierButton(imageName(1)).hasAttribute("disabled")).toBe(true);
  expect(laterButton(imageName(3)).hasAttribute("disabled")).toBe(true);

  // An image goes past a video.
  fireEvent.click(laterButton(imageName(1)));
  expect(order()).toEqual([VIDEO, "image-a.png", "image-c.png"]);
  // And a video past an image.
  fireEvent.click(laterButton(videoName(1)));
  expect(order()).toEqual(["image-a.png", VIDEO, "image-c.png"]);

  const data = { setData: vi.fn(), types: [] as Array<string> };
  const [, , last] = tiles();
  fireEvent.dragStart(last, { dataTransfer: data });
  fireEvent.dragOver(tiles()[0], { dataTransfer: data });
  fireEvent.drop(tiles()[0], { dataTransfer: data });
  expect(order()).toEqual(["image-c.png", "image-a.png", VIDEO]);

  // A video dragged to the front.
  const [, , video] = tiles();
  fireEvent.dragStart(video, { dataTransfer: data });
  fireEvent.dragOver(tiles()[0], { dataTransfer: data });
  fireEvent.drop(tiles()[0], { dataTransfer: data });
  expect(order()).toEqual([VIDEO, "image-c.png", "image-a.png"]);

  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledWith({
    attachments: [
      expect.objectContaining({ type: "video", src: expect.any(String) }),
      { type: "image", url: "/images/c.png" },
      { type: "image", url: "/images/a.png" },
    ],
  });
});

it("shows every attachment of a long list and manages the last one", () => {
  saveStoredDraft({
    text: "",
    attachments: Array.from({ length: 12 }, (_, i) => ({
      type: "image" as const,
      image: media(`${i}.png`),
    })),
  });
  renderWithClient(createElement(MomentComposer));

  expect(tiles()).toHaveLength(12);
  fireEvent.click(earlierButton(imageName(12)));
  expect(order().slice(-2)).toEqual(["image-11.png", "image-10.png"]);
  fireEvent.click(removeButton(imageName(12)));
  expect(tiles()).toHaveLength(11);
});

it("turns the video button off at nine videos and says why, leaving images on", () => {
  saveStoredDraft({
    text: "",
    attachments: Array.from({ length: 9 }, (_, i) => ({
      type: "video" as const,
      video: {
        kind: "direct" as const,
        video: {
          src: `https://video.example/${i}.mp4`,
          pageUrl: null,
          title: `Clip ${i}`,
          cover: null,
          duration: null,
        },
      },
    })),
  });
  renderWithClient(createElement(MomentComposer));

  const full = button(
    off(m.moment_admin_add_video(), m.moment_admin_videos_full({ limit: 9 })),
  );
  expect(full.hasAttribute("disabled")).toBe(true);
  expect(addImages().hasAttribute("disabled")).toBe(false);

  // Removing one video turns it back on.
  fireEvent.click(removeButton(videoName(9, "Clip 8")));
  expect(addVideo().hasAttribute("disabled")).toBe(false);
});

it("turns both buttons off at fifty attachments and says why", () => {
  saveStoredDraft({
    text: "",
    attachments: [
      ...Array.from({ length: 49 }, (_, i) => ({
        type: "image" as const,
        image: media(`${i}.png`),
      })),
      {
        type: "video" as const,
        video: {
          kind: "direct" as const,
          video: {
            src: "https://video.example/last.mp4",
            pageUrl: null,
            title: "Last",
            cover: null,
            duration: null,
          },
        },
      },
    ],
  });
  renderWithClient(createElement(MomentComposer));

  const reason = m.moment_admin_attachments_full({ limit: 50 });
  expect(
    button(off(m.moment_admin_add_images(), reason)).hasAttribute("disabled"),
  ).toBe(true);
  expect(
    button(off(m.moment_admin_add_video(), reason)).hasAttribute("disabled"),
  ).toBe(true);
});

const CLIP_TILE = "video-https://video.example/clip.mp4";
const clipDraft = {
  type: "video" as const,
  video: {
    kind: "direct" as const,
    video: {
      src: "https://video.example/clip.mp4",
      pageUrl: null,
      title: "A clip",
      cover: null,
      duration: 95,
    },
  },
};

it("changes a video in its place from its tile, by a click or by its edit button", async () => {
  api.create.mockResolvedValue(stored());
  saveStoredDraft({
    text: "",
    attachments: [
      { type: "image", image: media("a.png") },
      clipDraft,
      { type: "image", image: media("c.png") },
    ],
  });
  renderWithClient(createElement(MomentComposer));
  expect(order()).toEqual(["image-a.png", CLIP_TILE, "image-c.png"]);

  // A click on the tile opens the panel filled with that video.
  fireEvent.click(tiles()[1]);
  expect(screen.getByTestId("panel-start").textContent).toBe(
    "https://video.example/clip.mp4|A clip",
  );
  fireEvent.click(screen.getByText("apply other"));
  expect(order()).toEqual([
    "image-a.png",
    "video-https://video.example/other.mp4",
    "image-c.png",
  ]);
  expect(screen.queryByTestId("panel-start")).toBeNull();
  expect(screen.getByText("Another clip")).toBeTruthy();

  // The button on the tile is the way in by keyboard, and names its tile.
  fireEvent.click(
    button(
      m.moment_admin_attachment_edit({ name: videoName(2, "Another clip") }),
    ),
  );
  expect(screen.getByTestId("panel-start").textContent).toBe(
    "https://video.example/other.mp4|Another clip",
  );
  fireEvent.click(
    screen.getByText(`apply link (${m.moment_admin_video_update()})`),
  );
  expect(order()[1]).toMatch(/^video-bilibili-BV1xx411c7mD/);
  expect(tiles()).toHaveLength(3);

  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledWith({
    attachments: [
      { type: "image", url: "/images/a.png" },
      { type: "video", url: "https://www.bilibili.com/video/BV1xx411c7mD/" },
      { type: "image", url: "/images/c.png" },
    ],
  });
});

it("changes a video with the tile's button also at nine videos, and not by the buttons on it", () => {
  saveStoredDraft({
    text: "",
    attachments: Array.from({ length: 9 }, () => clipDraft),
  });
  renderWithClient(createElement(MomentComposer));
  expect(
    button(
      off(m.moment_admin_add_video(), m.moment_admin_videos_full({ limit: 9 })),
    ).hasAttribute("disabled"),
  ).toBe(true);

  // Moving or removing a tile is not a click on the tile.
  fireEvent.click(laterButton(videoName(1)));
  fireEvent.click(removeButton(videoName(9)));
  expect(screen.queryByTestId("panel-start")).toBeNull();

  fireEvent.click(
    button(m.moment_admin_attachment_edit({ name: videoName(1) })),
  );
  expect(screen.getByTestId("panel-start")).toBeTruthy();
});

it("shows a new link's title and cover once looked up, and writes only its address", async () => {
  api.create.mockResolvedValue(stored());
  api.videoMeta.mockResolvedValue({
    title: "Looked up title",
    cover: "https://i0.hdslb.com/bfs/cover.jpg",
    duration: 61,
  });
  renderWithClient(createElement(MomentComposer));

  fireEvent.click(addVideo());
  fireEvent.click(
    screen.getByText(`apply link (${m.moment_admin_video_add()})`),
  );
  expect(api.videoMeta).toHaveBeenCalledWith({
    provider: "bilibili",
    videoId: "BV1xx411c7mD",
    page: null,
  });
  expect(await screen.findByText("Looked up title")).toBeTruthy();
  expect(loadStoredDraft()?.attachments[0]).toMatchObject({
    video: { meta: { title: "Looked up title" } },
  });

  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledWith({
    attachments: [
      { type: "video", url: "https://www.bilibili.com/video/BV1xx411c7mD/" },
    ],
  });
});

it("leaves the tile as it is when the lookup fails or finds nothing", async () => {
  api.videoMeta.mockRejectedValueOnce(new Error("unreachable"));
  renderWithClient(createElement(MomentComposer));

  fireEvent.click(addVideo());
  fireEvent.click(
    screen.getByText(`apply link (${m.moment_admin_video_add()})`),
  );
  await waitFor(() => expect(api.videoMeta).toHaveBeenCalledTimes(1));
  expect(screen.getByText(/BV1xx411c7mD/)).toBeTruthy();
  expect(toast.error).not.toHaveBeenCalled();

  api.videoMeta.mockResolvedValueOnce(null);
  fireEvent.click(addVideo());
  fireEvent.click(
    screen.getByText(`apply link (${m.moment_admin_video_add()})`),
  );
  await waitFor(() => expect(api.videoMeta).toHaveBeenCalledTimes(2));
  expect(screen.getAllByText(/BV1xx411c7mD/)).toHaveLength(2);
});

it("counts room over the files that will upload, so refused files take no place", async () => {
  saveStoredDraft({
    text: "",
    attachments: Array.from({ length: 49 }, (_, i) => ({
      type: "image" as const,
      image: media(`${i}.png`),
    })),
  });
  // As the upload does: only accepted images within the size limit are sent.
  api.uploadFiles.mockImplementation(
    async (
      files: Array<File>,
      options?: {
        onFileState?: (file: File, state: string, media?: unknown) => void;
      },
    ) => {
      const sent = files.filter(
        (file) => file.type === "image/png" && file.size <= 10 * 1024 * 1024,
      );
      for (const file of sent) options?.onFileState?.(file, "queued");
      for (const file of sent) {
        options?.onFileState?.(file, "uploading");
        options?.onFileState?.(file, "done", media("x1.png"));
      }
      return [];
    },
  );
  renderWithClient(createElement(MomentComposer));
  const box = screen.getByRole("region", {
    name: m.moment_admin_composer_label(),
  });
  const text = new File(["x"], "notes.txt", { type: "text/plain" });
  const huge = new File(["x"], "huge.png", { type: "image/png" });
  Object.defineProperty(huge, "size", { value: 11 * 1024 * 1024 });
  const first = new File(["a"], "a.png", { type: "image/png" });
  const second = new File(["b"], "b.png", { type: "image/png" });

  // One place is left. The refused files come first, and must not take it.
  fireEvent.drop(box, {
    dataTransfer: { types: ["Files"], files: [text, huge, first, second] },
  });

  await waitFor(() => expect(tiles()).toHaveLength(50));
  // The valid files that fit go up, with the refused ones for the upload to
  // report; the one valid file that did not fit is the only one left out.
  expect(api.uploadFiles).toHaveBeenCalledWith(
    [first, text, huge],
    expect.anything(),
  );
  expect(toast.warning).toHaveBeenCalledWith(
    m.moment_admin_attachments_truncated({ limit: 50, left: 1 }),
  );
  expect(order().at(-1)).toBe("image-x1.png");
});

it("posts a link video by its address and a Direct Video with the length read from the file", async () => {
  api.create.mockResolvedValue(stored());
  renderWithClient(createElement(MomentComposer));

  fireEvent.click(addVideo());
  fireEvent.click(
    screen.getByText(`apply link (${m.moment_admin_video_add()})`),
  );
  // Until the server looks it up, the tile is told by its provider and video.
  expect(screen.getByText(/BV1xx411c7mD/)).toBeTruthy();
  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(api.create).toHaveBeenLastCalledWith({
    attachments: [
      { type: "video", url: "https://www.bilibili.com/video/BV1xx411c7mD/" },
    ],
  });

  await waitFor(() => expect(addVideo()).toBeTruthy());
  fireEvent.click(addVideo());
  fireEvent.click(screen.getByText("apply direct"));
  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
  expect(api.create).toHaveBeenLastCalledWith({
    attachments: [
      {
        type: "video",
        src: "https://video.example/clip.mp4",
        poster: null,
        title: "A clip",
        page: null,
        duration: 95,
      },
    ],
  });
});

it("restores an unsent draft, keeps it as it changes and drops it once posted", async () => {
  api.create.mockResolvedValue(stored());
  saveStoredDraft({
    text: "left half way",
    attachments: [{ type: "image", image: media("kept.png") }],
  });
  renderWithClient(createElement(MomentComposer));

  expect(textbox().value).toBe("left half way");
  expect(screen.getByAltText(imageName(1))).toBeTruthy();

  type("left half way, then more");
  expect(loadStoredDraft()?.text).toBe("left half way, then more");

  fireEvent.click(postButton());
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledWith({
    text: "left half way, then more",
    attachments: [{ type: "image", url: "/images/kept.png" }],
  });
  await waitFor(() => expect(textbox().value).toBe(""));
  expect(loadStoredDraft()).toBeNull();
  expect(localStorage.getItem(MOMENT_DRAFT_STORAGE_KEY)).toBeNull();
});

it("still works where the browser refuses storage", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  renderWithClient(createElement(MomentComposer));

  type("typed anyway");
  expect(textbox().value).toBe("typed anyway");
  expect(postButton().hasAttribute("disabled")).toBe(false);
});

function renderEditor(
  moment: PublicMoment = stored(),
  onDone: () => void = vi.fn(),
) {
  renderWithClient(createElement(MomentEditor, { moment, onDone }));
  return onDone;
}

it("fills in with the Moment as shown, reads it with its token and saves only what changed", async () => {
  api.get.mockResolvedValue(stored());
  api.update.mockResolvedValue(
    stored({ text: "new words", saveToken: "token-2" }),
  );
  const onDone = renderEditor();

  // Prefilled and not editable until the read arrives.
  expect(textbox().value).toBe("first words");
  expect(textbox().readOnly).toBe(true);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith({ id: 7 }));
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  // Saving nothing is not offered.
  const save = button(m.moment_admin_save());
  expect(save.hasAttribute("disabled")).toBe(true);

  type("new words");
  fireEvent.click(save);

  await waitFor(() => expect(api.update).toHaveBeenCalled());
  expect(api.update).toHaveBeenCalledWith({
    id: 7,
    data: { text: "new words" },
    saveToken: "token-1",
  });
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(toast.success).toHaveBeenCalledWith(m.moment_admin_saved());
  expect(invalidated).toHaveBeenCalledWith({ queryKey: ["moments"] });
  expect(router.invalidate).toHaveBeenCalled();
});

const BOTH_VIDEO = {
  type: "video" as const,
  provider: "direct" as const,
  videoId: null,
  page: null,
  start: null,
  title: "A clip",
  cover: null,
  duration: 95,
  src: "https://video.example/clip.mp4",
  pageUrl: null,
};

/** A stored Direct Video, one clip apart from another by its address. */
const clipOf = (name: string) => ({
  ...BOTH_VIDEO,
  title: `Clip ${name}`,
  src: `https://video.example/${name}.mp4`,
});
const clipInput = (name: string) => ({
  type: "video" as const,
  src: `https://video.example/${name}.mp4`,
  poster: null,
  title: `Clip ${name}`,
  page: null,
  duration: BOTH_VIDEO.duration,
});
const clipTile = (name: string) => `video-https://video.example/${name}.mp4`;

/** Image, video A, image, video B: what the stopgap could not keep. */
const LIST = [imageOf("a.png"), clipOf("A"), imageOf("b.png"), clipOf("B")];

it("edits a Moment as its list is, in order, every video included", async () => {
  const moment = stored({ attachments: LIST });
  api.get.mockResolvedValue(moment);
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  expect(order()).toEqual([
    "image-a.png",
    clipTile("A"),
    "image-b.png",
    clipTile("B"),
  ]);
  expect(screen.getByText("Clip A")).toBeTruthy();
  expect(screen.getByText("Clip B")).toBeTruthy();
});

it("keeps both videos and the order when one image is removed and saved", async () => {
  const moment = stored({ attachments: LIST });
  api.get.mockResolvedValue(moment);
  api.update.mockResolvedValue(moment);
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  fireEvent.click(removeButton(imageName(1)));
  expect(order()).toEqual([clipTile("A"), "image-b.png", clipTile("B")]);
  fireEvent.click(button(m.moment_admin_save()));
  await waitFor(() => expect(api.update).toHaveBeenCalled());
  expect(api.update).toHaveBeenCalledWith({
    id: 7,
    data: {
      attachments: [
        clipInput("A"),
        { type: "image", url: "/images/b.png" },
        clipInput("B"),
      ],
    },
    saveToken: "token-1",
  });

  cleanup();
  api.update.mockClear();
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));
  fireEvent.click(removeButton(imageName(3)));
  fireEvent.click(button(m.moment_admin_save()));
  await waitFor(() => expect(api.update).toHaveBeenCalled());
  expect(api.update).toHaveBeenCalledWith({
    id: 7,
    data: {
      attachments: [
        { type: "image", url: "/images/a.png" },
        clipInput("A"),
        clipInput("B"),
      ],
    },
    saveToken: "token-1",
  });
});

it("saves a changed order alone, and states no attachments when only the text changed", async () => {
  const moment = stored({ attachments: LIST });
  api.get.mockResolvedValue(moment);
  api.update.mockResolvedValue(moment);
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  // Nothing changed yet: nothing to save.
  const save = button(m.moment_admin_save());
  expect(save.hasAttribute("disabled")).toBe(true);

  // Text alone leaves the list out of the write.
  type("only words");
  fireEvent.click(save);
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
  expect(api.update).toHaveBeenLastCalledWith({
    id: 7,
    data: { text: "only words" },
    saveToken: "token-1",
  });

  cleanup();
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));
  // Moving a video before the image ahead of it is a change of its own.
  fireEvent.click(earlierButton(videoName(2, "Clip A")));
  expect(button(m.moment_admin_save()).hasAttribute("disabled")).toBe(false);
  fireEvent.click(button(m.moment_admin_save()));
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
  expect(api.update).toHaveBeenLastCalledWith({
    id: 7,
    data: {
      attachments: [
        clipInput("A"),
        { type: "image", url: "/images/a.png" },
        { type: "image", url: "/images/b.png" },
        clipInput("B"),
      ],
    },
    saveToken: "token-1",
  });
});

it("is back to nothing to save when a move is moved back", async () => {
  const moment = stored({ attachments: LIST });
  api.get.mockResolvedValue(moment);
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  fireEvent.click(laterButton(imageName(1)));
  expect(button(m.moment_admin_save()).hasAttribute("disabled")).toBe(false);
  fireEvent.click(earlierButton(imageName(2)));
  expect(order()[0]).toBe("image-a.png");
  expect(button(m.moment_admin_save()).hasAttribute("disabled")).toBe(true);
});

it("keeps a video it cannot read as a tile, and refuses to save a changed list while it is there", async () => {
  // An address that is not https cannot be stated in a write.
  const odd = { ...BOTH_VIDEO, src: "http://insecure.example/a.mp4" };
  const moment = stored({
    attachments: [imageOf("a.png"), odd, imageOf("b.png")],
  });
  api.get.mockResolvedValue(moment);
  api.update.mockResolvedValue(moment);
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  // It is there, named, and cannot be changed, only removed.
  const unreadable = m.moment_admin_attachment_video_unreadable();
  expect(order()).toEqual(["image-a.png", "video-unreadable", "image-b.png"]);
  expect(screen.getByText(unreadable)).toBeTruthy();
  expect(
    screen.queryByRole("button", {
      name: m.moment_admin_attachment_edit({ name: videoName(2, unreadable) }),
    }),
  ).toBeNull();

  // A change to the list is refused with the reason.
  fireEvent.click(removeButton(imageName(1)));
  expect(screen.getByText(m.moment_admin_attachments_locked())).toBeTruthy();
  expect(button(m.moment_admin_save()).hasAttribute("disabled")).toBe(true);

  // Removing the video on purpose lifts it, and the list is written without it.
  fireEvent.click(removeButton(videoName(1, unreadable)));
  expect(screen.queryByText(m.moment_admin_attachments_locked())).toBeNull();
  fireEvent.click(button(m.moment_admin_save()));
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
  expect(api.update).toHaveBeenLastCalledWith({
    id: 7,
    data: { attachments: [{ type: "image", url: "/images/b.png" }] },
    saveToken: "token-1",
  });
});

it("saves the text alone of a Moment that holds a video it cannot read, without touching the list", async () => {
  const odd = { ...BOTH_VIDEO, src: "http://insecure.example/a.mp4" };
  const moment = stored({ attachments: [imageOf("a.png"), odd] });
  api.get.mockResolvedValue(moment);
  api.update.mockResolvedValue(moment);
  renderEditor(moment);
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  type("only the words");
  fireEvent.click(button(m.moment_admin_save()));
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
  expect(api.update).toHaveBeenCalledWith({
    id: 7,
    data: { text: "only the words" },
    saveToken: "token-1",
  });
});

it("gives the card back on Cancel without saving and keeps no draft", async () => {
  api.get.mockResolvedValue(stored());
  const onDone = renderEditor();
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  type("edited but abandoned");
  expect(loadStoredDraft()).toBeNull();
  fireEvent.click(button(m.common_cancel()));

  expect(onDone).toHaveBeenCalledTimes(1);
  expect(api.update).not.toHaveBeenCalled();
});

it("offers a retry when the Moment cannot be read", async () => {
  api.get.mockRejectedValueOnce(refused("INTERNAL"));
  renderEditor();

  expect(await screen.findByText(m.moment_admin_load_failed())).toBeTruthy();
  expect(textbox().readOnly).toBe(true);

  api.get.mockResolvedValueOnce(
    stored({ text: "fresh", saveToken: "token-3" }),
  );
  fireEvent.click(button(m.moment_admin_retry()));
  await waitFor(() => expect(textbox().value).toBe("fresh"));
  expect(textbox().readOnly).toBe(false);
});

it("says a Moment was changed elsewhere and loads the current version on request", async () => {
  api.get.mockResolvedValueOnce(stored());
  api.update.mockRejectedValue(
    new ORPCError("EDIT_CONFLICT", {
      status: 409,
      data: { saveToken: "token-9" },
    }),
  );
  const onDone = renderEditor();
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  type("mine");
  fireEvent.click(button(m.moment_admin_save()));

  expect(await screen.findByText(m.moment_admin_conflict_title())).toBeTruthy();
  expect(toast.success).not.toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();
  // Saving again would only conflict again.
  expect(button(m.moment_admin_save()).hasAttribute("disabled")).toBe(true);
  // What was typed stays until the Admin chooses to load the current version.
  expect(textbox().value).toBe("mine");

  api.get.mockResolvedValueOnce(
    stored({ text: "theirs", saveToken: "token-9" }),
  );
  fireEvent.click(button(m.moment_admin_conflict_load()));
  await waitFor(() => expect(textbox().value).toBe("theirs"));
  expect(screen.queryByText(m.moment_admin_conflict_title())).toBeNull();

  api.update.mockResolvedValue(stored({ text: "theirs and mine" }));
  type("theirs and mine");
  fireEvent.click(button(m.moment_admin_save()));
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
  expect(api.update).toHaveBeenLastCalledWith({
    id: 7,
    data: { text: "theirs and mine" },
    saveToken: "token-9",
  });
});

it("swaps the card for the editor and back, only for the Admin", async () => {
  api.get.mockResolvedValue(stored());
  api.update.mockResolvedValue(stored({ text: "changed" }));
  renderWithClient(createElement(MomentCard, { moment: stored() }));

  expect(screen.getByText("first words")).toBeTruthy();
  fireEvent.click(button(m.moment_admin_edit()));
  expect(screen.queryByRole("article")).toBeNull();
  await waitFor(() => expect(textbox().readOnly).toBe(false));

  type("changed");
  fireEvent.click(button(m.moment_admin_save()));
  await waitFor(() => expect(screen.getByRole("article")).toBeTruthy());
});

it("leaves a reader's card without the edit button", () => {
  admin.value = false;
  renderWithClient(createElement(MomentCard, { moment: stored() }));

  expect(
    screen.queryByRole("button", { name: m.moment_admin_edit() }),
  ).toBeNull();
});

it("asks for the edit and leaves the rest to the card", () => {
  const onEdit = vi.fn();
  renderWithClient(
    createElement(MomentAdminActions, { moment: stored(), onEdit }),
  );

  fireEvent.click(button(m.moment_admin_edit()));
  expect(onEdit).toHaveBeenCalledTimes(1);
  expect(api.get).not.toHaveBeenCalled();
});

it("asks before deleting, then deletes and refreshes", async () => {
  api.remove.mockResolvedValue({ success: true });
  renderWithClient(
    createElement(MomentAdminActions, { moment: stored(), onEdit: vi.fn() }),
  );

  fireEvent.click(button(m.moment_admin_delete()));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(m.moment_admin_delete_title())).toBeTruthy();
  expect(api.remove).not.toHaveBeenCalled();

  fireEvent.click(
    within(dialog).getByRole("button", {
      name: m.moment_admin_delete_confirm(),
    }),
  );
  await waitFor(() => expect(api.remove).toHaveBeenCalledWith({ id: 7 }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(m.moment_admin_deleted()),
  );
  expect(invalidated).toHaveBeenCalledWith({ queryKey: ["moments"] });
  expect(router.invalidate).toHaveBeenCalled();
});

it("says how many comments go with a Moment that has some", async () => {
  renderWithClient(
    createElement(MomentAdminActions, {
      moment: stored({ commentCount: 12 }),
      onEdit: vi.fn(),
    }),
  );

  fireEvent.click(button(m.moment_admin_delete()));
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByText(
      m.moment_admin_delete_message_with_comments({ count: 12 }),
    ).textContent,
  ).toContain("12");
  expect(
    within(dialog).queryByText(m.moment_admin_delete_message()),
  ).toBeNull();
});

it("leaves the comments out of the delete message when there are none", async () => {
  renderWithClient(
    createElement(MomentAdminActions, { moment: stored(), onEdit: vi.fn() }),
  );

  fireEvent.click(button(m.moment_admin_delete()));
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByText(m.moment_admin_delete_message()),
  ).toBeTruthy();
});

it("shows the comment count with a comment icon, linking to the comment section", () => {
  admin.value = false;
  renderWithClient(
    createElement(MomentCard, { moment: stored({ commentCount: 3 }) }),
  );

  const link = screen.getByRole("link", {
    name: m.moments_comments_count({ count: 3 }),
  });
  expect(link.getAttribute("href")).toBe("/moments/7#comments");
  expect(link.textContent).toBe("3");
  expect(link.querySelector("svg")).toBeTruthy();
});

it("shows 评论 instead of 0 on a Moment nobody has commented on", () => {
  admin.value = false;
  renderWithClient(createElement(MomentCard, { moment: stored() }));

  const link = screen.getByRole("link", { name: m.moments_comments() });
  expect(link.getAttribute("href")).toBe("/moments/7#comments");
  expect(link.textContent).toBe(m.moments_comments());
  expect(link.textContent).not.toContain("0");
});

it("shows the count to the Admin too, but not while the card is being edited", () => {
  api.get.mockResolvedValue(stored());
  renderWithClient(
    createElement(MomentCard, { moment: stored({ commentCount: 2 }) }),
  );

  expect(screen.getByRole("link", { name: /2/ })).toBeTruthy();
  fireEvent.click(button(m.moment_admin_edit()));
  expect(screen.queryByRole("link", { name: /2/ })).toBeNull();
});

it("puts a share button beside the comment count, and drops it while the card is edited", () => {
  api.get.mockResolvedValue(stored());
  renderWithClient(createElement(MomentCard, { moment: stored() }));

  expect(button(m.common_share())).toBeTruthy();
  fireEvent.click(button(m.moment_admin_edit()));
  expect(screen.queryByRole("button", { name: m.common_share() })).toBeNull();
});

it("does not delete when the Admin backs out", async () => {
  renderWithClient(
    createElement(MomentAdminActions, { moment: stored(), onEdit: vi.fn() }),
  );

  fireEvent.click(button(m.moment_admin_delete()));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(
    within(dialog).getByRole("button", { name: m.common_cancel() }),
  );

  expect(api.remove).not.toHaveBeenCalled();
});
