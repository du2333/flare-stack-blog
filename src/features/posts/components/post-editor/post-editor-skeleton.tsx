import { Link } from "@tanstack/react-router";
import { ArrowLeft, History, PanelRight } from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { m } from "@/paraglide/messages";
import { postStateLabel, publishActionLabel } from "../post-state";
import "./post-editor.css";

const noop = () => {};

// A real control's size with its text hidden and the colour of a block: the
// width follows the language, which a fixed width cannot.
const grey = "animate-pulse bg-(--theme-tonal-bg) post-editor-skel-text";

/**
 * The editor before its Post arrives: the header, then the title, the chips
 * and a few lines of text in the page's column, at the sizes the page has.
 * The header holds the controls that read the same for every Post (the way
 * back, the info and history buttons, the menu), still, so each is where
 * the page puts it. What depends on the Post is a block cut to the real
 * control's size: the status, and the publish button, which reads for a
 * Post that is live and unchanged (the others differ by a few characters).
 * The save line always starts as "draft saved".
 */
export function PostEditorSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <section
        className="post-editor-workspace post-editor-page overflow-hidden"
        aria-busy
      >
        <header className="post-editor-header">
          <div inert className="contents">
            <Link to="/admin/posts" className="post-editor-back">
              <ArrowLeft size={17} />
              <span>{m.admin_posts_title()}</span>
            </Link>
          </div>
          <div className="post-editor-status">
            <Badge aria-hidden className={cn(grey, "post-editor-skel-status")}>
              {postStateLabel("published")}
            </Badge>
            <div aria-hidden className="post-editor-save">
              <Skeleton className="post-editor-skel-dot" />
              <Skeleton>
                <span className="invisible">
                  {m.editor_status_draft_saved()}
                </span>
              </Skeleton>
            </div>
          </div>
          <div className="post-editor-header-actions">
            <div inert className="contents">
              <Button
                variant="plain"
                icon={<PanelRight size={16} />}
                aria-label={m.editor_info_title()}
                className="post-editor-header-tool"
              >
                <span>{m.editor_info_title()}</span>
              </Button>
              <Button
                variant="plain"
                icon={<History size={16} />}
                aria-label={m.editor_history_list_title()}
                className="post-editor-header-tool"
              >
                <span>{m.editor_history_list_title()}</span>
              </Button>
            </div>
            <div inert className="contents">
              <Button
                variant="primary"
                aria-hidden
                className={cn("post-editor-publish", grey)}
              >
                {publishActionLabel("published")}
              </Button>
            </div>
            <div inert className="contents">
              <ActionMenu
                label={m.editor_more_actions()}
                items={[{ label: m.editor_more_actions(), onSelect: noop }]}
              />
            </div>
          </div>
        </header>
        <div className="post-editor-body">
          <div className="post-editor-document">
            <Skeleton className="mb-4 h-11 w-3/4" />
            <div className="mb-9 flex gap-1.5">
              <Skeleton className="h-6.5 w-20 rounded-full" />
              <Skeleton className="h-6.5 w-16 rounded-full" />
              <Skeleton className="h-6.5 w-16 rounded-full" />
            </div>
            <div className="space-y-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="mt-8 h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
