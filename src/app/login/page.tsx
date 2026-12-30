/** 登录页面：用户邮箱或用户名密码登录 */

"use client";

import { useState } from "react";
import { RestrictedAppeals } from "@/components/user/restricted-appeals";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { useRouter } from "next/navigation";
import { AuthSwitch, authActionClass, authCompactClass } from "@/components/auth/auth-actions";
import { useAuthNext } from "@/components/auth/guest-only";
import Link from "next/link";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { cn } from "@/lib/utils";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { buildAuthHref } from "@/lib/login-redirect";
import { loginSchema, type LoginFormData } from "@/lib/validations/auth";
import { useLogin } from "@/api/hooks/use-login";
import { API_ERROR_CODE, getApiError } from "@/api/errors";
import { Button, buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { AuthPageShell } from "@/components/auth/auth-page-shell";

export default function LoginPage() {
  const router = useRouter();
  const next = useAuthNext();
  const { setAuth } = useAuth();
  const loginMutation = useLogin();
  const submission = useSubmissionLock();
  const [restriction, setRestriction] = useState<{ account: string; reason: string }>();
  const [appealing, setAppealing] = useState(false);

  const {
    register,
    resetField,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (formData: LoginFormData) => {
    setRestriction(undefined);
    try {
      const result = await loginMutation.mutateAsync({
        account: formData.account,
        password: formData.password,
      });

      if (result.code === 0) {
        setAuth(result.data.user, result.data.accessToken);
        toast.success("登录成功");
        router.replace(next);
      }
    } catch (error: unknown) {
      const err = getApiError(error);
      if (err.code === API_ERROR_CODE.ACCOUNT_SUSPENDED || err.code === API_ERROR_CODE.ACCOUNT_BANNED) {
        resetField("password", { defaultValue: "" });
        loginMutation.reset();
        setRestriction({ account: formData.account, reason: err.code === API_ERROR_CODE.ACCOUNT_BANNED ? "账号已封禁" : "账号已暂停" });
      } else if (err.code === API_ERROR_CODE.UNAUTHORIZED) {
        toast.error("账号或密码错误");
      } else if (err.code === API_ERROR_CODE.RATE_LIMITED) {
        toast.error("操作太频繁，请稍后再试");
      } else {
        toast.error(err.message || "登录失败");
      }
    }
  };

  if (appealing && restriction) {
    return <RestrictedAppeals account={restriction.account} close={() => {
      setAppealing(false);
      setRestriction(undefined);
      resetField("password", { defaultValue: "" });
    }} />;
  }

  return (
    <AuthPageShell
      title="登录温油站"
      footer={<AuthSwitch register next={next} />}
    >
      <form onSubmit={handleSubmit(submission.guard(onSubmit))} className="flex flex-col gap-4">
        <FormField id="account" label="邮箱或用户名" error={errors.account?.message}>
          {(controlProps) => (
              <Input
                  {...controlProps}
                  type="text"
                  placeholder="输入账号"
                  autoComplete="username"
                  readOnly={submission.pending}
                  {...register("account", { onChange: () => setRestriction(undefined) })}
                />
          )}
        </FormField>

        <FormField
          id="password"
          label="密码"
          labelAction={(
            <Link
              href={buildAuthHref("/forgot-password", next)}
              className={cn(buttonVariants({ variant: "outline", size: "compact" }), authCompactClass)}
            >
              <WenyouIcon id="action.reset-password" />找回密码
            </Link>
          )}
          error={errors.password?.message}
        >
          {(controlProps) => (
                <PasswordInput
                  {...controlProps}
                  placeholder="输入密码"
                  autoComplete="current-password"
                  readOnly={submission.pending}
                  {...register("password")}
                />
          )}
        </FormField>

        {restriction ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-destructive">{restriction.reason}</span>
            <Button type="button" variant="outline" className={authCompactClass} onClick={() => setAppealing(true)}>查看决定与申诉</Button>
          </div>
        ) : null}
        <Button
          type="submit"
          size="lg"
          className={authActionClass}
          pending={submission.pending || loginMutation.isPending}
          pendingLabel="登录中..."
        >
          登录
        </Button>
      </form>
    </AuthPageShell>
  );
}
