import { expect, it } from "vitest";
import { API_KEY_CREATE_ACTION } from "@/features/api-keys/create-action";
import { FRIEND_LINK_ADD_ACTION } from "@/features/friend-links/add-action";
import { MEDIA_UPLOAD_ACTION } from "@/features/media/upload-action";
import { POST_CREATE_ACTION } from "@/features/posts/create-post-action";

// The route declares the spec the phone top bar draws from; the page builds
// its action from the same constant. Two copies would drift apart, so each
// route must carry the very object its page uses.
const ROUTES = [
  ["posts", () => import("./posts/index"), POST_CREATE_ACTION],
  ["media", () => import("./media/index"), MEDIA_UPLOAD_ACTION],
  [
    "friend links",
    () => import("./friend-links/index"),
    FRIEND_LINK_ADD_ACTION,
  ],
  ["api keys", () => import("./access/api-keys"), API_KEY_CREATE_ACTION],
] as const;

it.each(ROUTES)(
  "the %s route declares the page's own primary action spec",
  async (_name, load, spec) => {
    const { Route } = await load();
    expect(Route.options.staticData?.primaryAction).toBe(spec);
  },
);
