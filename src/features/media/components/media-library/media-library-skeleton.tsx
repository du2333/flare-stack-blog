import type { CSSProperties } from "react";
import { Link2 } from "lucide-react";
import { AdminPage } from "@/components/admin/admin-page";
import { primaryActionOf } from "@/components/admin/primary-action-spec";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MEDIA_UPLOAD_ACTION } from "@/features/media/upload-action";
import { m } from "@/paraglide/messages";
import { MediaToolbar, type MediaView } from "./components/media-toolbar";
import "./media-library.css";

const noop = () => {};

/** Tile shapes for the loading wall, so it looks like photographs, not a grid. */
const SKELETON_RATIOS = [
  1.5, 1, 1.78, 0.75, 1.33, 1.6, 1, 1.5, 1.33, 0.8, 1.78, 1.2,
];

export function MediaCollectionSkeleton({
  view = "grid",
}: {
  view?: MediaView;
}) {
  if (view === "grid")
    return (
      <div className="media-gallery" aria-hidden="true">
        {SKELETON_RATIOS.map((ratio, index) => (
          <Skeleton
            key={index}
            shimmer
            className="media-gallery-item"
            style={{ "--media-ratio": ratio } as CSSProperties}
          />
        ))}
      </div>
    );
  return (
    <div className="media-list-skeleton" aria-hidden="true">
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index}>
          <Skeleton shimmer className="media-skeleton-image" />
          <Skeleton shimmer className="media-skeleton-label" />
        </div>
      ))}
    </div>
  );
}

/**
 * The media page while it loads: its own head (the real link-import and
 * upload buttons and the toolbar, all still, with "—" for the counts), then
 * the placeholder wall.
 */
export function MediaLibraryPageSkeleton() {
  return (
    <AdminPage
      className="media-workspace"
      title={m.media_title()}
      count="—"
      primaryAction={primaryActionOf(MEDIA_UPLOAD_ACTION, {
        onClick: noop,
        disabled: true,
      })}
      actions={
        <div inert className="contents">
          <Button variant="outline" icon={<Link2 size={16} />}>
            {m.media_import_link()}
          </Button>
        </div>
      }
      toolbar={
        <div inert className="contents">
          <MediaToolbar
            unusedOnly={false}
            onUnusedOnlyChange={noop}
            search=""
            onSearchChange={noop}
            sort="newest"
            onSortChange={noop}
            view="grid"
            onViewChange={noop}
          />
        </div>
      }
      body="list"
      scroll={false}
      inset={false}
    >
      <div className="media-workspace-body">
        <div className="media-browser">
          <MediaCollectionSkeleton />
        </div>
      </div>
    </AdminPage>
  );
}
