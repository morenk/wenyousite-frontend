"use client";

import { ChevronLeft, ChevronRight, Filter, RotateCcw } from "lucide-react";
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
  if (inline) return <div data-slot="admin-filter-bar" className={cn("border-b border-border bg-card px-3 py-2 [&_input]:h-8 [&_input]:rounded-[var(--radius-control)]", className)}><div data-slot="admin-filter-fields" aria-label="筛选条件" className="flex min-w-0 flex-wrap items-end gap-2">{children}<Button type="button" size="compact" variant="ghost" disabled={activeCount === 0} onClick={onReset}><RotateCcw />重置{activeCount > 0 ? <Badge tone="brand">{activeCount}</Badge> : null}</Button></div></div>;
  return (
    <div
      data-slot="admin-filter-bar"
      className={cn(
        "border-b border-border bg-card px-3 py-2 [&_input]:h-8 [&_input]:rounded-[var(--radius-control)] [&_[data-slot=select-trigger]]:h-8 [&_[data-slot=select-trigger]]:rounded-[var(--radius-control)]",
        className,
      )}
    >
      <div className="flex min-h-8 items-center justify-between gap-4">
        <div className="flex shrink-0 items-center gap-2 text-xs font-bold text-foreground">
          <Filter className="size-4" />
          <span>筛选条件</span>
          {activeCount > 0 ? <Badge tone="brand">{activeCount}</Badge> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="compact"
            variant="ghost"
            disabled={activeCount === 0}
            onClick={onReset}
          >
            <RotateCcw />重置
          </Button>
        </div>
      </div>
      <div data-slot="admin-filter-fields" className="mt-1 flex min-w-0 flex-wrap items-end gap-2">
        {children}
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
      <span id={labelId} className="font-utility text-[0.6875rem] font-bold tracking-wide text-muted-foreground">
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
  return (
    <div className={cn("flex items-center justify-between gap-4 border-t border-border bg-muted/40 px-3 py-2", className)}>
      <p className="font-utility text-xs text-muted-foreground">
        第 {page} 页 · 本页 {visibleCount} 条 · 每页 {pageSize} 条
      </p>
      <div className="flex items-center gap-2" aria-label="分页器">
        <Button
          type="button"
          size="compact"
          variant="outline"
          disabled={!hasPrevious || busy}
          onClick={onPrevious}
        >
          <ChevronLeft />上一页
        </Button>
        <Button
          type="button"
          size="compact"
          variant="outline"
          disabled={!hasNext || busy}
          onClick={onNext}
        >
          下一页<ChevronRight />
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
