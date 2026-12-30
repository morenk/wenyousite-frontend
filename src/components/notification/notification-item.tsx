/** 单条通知：类型图标 + 文案 + 时间 + 未读高亮 + 跳转 + 删除 */

"use client";

import { memo, useRef } from "react";
import Link from "next/link";
import { messagePreview } from "@/lib/message-preview";
import { MarkSystemMessageRead, readNotification, SystemMessage } from "./system-message";
import {
  MessageSquare,
  AtSign,
  ArrowRight,
  PenLine,
  FilePlus,
  UserPlus,
  Heart,
  Fuel,
  TrendingUp,
  Megaphone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StackListRow } from "@/components/ui/stack-list";
import { useConfirmedDelete } from "@/hooks/use-confirmed-delete";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { formatMarkdownPreview } from "@/lib/markdown-preview";
import { getPostHref } from "@/lib/post-navigation";
import { useNotificationActions } from "@/api/hooks/use-notification-actions";
import { UserAvatar } from "@/components/shared/user-avatar";
import { WenyouTime } from "@/components/shared/wenyou-time";
import type { NotificationItem as NotificationItemData } from "@/api/hooks/use-notifications";

interface NotificationItemProps {
  notification: NotificationItemData;
}

export const NotificationItem = memo(function NotificationItem({ notification }: NotificationItemProps) {
  const { user } = useAuth();
  // 账号或通知变化时卸载旧操作，未完成的确认不再有权删除。
  return <NotificationRow key={`${user?.id}:${notification.id}`} notification={notification} />;
});

