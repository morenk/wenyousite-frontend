import { getAuthSnapshot, getKnownUserId, subscribeAuthStore } from "@/lib/auth-store";

let session: AbortSignal | undefined;

/** 标记当前账号的连续会话，换号或退出时让旧确认和界面反馈失效。 */
export function getAuthSessionSignal(): AbortSignal {
  if (session) return session;
  const viewer = getAuthSnapshot().user?.id;
  if (!viewer) return AbortSignal.abort();

  // 同账号的凭据刷新和组件卸载不影响会话，退出再登录则开启新的会话。
  const controller = new AbortController();
  session = controller.signal;
  const dispose = subscribeAuthStore(() => {
    if (getAuthSnapshot().user?.id === viewer) return;
    dispose();
    session = undefined;
    controller.abort();
  });
  return session;
}

/** 另一标签可能已切换账号，本页的 storage 事件尚未送达。提交和处理回执时都要核对。 */
export function isAuthSessionCurrent(signal: AbortSignal): boolean {
  if (signal.aborted) return false;
  const viewer = getAuthSnapshot().user?.id;
  return !!viewer && viewer === getKnownUserId();
}
