"use client";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useLogout } from "@/api/hooks/use-auth-actions";
import { getAuthSessionSignal, isAuthSessionCurrent } from "@/lib/auth-session-signal";
import { getAuthSnapshot } from "@/lib/auth-store";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { PwaInstall } from "@/components/layout/pwa-install";
import { AppDownloadEntry } from "@/components/download/app-download-entry";
import { Button } from "@/components/ui/button";
import { requestGuardedAction } from "@/lib/navigation-history";
import { Dialog, DialogBackdrop, DialogPopup, DialogPortal, DialogTitle, DialogViewport } from "@/components/ui/dialog";

export function AppPreferences() {
  const { user } = useAuth();
  return <section className="grid gap-2 text-sm" aria-label="应用设置">
    <ThemeMenu compact preferenceRow side="top" align="end" download={false} />
    <PwaInstall />
    <AppDownloadEntry variant="preferences" />
    {user ? <AccountLogout /> : null}
  </section>;
}

function AccountLogout() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const request = useLogout();
  const { guard, pending } = useSubmissionLock();
  const submit = guard(async (session: AbortSignal) => {
    if (!isAuthSessionCurrent(session)) return;
    try { await request.mutateAsync(); }
    catch { if (isAuthSessionCurrent(session)) toast.error("退出失败，请检查网络后重试"); return; }
    if (isAuthSessionCurrent(session)) {
      logout({ redirectTo: "/account" });
      toast.success("已退出登录");
      router.replace("/account");
    }
  });
  return <>
    <Button variant="ghost" className="mt-2 min-h-11 w-full justify-start" disabled={pending} onClick={(event) => {
      event.preventDefault();
      if (getAuthSnapshot().user?.id !== user?.id) return;
      const session = getAuthSessionSignal();
      if (isAuthSessionCurrent(session)) requestGuardedAction(() => void submit(session));
    }}><LogOut className="size-4" />退出登录</Button>
    {pending ? <Dialog open disablePointerDismissal>
      <DialogPortal><DialogBackdrop /><DialogViewport><DialogPopup className="w-fit px-5 py-4"><DialogTitle>正在退出</DialogTitle></DialogPopup></DialogViewport></DialogPortal>
    </Dialog> : null}
  </>;
}
