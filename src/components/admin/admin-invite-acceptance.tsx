"use client";

import { ArrowRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { getApiError } from "@/api/errors";
import { useAcceptAdminInvite } from "@/api/hooks/use-admin";
import { Button } from "@/components/ui/button";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { useAuth } from "@/lib/auth";
import { getAuthSnapshot } from "@/lib/auth-store";

export function AdminInviteAcceptance() {
  const tokens = useSearchParams().getAll("token");
  const token = tokens.length === 1 && /^[A-Za-z0-9_-]+$/.test(tokens[0]) ? tokens[0] : undefined;
  const auth = useAuth();
  const accept = useAcceptAdminInvite();
  const submission = useSubmissionLock();
  const [failure, setFailure] = useState<string>();
  const pending = submission.pending || accept.isPending;
  const warning = !token ? "邀请链接不完整，请重新打开邮件中的链接" :
    auth.user?.role !== "USER" ? "请使用收到邀请的普通账号登录" : failure;

  const join = submission.guard(async () => {
    const userId = auth.user?.id;
    if (!token || !userId || auth.user?.role !== "USER") return;
    setFailure(undefined);
    try {
      await accept.mutateAsync(token);
      if (getAuthSnapshot().user?.id !== userId) return;
      // RequireAuth 统一消费退出目标，不能再同时触发普通登录页跳转。
      auth.logout({ redirectTo: "/station" });
      toast.success("邀请已接受，请登录站务台");
    } catch (error) {
      const code = getApiError(error).code;
      setFailure(!code || code >= 50000 ? "暂时无法确认邀请，请稍后重试" : "邀请无效、已过期或账号不匹配");
    } finally {
      accept.reset();
    }
  });

  return (
    <main data-slot="admin-invite" className="grid min-h-dvh min-w-0 place-items-center bg-muted/60 px-3 py-14">
      <section className="w-full min-w-0 max-w-md space-y-5 rounded-[var(--radius-panel)] border border-border bg-card p-5 sm:p-7">
        <h1 className="font-sans text-xl font-semibold">接受温油站务邀请</h1>
        <div className="space-y-1.5">
          <p className="text-sm text-muted-foreground">当前账号</p>
          <p className="font-semibold [overflow-wrap:anywhere]">{auth.user?.username}</p>
        </div>
        {token && auth.user?.role === "USER" ? (
          <p className="text-sm leading-6 text-muted-foreground">
            接受后，此账号将成为管理员并退出普通登录。请在站务台重新登录并验证邮箱。
          </p>
        ) : null}
        {warning ? <p role="alert" className="text-sm text-destructive">{warning}</p> : null}
        <Button type="button" className="w-full" disabled={!token || !auth.user?.id || auth.user.role !== "USER"}
          pending={pending} pendingLabel="正在接受邀请…" onClick={join}>
          接受邀请并进入站务台<ArrowRight aria-hidden />
        </Button>
      </section>
    </main>
  );
}
