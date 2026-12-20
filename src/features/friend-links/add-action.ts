import { Plus } from "lucide-react";
import type { PrimaryActionSpec } from "@/components/admin/primary-action-spec";
import { m } from "@/paraglide/messages";

/** The page's primary action, shared by its page and its route (see PrimaryActionSpec). */
export const FRIEND_LINK_ADD_ACTION: PrimaryActionSpec = {
  label: () => m.friend_links_admin_add(),
  icon: Plus,
  iconSize: 17,
};
