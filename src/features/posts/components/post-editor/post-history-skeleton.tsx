import { useParams } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/page-heading";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { m } from "@/paraglide/messages";
import { PostHistoryHeader } from "./post-history-header";
import "./post-editor.css";

const noop = () => {};

/**
 * A Post Revision page before its data arrives: the page's own header (its
 * restore button as the page shows it while there is nothing to restore yet),
 * the pane switch and the view switch still, the version list and the
 * document as blocks, in the page's own layout.
 */
export function PostHistorySkeleton() {
  const { id } = useParams({ strict: false });
  const deleteAction = (
    <Button
      variant="plain"
      tone="danger"
      size="sm"
      disabled
      icon={<Trash2 size={15} />}
      className="post-history-delete"
    >
      {m.editor_history_delete_action()}
    </Button>
  );
  return (
    <div className="post-editor-workspace overflow-hidden" aria-busy>
      <PostHistoryHeader
        postId={Number(id)}
        action={
          <Button variant="primary" disabled>
            {m.editor_history_restore_this()}
          </Button>
        }
      />
      <div inert className="contents">
        <SegmentedControl
          aria-label={m.editor_history_list_title()}
          className="post-history-panes lg:hidden"
          size="sm"
          stretch
          value="content"
          onValueChange={noop}
          items={[
            { value: "content", label: m.editor_history_pane_content() },
            { value: "list", label: m.editor_history_list_title() },
          ]}
        />
      </div>
      <div className="post-history-body" data-pane="content">
        <section className="post-history-content">
          <div className="mx-auto flex w-[min(100%-2rem,var(--post-editor-column))] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 pt-3 pb-1">
            <div inert className="contents">
              <SegmentedControl
                aria-label={m.editor_history_view_label()}
                size="sm"
                value="content"
                onValueChange={noop}
                items={[
                  { value: "content", label: m.editor_history_view_content() },
                  { value: "diff", label: m.editor_history_view_diff() },
                ]}
              />
            </div>
          </div>
          <div className="post-editor-document post-history-document">
            <Skeleton className="mb-4 h-11 w-3/4" />
            <div className="mb-9 flex gap-1.5">
              <Skeleton className="h-6.5 w-20 rounded-full" />
              <Skeleton className="h-6.5 w-16 rounded-full" />
            </div>
            <div className="space-y-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          </div>
        </section>
        <aside
          className="post-history-sidebar"
          aria-label={m.editor_history_list_title()}
        >
          <SectionHeading
            className="post-editor-panel-heading"
            size="sm"
            title={m.editor_history_list_title()}
          />
          <div className="post-history-list">
            <Skeleton className="mb-3 h-16 rounded-[0.625rem]" />
            <Skeleton className="mb-3 h-16 rounded-[0.625rem]" />
            <Skeleton className="mb-3 h-16 rounded-[0.625rem]" />
          </div>
          {deleteAction}
        </aside>
      </div>
      <div className="lg:hidden">{deleteAction}</div>
    </div>
  );
}
