import { env } from "cloudflare:workers";
import { createMockExecutionCtx, seedAdminApiKey } from "tests/test-utils";
import { describe, expect, it } from "vitest";
import * as MediaRepo from "@/features/media/data/media.data";
import { getDb } from "@/lib/db";
import { createApiContext } from "@/lib/orpc/create-context";
import { openAPIHandler } from "@/lib/orpc/openapi-handler";

/**
 * Moments over the HTTP API, the way the Moments page and the Agent Skill
 * call it: Admin writes with an API Key, public reads with none.
 */

type Attachment = { type: "image" | "video" } & Record<string, unknown>;

type AdminMoment = {
  id: number;
  text: string;
  attachments: Array<Attachment>;
  postedAt: string;
  saveToken: string;
};

async function call(
  path: string,
  init: { method?: string; body?: unknown; apiKey?: string } = {},
) {
  const headers = new Headers();
  if (init.apiKey) headers.set("x-api-key", init.apiKey);
  let body: string | undefined;
  if (init.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.body);
  }
  const request = new Request(`http://localhost:3000/api${path}`, {
    method: init.method ?? "GET",
    headers,
    body,
  });
  const { response } = await openAPIHandler.handle(request, {
    prefix: "/api",
    context: createApiContext(request.headers, env, createMockExecutionCtx()),
  });
  if (!response) throw new Error(`No route matched ${request.method} ${path}`);
  return response;
}

