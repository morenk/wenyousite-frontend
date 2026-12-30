"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useRestrictedAppeals } from "@/api/hooks/use-restricted-appeals";
import { authSecondaryClass } from "@/components/auth/auth-actions";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";
import { PageShell } from "@/components/layout/page-shell";
import { DecisionList } from "@/components/user/moderation-decisions-panel";
import { loginSchema } from "@/lib/validations/auth";

const passwordSchema = loginSchema.pick({ password: true });

export function RestrictedAppeals({ account, close }: { account: string; close: () => void }) {
  const appeal = useRestrictedAppeals();
  const form = useForm<{ password: string }>({ resolver: zodResolver(passwordSchema), defaultValues: { password: "" } });
  const exit = () => { appeal.dispose(); form.reset(); close(); };
  const pending = appeal.phase === "checking" || form.formState.isSubmitting;
  if (appeal.phase === "verify" || appeal.phase === "checking") {
    return (
      <AuthPageShell title="申诉核验" footer={<Button variant="outline" className={authSecondaryClass} type="button" onClick={exit}>返回登录</Button>}>
        <form className="space-y-4" onSubmit={form.handleSubmit(async ({ password }) => {
          form.resetField("password", { defaultValue: "" });
          await appeal.verify({ account, password });
        })}>
          <p className="break-all text-sm text-muted-foreground">{account}</p>
          <FormField id="appeal-password" label="再次输入密码" error={form.formState.errors.password?.message}>
            {props => <PasswordInput {...props} autoComplete="off" readOnly={pending} {...form.register("password")} />}
          </FormField>
          {appeal.message ? <p role="alert" className="text-sm text-destructive">{appeal.message}</p> : null}
          <Button type="submit" className="w-full" pending={pending}>核验并查看决定</Button>
        </form>
      </AuthPageShell>
    );
  }
  return (
    <PageShell>
      <section className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold">治理决定与申诉</h1>
          <div className="flex gap-2">
            {appeal.phase === "ready" || appeal.phase === "submitting" ? (
              <Button type="button" size="compact" variant="outline" disabled={appeal.phase !== "ready"} onClick={appeal.refresh}>刷新</Button>
            ) : null}
            <Button type="button" size="compact" variant="ghost" disabled={appeal.phase === "submitting"} onClick={exit}>返回登录</Button>
          </div>
        </div>
        {appeal.phase === "loading" ? <p role="status" className="mt-6 text-sm text-muted-foreground">正在读取治理决定…</p> :
          appeal.phase === "error" ? (
            <p role="alert" className="mt-6 text-sm text-destructive">
              治理决定加载失败 <Button type="button" size="compact" variant="outline" onClick={appeal.refresh}>重试</Button>
            </p>
          ) : null}
        {appeal.phase === "ready" || appeal.phase === "submitting" || appeal.decisions.length > 0 ? (
          <DecisionList decisions={appeal.decisions} submit={appeal.submit} pending={appeal.phase !== "ready"} />
        ) : null}
      </section>
    </PageShell>
  );
}
