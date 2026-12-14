import { X } from "lucide-react";
import { useState } from "react";
import { useController, type UseFormReturn } from "react-hook-form";
import { useDebounce } from "use-debounce";
import { useAdminContent } from "@/api/hooks/use-admin";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { parseNotificationThreadId } from "@/lib/admin-content-reference";
import type { AnnouncementDraft } from "@/lib/announcement-form";

type Target = { id: string; title: string };

/** 只把普通搜索词提交给内容检索，链接、坐标、凭据片段不进入查询串。 */
function searchTerm(value: string) {
  const term = value.trim();
  if (!term || Array.from(term).length > 100 || parseNotificationThreadId(term) ||
    /[\\/:@?&=%#.]|^[a-z0-9]{20,}$/i.test(term)) return "";
  return term;
}

export function AnnouncementTarget({ form, checkedThread }: {
  form: UseFormReturn<AnnouncementDraft>; checkedThread?: { id: string; title: string | null };
}) {
  const { field, fieldState } = useController({ control: form.control, name: "destinationId" });
  const [chosen, setChosen] = useState<Target | undefined>(() =>
    checkedThread?.title && checkedThread.id === parseNotificationThreadId(field.value)
      ? { id: field.value, title: checkedThread.title }
      : undefined,
  );
  const term = searchTerm(field.value);
  const [debounced] = useDebounce(term, 300);
  return (
    <FormField id="campaign-thread" label="关联主题帖" error={fieldState.error?.message}>
      {props => (
        <>
          <div className="relative">
            <Input
              {...props} {...field}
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
                className="absolute top-1/2 right-1 -translate-y-1/2"
                onClick={() => {
                  setChosen(undefined);
                  field.onChange("");
                  form.clearErrors("destinationId");
                  form.setFocus("destinationId");
                }}>
                <X />
              </Button>
            )}
          </div>
          {term && (term === debounced ?
            <Matches key={term} term={term} choose={target => {
              setChosen(target);
              field.onChange(target.id);
              form.clearErrors("destinationId");
              form.setFocus("destinationId");
            }} /> :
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