async function postMoment(apiKey: string, body: unknown) {
  const response = await call("/admin/moments", {
    method: "POST",
    body,
    apiKey,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as AdminMoment;
}

function patchMoment(
  apiKey: string,
  id: number,
  data: Record<string, unknown>,
  saveToken?: string,
) {
  return call(`/admin/moments/${id}`, {
    method: "PATCH",
    body: { data, saveToken },
    apiKey,
  });
}

async function seedMedia(...keys: Array<string>) {
  for (const key of keys) {
    await MediaRepo.insertMedia(getDb(env), {
      key,
      url: `/images/${key}`,
      fileName: key,
      mimeType: "image/png",
      sizeInBytes: 1,
    });
  }
}

const img = (key: string) => ({ type: "image", url: `/images/${key}` });
const clip = (name: string) => ({
  type: "video",
  src: `https://video.example/${name}.mp4`,
});

/** Each attachment as a short label: the image's key or the video's file. */
function labels(moment: { attachments: Array<Attachment> }) {
  return moment.attachments.map((attachment) =>
    attachment.type === "image" ? attachment.key : attachment.src,
  );
}

async function codeOf(response: Response) {
  return ((await response.json()) as { code: string }).code;
}

describe("Admin Moments with an API Key", () => {
  it("posts, reads, edits and deletes a Moment", async () => {
    const apiKey = await seedAdminApiKey();
    await seedMedia("api.png");

    const created = await postMoment(apiKey, {
      text: "hello",
      attachments: [img("api.png")],
    });
    expect(created).toMatchObject({
      text: "hello",
      attachments: [{ type: "image", key: "api.png", url: "/images/api.png" }],
    });
    expect(created).not.toHaveProperty("images");
    expect(created).not.toHaveProperty("video");
    expect(typeof created.saveToken).toBe("string");

    const read = await call(`/admin/moments/${created.id}`, { apiKey });
    expect(read.status).toBe(200);
    expect(((await read.json()) as AdminMoment).saveToken).toBe(
      created.saveToken,
    );

    const edited = await patchMoment(
      apiKey,
      created.id,
      { text: "hello again" },
      created.saveToken,
    );
    expect(edited.status).toBe(200);
    const saved = (await edited.json()) as AdminMoment;
    expect(saved.text).toBe("hello again");
    expect(saved.postedAt).toBe(created.postedAt);
    expect(labels(saved)).toEqual(["api.png"]);

    const removed = await call(`/admin/moments/${created.id}`, {
      method: "DELETE",
      apiKey,
    });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ success: true });
    const gone = await call(`/admin/moments/${created.id}`, { apiKey });
    expect(gone.status).toBe(404);
    expect(await codeOf(gone)).toBe("MOMENT_NOT_FOUND");
  });

  it("answers images and videos in the order written, from every read", async () => {
    const apiKey = await seedAdminApiKey();
    await seedMedia("mixed-1.png", "mixed-2.png", "mixed-3.png");

    const created = await postMoment(apiKey, {
      text: "interleaved",
      attachments: [
        img("mixed-1.png"),
        { ...clip("a"), poster: "https://video.example/a.jpg" },
        img("mixed-2.png"),
        clip("b"),
      ],
    });
    const written = [
      "mixed-1.png",
      "https://video.example/a.mp4",
      "mixed-2.png",
      "https://video.example/b.mp4",
    ];
    expect(labels(created)).toEqual(written);
    expect(created.attachments[1]).toMatchObject({
      type: "video",
      provider: "direct",
      cover: "https://video.example/a.jpg",
    });

    const readAll = async (order: Array<string>) => {
      const admin = (await (
        await call(`/admin/moments/${created.id}`, { apiKey })
      ).json()) as AdminMoment;
      const one = (await (
        await call(`/moments/${created.id}`)
      ).json()) as AdminMoment;
      const list = (await (await call("/moments?page=1")).json()) as {
        items: Array<AdminMoment>;
      };
      const latest = (await (
        await call("/moments/latest")
      ).json()) as Array<AdminMoment>;
      for (const moment of [admin, one, list.items[0], latest[0]]) {
        expect(moment.id).toBe(created.id);
        expect(labels(moment)).toEqual(order);
        expect(moment).not.toHaveProperty("images");
        expect(moment).not.toHaveProperty("video");
      }
    };
    await readAll(written);

    const updated = await patchMoment(apiKey, created.id, {
      attachments: [
        clip("b"),
        img("mixed-3.png"),
        clip("a"),
        img("mixed-1.png"),
      ],
    });
    expect(updated.status).toBe(200);
    const rewritten = [
      "https://video.example/b.mp4",
      "mixed-3.png",
      "https://video.example/a.mp4",
      "mixed-1.png",
    ];
    expect(labels((await updated.json()) as AdminMoment)).toEqual(rewritten);
    await readAll(rewritten);

    // Text alone keeps the list.
    const retexted = await patchMoment(apiKey, created.id, { text: "kept" });
    expect(labels((await retexted.json()) as AdminMoment)).toEqual(rewritten);

    // Removing every attachment of a Moment without text is refused.
    await patchMoment(apiKey, created.id, { text: "" });
    const empty = await patchMoment(apiKey, created.id, { attachments: [] });
    expect(empty.status).toBe(400);
    expect(await codeOf(empty)).toBe("MOMENT_EMPTY");
  });

  it("refuses writes without one", async () => {
    const response = await call("/admin/moments", {
      method: "POST",
      body: { text: "anonymous" },
    });
    expect(response.status).toBe(401);
  });

  it("refuses a save after someone else's with the Edit Conflict Posts answer", async () => {
    const apiKey = await seedAdminApiKey();
    const created = await postMoment(apiKey, { text: "first" });
    const other = (await (
      await patchMoment(apiKey, created.id, { text: "other" })
    ).json()) as AdminMoment;

    const response = await patchMoment(
      apiKey,
      created.id,
      { text: "mine", attachments: [clip("mine")] },
      created.saveToken,
    );
    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      code: string;
      data: { saveToken: string };
    };
    expect(body.code).toBe("EDIT_CONFLICT");
    expect(body.data.saveToken).toBe(other.saveToken);
    const kept = (await (
      await call(`/admin/moments/${created.id}`, { apiKey })
    ).json()) as AdminMoment;
    expect(kept).toMatchObject({ text: "other", attachments: [] });
  });

  it("answers what a Moment cannot hold with its own code and details", async () => {
    const apiKey = await seedAdminApiKey();
    const create = (body: unknown) =>
      call("/admin/moments", { method: "POST", body, apiKey });

    const empty = await create({});
    expect(empty.status).toBe(400);
    expect(await codeOf(empty)).toBe("MOMENT_EMPTY");

    const long = await create({ text: "x".repeat(1001) });
    expect(long.status).toBe(400);
    expect(await long.json()).toMatchObject({
      code: "MOMENT_TEXT_TOO_LONG",
      data: { limit: 1000, length: 1001 },
    });

    const video = await create({
      attachments: [{ type: "video", src: "http://video.example/clip.mp4" }],
    });
    expect(video.status).toBe(400);
    expect(await video.json()).toMatchObject({
      code: "MOMENT_VIDEO_INVALID",
      data: { detail: "NOT_HTTPS" },
    });

    for (const duration of [0, -3, 1.5, "95"]) {
      const badLength = await create({
        attachments: [{ ...clip("clip"), duration }],
      });
      expect(badLength.status, String(duration)).toBe(400);
    }
    const measured = await postMoment(apiKey, {
      attachments: [{ ...clip("clip"), duration: 95 }],
    });
    expect(measured.attachments[0]).toMatchObject({
      provider: "direct",
      duration: 95,
    });

    for (const body of [
      { text: "x", title: "no titles" },
      // The fields the list replaced are gone.
      { text: "x", images: [] },
      { text: "x", video: { src: "https://video.example/clip.mp4" } },
      // An attachment is an image or a video, and has only its own fields.
      { attachments: [{ url: "/images/a.png" }] },
      { attachments: [{ type: "audio", url: "https://a.example/x.mp3" }] },
      { attachments: [{ type: "image", url: "/images/a.png", width: 1 }] },
      {
        attachments: [
          { type: "video", url: "https://youtu.be/dQw4w9WgXcQ", src: "x" },
        ],
      },
    ]) {
      const refused = await create(body);
      expect(refused.status, JSON.stringify(body)).toBe(400);
    }

    const kept = (await postMoment(apiKey, { text: "kept" })).id;
    expect((await patchMoment(apiKey, kept, {})).status).toBe(400);
    expect((await patchMoment(apiKey, kept, { images: [] })).status).toBe(400);
    expect((await patchMoment(apiKey, kept, { video: null })).status).toBe(400);
  });

  it("refuses more than 50 attachments or 9 videos, each with its own code, and accepts 50 and 9", async () => {
    const apiKey = await seedAdminApiKey();
    const keys = Array.from({ length: 51 }, (_, i) => `limit-${i}.png`);
    await seedMedia(...keys);
    const videos = Array.from({ length: 10 }, (_, i) => clip(`v${i}`));
    const create = (attachments: Array<unknown>) =>
      call("/admin/moments", {
        method: "POST",
        body: { attachments },
        apiKey,
      });

    const tooMany = await create(keys.map(img));
    expect(tooMany.status).toBe(400);
    expect(await tooMany.json()).toMatchObject({
      code: "MOMENT_TOO_MANY_ATTACHMENTS",
      data: { limit: 50, count: 51 },
    });

    const tooManyVideos = await create([img(keys[0]), ...videos]);
    expect(tooManyVideos.status).toBe(400);
    expect(await tooManyVideos.json()).toMatchObject({
      code: "MOMENT_TOO_MANY_VIDEOS",
      data: { limit: 9, count: 10 },
    });

    const list = (await (await call("/moments?page=1")).json()) as {
      items: Array<unknown>;
    };
    expect(list.items).toEqual([]);

    const fifty = await postMoment(apiKey, {
      attachments: [...videos.slice(0, 9), ...keys.slice(0, 41).map(img)],
    });
    expect(fifty.attachments).toHaveLength(50);
    expect(
      fifty.attachments.filter((item) => item.type === "video"),
    ).toHaveLength(9);

    const tenth = await patchMoment(apiKey, fifty.id, {
      attachments: [...videos, ...keys.slice(0, 40).map(img)],
    });
    expect(await codeOf(tenth)).toBe("MOMENT_TOO_MANY_VIDEOS");
  });
});

