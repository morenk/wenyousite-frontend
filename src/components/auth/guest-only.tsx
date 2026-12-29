"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { safeLoginNextPath } from "@/lib/login-redirect";
import { LoadingState } from "@/components/shared/loading-state";

const AuthNext = createContext("/");
export function useAuthNext() {
  return useContext(AuthNext);
}

/** 访客路由边界：等待会话恢复，已登录用户离开登录/注册/找回密码页面。 */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { user, isInitialized } = useAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const next = safeLoginNextPath(searchParams.get("next"));
  const authenticatedDestination = pathname === "/login" || pathname === "/register" ? next : "/";

  useEffect(() => {
    if (isInitialized && user) router.replace(authenticatedDestination);
  }, [authenticatedDestination, isInitialized, router, user]);

  if (!isInitialized || user) {
    return <LoadingState variant="page" label="" />;
  }
  return <AuthNext.Provider value={next}>{children}</AuthNext.Provider>;
}
