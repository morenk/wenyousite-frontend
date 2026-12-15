import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SystemMessage } from "@/components/notification/system-message";
import {
  Dialog, DialogBackdrop, DialogCloseButton, DialogPopup, DialogPortal, DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import { parseNotificationThreadId } from "@/lib/admin-content-reference";

type Message = { title?: string | null; content: string | null };

/** 列表只保留两行，正文与同名标题不重复；详情及确认页共用用户看到的完整内容。 */
export function AnnouncementSummary({ title, content }: Message) {
  const heading = title?.trim();
  const body = content?.trim();
  return (
    <div className="max-w-xl py-1 [overflow-wrap:anywhere]">
      {heading && <p className="line-clamp-1 font-semibold">{heading}</p>}
      {body && body !== heading && <p className="line-clamp-1 text-xs leading-5 text-muted-foreground">{body}</p>}
      {!body && !heading && "系统通知"}
    </div>
  );
}

export function AnnouncementContent({ title, content, threadId, threadTitle }: Message & {
  threadId?: string | null; threadTitle?: string | null;
}) {
  const target = threadId && parseNotificationThreadId(threadId);
  return (
    <article className="space-y-3 rounded-[var(--radius-control)] border border-border bg-muted/40 p-4 text-sm">
      <p className="space-y-2 leading-relaxed"><SystemMessage title={title} content={content} /></p>
      {target && (
        <Link href={`/threads/${target}`} prefetch={false} target="_blank" rel="noopener noreferrer"
          className="inline-flex max-w-full items-start gap-1 rounded-sm text-sm font-medium text-brand-strong hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          <span className="[overflow-wrap:anywhere]">{threadTitle?.trim() || `查看主题帖 · ${target}`}</span>
          <ArrowUpRight className="mt-0.5 size-4 shrink-0" aria-hidden />
        </Link>
      )}
    </article>
  );
}

export function AnnouncementDetail({ message, threadId, onClose, children }: {
  message: Message;
  threadId?: string | null;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup data-admin-action-dialog className="max-w-xl">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <DialogTitle>通知详情</DialogTitle>
              <DialogCloseButton label="关闭通知详情" />
            </div>
            <div className="space-y-4 p-4">
              <AnnouncementContent {...message} threadId={threadId} />
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-muted-foreground">
                {children}
              </dl>
            </div>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
