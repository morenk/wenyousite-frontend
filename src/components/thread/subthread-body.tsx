/** SubthreadBody：主题文档卡内的当前子贴正文（正文不进入回复楼层列表）。 */

"use client";

import type { Ref } from "react";
import { ThreadPostAuthor } from "@/components/thread/thread-post-author";
import { MarkdownContent } from "@/components/thread/markdown-content";
import type { SubthreadDetail } from "@/api/hooks/use-thread-detail";
import { hasVisibleMarkdownContent } from "@/lib/markdown";
import { cn } from "@/lib/utils";

interface SubthreadBodyProps {
  ref?: Ref<HTMLElement>;
  subthread: SubthreadDetail;
  threadId?: string;
  isDefault?: boolean;
  threadTitle?: string;
}

export function SubthreadBody({
  ref,
  subthread,
  threadId,
  isDefault = false,
  threadTitle,
}: SubthreadBodyProps) {
  const content = subthread.bodyPost?.content ?? "";
  const hideRepeatedTitle = isDefault
    && threadTitle?.trim() === subthread.title.trim();
  const titleId = `subthread-${subthread.id}-title`;

  return (
    <section ref={ref} tabIndex={-1} className="scroll-mt-20" data-slot="subthread-body" aria-labelledby={titleId}>
      <h2
        id={titleId}
        className={hideRepeatedTitle
          ? "sr-only"
          : "font-display text-xl font-medium leading-8 text-foreground"}
      >
        {subthread.title}
      </h2>

      {threadId && subthread.bodyPost?.author ? <div className={cn("mb-4 flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground", !hideRepeatedTitle && "mt-3")}>
        <ThreadPostAuthor author={subthread.bodyPost.author} threadId={threadId} avatarClassName="size-8" avatarTextClassName="text-sm" textClassName="min-w-0 text-sm [overflow-wrap:anywhere]" />
        <span className="shrink-0">正文作者</span>
      </div> : null}
      {hasVisibleMarkdownContent(content) ? (
        <div className={hideRepeatedTitle ? undefined : "mt-5"}>
          <MarkdownContent allowTextFont mentionIdentities={subthread.bodyPost?.mentionIdentities} mediaDisplays={subthread.bodyPost?.mediaDisplays} mediaAudios={subthread.bodyPost?.mediaAudios} content={content} diceRolls={subthread.bodyPost?.diceRolls} sourcePostId={subthread.bodyPost?.id} />
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          暂无正文
        </p>
      )}
    </section>
  );
}
