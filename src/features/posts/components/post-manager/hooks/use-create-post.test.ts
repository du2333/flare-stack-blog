// @vitest-environment jsdom
import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_FILE_SIZE } from "@/features/media/media.schema";
import { orpcClient } from "@/lib/orpc";
import { toast } from "@/lib/toast";
import { m } from "@/paraglide/messages";
import { useCreatePost } from "./use-create-post";

const { navigate, location } = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: { pathname: "" },
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouter: () => ({ state: { location } }),
}));
vi.mock("@/lib/orpc", () => ({
  orpcClient: {
    posts: { admin: { create: vi.fn() } },
    media: { upload: vi.fn(), importFromUrl: vi.fn() },
  },
  orpc: {
    media: { key: () => ["media"] },
    posts: { admin: { list: { key: () => ["posts"] } } },
    dashboard: { overview: { key: () => ["overview"] } },
  },
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const create = vi.mocked(orpcClient.posts.admin.create);
const upload = vi.mocked(orpcClient.media.upload);
const importFromUrl = vi.mocked(orpcClient.media.importFromUrl);

type Created = Awaited<ReturnType<typeof create>>;
type Media = Awaited<ReturnType<typeof upload>>;

beforeEach(() => {
  location.pathname = "/admin/posts";
  create.mockResolvedValue({ id: 7 } as Created);
  upload.mockResolvedValue({ url: "/images/saved.png" } as Media);
  importFromUrl.mockResolvedValue({ url: "/images/saved.png" } as Media);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function article(text: string, name = "post.md") {
  return new File([text], name, { type: "text/markdown" });
}

function refusal(code: string, data?: unknown) {
  return new ORPCError(code, { defined: true, status: 400, data });
}

function renderCreate() {
  const queryClient = new QueryClient();
  return renderHook(() => useCreatePost(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children),
  });
}

/** Runs the mutation as the Posts list does; without files it is a new post. */
async function run(files?: Array<File>) {
  const { result } = renderCreate();
  await act(() => result.current.mutateAsync(files).catch(() => undefined));
}

/** The title and description of the one error shown. */
function shownError() {
  expect(toast.error).toHaveBeenCalledOnce();
  const [title, options] = vi.mocked(toast.error).mock.calls[0];
  return [title, options?.description];
}

describe("why an import failed", () => {
  it("names a local image that was not chosen, and says what to choose", async () => {
    await run([article("![](img/a.png)")]);
    expect(shownError()).toEqual([
      m.admin_posts_import_image_missing({ name: "img/a.png" }),
      m.admin_posts_import_image_missing_desc(),
    ]);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    [
      new File(["x"], "a.bmp", { type: "image/bmp" }),
      m.media_invalid_type_mismatch,
    ],
    [
      new File([], "a.png", { type: "image/png" }),
      m.admin_posts_import_image_empty,
    ],
    [
      new File([new Uint8Array(MAX_FILE_SIZE + 1)], "a.png", {
        type: "image/png",
      }),
      m.media_validation_file_too_large,
    ],
  ])("says why a chosen image cannot be uploaded (%#)", async (image, why) => {
    await run([article(`![](${image.name})`), image]);
    expect(shownError()).toEqual([
      m.admin_posts_import_image_failed({ name: image.name }),
      why(),
    ]);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each([
    [
      refusal("MEDIA_INVALID", { detail: "TYPE_MISMATCH" }),
      m.media_invalid_type_mismatch,
    ],
    [
      new TypeError("Failed to fetch"),
      m.admin_posts_import_image_upload_failed,
    ],
  ])("says why the server did not take an image (%#)", async (error, why) => {
    upload.mockRejectedValue(error);
    const image = new File(["notes"], "a.png", { type: "image/png" });
    await run([article("![](a.png)"), image]);
    expect(shownError()).toEqual([
      m.admin_posts_import_image_failed({ name: "a.png" }),
      why(),
    ]);
    expect(create).not.toHaveBeenCalled();
  });

  it("does not print an embedded image's address", async () => {
    await run([article("![](data:image/bmp;base64,YQ==)")]);
    expect(shownError()[0]).toBe(
      m.admin_posts_import_image_failed({ name: "data:image" }),
    );
  });

  it("shortens a long path but keeps the file's name", async () => {
    await run([article(`![](${"folder/".repeat(40)}a.png)`)]);
    const [title] = shownError();
    expect(title).toContain("…");
    expect(title).toContain("/a.png");
    expect(title).toHaveLength(
      m.admin_posts_import_image_missing({ name: "" }).length + 100,
    );
  });

  it("says the article is too long", async () => {
    create.mockRejectedValue(
      refusal("POST_CONTENT_TOO_LARGE", {
        field: "contentJson",
        limit: 1_000_000,
        size: 2_000_000,
      }),
    );
    await run([article("Body")]);
    expect(shownError()[0]).toBe(m.editor_content_too_large({ limit: 1000 }));
  });

  it("names the images the media library does not have", async () => {
    const images = ["a", "b", "c", "d", "e"].map(
      (name) => `/images/${name}.png`,
    );
    create.mockRejectedValue(refusal("CONTENT_IMAGE_NOT_FOUND", { images }));
    await run([article(images.map((src) => `![](${src})`).join("\n\n"))]);
    expect(shownError()).toEqual([
      m.admin_posts_import_images_not_found(),
      [...images.slice(0, 3), m.admin_posts_import_more({ count: 2 })].join(
        "\n",
      ),
    ]);
  });

  it("names the links a post cannot have", async () => {
    const long = `obsidian://open?${"x".repeat(200)}`;
    const links = ["file:///a", long, "data:text/html,c", "javascript:d"];
    create.mockRejectedValue(refusal("CONTENT_LINK_INVALID", { links }));
    await run([article("Body")]);
    expect(shownError()).toEqual([
      m.admin_posts_import_links_invalid(),
      [
        "file:///a",
        `${long.slice(0, 50)}…${long.slice(-49)}`,
        "data:text/html,c",
        m.admin_posts_import_more({ count: 1 }),
      ].join("\n"),
    ]);
  });

  it("tells several articles in a folder from no usable article", async () => {
    await run([article("a", "a.md"), article("b", "b.md")]);
    expect(shownError()[0]).toBe(m.admin_posts_import_several());
    vi.mocked(toast.error).mockClear();
    await run([article(" ")]);
    expect(shownError()[0]).toBe(m.admin_posts_import_invalid());
  });

  it("says a file that is not UTF-8 was refused, and what to do", async () => {
    const gbk = new File([new Uint8Array([0xd6, 0xd0, 0xce, 0xc4])], "a.md");
    await run([gbk]);
    expect(shownError()).toEqual([
      m.admin_posts_import_not_utf8(),
      m.admin_posts_import_not_utf8_desc(),
    ]);
    expect(create).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it("asks to try again when the draft failed for no known reason", async () => {
    create.mockRejectedValue(new TypeError("Failed to fetch"));
    await run([article("Body")]);
    expect(shownError()[0]).toBe(m.admin_posts_create_failed());
  });
});

describe("remote images that could not be saved", () => {
  const url = (name: string) => `https://a.example/${name}.png`;

  it("creates the draft with their addresses and says why each failed", async () => {
    importFromUrl
      .mockRejectedValueOnce(refusal("MEDIA_IMPORT_FAILED"))
      .mockRejectedValueOnce(refusal("MEDIA_INVALID_URL"))
      .mockRejectedValueOnce(refusal("MEDIA_INVALID", { detail: "EMPTY" }));
    const names = ["a", "b", "c", "d"];
    await run([article(names.map((name) => `![](${url(name)})`).join("\n\n"))]);

    expect(create.mock.calls[0][0]).toMatchObject({
      data: {
        contentJson: {
          content: [
            { attrs: { src: url("a") } },
            { attrs: { src: url("b") } },
            { attrs: { src: url("c") } },
            { attrs: { src: "/images/saved.png" } },
          ],
        },
      },
    });
    expect(Object.keys(create.mock.calls[0][0]?.data ?? {})).toEqual([
      "title",
      "contentJson",
    ]);
    expect(navigate).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(
      m.admin_posts_import_unsaved({ count: 3 }),
      expect.objectContaining({
        description: [
          [url("a"), m.admin_posts_import_unsaved_download()],
          [url("b"), m.admin_posts_import_unsaved_address()],
          [url("c"), m.media_invalid_empty()],
        ]
          .map(([name, reason]) =>
            m.admin_posts_import_unsaved_image({ name, reason }),
          )
          .join("\n"),
      }),
    );
  });

  it("names a few of many and counts the rest", async () => {
    importFromUrl.mockRejectedValue(new TypeError("Failed to fetch"));
    const names = ["a", "b", "c", "d", "e"];
    await run([article(names.map((name) => `![](${url(name)})`).join("\n\n"))]);
    const description = vi.mocked(toast.warning).mock.calls[0][1]?.description;
    expect(description).toBe(
      [
        ...["a", "b", "c"].map((name) =>
          m.admin_posts_import_unsaved_image({
            name: url(name),
            reason: m.admin_posts_import_unsaved_unknown(),
          }),
        ),
        m.admin_posts_import_more({ count: 2 }),
      ].join("\n"),
    );
  });

  it("says nothing of them when the draft was not created", async () => {
    importFromUrl.mockRejectedValue(refusal("MEDIA_IMPORT_FAILED"));
    create.mockRejectedValue(new TypeError("Failed to fetch"));
    await run([article(`![](${url("a")})`)]);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledOnce();
  });
});

const EDITOR = { to: "/admin/posts/edit/$id", params: { id: "7" } };

describe("where a finished import leaves the Admin", () => {
  it("opens the draft on the Posts list", async () => {
    await run([article("Body")]);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(EDITOR);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("offers the draft on the page the Admin went to meanwhile", async () => {
    create.mockImplementation(async () => {
      location.pathname = "/admin/posts/edit/3";
      return { id: 7 } as Created;
    });
    await run([article("# Title\n\nBody")]);
    expect(create).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();

    expect(toast.success).toHaveBeenCalledOnce();
    const [title, options] = vi.mocked(toast.success).mock.calls[0];
    expect(title).toBe(m.admin_posts_import_done({ title: "Title" }));
    const action = options?.action as {
      label: string;
      onClick: (event: unknown) => void;
    };
    expect(action.label).toBe(m.admin_posts_import_open());
    action.onClick({});
    expect(navigate).toHaveBeenCalledExactlyOnceWith(EDITOR);
  });
});

it("offers the draft after the Posts list itself is gone", async () => {
  let finish = (_: Created) => {};
  create.mockReturnValue(
    new Promise<Created>((resolve) => {
      finish = resolve;
    }) as ReturnType<typeof create>,
  );
  const { result, unmount } = renderCreate();
  let running: Promise<unknown> | undefined;
  act(() => {
    running = result.current.mutateAsync([article("Body")]);
  });
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  location.pathname = "/admin/comments";
  unmount();
  finish({ id: 7 } as Created);
  await running;
  expect(navigate).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledExactlyOnceWith(
    m.admin_posts_import_done({ title: "post" }),
    expect.objectContaining({ action: expect.anything() }),
  );
});

it("creates an empty post and opens it from any page", async () => {
  location.pathname = "/admin/comments";
  await run();
  expect(create).toHaveBeenCalledExactlyOnceWith();
  expect(navigate).toHaveBeenCalledExactlyOnceWith(EDITOR);
});

it("says an empty post could not be created", async () => {
  create.mockRejectedValue(new TypeError("Failed to fetch"));
  await run();
  expect(shownError()).toEqual([m.admin_posts_create_failed(), undefined]);
});
