import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { AdminChromeProvider } from "@/components/admin/admin-chrome";
import { m } from "@/paraglide/messages";
import { PostManagerPageSkeleton } from "./post-manager-skeleton";

it("draws both the import menu and the create button in the placeholder's head", () => {
  // The placeholder is what the server sends and the first client paint
  // shows: a head without the import menu moved the create button when the
  // real page replaced it.
  const html = renderToString(
    createElement(
      AdminChromeProvider,
      null,
      createElement(PostManagerPageSkeleton),
    ),
  );
  const head = html.match(/<header[^>]*admin-page-header.*?<\/header>/s)?.[0];
  expect(head).toBeDefined();
  expect(head).toContain(m.admin_posts_import());
  expect(head).toMatch(
    new RegExp(`admin-page-primary[^>]*>.*${m.admin_posts_create()}`, "s"),
  );
  expect(head!.indexOf(m.admin_posts_import())).toBeLessThan(
    head!.indexOf(m.admin_posts_create()),
  );
});
