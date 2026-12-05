// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { FormProvider, useForm, type UseFormReturn } from "react-hook-form";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  DEFAULT_CONFIG,
  type SystemConfig,
} from "@/features/config/config.schema";
import { FOOTER_NOTES_MAX } from "@/features/config/utils/footer-notes";
import { m } from "@/paraglide/messages";
import { FooterNotesEditor } from "./footer-notes-editor";

vi.mock("@/lib/orpc", () => ({
  orpcClient: { config: { admin: { uploadAsset: vi.fn() } } },
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Notes = NonNullable<NonNullable<SystemConfig["site"]>["footerNotes"]>;

function renderEditor(footerNotes?: Notes) {
  const form: { current?: UseFormReturn<SystemConfig> } = {};
  function Harness() {
    const methods = useForm<SystemConfig>({
      defaultValues: {
        ...structuredClone(DEFAULT_CONFIG),
        site: {
          ...structuredClone(DEFAULT_CONFIG.site),
          ...(footerNotes && { footerNotes }),
        },
      },
    });
    form.current = methods;
    return createElement(FormProvider<SystemConfig>, {
      ...methods,
      children: createElement(FooterNotesEditor),
    });
  }
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Harness),
    ),
  );
  return () => form.current!.getValues("site.footerNotes");
}

const texts = () =>
  screen
    .queryAllByLabelText(m.settings_footer_notes_text_label())
    .map((input) => (input as HTMLInputElement).value);

it("starts with the copyright note and explains the two placeholders", () => {
  renderEditor();

  expect(texts()).toEqual(["© {year} {author}"]);
  expect(
    screen.getByText(
      m.settings_footer_notes_placeholders({
        year: "{year}",
        author: "{author}",
      }),
    ),
  ).toBeTruthy();
});

it("adds notes up to the limit, then says so", () => {
  const notes = renderEditor([]);
  const add = screen.getByRole("button", {
    name: m.settings_footer_notes_add(),
  });

  expect(screen.getByText(m.settings_footer_notes_empty())).toBeTruthy();
  for (let index = 0; index < FOOTER_NOTES_MAX; index++) fireEvent.click(add);

  expect(texts()).toHaveLength(FOOTER_NOTES_MAX);
  expect((add as HTMLButtonElement).disabled).toBe(true);
  expect(
    screen.getByText(m.settings_footer_notes_limit({ max: FOOTER_NOTES_MAX })),
  ).toBeTruthy();
  expect(notes()).toHaveLength(FOOTER_NOTES_MAX);
});

it("removes a note, and moves one with the arrow keys on its handle", () => {
  const notes = renderEditor([
    { text: "First" },
    { text: "Second", href: "https://example.com/" },
    { text: "Third" },
  ]);

  fireEvent.keyDown(
    screen.getByRole("button", {
      name: m.settings_footer_notes_drag_label({ name: "First" }),
    }),
    { key: "ArrowDown" },
  );
  expect(texts()).toEqual(["Second", "First", "Third"]);

  fireEvent.click(
    screen.getAllByRole("button", {
      name: m.settings_footer_notes_remove(),
    })[2]!,
  );
  expect(notes()!.map((note) => note.text)).toEqual(["Second", "First"]);
  expect(notes()![0]!.href).toBe("https://example.com/");
});

it("completes a bare host in the link, and takes an icon away", () => {
  const notes = renderEditor([
    { text: "Filing", icon: "/images/asset/footer/a.png" },
  ]);
  const link = screen.getByLabelText(m.settings_footer_notes_href_label());

  fireEvent.change(link, { target: { value: "beian.miit.gov.cn" } });
  fireEvent.blur(link);
  expect(notes()![0]!.href).toBe("https://beian.miit.gov.cn");

  fireEvent.click(
    screen.getByRole("button", {
      name: m.settings_footer_notes_icon_remove(),
    }),
  );
  expect(notes()![0]!.icon).toBe("");
  expect(
    screen.queryByRole("button", {
      name: m.settings_footer_notes_icon_remove(),
    }),
  ).toBeNull();
});
