import { AdminPage } from "@/components/admin/admin-page";
import { primaryActionOf } from "@/components/admin/primary-action-spec";
import { SearchField } from "@/components/ui/search-field";
import { Tabs } from "@/components/ui/tabs";
import { FRIEND_LINK_ADD_ACTION } from "@/features/friend-links/add-action";
import { m } from "@/paraglide/messages";
import { FriendLinkReviewSkeleton } from "./friend-link-review";
import "./friend-link-manager.css";

const noop = () => {};

/**
 * The friend links page while its first page loads: the page's own head (the
 * real add button, the tabs with "—" for their counts and the search field, all
 * still), so each takes its real size in any language, then the placeholder
 * rows.
 */
export function FriendLinkManagerPageSkeleton() {
  return (
    <AdminPage
      className="friend-workspace"
      aria-hidden="true"
      title={m.friend_links_admin_title()}
      primaryAction={primaryActionOf(FRIEND_LINK_ADD_ACTION, {
        onClick: noop,
        disabled: true,
      })}
      tabs={
        <div inert className="contents">
          <Tabs
            aria-label={m.friend_links_admin_title()}
            value="pending"
            onValueChange={noop}
            items={[
              {
                value: "pending",
                label: m.friend_links_tab_pending(),
                count: "—",
              },
              {
                value: "approved",
                label: m.friend_links_tab_approved(),
                count: "—",
              },
              {
                value: "rejected",
                label: m.friend_links_tab_rejected(),
                count: "—",
              },
            ]}
          />
        </div>
      }
      tools={
        <div inert className="contents">
          <SearchField
            variant="raised"
            shortcut="/"
            value=""
            onValueChange={noop}
            clearLabel={m.search_clear()}
            maxLength={200}
            placeholder={m.friend_review_search()}
            aria-label={m.friend_review_search()}
          />
        </div>
      }
      body="split"
      inset={false}
    >
      <FriendLinkReviewSkeleton />
    </AdminPage>
  );
}
