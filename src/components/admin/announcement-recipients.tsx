import { Check, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { useDebounce } from "use-debounce";
import { useAdminUsers } from "@/api/hooks/use-admin";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useCursorPagination } from "@/hooks/use-cursor-pagination";
import { recipientLimit, type Recipient } from "@/lib/announcement-form";

type Selection = { recipients: Recipient[]; onChange: (value: Recipient[]) => void };

export function AnnouncementRecipients({ recipients, onChange, error }: Selection & { error?: string }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const keyword = query.trim();
  const [debounced] = useDebounce(keyword, 250);
  return (
    <div className="space-y-2">
      <FormField
        id="campaign-recipients"
        label="收件人"
        labelAction={<span aria-live="polite" className="text-xs text-muted-foreground">已选 {recipients.length} / {recipientLimit}</span>}
        error={error}
        errorRole="alert"
      >
        {props => <Input {...props} ref={input} type="search" placeholder="用户名、邮箱或用户编号" autoComplete="off"
          maxLength={100} value={query} onChange={event => setQuery(event.target.value)} />}
      </FormField>
      {recipients.length > 0 && (
        <ul aria-label="已选收件人" className="flex max-h-28 flex-wrap gap-1 overflow-auto">
          {recipients.map(person => (
            <li key={person.id}>
              <Button type="button" variant="secondary" size="compact" aria-label={`移除 ${person.username}`}
                onClick={() => onChange(recipients.filter(item => item.id !== person.id))}>
                {person.username}<X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {keyword && (keyword === debounced ?
        <RecipientResults key={keyword} keyword={keyword} recipients={recipients} onChange={value => {
          onChange(value);
          setQuery("");
          input.current?.focus();
        }} /> :
        <p role="status" className="text-sm text-muted-foreground">正在查找…</p>)}
    </div>
  );
}

function RecipientResults({ keyword, recipients, onChange }: Selection & { keyword: string }) {
  const paging = useCursorPagination(keyword);
  const filter = /^[a-z0-9]{24,26}$/.test(keyword) ? { id: keyword } : { q: keyword };
  const results = useAdminUsers({ ...filter, limit: 10, cursor: paging.cursor });
  if (results.isError) {
    return <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
      查找失败<Button type="button" variant="outline" size="compact" disabled={results.isFetching}
        onClick={() => void results.refetch()}>重试</Button>
    </div>;
  }
  if (!results.data || results.isPlaceholderData) return <p role="status" className="text-sm text-muted-foreground">正在查找…</p>;
  const { items, meta } = results.data;
  const next = meta?.hasMore && meta.cursor;
  return (
    <div className="rounded-[var(--radius-control)] border border-border">
      {!items.length ? <p role="status" className="p-2 text-sm text-muted-foreground">未找到用户</p> : (
        <ul aria-label="匹配用户" className="max-h-40 overflow-auto p-1">
          {items.map(({ id, username }) => {
            const selected = recipients.some(person => person.id === id);
            return (
              <li key={id}>
                <Button type="button" size="compact" variant="ghost" className="w-full justify-start"
                  disabled={selected || recipients.length >= recipientLimit}
                  aria-label={`${selected ? "已选" : "添加"} ${username}`}
                  onClick={() => onChange([...recipients, { id, username }])}>
                  {selected ? <Check /> : <Plus />}{username}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {(paging.hasPrevious || next) && <div className="flex justify-end gap-1 border-t border-border p-1">
        <Button type="button" variant="ghost" size="compact" disabled={!paging.hasPrevious || results.isFetching}
          onClick={paging.previous}>上一页</Button>
        <Button type="button" variant="ghost" size="compact" disabled={!next || results.isFetching}
          onClick={() => { if (next) paging.next(next); }}>下一页</Button>
      </div>}
    </div>
  );
}
