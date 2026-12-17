"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, useEffect, useRef, useState } from "react";
import { Collapsible } from "@base-ui/react/collapsible";
import {
  BellRing,
  BookOpenCheck,
  ChevronDown,
  ClipboardList,
  FolderTree,
  Gauge,
  LayoutList,
  LockKeyhole,
  LogOut,
  Menu,
  ScrollText,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Type,
  Users,
} from "lucide-react";
import { useAdminLogout, useAdminSession } from "@/api/hooks/use-admin";
import { BrandTitleMark } from "@/components/ui/brand-title-mark";
import { Button } from "@/components/ui/button";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { DialogSuspended } from "@/components/ui/dialog";
import { adminLoginHref } from "@/lib/admin-session-url";
import { getApiErrorMessage } from "@/api/errors";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const primaryNavigation = [
  { href: "/station/dashboard", label: "总览", icon: Gauge },
  { href: "/station/users", label: "用户管理", icon: Users },
  { href: "/station/content", label: "内容管理", icon: LayoutList },
] as const;

function navigationClass(active: boolean) {
  return cn(
    "flex h-9 items-center gap-2.5 rounded-[var(--radius-control)] px-3 text-sm transition-colors duration-[var(--motion-fast)]",
    "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
    active ? "bg-accent font-semibold text-accent-foreground" : "font-medium text-foreground hover:bg-muted",
  );
}

const navigationGroups = [
  {
    label: "运营管理",
    icon: SlidersHorizontal,
    items: [
      { href: "/station/announcements", label: "站内通知", icon: BellRing },
      {
        href: "/station/mobile-releases",
        label: "移动端版本",
        icon: Smartphone,
      },
      { href: "/station/text-fonts", label: "正文字体", icon: Type },
      { href: "/station/taxonomy", label: "分类与标签", icon: FolderTree },
    ],
  },
  {
    label: "举报与申诉",
    icon: ShieldAlert,
    items: [
      { href: "/station/cases", label: "举报处理", icon: ClipboardList },
      { href: "/station/appeals", label: "申诉复核", icon: BookOpenCheck },
    ],
  },
  {
    label: "系统管理",
    icon: LockKeyhole,
    items: [
      { href: "/station/operations", label: "运行设置", icon: Settings2 },
      {
        href: "/station/accounts",
        label: "管理员账号",
        icon: ShieldCheck,
        superOnly: true,
      },
      { href: "/station/audit", label: "操作日志", icon: ScrollText },
    ],
  },
] as const;

