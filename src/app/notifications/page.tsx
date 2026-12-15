/** 通知列表页：URL ?type= 同步类型筛选，点击导航栏通知入口回到 /notifications 即重置为全部 */

"use client";

import { NAVIGATION_LABELS } from "@wenyousite/foundation/navigation";
import { Suspense, useCallback } from "react";
import { useQueryState } from "nuqs";
import { NotificationList } from "@/components/notification/notification-list";
import { MessageCenterTabs } from "@/components/message/message-center-tabs";
import { notificationTypeParser } from "@/lib/url-state";
import { PageHeader } from "@/components/layout/page-header";
import { PageShell } from "@/components/layout/page-shell";
import { LoadingState } from "@/components/shared/loading-state";

function NotificationsPageInner() {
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
      <PageHeader purpose="functional" title={NAVIGATION_LABELS.messages} />
      <MessageCenterTabs />
      <div className="mt-3">
        <NotificationList type={type ?? undefined} onTypeChange={handleTypeChange} />
      </div>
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
