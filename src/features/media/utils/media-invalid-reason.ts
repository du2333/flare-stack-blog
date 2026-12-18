import { ORPCError } from "@orpc/client";
import type { MediaInvalidDetail } from "@/features/media/media.schema";
import { m } from "@/paraglide/messages";

// Every detail the server can refuse a file with has its sentence here: a new
// detail does not compile until it has one.
const REASONS: Record<MediaInvalidDetail, () => string> = {
  TYPE_MISMATCH: m.media_invalid_type_mismatch,
  TYPE_UNRECOGNIZED: m.media_invalid_type_unrecognized,
  EMPTY: m.media_invalid_empty,
  TOO_LARGE: m.media_validation_file_too_large,
  TYPE_CHANGED: m.media_replace_type_changed,
};

/**
 * Why the server refused a file (`MEDIA_INVALID`), in the user's language, for
 * the toast of a failed upload, replacement or import. Undefined for any other
 * failure, which has nothing the user could act on.
 */
export function mediaInvalidReason(error: unknown): string | undefined {
  if (!(error instanceof ORPCError) || error.code !== "MEDIA_INVALID") {
    return undefined;
  }
  const detail = (error.data as { detail?: string } | undefined)?.detail;
  return detail !== undefined && Object.hasOwn(REASONS, detail)
    ? REASONS[detail as MediaInvalidDetail]()
    : undefined;
}
