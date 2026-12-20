import { Link } from "@tanstack/react-router";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import type { ReactNode } from "react";
import { m } from "@/paraglide/messages";

/**
 * The head of a Post Revision page: the way back, what the page is, and its
 * one action. The page and its placeholder both render it, so the placeholder
 * cannot drift from the page.
 */
export function PostHistoryHeader({
  postId,
  action,
}: {
  postId: number;
  action: ReactNode;
}) {
  return (
    <header className="post-editor-header post-history-header">
      <Link
        to="/admin/posts/edit/$id"
        params={{ id: String(postId) }}
        className="post-editor-back"
      >
        <ArrowLeft size={17} />
        {m.editor_history_back()}
      </Link>
      <div className="post-history-context">
        <LockKeyhole size={17} />
        <div>
          <h1>{m.editor_history_readonly()}</h1>
          <p>{m.editor_history_restore_hint()}</p>
        </div>
      </div>
      <div className="post-editor-header-actions">{action}</div>
    </header>
  );
}
