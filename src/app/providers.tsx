"use client";

import { trackNavigationHistory } from "@/lib/navigation-history";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { observeMotionVisibility, standardTransition } from "@/lib/motion";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { ViewportToaster as Toaster } from "@/components/ui/viewport-toaster";
import { usePathname } from "next/navigation";
import { bindAdminClient, useAdminSessionLifecycle } from "@/api/hooks/admin/use-admin-auth";
import { Suspense, useEffect, useRef, useState } from "react";
import { AuthProvider, useAuth } from "@/lib/auth";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DailyCheckInBootstrap } from "@/components/economy/daily-check-in-bootstrap";
import { ThemeProvider, useTheme } from "@/components/ui/theme-provider";

import { ThreadReplyDraftsProvider } from "@/components/thread/thread-composer-context";

import { AppDownloadProvider } from "@/components/download/app-download-provider";

import { isToolEmbedPath } from "@/lib/tools/catalog";
import { EmbedEnvironment } from "@/components/tools/embed-environment";

import { CoverPlaybackNavigation } from "@/components/layout/cover-playback-navigation";

function createQueryClient(scope: "community" | "station" = "community") {
  return new QueryClient({
    defaultOptions: {
      // 站务写入只尝试一次。断网时直接报告失败，不允许恢复连接后沿用旧确认。
      mutations: scope === "station" ? { networkMode: "always", retry: false, gcTime: 0 } : undefined,
      queries: {
        staleTime: 60 * 1000,
        refetchOnWindowFocus: false,
      },
    },
  });
}

function IdentityScopedQueries({ children }: { children: React.ReactNode }) {
  const { user, isInitialized } = useAuth();
  const isStation = (usePathname() ?? "").startsWith("/station");
  const [adminClient] = useState(() => createQueryClient("station"));
  useEffect(() => bindAdminClient(adminClient), [adminClient]);
  const { resolvedTheme } = useTheme();
  const [queryScope, setQueryScope] = useState(() => ({
    client: createQueryClient(),
    version: 0,
  }));
  const identityRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isInitialized) return;
    const nextIdentity = user?.id ?? "anonymous";
    if (identityRef.current === null) {
      identityRef.current = nextIdentity;
      return;
    }
    if (identityRef.current !== nextIdentity) {
      identityRef.current = nextIdentity;
      setQueryScope((current) => ({
        client: createQueryClient(),
        version: current.version + 1,
      }));
    }
  }, [isInitialized, user?.id]);

  return (
    <QueryClientProvider key={isStation ? "station" : queryScope.version} client={isStation ? adminClient : queryScope.client}>
      {isStation ? <AdminSessionLifecycle /> : <DailyCheckInBootstrap />}
      <ThreadReplyDraftsProvider accountId={isStation ? "station" : user?.id ?? "anonymous"}>{children}</ThreadReplyDraftsProvider>
      <Toaster
        theme={resolvedTheme}
        position="top-center"
        richColors
        closeButton
        toastOptions={{
          className: "rounded-[var(--radius-panel)] border-border bg-popover text-popover-foreground shadow-popover",
        }}
      />
    </QueryClientProvider>
  );
}

function AdminSessionLifecycle() {
  useAdminSessionLifecycle();
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(observeMotionVisibility, []);
  useEffect(() => { trackNavigationHistory(); }, []);
  const pathname = usePathname() ?? "";
  if (isToolEmbedPath(pathname)) {
    return <Suspense fallback={null}><EmbedEnvironment>{children}</EmbedEnvironment></Suspense>;
  }
  return <CommunityProviders>{children}</CommunityProviders>;
}

function CommunityProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <NuqsAdapter>
        <AppDownloadProvider>
          <AuthProvider>
            <IdentityScopedQueries>
              <ConfirmProvider>
                <TooltipProvider>
                  <MotionConfig reducedMotion="user" transition={standardTransition}>
                    <Suspense fallback={null}><CoverPlaybackNavigation /></Suspense>
                    {children}
                  </MotionConfig>
                </TooltipProvider>
              </ConfirmProvider>
            </IdentityScopedQueries>
          </AuthProvider>
        </AppDownloadProvider>
      </NuqsAdapter>
    </ThemeProvider>
  );
}
