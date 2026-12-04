// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newListItemIconPath } from "@/features/config/config.asset.schema";
import {
  DEFAULT_CONFIG,
  type SystemConfig,
} from "@/features/config/config.schema";
import { orpcClient } from "@/lib/orpc";
import { OverlayUpload } from "./overlay-upload";

vi.mock("@/lib/orpc", () => ({
  orpcClient: { config: { admin: { uploadAsset: vi.fn() } } },
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const uploadAsset = vi.mocked(orpcClient.config.admin.uploadAsset);

beforeEach(() => {
  uploadAsset.mockReset();
  uploadAsset.mockResolvedValue({ url: "/images/x?v=1" });
});
afterEach(cleanup);

function renderUpload(assetPath: string | (() => string)) {
  function Harness() {
    const methods = useForm<SystemConfig>({
      defaultValues: structuredClone(DEFAULT_CONFIG),
    });
    return createElement(FormProvider<SystemConfig>, {
      ...methods,
      children: createElement(OverlayUpload, {
        name: "site.avatar",
        assetPath,
        accept: ".png",
      }),
    });
  }
  const { container } = render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Harness),
    ),
  );
  return container.querySelector<HTMLInputElement>('input[type="file"]')!;
}

async function pick(input: HTMLInputElement) {
  const before = uploadAsset.mock.calls.length;
  const file = new File([new Uint8Array(1)], "a.png", { type: "image/png" });
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(uploadAsset).toHaveBeenCalledTimes(before + 1));
  return uploadAsset.mock.calls[before][0].assetPath;
}

it("asks a function for a path once per upload, so two uploads never share one", async () => {
  const input = renderUpload(() => newListItemIconPath("social/"));
  const first = await pick(input);
  const second = await pick(input);
  expect(first).toMatch(/^social\/./);
  expect(second).toMatch(/^social\/./);
  expect(first).not.toBe(second);
});

it("sends a fixed path as it is, on every upload", async () => {
  const input = renderUpload("site/avatar.png");
  expect(await pick(input)).toBe("site/avatar.png");
  expect(await pick(input)).toBe("site/avatar.png");
});
