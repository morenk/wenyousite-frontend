/** 主题帖列表排序与状态筛选 */

"use client";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { cn } from "@/lib/utils";
import styles from "./thread-filters.module.css";

import type { ThreadSort, ThreadStatusFilter } from "@/api/hooks/use-threads";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const filterTriggerClass =
  "h-10 w-full min-w-0 gap-1.5 rounded-[var(--radius-control)] border-border/80 bg-card py-0 pr-2.5 pl-2.5 text-[0.8125rem] hover:border-brand-strong hover:bg-accent/15 data-[size=compact]:h-10 data-popup-open:border-brand-strong data-popup-open:bg-accent/20 data-popup-open:ring-2 data-popup-open:ring-brand-strong/35 sm:w-auto sm:min-w-32 [&>svg:last-child]:transition-transform data-popup-open:[&>svg:last-child]:rotate-180";

const sortOptions: { value: ThreadSort; label: string }[] = [
  { value: "newest", label: "最新创建" },
  { value: "active", label: "最新回复" },
  { value: "recommended", label: "智能排序" },
];

const statusOptions: { value: ThreadStatusFilter | "ALL"; label: string }[] = [
  { value: "ALL", label: "全部状态" },
  { value: "RECRUITING", label: "招募中" },
  { value: "CLOSED", label: "已停招" },
  { value: "FINISHED", label: "已完结" },
];

interface ThreadFiltersProps {
  sort: ThreadSort;
  status?: ThreadStatusFilter;
  onSortChange: (sort: ThreadSort) => void;
  onStatusChange: (status: ThreadStatusFilter | undefined) => void;
}

export function ThreadFilters({
  sort,
  status,
  onSortChange,
  onStatusChange,
}: ThreadFiltersProps) {
  return (
    <div
      role="group"
      aria-label="主题帖筛选"
      className={cn("flex min-w-0 shrink-0 items-center gap-1 md:gap-2", styles.filters)}
    >
      <Tabs value={sort} onValueChange={(value) => onSortChange(value as ThreadSort)} className={cn("min-w-0 flex-1 gap-0 md:hidden", styles.sortTabs)}>
        <TabsList aria-label="排序" className="grid min-h-11 w-full grid-cols-3 gap-0 bg-transparent p-0">
          <TabsTrigger value="recommended" className="min-w-0 px-1 text-xs font-medium after:hidden data-active:border-transparent data-active:bg-accent data-active:text-brand-strong">推荐</TabsTrigger>
          <TabsTrigger value="newest" aria-label="最新发布" className="min-w-0 px-1 text-xs font-medium after:hidden data-active:border-transparent data-active:bg-accent data-active:text-brand-strong">最新</TabsTrigger>
          <TabsTrigger value="active" aria-label="最近活跃" className="min-w-0 px-1 text-xs font-medium after:hidden data-active:border-transparent data-active:bg-accent data-active:text-brand-strong">活跃</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className={cn("hidden min-w-0 max-md:flex-1 md:block", styles.sortMenu)}><Select
        items={sortOptions}
        value={sort}
        onValueChange={(value) => onSortChange(value as ThreadSort)}
      >
        <SelectTrigger
          size="compact"
          aria-label="排序"
          className={cn(filterTriggerClass, "max-md:min-h-11 max-md:w-full")}
        >
          <WenyouIcon id="action.sort" className="size-4 text-brand-strong max-[479px]:hidden" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          align="start"
          alignItemWithTrigger={false}
          sideOffset={7}
          className="min-w-40 rounded-[var(--radius-panel)] border-border/80 p-1.5 shadow-floating"
        >
          {sortOptions.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              className="rounded-[var(--radius-control)] font-medium data-highlighted:bg-accent/65 data-selected:bg-muted"
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select></div>

      <Select
        items={statusOptions}
        value={status ?? "ALL"}
        onValueChange={(value) =>
          onStatusChange(value === "ALL" ? undefined : value as ThreadStatusFilter)
        }
      >
        <SelectTrigger
          size="compact"
          aria-label="状态"
          className={cn(filterTriggerClass, "max-md:min-h-11 max-md:w-auto max-md:shrink-0 max-md:border-0 max-md:bg-transparent max-md:px-1 max-md:text-xs")}
        >
          <WenyouIcon id="action.filter" className="size-4 text-brand-strong max-[479px]:hidden" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          align="start"
          alignItemWithTrigger={false}
          sideOffset={7}
          className="min-w-40 rounded-[var(--radius-panel)] border-border/80 p-1.5 shadow-floating"
        >
          {statusOptions.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              className="rounded-[var(--radius-control)] font-medium data-highlighted:bg-accent/65 data-selected:bg-muted"
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
