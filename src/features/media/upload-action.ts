import { Upload } from "lucide-react";
import type { PrimaryActionSpec } from "@/components/admin/primary-action-spec";
import { m } from "@/paraglide/messages";

/** The page's primary action, shared by its page and its route (see PrimaryActionSpec). */
export const MEDIA_UPLOAD_ACTION: PrimaryActionSpec = {
  label: () => m.media_upload(),
  icon: Upload,
  iconSize: 17,
};
