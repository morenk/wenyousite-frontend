import { Eye } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import type { RecipientPreview } from "@/api/hooks/use-admin";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { audienceItems, scheduleItems, type AnnouncementDraft } from "@/lib/announcement-form";
import { AnnouncementTarget } from "./announcement-target";
import { AnnouncementRecipients } from "./announcement-recipients";

export function AnnouncementEditor({ form, busy, checkedThread }: {
  form: UseFormReturn<AnnouncementDraft>; busy: boolean; checkedThread?: RecipientPreview["thread"];
}) {
  const { errors, submitCount } = form.formState;
  const fields = useRef<HTMLFieldSetElement>(null);
  // 预览时控件会禁用，核对时表单会卸载。等本次编辑区可用后再定位错误。
  useLayoutEffect(() => {
    if (!busy && submitCount > 0) {
      fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [busy, submitCount]);
  const [audience, timing, recipients, title, content] = useWatch({
    control: form.control, name: ["audience", "timing", "recipients", "title", "content"],
  });

  return (
    <fieldset ref={fields} disabled={busy} className="min-w-0 space-y-4">
      <FormField id="campaign-title" label="标题" error={errors.title?.message}
        labelAction={<Counter text={title} limit={60} />}>
        {props => <Input {...props} {...form.register("title")} />}
      </FormField>
      <FormField id="campaign-content" label="正文" error={errors.content?.message}
        labelAction={<Counter text={content} limit={1000} />}>
        {props => <Textarea {...props} rows={4} {...form.register("content")} />}
      </FormField>
      <AnnouncementTarget form={form} checkedThread={checkedThread} />
      <div className="flex flex-wrap gap-4">
        <FormField className="min-w-0 grow basis-36" id="campaign-audience" label="接收范围" error={errors.audience?.message}>
          {props => (
            <Select items={audienceItems} value={audience || null} disabled={busy} onValueChange={value => {
              if (!value || value === audience) return;
              form.setValue("audience", value);
              if (value === "DIRECT" || audience === "DIRECT") {
                form.setValue("timing", "NOW");
                form.setValue("scheduledAt", "");
                form.setValue("recipients", []);
              }
              form.clearErrors(["audience", "recipients", "scheduledAt", "timing"]);
              form.clearErrors("root");
            }}>
              <SelectTrigger {...props} className="w-full">
                <SelectValue placeholder="选择接收范围" />
              </SelectTrigger>
              <SelectContent layer="nested" align="start">
                {audienceItems.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </FormField>
        {audience !== "DIRECT" && (
          <FormField className="min-w-0 grow basis-36" id="campaign-timing" label="发送方式" error={errors.timing?.message}>
            {props => (
              <Select items={scheduleItems} disabled={busy} value={timing} onValueChange={value => {
                if (!value) return;
                form.setValue("timing", value);
                form.clearErrors(["timing", "scheduledAt"]);
                form.clearErrors("root");
              }}>
                <SelectTrigger {...props} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent layer="nested" align="start">
                  {scheduleItems.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </FormField>
        )}
        {timing === "SCHEDULED" && (
          <FormField className="min-w-0 grow basis-[17rem]" id="campaign-time" label="发送时间" error={errors.scheduledAt?.message}>
            {props => <Input {...props} type="datetime-local" className="min-w-0 px-3 font-utility text-sm" {...form.register("scheduledAt")} />}
          </FormField>
        )}
      </div>
      {audience === "DIRECT" && <AnnouncementRecipients
        recipients={recipients}
        error={errors.recipients?.message ?? errors.recipients?.root?.message}
        onChange={users => {
          form.setValue("recipients", users);
          form.clearErrors(["recipients"]);
          form.clearErrors("root");
        }}
      />}
      {errors.root?.message && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
      <div className="flex justify-end border-t border-border pt-3">
        <Button type="submit" pending={busy} pendingLabel="正在核对…"><Eye />预览通知</Button>
      </div>
    </fieldset>
  );
}

function Counter({ text, limit }: { text: string; limit: number }) {
  return <span className="font-utility text-xs text-muted-foreground">{Array.from(text.trim()).length} / {limit}</span>;
}
