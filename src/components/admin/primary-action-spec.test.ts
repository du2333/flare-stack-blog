import { isValidElement } from "react";
import { expect, it } from "vitest";
import { API_KEY_CREATE_ACTION } from "@/features/api-keys/create-action";
import { FRIEND_LINK_ADD_ACTION } from "@/features/friend-links/add-action";
import { MEDIA_UPLOAD_ACTION } from "@/features/media/upload-action";
import { POST_CREATE_ACTION } from "@/features/posts/create-post-action";
import { primaryActionOf } from "./primary-action-spec";

const SPECS = {
  posts: POST_CREATE_ACTION,
  media: MEDIA_UPLOAD_ACTION,
  friendLinks: FRIEND_LINK_ADD_ACTION,
  apiKeys: API_KEY_CREATE_ACTION,
};

it.each(Object.entries(SPECS))(
  "builds the %s page's action from the same label and icon its route declares",
  (_name, spec) => {
    const action = primaryActionOf(spec, { onClick: () => {} });
    expect(spec.label().length).toBeGreaterThan(0);
    expect(action.label).toBe(spec.label());
    expect(isValidElement(action.icon)).toBe(true);
    expect((action.icon as { type: unknown }).type).toBe(spec.icon);
    expect((action.icon as { props: { size: number } }).props.size).toBe(
      spec.iconSize,
    );
  },
);

it("lets the page replace only the label, for a busy state", () => {
  const action = primaryActionOf(POST_CREATE_ACTION, {
    label: "Creating",
    onClick: () => {},
    loading: true,
  });
  expect(action.label).toBe("Creating");
  expect(action.loading).toBe(true);
});
