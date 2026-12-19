// @vitest-environment jsdom
import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { orpcClient } from "@/lib/orpc";
import { toast } from "@/lib/toast";
import { m } from "@/paraglide/messages";
import { useMediaUpload } from "./use-media-upload";

vi.mock("@/lib/orpc", () => ({
  orpcClient: { media: { upload: vi.fn() } },
  orpc: { media: { key: () => ["media"] } },
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.mocked(orpcClient.media.upload).mockReset();
  vi.mocked(toast.error).mockReset();
});

function renderUpload() {
  const queryClient = new QueryClient();
  return renderHook(() => useMediaUpload(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children),
  });
}

// Text saved as photo.jpg: the browser declares it image/jpeg.
const mislabelled = new File(["notes"], "photo.jpg", { type: "image/jpeg" });

it("says why the server refused a file, not only that the upload failed", async () => {
  vi.mocked(orpcClient.media.upload).mockRejectedValue(
    new ORPCError("MEDIA_INVALID", {
      defined: true,
      status: 400,
      data: { detail: "TYPE_MISMATCH" },
    }),
  );
  const { result } = renderUpload();

  await act(() => result.current.uploadFiles([mislabelled]));

  expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
    m.media_upload_fail({ name: "photo.jpg" }),
    { description: m.media_invalid_type_mismatch() },
  );
});

it("names the file alone when the failure has no reason to give", async () => {
  vi.mocked(orpcClient.media.upload).mockRejectedValue(
    new TypeError("Failed to fetch"),
  );
  const { result } = renderUpload();

  await act(() => result.current.uploadFiles([mislabelled]));

  expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
    m.media_upload_fail({ name: "photo.jpg" }),
    { description: undefined },
  );
});
