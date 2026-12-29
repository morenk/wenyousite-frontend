import { cn } from "@/lib/utils";
import { writingLength } from "@/lib/writing-length";

export function WritingCount({ value, limit, showCount = false, label }: {
  value: string;
  limit: number;
  showCount?: boolean;
  label?: string;
}) {
  const count = writingLength(value);
  const remaining = limit - count;
  const nearLimit = count >= limit * 0.9;
  if (!showCount && !nearLimit) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2 text-xs",
      remaining < 0 ? "text-destructive" : nearLimit ? "text-warning" : "text-muted-foreground")}>
      {showCount && <span className="tabular-nums">{count}/{limit}</span>}
      {nearLimit && <span role="status">{label}{remaining === 0 ? "已达上限" : (remaining < 0 ? "超出 " : "还可写 ") + Math.abs(remaining) + " 字"}</span>}
    </span>
  );
}
