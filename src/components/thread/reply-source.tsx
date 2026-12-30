"use client";

import { useState, type RefObject } from "react";
import { usePost } from "@/api/hooks/use-post";
import { getApiError, isContentUnavailableError } from "@/api/errors";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBackdrop, DialogCloseButton, DialogPopup, DialogPortal, DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import { MarkdownContent } from "./markdown-content";
import type { ReplyComposerSession } from "./thread-composer-types";

interface ReplySourceProps {
  threadId: string;
  session: ReplyComposerSession;
  editor: RefObject<HTMLDivElement | null>;
}

/** 每次展开独立挂载观察者，复核之前不显示旧正文，也不将原文复制到回复稿。 */
function OriginalPost({ threadId, session }: Omit<ReplySourceProps, "editor">) {
  const query = usePost(session.replyToPostId);
  const post = query.data;
  if (query.isFetching || query.isPaused || (!query.isFetchedAfterMount && !query.error)) {
    return <p role="status" className="text-sm text-muted-foreground">正在加载原文…</p>;
  }
  const error = getApiError(query.error);
  if (query.error && !isContentUnavailableError(query.error) && error.status !== 403 &&
    !(error.code && error.code >= 40300 && error.code < 40400)) {
    return <div role="alert" className="flex items-center gap-2 text-sm">
      原文加载失败
      <Button variant="outline" size="sm" onClick={() => void query.refetch()}>重试</Button>
    </div>;
  }
  const root = session.replyToPostId === session.parentPostId;
  if (query.error || !post || post.deletedAt || post.id !== session.replyToPostId || post.kind !== "FLOOR" ||
    post.thread.id !== threadId || post.subthreadId !== session.subthreadId ||
    post.parentPostId !== (root ? null : session.parentPostId)) {
    return <p role="alert" className="text-sm text-muted-foreground">原文已不可用</p>;
  }
  return <MarkdownContent allowTextFont content={post.content} sourcePostId={post.id}
    mediaDisplays={post.mediaDisplays} mediaAudios={post.mediaAudios}
    diceRolls={post.diceRolls} mentionIdentities={post.mentionIdentities} />;
}

export function ReplySource({ threadId, session, editor }: ReplySourceProps) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" aria-expanded={open}
      title="查看原文" aria-label={`查看原文，${session.label}`}
      className="min-w-0 text-left font-medium text-brand-strong hover:underline [overflow-wrap:anywhere]"
      onClick={() => setOpen(true)}>
      {session.label}
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup aria-describedby={undefined} className="max-w-xl p-5"
            finalFocus={() => editor.current?.querySelector<HTMLElement>('[contenteditable="true"], textarea') ?? true}>
            <div className="mb-4 flex items-start justify-between gap-2">
              <DialogTitle className="min-w-0 [overflow-wrap:anywhere]">{session.label}</DialogTitle>
              <DialogCloseButton label="关闭原文" />
            </div>
            {open && <OriginalPost threadId={threadId} session={session} />}
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  </>;
}
