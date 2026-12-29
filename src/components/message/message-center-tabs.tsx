"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAVIGATION_LABELS } from "@wenyousite/foundation/navigation";
import { useUnreadCounts } from "@/components/layout/unread-counts-context";
import { UnreadCountBadge } from "@/components/ui/unread-count-badge";
import { cn } from "@/lib/utils";

export function MessageCenterTabs() {
  const pathname = usePathname();
  const { notificationCount, directMessageCount, pendingRequestCount = 0 } = useUnreadCounts();
  const tabs = [
    {
      href: "/notifications",
      label: NAVIGATION_LABELS.notifications,
      active: pathname.startsWith("/notifications"),
      count: notificationCount,
    },
    {
      href: "/messages",
      label: NAVIGATION_LABELS.directMessages,
      active: pathname.startsWith("/messages"),
      count: directMessageCount,
    },
  ];

  return (
    <nav className="flex min-w-0 flex-wrap items-center gap-1 max-md:w-full" aria-label="消息中心分类">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-label={tab.href === "/messages" && pendingRequestCount
            ? `私聊，${directMessageCount - pendingRequestCount} 条未读，${pendingRequestCount} 条消息请求`
            : undefined}
          aria-current={tab.active ? "page" : undefined}
          className={cn(
            "flex h-11 items-center gap-1.5 border-b-2 px-2.5 text-sm motion-safe:transition-colors active:bg-accent/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-md:flex-1 max-md:justify-center md:h-9",
            tab.active
              ? "border-brand-strong font-semibold text-brand-strong"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
          <UnreadCountBadge count={tab.count} />
        </Link>
      ))}
    </nav>
  );
}
