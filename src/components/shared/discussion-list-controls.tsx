"use client";

import { useRef } from "react";
import type { ReplyOrder } from "@/api/reply-query";
import { ChronologicalOrderToggle } from "@/components/shared/chronological-order-toggle";
import { UserIdentitySummary } from "@/components/shared/user-identity-summary";
import type { MediaDisplay } from "@/lib/media-display";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { cn } from "@/lib/utils";

interface DiscussionListControlsProps {
  subject: "楼层" | "回复";
  order: ReplyOrder;
  onOrderChange: (order: ReplyOrder) => void;
  authorId?: string;
  onAuthorChange: (authorId?: string) => void;
  authors: DiscussionAuthorOption[];
  authorsLoading: boolean;
  authorsError: boolean;
  onRetryAuthors: () => void;
  onRequestAuthors?: () => void;
  canSort?: boolean;
}

export interface DiscussionAuthorOption {
  id: string;
  username: string;
  avatar?: string | null;
  avatarDisplay?: MediaDisplay | null;
  displayName?: string;
  rpIdentity?: { nickname: string } | null;
  playerMarked?: boolean;
  role: "OWNER" | "COLLABORATOR" | "PARTICIPANT";
}

function roleDetail(author: DiscussionAuthorOption) {
  if (author.role === "OWNER") return "楼主";
  if (author.role === "COLLABORATOR") return "协作者";
  return author.playerMarked === false ? "参与者" : "玩家";
}

export function DiscussionListControls({
  subject, order, onOrderChange, authorId, onAuthorChange, authors,
  authorsLoading, authorsError, onRetryAuthors, onRequestAuthors, canSort = true,
}: DiscussionListControlsProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const current = authors.find((author) => author.id === authorId);
  const selectedName = current?.username ?? (authorId ? "已筛选" : undefined);
  const retry = authorsError && !authors.length;
  const busy = authorsLoading && !authors.length;
  const filterLabel = `只看某人的${subject}`;

  return (
    <div
      role="group"
      aria-label={`${subject}列表筛选与排序`}
      data-slot="discussion-options"
      className="-mr-2 ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-1 text-sm text-muted-foreground"
    >
      {retry ? (
        <Button ref={trigger} type="button" variant="ghost" size="compact" onClick={onRetryAuthors}
          aria-label="重新加载作者" className="px-2 text-muted-foreground hover:text-foreground">
          <WenyouIcon id="action.refresh" className="size-3.5" />
          重试筛选
        </Button>
      ) : (
        <Select
          value={authorId ?? "ALL"}
          onOpenChange={(open) => { if (open) onRequestAuthors?.(); }}
          onValueChange={(value) => onAuthorChange(!value || value === "ALL" ? undefined : value)}
        >
          <SelectTrigger
            ref={trigger}
            size="compact"
            aria-label={filterLabel}
            aria-description={selectedName ? `只看 ${selectedName}` : "全部发言者"}
            title={current?.username}
            className={cn(
              "min-w-0 max-w-full gap-1 border-transparent bg-transparent px-2 py-0 text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted",
              selectedName && "max-w-40 bg-primary/45 text-brand-strong",
            )}
          >
            <span className="truncate">{selectedName ?? "发言者"}</span>
          </SelectTrigger>
          <SelectContent align="end" alignItemWithTrigger={false} className="w-60 max-w-(--available-width)">
            <SelectItem value="ALL">全部发言者</SelectItem>
            {busy ? (
              <SelectItem value="LOADING" disabled>正在加载作者</SelectItem>
            ) : !authors.length ? (
              <SelectItem value="EMPTY" disabled>暂无可筛选作者</SelectItem>
            ) : authors.map((author) => (
              <SelectItem
                key={author.id}
                value={author.id}
                label={author.username}
                aria-label={`${author.username} ${roleDetail(author)}`}
                className="[&>span]:min-w-0 [&>span]:shrink"
              >
                <UserIdentitySummary
                  appearance={{ name: author.username, avatar: author.avatar ?? null, avatarDisplay: author.avatarDisplay }}
                  label={roleDetail(author)}
                  compact
                  truncate
                />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {authorId ? (
        <Tooltip content="清除发言者筛选">
          <Button
            type="button"
            variant="ghost"
            size="icon-compact"
            aria-label="清除发言者筛选"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => { trigger.current?.focus({ preventScroll: true }); onAuthorChange(undefined); }}
          >
            <WenyouIcon id="action.close" className="size-3.5" />
          </Button>
        </Tooltip>
      ) : null}
      {canSort ? (
        <ChronologicalOrderToggle
          order={order}
          onOrderChange={onOrderChange}
          accessibleName={`${subject}排序`}
          className="gap-1 px-2 aria-pressed:text-brand-strong"
        />
      ) : null}
    </div>
  );
}
