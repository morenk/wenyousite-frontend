/** 注册页面：两步流程（发验证码 → 填信息完成注册） */

"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthSwitch, authActionClass, authCompactClass } from "@/components/auth/auth-actions";
import { useAuthNext } from "@/components/auth/guest-only";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import {
  emailSchema,
  registerStep2Schema,
  type RegisterStep2FormData,
} from "@/lib/validations/auth";
import { useSendRegisterCode, useRegisterComplete } from "@/api/hooks/use-register";
import { API_ERROR_CODE, getApiError } from "@/api/errors";
import {
  EMAIL_SEND_UNCERTAIN_MESSAGE,
  isEmailSendOutcomeUnknown,
  useEmailCode,
} from "@/hooks/use-email-code";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { SendCodeButton } from "@/components/auth/send-code-button";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

export default function RegisterPage() {
  const router = useRouter();
  const next = useAuthNext();
  const { setAuth } = useAuth();
  const [step, setStep] = useState<"email" | "register">("email");
  const [email, setEmail] = useState("");
  const emailRef = useRef<HTMLInputElement>(null);
  const { countdown, sending, send } = useEmailCode();
  const sendCodeMutation = useSendRegisterCode();
  const registerMutation = useRegisterComplete();

  const {
    register: rhfRegister,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterStep2FormData>({
    resolver: zodResolver(registerStep2Schema),
  });

  const handleSendCode = async () => {
    if (sending || countdown > 0 || registerMutation.isPending) return;
    const inputEmail = emailRef.current?.value || email;
    if (!inputEmail) {
      toast.error("请先输入邮箱");
      return;
    }

    const parsed = emailSchema.safeParse({ email: inputEmail });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }

    try {
      await send(async () => {
        const result = await sendCodeMutation.mutateAsync(parsed.data.email);
        if (result && result.data && result.data.emailSent === false) {
          toast.warning("验证码已生成但邮件发送失败，稍后可重试");
        } else {
          toast.success("验证码已发送，请查收邮箱");
        }
      });
      setEmail(parsed.data.email);
      setStep("register");
    } catch (error: unknown) {
      const err = getApiError(error);
      if (err.code === API_ERROR_CODE.CONFLICT) {
        toast.error("该邮箱已注册");
      } else if (err.code === API_ERROR_CODE.RATE_LIMITED || err.status === 429) {
        setEmail(parsed.data.email);
        setStep("register");
        toast.warning("操作太频繁，请先检查邮箱或 60 秒后再试");
      } else if (isEmailSendOutcomeUnknown(error)) {
        setEmail(parsed.data.email);
        setStep("register");
        toast.warning(EMAIL_SEND_UNCERTAIN_MESSAGE);
      } else {
        toast.error(err.message || "发送验证码失败");
      }
    }
  };

  /** 换一个邮箱注册：返回第一步重新输入 */
  const handleChangeEmail = () => {
    setEmail("");
    setStep("email");
  };

  const onSubmit = async (formData: RegisterStep2FormData) => {
    try {
      const result = await registerMutation.mutateAsync({
        email,
        code: formData.code,
        username: formData.username,
        password: formData.password,
      });

      if (result.code === 0) {
        setAuth(result.data.user, result.data.accessToken);
        toast.success("注册成功");
        router.replace(next);
      }
    } catch (error: unknown) {
      const err = getApiError(error);
      if (err.code === API_ERROR_CODE.BAD_REQUEST) {
        toast.error(err.message || "验证码错误或已过期");
      } else if (err.code === API_ERROR_CODE.CONFLICT) {
        toast.error("用户名已被占用");
      } else {
        toast.error(err.message || "注册失败");
      }
    }
  };

  return (
    <AuthPageShell
      title="注册温油站"
      footer={<AuthSwitch next={next} />}
    >
      {step === "email" ? (
        <div className="flex flex-col gap-4">
          <FormField id="email" label="邮箱">
            {(controlProps) => (
                  <Input
                    {...controlProps}
                    ref={emailRef}
                    type="email"
                    placeholder="输入邮箱"
                    autoComplete="email"
                    readOnly={sending}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) void handleSendCode();
                    }}
                  />
            )}
          </FormField>

          <SendCodeButton
            countdown={countdown}
            sending={sending}
            sent={false}
            onSend={handleSendCode}
            initialLabel="获取验证码"
            variant="default"
            size="lg"
            className={authActionClass}
          />
        </div>
          ) : (
              <form
                onSubmit={handleSubmit(onSubmit)}
                className="flex flex-col gap-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">邮箱</span>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleChangeEmail}
                    disabled={registerMutation.isPending || sending}
                    className={authCompactClass}
                  >
                    换个邮箱
                  </Button>
                </div>
                <p className="-mt-2 text-sm break-all text-muted-foreground">{email}</p>

                <FormField
                  id="code"
                  label="验证码"
                  labelAction={(
                    <SendCodeButton
                      countdown={countdown}
                      sending={sending}
                      sent
                      onSend={handleSendCode}
                      disabled={registerMutation.isPending}
                      className={authCompactClass}
                    />
                  )}
                  error={errors.code?.message}
                >
                  {(controlProps) => (
                  <Input
                    {...controlProps}
                    placeholder="6 位数字"
                    maxLength={6}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    {...rhfRegister("code")}
                  />
                  )}
                </FormField>

                <FormField id="username" label="用户名" error={errors.username?.message}>
                  {(controlProps) => (
                  <Input
                    {...controlProps}
                    placeholder="2-24 位，字母、数字、中文"
                    autoComplete="username"
                    {...rhfRegister("username")}
                  />
                  )}
                </FormField>

                <FormField id="password" label="密码" error={errors.password?.message}>
                  {(controlProps) => (
                  <PasswordInput
                    {...controlProps}
                    placeholder="至少 8 位，含字母和数字"
                    autoComplete="new-password"
                    {...rhfRegister("password")}
                  />
                  )}
                </FormField>

                <FormField id="confirm-password" label="确认密码" error={errors.confirmPassword?.message}>
                  {(controlProps) => (
                  <PasswordInput
                    {...controlProps}
                    placeholder="再次输入密码"
                    autoComplete="new-password"
                    {...rhfRegister("confirmPassword")}
                  />
                  )}
                </FormField>

                <Button
                  type="submit"
                  size="lg"
                  className={authActionClass}
                  pending={registerMutation.isPending}
                  pendingLabel="注册中..."
                >
                  注册
                </Button>
              </form>
          )}
    </AuthPageShell>
  );
}
