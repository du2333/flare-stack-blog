import { Plus } from "lucide-react";
import type { PrimaryActionSpec } from "@/components/admin/primary-action-spec";
import { m } from "@/paraglide/messages";

/** The page's primary action, shared by its page and its route (see PrimaryActionSpec). */
export const POST_CREATE_ACTION: PrimaryActionSpec = {
  label: () => m.admin_posts_create(),
  icon: Plus,
  iconSize: 17,
};
