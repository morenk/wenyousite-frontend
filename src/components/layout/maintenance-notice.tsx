"use client";

import { ChevronDown, Megaphone, X } from "lucide-react";
import { useId, useState } from "react";
import { useApiMeta } from "@/api/hooks/use-api-meta";
import { Button } from "@/components/ui/button";
import { useBoundaryTime } from "@/hooks/use-boundary-time";

const dismissalKey = "community:maintenance:dismissed";

function dismissedNotice() {
  try { return sessionStorage.getItem(dismissalKey); } catch { return null; }
}

/** 仅保存本标签页已关闭的公开公告，更新正文或时间后可再次展示。 */
export function MaintenanceNotice() {
  const { data } = useApiMeta();
  const notice = data?.maintenanceNotice;
  const now = useBoundaryTime([notice?.startsAt, notice?.endsAt]);
  const [dismissed, setDismissed] = useState(dismissedNotice);
  const [expanded, setExpanded] = useState<string>();
  const id = useId();
  if (!notice || typeof notice.title !== "string" || typeof notice.content !== "string" ||
      typeof notice.startsAt !== "string" || typeof notice.endsAt !== "string" ||
      !notice.title.trim() || !notice.content.trim() ||
      !(Date.parse(notice.startsAt) <= now && now < Date.parse(notice.endsAt))) return null;

  const key = JSON.stringify([notice.title, notice.content, notice.startsAt, notice.endsAt]);
  if (key === dismissed) return null;
  const canExpand = notice.title.trim() !== notice.content.trim();
  const open = canExpand && expanded === key;
  const close = () => {
    setDismissed(key);
    try { sessionStorage.setItem(dismissalKey, key); } catch { /* 禁用浏览器存储时只在当前页面生效。 */ }
  };

  return (
    <section aria-label="维护公告" className="mx-2 mt-3 rounded-[var(--radius-card)] border border-border bg-card px-2 text-sm text-card-foreground">
      <div className="flex min-w-0 items-center gap-1">
        {canExpand ? (
        <Button type="button" variant="ghost" className="group h-auto min-h-10 min-w-0 flex-1 justify-start whitespace-normal px-2 py-2 text-left"
          aria-expanded={open} aria-controls={id} onClick={() => setExpanded(open ? undefined : key)}>
          <Megaphone aria-hidden className="size-4 shrink-0 text-brand-strong" />
          <span className="min-w-0 flex-1 break-words">{notice.title}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-aria-expanded:rotate-180" />
        </Button>
        ) : (
          <div className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2 py-2">
            <Megaphone aria-hidden className="size-4 shrink-0 text-brand-strong" />
            <span className="min-w-0 flex-1 break-words font-semibold">{notice.title}</span>
          </div>
        )}
        <Button type="button" size="icon-compact" variant="ghost" aria-label="关闭维护公告" onClick={close}><X /></Button>
      </div>
      {canExpand ? <p id={id} hidden={!open} className="px-2 pb-3 whitespace-pre-wrap break-words leading-6">{open ? notice.content : null}</p> : null}
    </section>
  );
}
