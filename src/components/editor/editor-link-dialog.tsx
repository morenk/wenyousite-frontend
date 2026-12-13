"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBackdrop, DialogFooter, DialogPopup, DialogPortal, DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { resolveEditorLinkInput, type EditorLinkTarget } from "./editor-link-command";

const schema = z.object({
  address: z.string(),
  label: z.string(),
});

type LinkFields = z.infer<typeof schema>;

export function EditorLinkDialog({ target, onApply, onCancel }: {
  target: EditorLinkTarget;
  onApply: (fields: LinkFields | null) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const { register, control, handleSubmit, setValue, formState: { errors } } = useForm<LinkFields>({
    resolver: zodResolver(schema.superRefine(({ address, label }, ctx) => {
      const { error, reference } = resolveEditorLinkInput(address);
      if (error) ctx.addIssue({ code: "custom", path: ["address"], message: error });
      if (reference && (label.trim() || target.label).includes("]")) {
        ctx.addIssue({ code: "custom", path: ["label"], message: "传送门名称不能包含 ]" });
      }
    })),
    defaultValues: { address: target.link?.attrs.href ?? "", label: target.label },
  });
  const address = useWatch({ control, name: "address" });
  const { url, extracted, reference } = resolveEditorLinkInput(address);
  const placeholder = target.label ? "留空保留原文" : reference ? "留空使用传送门" : "留空使用链接地址";

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup className="max-w-md p-5 sm:p-6" initialFocus finalFocus={false}>
            <DialogTitle>{target.link ? "编辑链接" : "插入链接"}</DialogTitle>
            <form
              className="mt-4 grid gap-4"
              noValidate
              onKeyDown={event => {
                if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
                  event.preventDefault();
                }
              }}
              onSubmit={event => {
                event.stopPropagation();
                void handleSubmit(onApply)(event);
              }}
            >
              <FormField id={id + "-address"} label="链接地址" errorRole="alert"
                error={errors.address?.message}
                description={extracted && <span className="break-all" role="status">将使用链接：{url}</span>}>
                {props => (
                  <Input {...props} {...register("address")} autoComplete="off" inputMode="url"
                    autoCapitalize="none" spellCheck={false} placeholder="粘贴链接…"
                    onPaste={event => {
                      // 单行输入框会直接删掉换行，让相邻口令变成 URL 的一部分。
                      const pasted = event.clipboardData.getData("text/plain");
                      if (!/[\r\n]/u.test(pasted)) return;
                      event.preventDefault();
                      const input = event.currentTarget;
                      input.setRangeText(pasted.replace(/[\r\n]+/gu, " "), input.selectionStart ?? 0,
                        input.selectionEnd ?? input.value.length, "end");
                      setValue("address", input.value, { shouldValidate: true });
                    }} />
                )}
              </FormField>
              <FormField id={id + "-label"} label="显示文字" error={errors.label?.message} errorRole="alert">
                {props => <Input {...props} {...register("label")} autoComplete="off" placeholder={placeholder} />}
              </FormField>
              <DialogFooter className="flex-wrap">
                {target.link && (
                  <Button type="button" variant="ghost" className="mr-auto px-2 text-destructive"
                    onClick={() => onApply(null)}>移除链接</Button>
                )}
                <Button type="button" variant="outline" onClick={onCancel}>取消</Button>
                <Button type="submit">{target.link ? "保存" : "插入"}</Button>
              </DialogFooter>
            </form>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