function NotificationRow({ notification }: NotificationItemProps) {
  const { markRead, remove } = useNotificationActions();
  const marking = useRef(false);
  const deletion = useConfirmedDelete();
  const deleting = deletion.pending || remove.isPending;

  const Icon = typeIconMap[notification.type] ?? MessageSquare;
  const preview = notification.type === "system" ? messagePreview(notification.content) : undefined;
  const structuredContent = getStructuredNotificationContent(notification, preview);
  const unavailableHint = getUnavailableHint(notification);
  const targetActive = notification.target.state === "ACTIVE";
  const effectivelyRead = notification.isRead || unavailableHint !== null;
  const targetMomentId = notification.target.momentId ?? notification.momentId;
  const targetMomentCommentId = notification.target.momentCommentId ?? notification.momentCommentId;
  const href = !targetActive
    ? null
    : notification.target.kind === "post" &&
        notification.target.postId && notification.target.threadId
      ? getPostHref({
        threadId: notification.target.threadId,
        postId: notification.target.postId,
        parentPostId: notification.post?.parentPostId,
      })
    : notification.target.kind === "thread" && typeof notification.target.threadId === "string" && /^[\w-]{1,200}$/.test(notification.target.threadId)
      ? `/threads/${notification.target.threadId}`
    : notification.target.kind === "moment" && targetMomentId
      ? getMomentNotificationHref(
          targetMomentId,
          targetMomentCommentId,
          notification.momentComment?.parentCommentId,
        )
    : notification.target.kind === "user" && notification.target.userId
      ? `/users/${notification.target.userId}`
      : null;

  const handleOpen = (event: React.MouseEvent) => {
    if (deleting) {
      event.preventDefault();
      return;
    }
    if (!effectivelyRead && targetActive && !marking.current && !markRead.isPending) {
      marking.current = true;
      void readNotification(() => markRead.mutateAsync(notification.id)).finally(() => {
        marking.current = false;
      });
    }
    if (unavailableHint) {
      toast.info(unavailableHint);
    }
  };

  const handleDelete = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (deleting) return;
    event.currentTarget.focus({ preventScroll: true });
    void deletion.run({
      title: "删除这条通知？",
      description: "删除后无法恢复。",
      successMessage: "通知已删除",
    }, () => remove.mutateAsync(notification.id));
  };

  const contentClass = "flex min-w-0 flex-1 items-start gap-3 rounded-[var(--radius-compact)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @max-[15rem]:flex-col @max-[15rem]:gap-2";
  const topic = href && notification.target.kind === "post" && notification.thread
    && notification.thread.id === notification.target.threadId && !notification.thread.deletedAt
    ? notification.thread.title?.trim() : undefined;
  const hasSource = typeof notification.payload?.subthreadTitle === "string" && !!notification.payload.subthreadTitle.trim();
  const action = notification.target.kind === "thread" ? "查看主题帖" : "查看详情";
  const targetLabel = <>{action}<ArrowRight aria-hidden className="size-3.5" /></>;
  const inner = (
    <>
      <div className="relative shrink-0">
        {notification.fromUser ? (
          <UserAvatar
            name={notification.fromUser.username}
            src={notification.fromUser.avatar} display={notification.fromUser.avatarDisplay}
            className="h-9 w-9"
            textClassName="text-sm"
          />
        ) : (
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
              effectivelyRead
                ? "bg-muted text-muted-foreground"
                : "bg-primary/10 text-brand-strong",
            )}
          >
            <Icon className="h-4.5 w-4.5" />
          </div>
        )}
        {!effectivelyRead && (
          <span className="absolute right-0 top-0 size-2 rounded-full bg-brand-strong ring-2 ring-card">
            <span className="sr-only">未读</span>
          </span>
        )}
      </div>
      <div className="min-w-0 max-w-full flex-1 [overflow-wrap:anywhere] @max-[15rem]:w-full">
        <p
          className={cn(
            "text-sm leading-relaxed",
            effectivelyRead
              ? "text-muted-foreground"
              : "text-foreground",
          )}
        >
          {structuredContent ?? (sanitizeNotificationContent(notification) || "（图片内容）")}
        </p>
        {unavailableHint && (
          <p className="mt-1 text-xs font-medium text-destructive">{unavailableHint}</p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs leading-5 text-muted-foreground">
          <WenyouTime value={notification.createdAt} className="shrink-0" />
          {topic && !hasSource && !notification.content?.includes(topic) && (
            <span className="min-w-0 flex-1 truncate" title={topic}>
              <span aria-hidden className="mr-2">·</span>
              {topic}
            </span>
          )}
          {notification.type === "system" && href && (preview || notification.target.kind === "thread") && (
            preview && !deleting ? (
              <Link href={href} onClick={handleOpen} className="inline-flex min-h-8 items-center gap-1 font-semibold text-brand-strong hover:underline">
                {targetLabel}
              </Link>
            ) : (
              <span aria-disabled={deleting || undefined}
                className={cn("inline-flex items-center gap-1 font-semibold text-brand-strong aria-disabled:opacity-50", preview && "min-h-8")}>
                {targetLabel}
              </span>
            )
          )}
          {notification.type === "system" && !effectivelyRead && !href && (
            <MarkSystemMessageRead
              pending={markRead.isPending}
              disabled={deleting}
              onRead={() => markRead.mutateAsync(notification.id)}
            />
          )}
        </p>
      </div>
    </>
  );

  const content = href && !preview && !deleting ? (
    <Link
      href={href}
      onClick={handleOpen}
      className={contentClass}
    >
      {inner}
    </Link>
  ) : unavailableHint && notification.type !== "system" ? (
    <div
      aria-disabled="true"
      onClick={handleOpen}
      className={cn(contentClass, "cursor-default")}
    >
      {inner}
    </div>
  ) : (
    <div className={contentClass}>{inner}</div>
  );

  return (
    <StackListRow
      role="listitem"
      className={cn(
        "group/notice @container flex w-full items-start gap-2 px-5 py-3.5 after:pointer-events-none after:absolute after:inset-x-5 after:bottom-0 after:border-b after:border-border/60 last:after:hidden max-[639px]:px-3 max-[639px]:after:inset-x-3",
        !effectivelyRead && "bg-accent/20 hover:bg-accent/35",
      )}
    >
      {content}
      <Button
        type="button"
        variant="ghost"
        size="icon-compact"
        aria-label="删除通知"
        title="删除通知"
        aria-disabled={deleting}
        aria-busy={remove.isPending}
        onClick={handleDelete}
        className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive focus-visible:text-destructive aria-disabled:opacity-50 pointer-fine:opacity-0 group-hover/notice:opacity-100 group-focus-within/notice:opacity-100 @max-[15rem]:absolute @max-[15rem]:right-2.5 @max-[15rem]:top-3.5"
      >
        <Trash2 aria-hidden />
      </Button>
    </StackListRow>
  );
}

