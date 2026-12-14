import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** 旧系统通知没有标题。管理员正文是纯文本，不走互动通知的 Markdown 摘要。 */
export function SystemMessage({ title, content }: { title: unknown; content: string | null }) {
  const heading = typeof title === "string" ? title.trim() : "";
  const body = content?.trim();
  return (
    <>
      {heading && <strong className="block font-bold [overflow-wrap:anywhere]">{heading}</strong>}
      {body && body !== heading && (
        <span className="block whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</span>
      )}
      {!heading && !body && "系统通知"}
    </>
  );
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
          await onRead();
        } catch {
          toast.error("标记已读失败，请重试");
        } finally {
          locked.current = false;
        }
      }}
    >
      标为已读
    </Button>
  );
}
