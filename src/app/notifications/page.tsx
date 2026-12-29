/** 通知列表页：URL ?type= 同步类型筛选，点击导航栏通知入口回到 /notifications 即重置为全部 */

"use client";

import { Suspense, useCallback } from "react";
import { useReadingViewer } from "@/components/layout/reading-viewer";
import { parseAsBoolean, useQueryState } from "nuqs";
import { NotificationList } from "@/components/notification/notification-list";
import { MessageCenterHeader } from "@/components/message/message-center-header";
import { notificationTypeParser } from "@/lib/url-state";
import { PageShell } from "@/components/layout/page-shell";
import { LoadingState } from "@/components/shared/loading-state";

function NotificationsPageInner() {
  const viewer = useReadingViewer();
  const [unreadOnly, setUnreadOnly] = useQueryState("unreadOnly",
    parseAsBoolean.withDefault(false).withOptions({ history: "push", shallow: true }));
  const [type, setType] = useQueryState("type", notificationTypeParser.withOptions({
    history: "push",
    shallow: true,
  }));

  const handleTypeChange = useCallback(
    (next: string | undefined) => {
      void setType(next ? (next as NonNullable<typeof type>) : null);
    },
    [setType],
  );

  return (
    <PageShell width="feed">
      <MessageCenterHeader />
      <NotificationList type={type ?? undefined} onTypeChange={handleTypeChange}
        unreadOnly={!!viewer && unreadOnly}
        onUnreadChange={viewer ? next => void setUnreadOnly(next) : undefined} />
    </PageShell>
  );
}

export default function NotificationsPage() {
  return (
    <Suspense
      fallback={<LoadingState variant="page" label="" />}
    >
      <NotificationsPageInner />
    </Suspense>
  );
}
