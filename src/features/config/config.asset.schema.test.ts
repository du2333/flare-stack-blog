import { describe, expect, it } from "vitest";
import {
  SITE_ASSET_MAX_FILE_SIZE,
  SITE_ASSET_MAX_FILE_SIZE_MB,
  newListItemIconPath,
  parseSiteAssetUploadInput,
} from "./config.asset.schema";
import { SITE_ICON_SVG_PATH } from "./utils/site-icon";

function uploadForm(size: number, assetPath = "site/avatar.png") {
  const formData = new FormData();
  formData.set(
    "file",
    new File([new Uint8Array(size)], "avatar.png", { type: "image/png" }),
  );
  formData.set("assetPath", assetPath);
  return formData;
}

describe("parseSiteAssetUploadInput", () => {
  it("accepts a file at the size limit", () => {
    const parsed = parseSiteAssetUploadInput(
      uploadForm(SITE_ASSET_MAX_FILE_SIZE),
    );
    expect(parsed.assetPath).toBe("site/avatar.png");
  });

  it("still accepts the path used before images were shared by all Themes", () => {
    const parsed = parseSiteAssetUploadInput(
      uploadForm(1, "themes/fuwari/avatar.png"),
    );
    expect(parsed.assetPath).toBe("themes/fuwari/avatar.png");
  });

  it("refuses a path outside the site asset folders", () => {
    expect(() =>
      parseSiteAssetUploadInput(uploadForm(1, "posts/avatar.png")),
    ).toThrow();
  });

  it("names the enforced limit when a file is too large", () => {
    expect(() =>
      parseSiteAssetUploadInput(uploadForm(SITE_ASSET_MAX_FILE_SIZE + 1)),
    ).toThrow(`${SITE_ASSET_MAX_FILE_SIZE_MB}MB`);
  });
});

describe("list item icon paths", () => {
  it("gives the same item a different path on every upload", () => {
    expect(newListItemIconPath("social/")).not.toBe(
      newListItemIconPath("social/"),
    );
  });

  it("stays inside the allowed upload paths", () => {
    for (const prefix of ["social/", "footer/"] as const) {
      const parsed = parseSiteAssetUploadInput(
        uploadForm(1, newListItemIconPath(prefix)),
      );
      expect(parsed.assetPath.startsWith(prefix)).toBe(true);
    }
  });
});

describe("upload path check", () => {
  it("accepts footer/ paths", () => {
    expect(
      parseSiteAssetUploadInput(uploadForm(1, "footer/abc")).assetPath,
    ).toBe("footer/abc");
  });

  it.each(["footerx/abc", "../footer/abc", "footer/../../x", "/footerx/a"])(
    "refuses %s",
    (path) => {
      expect(() => parseSiteAssetUploadInput(uploadForm(1, path))).toThrow();
    },
  );

  it("keeps the fixed paths of the banner, avatar and site icons", () => {
    for (const path of [
      "site/banner.webp",
      "site/avatar.png",
      SITE_ICON_SVG_PATH,
    ])
      expect(parseSiteAssetUploadInput(uploadForm(1, path)).assetPath).toBe(
        path,
      );
  });
});
