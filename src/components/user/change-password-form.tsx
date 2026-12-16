/** 修改密码表单：当前密码/新密码/确认新密码，成功后登出并跳转登录页 */

"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useChangePassword } from "@/api/hooks/use-auth-actions";
import { getApiErrorMessage } from "@/api/errors";
import {
  changePasswordSchema,
  type ChangePasswordFormData,
} from "@/lib/validations/auth";
import { useSettingsActionScope } from "./use-settings-action-scope";
import { useSettingsLeaveGuard } from "./use-settings-leave-guard";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";

export function ChangePasswordForm() {
  const begin = useSettingsActionScope();
  const changePassword = useChangePassword();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<ChangePasswordFormData>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { oldPassword: "", newPassword: "", confirmPassword: "" },
  });

  const busy = changePassword.isPending || isSubmitting;
  useSettingsLeaveGuard(isDirty, busy);

  const onSubmit = async (values: ChangePasswordFormData) => {
    const scope = begin();
    if (!scope) return;
    try {
      await changePassword.mutateAsync({
        oldPassword: values.oldPassword,
        newPassword: values.newPassword,
      });
      scope.endSession("/login", "密码已修改，请重新登录");
    } catch (err) {
      if (scope.isCurrent()) setError("root", { message: getApiErrorMessage(err, "修改失败，请稍后重试") });
    } finally {
      scope.dispose();
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <FormField id="old-password" label="当前密码" error={errors.oldPassword?.message}>
        {(controlProps) => (
          <PasswordInput
            {...controlProps}
            disabled={busy}
            autoComplete="current-password"
            {...register("oldPassword")}
          />
        )}
      </FormField>
      <FormField id="new-password" label="新密码" error={errors.newPassword?.message}>
        {(controlProps) => (
          <PasswordInput
            {...controlProps}
            disabled={busy}
            autoComplete="new-password"
            placeholder="至少 8 位，需包含字母和数字"
            {...register("newPassword")}
          />
        )}
      </FormField>
      <FormField id="confirm-password" label="确认新密码" error={errors.confirmPassword?.message}>
        {(controlProps) => (
          <PasswordInput
            {...controlProps}
            disabled={busy}
            autoComplete="new-password"
            {...register("confirmPassword")}
          />
        )}
      </FormField>
      {errors.root ? <p role="alert" className="text-sm text-destructive">{errors.root.message}</p> : null}
      <div className="flex justify-end">
        <Button
          type="submit"
          pending={busy}
          disabled={!isDirty}
          pendingLabel="保存中…"
        >
          保存新密码
        </Button>
      </div>
    </form>
  );
}
