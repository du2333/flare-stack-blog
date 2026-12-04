import { m } from "@/paraglide/messages";

export const SITE_ASSET_MAX_FILE_SIZE_MB = 8;
export const SITE_ASSET_MAX_FILE_SIZE =
  SITE_ASSET_MAX_FILE_SIZE_MB * 1024 * 1024;

export const SITE_ASSET_ACCEPTED_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
] as const;

/** Where the icon of a list item (a social link, a Footer Note) is stored. */
const LIST_ITEM_ICON_PREFIXES = ["social/", "footer/"] as const;

const ALLOWED_ASSET_PREFIXES = [
  "favicon/",
  ...LIST_ITEM_ICON_PREFIXES,
  // Banner image and avatar, shared by every Theme.
  "site/",
  // Where they were uploaded before; saved addresses still point here.
  "themes/fuwari/",
] as const;

/**
 * A fresh path for the icon of one list item. An index or a position would let
 * an upload overwrite the file of another item after a delete or a reorder.
 */
export function newListItemIconPath(
  prefix: (typeof LIST_ITEM_ICON_PREFIXES)[number],
): string {
  return `${prefix}${crypto.randomUUID()}`;
}

function isAllowedAssetPath(path: string): boolean {
  const normalized = path.replace(/^\/+/, "").replace(/\\/g, "/");
  // A dot segment would leave the allowed folder after the prefix matched.
  if (
    normalized.split("/").some((segment) => segment === "." || segment === "..")
  )
    return false;
  return ALLOWED_ASSET_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function parseSiteAssetUploadInput(formData: FormData): {
  file: File;
  assetPath: string;
} {
  const file = formData.get("file");
  if (!(file instanceof File)) {
    throw new Error(m.settings_asset_validation_file_required());
  }

  const assetPath = formData.get("assetPath");
  if (typeof assetPath !== "string" || !assetPath.trim()) {
    throw new Error(m.settings_asset_validation_path_required());
  }

  const trimmedPath = assetPath.trim().replace(/^\/+/, "").replace(/\\/g, "/");
  if (!isAllowedAssetPath(trimmedPath)) {
    throw new Error(m.settings_asset_validation_path_invalid());
  }

  if (file.size > SITE_ASSET_MAX_FILE_SIZE) {
    throw new Error(
      m.settings_asset_validation_file_too_large({
        maxSizeMb: SITE_ASSET_MAX_FILE_SIZE_MB,
      }),
    );
  }

  const mime = file.type.toLowerCase();
  const ext = file.name.split(".").pop()?.toLowerCase();
  const allowedMimes = new Set<string>(SITE_ASSET_ACCEPTED_TYPES);
  const allowedExts = new Set([
    "jpeg",
    "jpg",
    "png",
    "webp",
    "gif",
    "svg",
    "ico",
  ]);

  if (!allowedMimes.has(mime) && !allowedExts.has(ext ?? "")) {
    throw new Error(m.settings_asset_validation_file_invalid_type());
  }

  return { file, assetPath: trimmedPath };
}