describe("public Moments", () => {
  it("lists, reads and tells whether Moments exist, without a key", async () => {
    const before = await call("/moments/exists");
    expect(await before.json()).toEqual({ exists: false });

    const apiKey = await seedAdminApiKey();
    const first = await postMoment(apiKey, { text: "one" });
    await postMoment(apiKey, { text: "two" });

    const list = await call("/moments?page=1");
    expect(list.status).toBe(200);
    const page = (await list.json()) as {
      items: Array<Record<string, unknown>>;
      page: number;
      totalPages: number;
    };
    expect(page.items.map((item) => item.text)).toEqual(["two", "one"]);
    expect(page).toMatchObject({ page: 1, totalPages: 1 });
    expect(page.items[0]).not.toHaveProperty("saveToken");

    const latest = await call("/moments/latest");
    expect(
      ((await latest.json()) as Array<{ text: string }>).map((m) => m.text),
    ).toEqual(["two", "one"]);

    const one = await call(`/moments/${first.id}`);
    expect(one.status).toBe(200);
    expect(((await one.json()) as { text: string }).text).toBe("one");

    const missing = await call(`/moments/${first.id + 100}`);
    expect(missing.status).toBe(404);
    expect(await codeOf(missing)).toBe("MOMENT_NOT_FOUND");

    expect(await (await call("/moments/exists")).json()).toEqual({
      exists: true,
    });
  });
});

describe("Moments that show a Media", () => {
  it("lists them newest first, titled by their text or first attachment, and refuses deleting the image", async () => {
    const apiKey = await seedAdminApiKey();
    await seedMedia("shown.png", "other.png");
    const older = await postMoment(apiKey, {
      text: "  first\n\nwords  ",
      attachments: [img("shown.png"), img("shown.png")],
    });
    const wordless = await postMoment(apiKey, {
      attachments: [img("shown.png"), clip("after")],
    });
    const videoFirst = await postMoment(apiKey, {
      attachments: [clip("before"), img("shown.png")],
    });
    await postMoment(apiKey, {
      text: "elsewhere",
      attachments: [img("other.png")],
    });

    const response = await call("/admin/media/shown.png/moments", { apiKey });
    expect(response.status).toBe(200);
    const listed = (await response.json()) as Array<{
      id: number;
      title: string;
      postedAt: string;
    }>;
    expect(listed.map(({ id, title }) => ({ id, title }))).toEqual([
      { id: videoFirst.id, title: "视频动态" },
      { id: wordless.id, title: "图片动态" },
      { id: older.id, title: "first words" },
    ]);
    expect(listed[2].postedAt).toBe(older.postedAt);

    const refused = await call("/admin/media/shown.png", {
      method: "DELETE",
      apiKey,
    });
    expect(refused.status).toBe(409);
    expect(await codeOf(refused)).toBe("MEDIA_IN_USE");

    for (const moment of [older, wordless, videoFirst]) {
      await call(`/admin/moments/${moment.id}`, { method: "DELETE", apiKey });
    }
    const after = await call("/admin/media/shown.png/moments", { apiKey });
    expect(await after.json()).toEqual([]);
  });
});
