"use client";

import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export function AdminFilterBar({
  children,
  activeCount,
  onReset,
  className,
  inline = false,
}: {
  children: React.ReactNode;
  activeCount: number;
  onReset: () => void;
  className?: string;
  inline?: boolean;
}) {
  return (
    <div
      data-slot="admin-filter-bar"
      className={cn(
        "border-b border-border bg-card px-3 pb-2.5 pt-1.5 [&_input]:h-8 [&_[data-slot=select-trigger]]:h-8",
        className,
      )}
    >
      <div data-slot="admin-filter-fields" role="group" aria-label="筛选条件"
        className={cn("mt-1 flex min-w-0 flex-wrap items-end gap-2", !inline && "xl:gap-x-3")}>
        {children}
        <Button type="button" size="compact" variant="ghost" aria-label="重置"
          aria-description={activeCount > 0 ? `已启用 ${activeCount} 项筛选` : undefined}
          className="px-2 text-muted-foreground disabled:border-transparent disabled:bg-transparent"
          disabled={activeCount === 0} onClick={onReset}>
          <RotateCcw aria-hidden />重置
          {activeCount > 0 ? <Badge size="compact" tone="brand" aria-hidden>{activeCount}</Badge> : null}
        </Button>
      </div>
    </div>
  );
}

export function AdminFilterField({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className={cn("grid shrink-0 gap-1", className)}>
      <span id={labelId} className="text-xs font-medium text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}

export function AdminPagination({
  page,
  pageSize,
  visibleCount,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  busy = false,
  className,
}: {
  page: number;
  pageSize: number;
  visibleCount: number;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  busy?: boolean;
  className?: string;
}) {
  const singlePage = !hasPrevious && !hasNext && page === 1;
  const showCapacity = !singlePage && hasNext && visibleCount > 0 && visibleCount < pageSize;
  const size = singlePage ? "icon-compact" : "compact";
  const variant = singlePage ? "ghost" : "outline";
  const disabledStyle = singlePage ? "disabled:border-transparent disabled:bg-transparent" : undefined;
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-3 py-1.5", className)}>
      <p aria-live="polite" aria-atomic="true" className="text-xs text-muted-foreground tabular-nums">
        {singlePage ? `${visibleCount} 条记录` : `第 ${page} 页 · ${visibleCount} 条`}
        {showCapacity && ` · 每页 ${pageSize} 条`}
      </p>
      <div role="group" className={cn("flex items-center", !singlePage && "gap-2")} aria-label="分页器">
        <Button type="button" size={size} variant={variant} className={disabledStyle}
          aria-label="上一页" disabled={!hasPrevious || busy} onClick={onPrevious}>
          <ChevronLeft aria-hidden />{!singlePage && "上一页"}
        </Button>
        <Button type="button" size={size} variant={variant} className={disabledStyle}
          aria-label="下一页" disabled={!hasNext || busy} onClick={onNext}>
          {!singlePage && "下一页"}<ChevronRight aria-hidden />
        </Button>
      </div>
    </div>
  );
}

export function AdminListError({ message, busy, retry }: {
  message: string; busy?: boolean; retry: () => unknown;
}) {
  return (
    <div role="alert" className="inline-flex flex-wrap items-center justify-center gap-3 text-sm">
      <span className="text-destructive">{message}</span>
      <Button type="button" size="compact" variant="outline" disabled={busy} onClick={() => void retry()}>重试</Button>
    </div>
  );
}

export function AdminFilterSelect<T extends string>({ label, value, options, onChange, className = "w-32" }: {
  label: string; value: T; options: Record<T, string>; onChange: (value: T) => void; className?: string;
}) {
  return (
    <AdminFilterField label={label} className={className}>
      <Select value={value} onValueChange={next => {
        if (next && Object.hasOwn(options, next)) onChange(next as T);
      }}>
        <SelectTrigger size="compact" aria-label={label} className="w-full">
          <SelectValue>{options[value]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {Object.entries<string>(options).map(([key, text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    </AdminFilterField>
  );
}
