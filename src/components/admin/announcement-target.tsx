import { X } from "lucide-react";
import { useRef, useState } from "react";
import { useController, type UseFormReturn } from "react-hook-form";
import { useDebounce } from "use-debounce";
import { useAdminContent } from "@/api/hooks/use-admin";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { notificationParentThreadId, notificationThreadSearch, parseNotificationThreadId } from "@/lib/admin-content-reference";
import type { AnnouncementDraft } from "@/lib/announcement-form";

type Target = { id: string; title: string };

export function AnnouncementTarget({ form, checkedThread }: {
  form: UseFormReturn<AnnouncementDraft>; checkedThread?: { id: string; title: string | null };
}) {
  const { field, fieldState } = useController({ control: form.control, name: "destinationId" });
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Target | undefined>(() =>
    checkedThread?.title && checkedThread.id === parseNotificationThreadId(field.value)
      ? { id: field.value, title: checkedThread.title }
      : undefined,
  );
  const parentId = notificationParentThreadId(field.value);
  const term = notificationThreadSearch(field.value);
  const [debounced] = useDebounce(term, 300);

  function selectTarget(id: string, title?: string) {
    // 先把焦点交还输入框，避免移除按钮后弹窗尝试恢复焦点。
    input.current?.focus();
    setChosen(title ? { id, title } : undefined);
    field.onChange(id);
    form.clearErrors("destinationId");
  }
  return (
    <FormField id="campaign-thread" label="关联主题帖" error={fieldState.error?.message}>
      {props => (
        <>
          <div className="relative">
            <Input
              {...props} {...field}
              ref={element => { input.current = element; field.ref(element); }}
              className="pr-10"
              placeholder="搜索标题，或粘贴站内链接、编号（可选）"
              autoComplete="off"
              value={chosen?.id === field.value ? chosen.title : field.value}
              onChange={event => {
                setChosen(undefined);
                field.onChange(event);
              }}
            />
            {field.value && (
              <Button type="button" variant="ghost" size="icon-compact" aria-label="清除关联主题帖"
                className="absolute inset-y-0 right-1 my-auto"
                onClick={() => selectTarget("")}>
                <X />
              </Button>
            )}
          </div>
          {parentId && (
            <Button type="button" variant="link" size="compact" className="justify-self-start px-0"
              onClick={() => selectTarget(parentId)}>
              关联所在主题帖
            </Button>
          )}
          {term && (term === debounced ?
            <Matches key={term} term={term} choose={target => selectTarget(target.id, target.title)} /> :
            <p role="status" className="text-sm text-muted-foreground">正在查找…</p>)}
        </>
      )}
    </FormField>
  );
}

function Matches({ term, choose }: { term: string; choose: (target: Target) => void }) {
  const results = useAdminContent({ type: "thread", status: "ACTIVE", q: term, limit: 20 });
  if (results.isError) {
    return <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
      查找失败<Button type="button" variant="outline" size="compact" disabled={results.isFetching}
        onClick={() => void results.refetch()}>重试</Button>
    </div>;
  }
  if (!results.data || results.isPlaceholderData) return <p role="status" className="text-sm text-muted-foreground">正在查找…</p>;
  const threads = results.data.items.filter(item => item.type === "thread" && !item.hidden && !item.parentHidden);
  if (!threads.length) return <p role="status" className="text-sm text-muted-foreground">未找到公开主题帖</p>;
  return (
    <ul aria-label="匹配主题帖" className="max-h-40 overflow-auto rounded-[var(--radius-control)] border border-border p-1">
      {threads.map(item => {
        const title = item.title?.trim() || item.id;
        return <li key={item.id}>
          <Button type="button" variant="ghost" size="compact" className="w-full min-w-0 justify-between"
            onClick={() => choose({ id: item.id, title })}>
            <span className="truncate">{title}</span>
            <span className="shrink-0 text-xs font-normal text-muted-foreground">{item.author.username}</span>
          </Button>
        </li>;
      })}
    </ul>
  );
}
