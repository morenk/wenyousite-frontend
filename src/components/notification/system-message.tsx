import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** 收件箱不让整篇长文成为链接。只截取预览，展开时始终回到原文。 */
export function messagePreview(content: unknown) {
  const body = typeof content === "string" ? content.trim() : "";
  const lines = body.split(/\r\n|[\r\n]/, 5);
  const preview = Array.from(lines.slice(0, 4).join("\n"));
  if (preview.length <= 140 && lines.length <= 4) return;
  return preview.slice(0, 140).join("").trimEnd() + "…";
}

/** 旧系统通知没有标题。管理员正文是纯文本，不走互动通知的 Markdown 摘要。 */
export function SystemMessage({ title, content, preview }: { title: unknown; content: string | null; preview?: string }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const heading = typeof title === "string" ? title.trim() : "";
  const body = typeof content === "string" ? content.trim() : "";
  return (
    <>
      {heading && <strong className="block font-semibold text-foreground [overflow-wrap:anywhere]">{heading}</strong>}
      {body && body !== heading && (
        <>
          <span id={id} className="block whitespace-pre-wrap [overflow-wrap:anywhere] [&:not(:first-child)]:mt-0.5">{expanded || !preview ? body : preview}</span>
          {preview && (
            <Button type="button" size="compact" variant="link" className="px-0 text-xs"
              aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(current => !current)}>
              {expanded ? "收起全文" : "展开全文"}
            </Button>
          )}
        </>
      )}
      {!heading && !body && "系统通知"}
    </>
  );
}

/** 由页面发起后继续完成请求，跳转导致组件卸载时也能收到失败反馈。 */
export async function readNotification(onRead: () => Promise<void>) {
  try {
    await onRead();
  } catch {
    toast.error("标记已读失败，请重试");
  }
}

export function MarkSystemMessageRead({
  pending, disabled, onRead,
}: {
  pending: boolean;
  disabled: boolean;
  onRead: () => Promise<void>;
}) {
  const locked = useRef(false);
  return (
    <Button
      type="button"
      variant="link"
      size="compact"
      className="px-1 text-xs"
      pending={pending}
      disabled={disabled}
      onClick={async () => {
        if (locked.current || pending || disabled) return;
        locked.current = true;
        try {
          await readNotification(onRead);
        } finally {
          locked.current = false;
        }
      }}
    >
      标为已读
    </Button>
  );
}
