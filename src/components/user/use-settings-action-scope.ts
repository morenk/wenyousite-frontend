"use client";

import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { getAuthSessionSignal, isAuthSessionCurrent } from "@/lib/auth-session-signal";
import { getAuthSnapshot } from "@/lib/auth-store";
import { useRelationshipActionScope } from "@/lib/use-relationship-action-scope";

/** 只允许当前账号的原设置页面提交确认和接收回执。 */
export function useSettingsActionScope() {
  const { user, logout } = useAuth();
  const begin = useRelationshipActionScope(user?.id ?? "");
  return () => {
    // 认证仓库可能先于视图切换，不能用旧表单为新账号发请求。
    if (!user || user.id !== getAuthSnapshot().user?.id) return;
    const session = getAuthSessionSignal();
    if (!isAuthSessionCurrent(session)) return;
    const scope = begin();
    if (!scope.isCurrent()) {
      scope.dispose();
      return;
    }
    const path = window.location.pathname;
    const activePage = () => scope.isCurrent() && path === window.location.pathname;
    return {
      isCurrent: () => isAuthSessionCurrent(session) && activePage(),
      dispose: scope.dispose,
      endSession(redirectTo: string, notice: string) {
        if (!isAuthSessionCurrent(session)) return;
        // 服务端已撤销本次登录。即使离开设置也要清理原会话，但不再提示或指定跳转。
        if (!activePage()) {
          logout();
          return;
        }
        toast.success(notice);
        logout({ redirectTo });
      },
    };
  };
}
