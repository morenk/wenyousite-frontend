/** 客户端认证边界：集中处理受保护路由的初始化和登录跳转。 */

"use client";

import { useEffect, type ReactNode } from "react";
import { GuestEntry, hasGuestEntry } from "@/components/auth/guest-entry";
import { PageShell } from "@/components/layout/page-shell";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { LoadingState } from "@/components/shared/loading-state";
import { useLoginRedirect } from "@/hooks/use-login-redirect";

export function RequireAuth({
  children,
  messageHome = false,
}: {
  children: ReactNode;
  messageHome?: boolean;
}) {
  const { user, isInitialized, logoutDestination } = useAuth();
  const router = useRouter();
  const redirectToLogin = useLoginRedirect();
  const pathname = usePathname();
  // 仅两个消息首页可停留；具体会话和新建私聊仍必须完成原有登录跳转。
  const guestPath = messageHome && hasGuestEntry(pathname) && pathname !== "/account" ? pathname : null;

  useEffect(() => {
    if (!isInitialized) return;
    if (!user) {
      if (logoutDestination) router.replace(logoutDestination);
      else if (!guestPath) redirectToLogin({ replace: true });
      return;
    }
  }, [guestPath, isInitialized, logoutDestination, redirectToLogin, router, user]);

  if (isInitialized && !user && !logoutDestination && guestPath) {
    return <PageShell width="feed"><GuestEntry path={guestPath} /></PageShell>;
  }

  if (!isInitialized || !user) {
    return <LoadingState variant="page" label="正在验证登录状态" />;
  }

  return children;
}
