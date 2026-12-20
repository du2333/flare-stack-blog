// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAdminPrimaryAction } from "@/components/admin/admin-chrome";
import { POST_CREATE_ACTION } from "@/features/posts/create-post-action";
import { m } from "@/paraglide/messages";

// The top bar is drawn by `AdminLayout` and is not exported, so the layout is
// rendered with its router hooks, shell, fade, toaster and version check
// stubbed: what remains is the top bar and the chrome context it reads.
const state = vi.hoisted(() => ({
  matches: [] as Array<{ staticData: Record<string, unknown> }>,
  registers: false,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useMatches: () => state.matches,
  useLocation: ({
    select,
  }: {
    select: (location: { pathname: string }) => unknown;
  }) => select({ pathname: "/admin/posts" }),
  Outlet: () => (state.registers ? createElement(Registrar) : null),
  ClientOnly: ({ fallback }: { fallback: ReactNode }) => fallback,
}));
vi.mock("@/components/admin/admin-shell", () => ({
  AdminShell: ({
    topBar,
    children,
  }: {
    topBar: (open: () => void) => ReactNode;
    children: ReactNode;
  }) =>
    createElement(
      "div",
      null,
      topBar(() => {}),
      children,
    ),
}));
vi.mock("@/components/layout/page-fade", () => ({
  PageFade: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/layout/toaster", () => ({ Toaster: () => null }));
vi.mock("@/features/version/hooks/use-version-check", () => ({
  useVersionCheck: () => {},
}));
vi.mock("@/features/auth/queries", () => ({ readSession: vi.fn() }));

import { Route } from "./route";

/** What the page does once its effects run. */
function Registrar() {
  useAdminPrimaryAction({
    label: POST_CREATE_ACTION.label(),
    onClick: () => {},
  });
  return null;
}

function layout() {
  const Layout = Route.options.component as () => ReactNode;
  return createElement(Layout);
}

beforeEach(() => {
  state.matches = [];
  state.registers = false;
});
afterEach(cleanup);

const create = () => m.admin_posts_create();

it("draws the route's primary action as a disabled button before any page has registered one", () => {
  state.matches = [
    { staticData: {} },
    { staticData: { primaryAction: POST_CREATE_ACTION } },
  ];
  render(layout());
  const button = screen.getByRole("button", { name: create() });
  expect((button as HTMLButtonElement).disabled).toBe(true);
});

it("shows exactly one enabled button of that label once the page has registered its action", () => {
  state.matches = [{ staticData: { primaryAction: POST_CREATE_ACTION } }];
  state.registers = true;
  render(layout());
  const buttons = screen.getAllByRole("button", { name: create() });
  expect(buttons).toHaveLength(1);
  expect((buttons[0] as HTMLButtonElement).disabled).toBe(false);
});

it("draws no action button when the route declares none and the page registers none", () => {
  state.matches = [{ staticData: {} }];
  render(layout());
  expect(screen.queryByRole("button", { name: create() })).toBeNull();
  // Only the navigation button is left.
  expect(screen.getAllByRole("button")).toHaveLength(1);
});