/** 后端状态是导航资格的唯一事实源；关联对象只用于选择更具体的历史提示。 */
function getUnavailableHint(notification: NotificationItemData): string | null {
  if (notification.target.state === "USER_DEACTIVATED") return "该用户已注销";
  if (notification.target.state !== "CONTENT_DELETED") return null;
  if (notification.type === "system" && (notification.payload?.campaignId ||
      (typeof notification.payload?.title === "string" && notification.payload.title.trim()) ||
      notification.target.kind === "thread" || notification.threadId)) return "主题帖不可用";
  if (notification.momentComment || notification.momentCommentId) return "该评论已删除";
  if (notification.moment || notification.momentId) return "该动态已删除";
  if (notification.post || notification.postId) return "该内容已删除";
  if (notification.thread || notification.threadId) return "该内容已删除";
  return "该内容已删除或不可访问";
}

function getMomentNotificationHref(
  momentId: string,
  momentCommentId?: string | null,
  parentCommentId?: string | null,
): string {
  const baseHref = `/moments/${encodeURIComponent(momentId)}`;
  if (!momentCommentId) return baseHref;

  const params = new URLSearchParams({
    comment: parentCommentId ?? momentCommentId,
  });
  if (parentCommentId) params.set("reply", momentCommentId);

  return `${baseHref}?${params.toString()}#moment-comment-${encodeURIComponent(momentCommentId)}`;
}

/** 兼容旧通知中残留的图片 Markdown、Milkdown 比例 alt、转义反斜杠及硬换行。 */
function sanitizeNotificationContent(notification: NotificationItemData): string {
  return sanitizeNotificationText(
    notification.content ?? "",
    typeof notification.payload?.preview === "string" ? notification.payload.preview : undefined,
  );
}

/** 结构化通知优先使用 payload，content 仅作为旧数据和未知类型的降级字段。 */
function getStructuredNotificationContent(notification: NotificationItemData, systemPreview?: string): React.ReactNode | null {
  const payload = notification.payload;
  if (notification.type === "system") {
    return <SystemMessage key={notification.id} title={payload?.title} content={notification.content} preview={systemPreview} />;
  }
  const actorName = typeof payload?.actorName === "string" ? payload.actorName.trim() : "";
  const rpValue = payload?.rpIdentity;
  const rpName = rpValue && typeof rpValue === "object" && "nickname" in rpValue && typeof rpValue.nickname === "string" ? rpValue.nickname : "";
  const action = typeof payload?.action === "string" ? payload.action : "";

  // 点赞通知可能已经聚合了多人，必须保留后端生成的聚合文案。
  if (!actorName || ![
    "reply",
    "mention",
    "new_post",
    "new_reply",
    "moment_reply",
    "moment_comment",
  ].includes(action)) return null;

  const preview = typeof payload?.preview === "string"
    ? sanitizeNotificationText(payload.preview)
    : "";
  const subthreadTitle = typeof payload?.subthreadTitle === "string"
    ? payload.subthreadTitle.trim()
    : "";
  const actionText = action === "moment_reply"
    ? "回复了你在动态中的评论"
    : action === "moment_comment"
      ? "评论了你的动态"
      : action === "reply"
    ? "回复了"
    : action === "new_reply"
      ? "发布了楼中楼回复"
    : action === "mention"
      ? subthreadTitle ? `在「${subthreadTitle}」提到了你` : "提到了你"
      : subthreadTitle ? `创建了新子贴「${subthreadTitle}」` : "发布了新楼层";

  return (
    <>
      <span className="font-medium text-foreground">{actorName}</span>{" "}
      {rpName ? <span className="text-muted-foreground">以「{rpName}」</span> : null}
      <span>{actionText}</span>
      {preview && <span className="mt-0.5 block text-foreground">{preview}</span>}
    </>
  );
}

function sanitizeNotificationText(rawContent: string, payloadPreview?: string): string {
  // 交给统一解析器处理转义和硬换行，不能先改写代码里的字面内容。
  let content = rawContent.trim();
  const preview = payloadPreview?.trim() ?? "";
  if (preview === "1.00") {
    content = content.replace(/1\.00\s*$/, "").trimEnd();
  }
  return formatMarkdownPreview(content, { omitImages: true, legacyHardBreaks: true });
}

const typeIconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  reply: MessageSquare,
  mention: AtSign,
  new_post: PenLine,
  thread_created: FilePlus,
  follow: UserPlus,
  like: Heart,
  tip: Fuel,
  level_up: TrendingUp,
  system: Megaphone,
};