export function StationFrame({
  title,
  children,
  fullBleed = false,
}: {
  title: string;
  children: React.ReactNode;
  fullBleed?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const session = useAdminSession();
  const logout = useAdminLogout();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigationToggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (session.sessionStatus === "unauthenticated") {
      router.replace(
        session.reason === "logout"
          ? "/station"
          : adminLoginHref(window.location.pathname + window.location.search),
      );
    }
  }, [router, session.sessionStatus, session.reason]);

  if (session.sessionStatus === "unauthenticated" || !session.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted text-sm text-muted-foreground">
        {session.sessionStatus === "unavailable" ? (
          <div className="space-y-3 text-center">
            <p>暂时无法验证登录状态</p>
            <Button pending={session.isFetching} onClick={() => void session.refetch()}>重试</Button>
          </div>
        ) : (
          "正在验证登录状态…"
        )}
      </div>
    );
  }

  const administrator = session.data;
  const locked = session.sessionStatus === "unavailable";
  const signOut = async () => {
    if (logout.isPending) return;
    try {
      await logout.mutateAsync();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "退出失败，请重试"));
    }
  };
  const visibleGroups = navigationGroups.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        !("superOnly" in item) ||
        !item.superOnly ||
        administrator.user.role === "SUPER_ADMIN",
    ),
  }));
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const workspace = (
    <div
      hidden={locked}
      data-slot="station-shell"
      className="min-h-screen w-full min-w-0 overflow-x-hidden bg-muted/55 text-foreground"
    >
      <a href="#station-workspace" className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:top-2 focus-visible:left-3 focus-visible:z-[var(--layer-chrome)] focus-visible:rounded-[var(--radius-control)] focus-visible:bg-card focus-visible:px-3 focus-visible:py-2">
        跳到工作区
      </a>
      <aside className="w-full border-border bg-card md:fixed md:inset-y-0 md:left-0 md:z-20 md:flex md:w-52 md:flex-col md:border-r">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border pl-3 pr-16 md:px-4">
          <Button
            ref={navigationToggle}
            type="button"
            variant="ghost"
            size="icon-compact"
            className="shrink-0 md:hidden"
            aria-label={navigationOpen ? "收起管理导航" : "展开管理导航"}
            aria-expanded={navigationOpen}
            aria-controls="station-navigation"
            onClick={() => setNavigationOpen((open) => !open)}
          >
            <Menu />
          </Button>
          <Link href="/station/dashboard" className="flex min-h-8 items-center gap-2.5 rounded-[var(--radius-control)]">
            <BrandTitleMark size={24} />
            <span className="font-sans text-base font-semibold">温油站管理后台</span>
          </Link>
        </div>

        <div
          id="station-navigation"
          className={cn(
            "max-h-[calc(100dvh-3rem)] flex-col overflow-y-auto md:flex md:min-h-0 md:max-h-none md:flex-1",
            navigationOpen ? "flex" : "hidden",
          )}
          onClickCapture={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest("a[href]")
            )
              setNavigationOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && navigationOpen) {
              setNavigationOpen(false);
              navigationToggle.current?.focus();
            }
          }}
        >
          <nav
            inert={session.sessionStatus !== "authenticated"}
            aria-label="管理功能"
            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-2 py-2"
          >
            {primaryNavigation.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} aria-current={isActive(href) ? "page" : undefined}
                className={navigationClass(isActive(href))}>
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            ))}
            {visibleGroups.map((group) => {
              const groupActive = group.items.some(item => isActive(item.href));
              const GroupIcon = group.icon;
              return (
                <Collapsible.Root
                  key={group.label}
                  defaultOpen
                  className="mt-2 border-t border-border/70 pt-1"
                >
                  <Collapsible.Trigger
                    className={cn(
                      "group flex h-8 w-full items-center gap-2.5 rounded-[var(--radius-control)] px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground motion-reduce:transition-none",
                      groupActive && "text-brand-strong",
                    )}
                  >
                    <GroupIcon className="size-4" aria-hidden />
                    <span className="flex-1 text-left">{group.label}</span>
                    <ChevronDown aria-hidden className="size-3.5 transition-transform duration-[var(--motion-fast)] group-data-[panel-open]:rotate-180 motion-reduce:transition-none" />
                  </Collapsible.Trigger>
                  <Collapsible.Panel data-slot="station-navigation-panel" className="h-[var(--collapsible-panel-height)] overflow-hidden transition-[height] duration-[var(--motion-fast)] data-[closed]:h-0 motion-reduce:transition-none">
                    <div className="space-y-0.5 pt-0.5">
                      {group.items.map((item) => {
                        const active = isActive(item.href);
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={navigationClass(active)}
                          >
                            <Icon className="size-4" aria-hidden />
                            {item.label}
                          </Link>
                        );
                      })}
                    </div>
                  </Collapsible.Panel>
                </Collapsible.Root>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {administrator.user.username}
              </p>
              <p className="text-xs text-muted-foreground">
                {administrator.user.role === "SUPER_ADMIN"
                  ? "超级管理员"
                  : "管理员"}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              title="退出登录"
              aria-label="退出登录"
              className="text-muted-foreground hover:text-foreground"
              pending={logout.isPending}
              onClick={signOut}
            >
              <LogOut aria-hidden />
            </Button>
          </div>
        </div>
      </aside>

      <div data-slot="station-content" className="min-w-0 md:pl-52">
        <header className="flex min-h-12 min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2 md:pr-16">
          <div>
            <h1 className="font-sans text-lg font-semibold">
              {title}
            </h1>
          </div>
          {session.sessionStatus === "checking" ? (
            <span role="status" className="text-sm text-muted-foreground">
              正在验证登录状态…
            </span>
          ) : null}
        </header>
        <main
          key={`${session.generation}:${administrator.user.id}`}
          inert={session.sessionStatus !== "authenticated"}
          id="station-workspace"
          tabIndex={-1}
          data-slot="station-workspace"
          className={cn(
            "min-w-0 max-w-full",
            fullBleed ? "h-[calc(100vh-3rem)]" : "p-4",
          )}
        >
          {/* 复核中断只隐藏原会话草稿，身份或权限变化由外层 key 彻底卸载。 */}
          <DialogSuspended value={locked}>
            <Activity mode={locked ? "hidden" : "visible"}>
              <ConfirmProvider>{children}</ConfirmProvider>
            </Activity>
          </DialogSuspended>
        </main>
      </div>
    </div>
  );

  return (
    <>
      {locked && (
        <section className="grid min-h-screen place-content-center gap-3 bg-background text-center text-sm">
          <p role="alert">暂时无法验证登录状态</p>
          <div className="flex justify-center gap-2">
            <Button size="compact" variant="outline" disabled={logout.isPending} onClick={signOut}>退出登录</Button>
            <Button size="compact" pending={session.isFetching} onClick={() => void session.refetch()}>重试</Button>
          </div>
        </section>
      )}
      {workspace}
    </>
  );
}
