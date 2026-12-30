"use client";

import { usePathname } from "next/navigation";

import { MaintenanceNotice } from "@/components/layout/maintenance-notice";
import { NavBar } from "@/components/layout/nav-bar";
import { AppContextRail } from "@/components/layout/app-context-rail";
import { useDirectUnreadCount } from "@/api/hooks/use-direct-conversations";
import { useUnreadCount } from "@/api/hooks/use-unread-count";
import { UnreadCountsProvider } from "@/components/layout/unread-counts-context";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { MobileBackBar, MobileNavigation, isMobileMainPage } from "@/components/layout/mobile-navigation";
import { ReadingViewer, useReadingAccess } from "./reading-viewer";
import { PwaStatus } from "@/components/layout/pwa-status";

export type AppChromeMode = "community" | "workspace" | "auth";

const authRoutes = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/station",
];

export function getAppChromeMode(pathname: string): AppChromeMode {
  if (authRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    return "auth";
  }
  if (
    pathname === "/bookmarks" ||
    /^\/me(?:\/(?:appearance|privacy|security|password|email))?$/.test(pathname) ||
    pathname === "/threads/create" ||
    /^\/threads\/[^/]+\/edit(?:\/|$)/.test(pathname) ||
    pathname === "/messages" ||
    pathname.startsWith("/messages/")
  ) {
    return "workspace";
  }
  return "community";
}

export function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const mode = getAppChromeMode(pathname);

  if (mode === "auth") {
    const station = pathname === "/station" || pathname.startsWith("/station/");
    return (
      <div data-slot="app-chrome" data-mode={mode} data-mobile-app={station ? undefined : "secondary"} className={station ? "relative min-h-screen bg-background" : "relative min-h-svh bg-linear-to-b from-accent/45 via-muted/55 to-background"}>
        {!station ? <><MobileBackBar search={false} /><PwaStatus /></> : null}
        <div className={station ? "absolute top-1 right-3 z-[var(--layer-chrome)] w-10" : "absolute top-[calc(env(safe-area-inset-top)+0.125rem)] right-[max(env(safe-area-inset-right),0.75rem)] z-[var(--layer-chrome)] w-10 md:top-4 md:right-4"}>
          <ThemeMenu compact side="bottom" align="end" />
        </div>
        {station ? children : <main>{children}</main>}
      </div>
    );
  }

  return (
    <AppChromeFrame mode={mode}>
      {children}
    </AppChromeFrame>
  );
}

function AppChromeFrame({
  mode,
  children,
}: {
  mode: Exclude<AppChromeMode, "auth">;
  children: React.ReactNode;
}) {
  const { viewer: viewerId, enabled } = useReadingAccess();
  const pathname = usePathname();
  const { data: unreadCount } = useUnreadCount(viewerId);
  const { data: directUnread } = useDirectUnreadCount(viewerId);

  return (
    <UnreadCountsProvider
      pendingRequestCount={viewerId ? directUnread?.pendingRequestCount ?? 0 : 0}
      countsReady={!!viewerId && unreadCount !== undefined && directUnread !== undefined}
      notificationCount={viewerId ? unreadCount ?? 0 : 0}
      directMessageCount={viewerId ? directUnread?.total ?? 0 : 0}
    >
      <div data-slot="site-surface" data-mobile-app={isMobileMainPage(pathname) ? "main" : "secondary"} className="min-h-screen bg-muted/40">
      <MobileBackBar />
      <PwaStatus />
      <div
      data-slot="app-chrome"
      data-mode={mode}
      className="group/chrome mx-auto grid min-h-screen w-full max-w-chrome-workspace grid-cols-1 items-start md:grid-cols-[4.5rem_minmax(0,1fr)_4rem] md:gap-2 md:px-3 lg:grid-cols-[4.5rem_minmax(0,1fr)_14rem] xl:grid-cols-[4.5rem_minmax(0,1fr)_17rem]"
    >
      <NavBar compact />
      <main className="min-w-0">
        {mode === "community" ? <MaintenanceNotice /> : null}
        <ReadingViewer.Provider value={enabled ? viewerId : undefined}>{children}</ReadingViewer.Provider>
      </main>
      <AppContextRail />
      </div>
      <MobileNavigation />
      </div>
    </UnreadCountsProvider>
  );
}
