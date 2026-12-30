"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Home, Search, Sparkles, MessagesSquare, UserRound, ArrowLeft } from "lucide-react";
import { PublishMenu } from "@/components/layout/publish-menu";
import { useUnreadCounts } from "@/components/layout/unread-counts-context";
import { UnreadCountBadge } from "@/components/ui/unread-count-badge";
import { BrandTitleMark } from "@/components/ui/brand-title-mark";
import { useAuth } from "@/lib/auth";
import { searchHref } from "@/lib/url-state";
import { cn } from "@/lib/utils";

export function isMobileMainPage(pathname: string) {
  return ["/", "/moments", "/notifications", "/messages", "/account"].includes(pathname);
}

export function MobileNavigation() {
  const pathname = usePathname();
  const { user: viewer, isInitialized } = useAuth();
  const user = isInitialized === false ? null : viewer;
  const { notificationCount, directMessageCount, pendingRequestCount = 0, countsReady } = useUnreadCounts();
  if (!isMobileMainPage(pathname)) return null;
  const count = notificationCount + directMessageCount;
  // 只计算入口链接。当前分区与筛选由 URL 决定，计数变化不触发导航。
  const inMessages = pathname === "/notifications" || pathname === "/messages";
  const messageHref = inMessages ? pathname
    : user && countsReady && directMessageCount > 0 && notificationCount === 0 ? "/messages" : "/notifications";
  const countLabel = [
    count > pendingRequestCount && `${count - pendingRequestCount} 条未读`,
    pendingRequestCount > 0 && `${pendingRequestCount} 条消息请求`,
  ].filter(Boolean).join("，");
  const items = [
    { href: "/", label: "首页", icon: Home, active: pathname === "/" },
    { href: "/moments", label: "动态", icon: Sparkles, active: pathname === "/moments" },
    { href: messageHref, label: "消息", icon: MessagesSquare, active: inMessages, count },
    { href: "/account", label: "我的", icon: UserRound, active: pathname === "/account" },
  ];
  return <nav aria-label="移动主导航" data-slot="mobile-navigation" className="md:hidden">
    {items.map((item, index) => <div key={item.label} className="contents">
      {index === 2 ? <PublishMenu userId={user?.id} mobile /> : null}
      <Link href={item.href} aria-current={item.active ? "page" : undefined}
        onNavigate={item.active && item.count !== undefined ? event => event.preventDefault() : undefined}
        aria-label={item.count ? `${item.label}，${countLabel}` : item.label}
        className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
        <span className={cn("relative flex h-8 w-14 items-center justify-center rounded-full", item.active && "bg-accent text-brand-strong")}>
          <item.icon className="size-5" aria-hidden />
          <UnreadCountBadge count={item.count ?? 0} className="absolute right-1 top-0" />
        </span>
        <span className={cn(item.active && "font-semibold text-foreground")}>{item.label}</span>
      </Link>
    </div>)}
  </nav>;
}

export function MobileBackBar({ search = true }: { search?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  if (isMobileMainPage(pathname)) return null;
  const fallback = pathname.startsWith("/messages/") ? "/messages" : pathname.startsWith("/me") ? "/account" : pathname.startsWith("/moments/") ? "/moments" : "/";
  return <div data-slot="mobile-back-bar" className="flex items-center justify-between border-b border-border/60 bg-background px-3 md:hidden">
    <Link href={fallback} onClick={(event) => {
      // 只返回本次文档中已记录的站内历史；独立启动的深链始终有可达的上级。
      if (window.history.state?.__wenyouHistory?.index > 0) {
        event.preventDefault();
        router.back();
      }
    }} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground">
      <ArrowLeft className="size-5" aria-hidden />返回
    </Link>
    {search && pathname !== "/search" ? <MobileSearchLink /> : null}
  </div>;
}

export function MobileSearchLink() {
  const pathname = usePathname();
  return <Link href={searchHref(pathname)} aria-label="搜索全站内容" className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-foreground focus-visible:outline-2 focus-visible:outline-ring"><Search className="size-5" aria-hidden /></Link>;
}

export function MobileHomeHeader() {
  return <div className="mb-2 flex items-center gap-3 md:hidden">
    <Link href="/" className="flex shrink-0 items-center gap-1 text-base font-medium" aria-label="温油站首页"><BrandTitleMark size={24} />温油站</Link>
    <Link href="/search" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-control)] border border-border bg-card px-3 text-sm text-muted-foreground"><Search className="size-4 shrink-0" aria-hidden /><span className="truncate">搜索主题</span></Link>
  </div>;
}
