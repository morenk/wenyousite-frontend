"use client";

import { useState } from "react";
import type { TargetType } from "@/api/admin-types";
import { WenyouTime } from "@/components/shared/wenyou-time";

const evidenceField: Record<TargetType, string> = {
  USER: "user", THREAD: "thread", POST: "post", MOMENT: "moment",
  MOMENT_COMMENT: "comment", DIRECT_MESSAGE: "directMessage",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}
function userName(value: unknown) {
  return isRecord(value) ? text(value.username) : undefined;
}

type Props = { snapshot: Record<string, unknown> | null; type: TargetType; id: string };

/** 快照可能含私聊附件和会话标识。只展示该份证据的可读字段，不加载媒体或拼接外部链接。 */
function Evidence({ snapshot, type, id }: Props) {
  const key = evidenceField[type];
  const entry = snapshot?.[key];
  const legacy = snapshot && snapshot.snapshotVersion === undefined && type !== "DIRECT_MESSAGE";
  const item = isRecord(entry) ? entry : legacy ? snapshot : null;
  if (!item || !snapshot || (snapshot.targetType && snapshot.targetType !== type) ||
    (snapshot.snapshotVersion !== undefined && snapshot.snapshotVersion !== 1) ||
    (item.id !== undefined && item.id !== id)) return <p>快照不可用</p>;

  const author = type === "USER" ? userName(item) :
    type === "DIRECT_MESSAGE" ? userName(item.sender) : userName(item.owner) ?? userName(item.author);
  const title = text(item.title);
  const content = text(item.content);
  const capturedAt = text(snapshot.capturedAt);
  const hasAttachment = type === "DIRECT_MESSAGE" && isRecord(item.media);
  const sticker = type === "DIRECT_MESSAGE" && isRecord(item.sticker);
  if (!author && !title && !content && !hasAttachment && !sticker) return <p>快照不可用</p>;

  return <>
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {author ? <span>{author}</span> : null}
      {capturedAt && Number.isFinite(Date.parse(capturedAt)) ? <WenyouTime mode="exact" value={capturedAt} /> : null}
      {type === "DIRECT_MESSAGE" && item.recalledAt ? <span>已撤回</span> : null}
    </div>
    {title ? <p className="font-semibold">{title}</p> : null}
    {content && title !== content ? <p className="whitespace-pre-wrap">{content}</p> : null}
    {hasAttachment && isRecord(item.media) ? <p>附件{text(item.media.contentType) ? " · " + text(item.media.contentType) : ""}</p> : null}
    {sticker ? <p>表情</p> : null}
  </>;
}

export function ReportSnapshot(props: Props) {
  const [visible, setVisible] = useState(false);
  if (!props.snapshot) return null;
  return (
    <details className="mt-3 rounded-[var(--radius-control)] bg-muted px-3 py-2"
      onToggle={event => setVisible(event.currentTarget.open)}>
      <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">查看举报时快照</summary>
      {visible ? <div className="mt-2 max-h-64 space-y-2 overflow-auto text-sm leading-6 [overflow-wrap:anywhere]">
        <Evidence {...props} />
      </div> : null}
    </details>
  );
}
