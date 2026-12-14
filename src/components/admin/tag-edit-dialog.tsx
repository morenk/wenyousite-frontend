"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { getApiErrorMessage } from "@/api/errors";
import { useAdminTaxonomyActions } from "@/api/hooks/use-admin";
import type { components } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBackdrop, DialogCloseButton, DialogFooter, DialogPopup, DialogPortal,
  DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { TAG_NAME_PATTERN, TAG_NAME_MESSAGE } from "@/lib/tag-name";

type Tag = components["schemas"]["TagResponseDto"];

export const tagSchema = z.object({
  name: z.string().trim().min(1, "请输入标签名称").max(20, "标签名称最多 20 个字符").regex(TAG_NAME_PATTERN, TAG_NAME_MESSAGE),
});

const editSchema = tagSchema.extend({
  description: z.string().trim().refine((value) => Array.from(value).length <= 200, "说明最多 200 个字符"),
  color: z.string().trim().regex(/^(?:#[0-9a-fA-F]{6})?$/, "请输入六位十六进制色值，如 #336699"),
  sortOrder: z.number({ error: "请填写排序" }).int("排序必须是整数").min(0, "排序不能小于 0").max(2147483647, "排序数值过大"),
});

export function TagEditDialog({ tag, close }: { tag: Tag; close: () => void }) {
  const { updateTag } = useAdminTaxonomyActions();
  const submission = useSubmissionLock();
  const form = useForm<z.infer<typeof editSchema>>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      name: tag.name, description: tag.description ?? "", color: tag.color ?? "", sortOrder: tag.sortOrder,
    },
  });
  const { errors, isDirty, isSubmitting } = form.formState;
  const pending = submission.pending || isSubmitting || updateTag.isPending;
  const submit = form.handleSubmit(submission.guard(async ({ name, sortOrder, color, description }) => {
    const changes = {
      ...(name !== tag.name ? { name } : {}),
      ...(sortOrder !== tag.sortOrder ? { sortOrder } : {}),
      ...(color !== (tag.color ?? "") ? { color: color || null } : {}),
      ...(description !== (tag.description ?? "") ? { description: description || null } : {}),
    };
    if (!Object.keys(changes).length) return close();
    try {
      await updateTag.mutateAsync({ id: tag.id, ...changes, reason: "站务台更新标签" });
      toast.success("标签已保存");
      close();
    } catch (error) {
      form.setError("root", { message: getApiErrorMessage(error, "标签保存失败") });
    }
  }));

  return (
    <Dialog open onOpenChange={(next) => { if (!pending && !next) close(); }}>
      <DialogPortal><DialogBackdrop /><DialogViewport>
        <DialogPopup data-admin-action-dialog className="max-w-xl">
          <form onSubmit={submit} noValidate>
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <DialogTitle>编辑标签</DialogTitle>
              <DialogCloseButton label="关闭标签编辑" disabled={pending} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-4 p-4">
              <FormField id="edit-tag-name" label="标签名称" error={errors.name?.message}>
                {props => <Input {...props} readOnly={pending} {...form.register("name")} />}
              </FormField>
              <FormField id="edit-tag-order" label="排序" error={errors.sortOrder?.message}>
                {props => <Input {...props} type="number" min={0} readOnly={pending} {...form.register("sortOrder", { valueAsNumber: true })} />}
              </FormField>
              <FormField id="edit-tag-color" label="颜色" error={errors.color?.message} className="col-span-full">
                {props => <Input {...props} placeholder="#336699" readOnly={pending} {...form.register("color")} />}
              </FormField>
              <FormField id="edit-tag-description" label="标签说明" error={errors.description?.message} className="col-span-full">
                {props => <Textarea {...props} rows={3} readOnly={pending} {...form.register("description")} />}
              </FormField>
              {errors.root ? <p role="alert" className="col-span-full text-sm text-destructive">{errors.root.message}</p> : null}
            </div>
            <DialogFooter className="border-t border-border p-4">
              <Button type="button" variant="outline" disabled={pending} onClick={close}>取消</Button>
              <Button type="submit" pending={pending} disabled={!isDirty}>保存标签</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </DialogViewport></DialogPortal>
    </Dialog>
  );
}
