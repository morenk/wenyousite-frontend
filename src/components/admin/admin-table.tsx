import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdminTable({ className, ...props }: ComponentProps<"table">) {
  return (
    <div
      data-slot="admin-table-scroll"
      className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain"
    >
      <table
        data-slot="admin-table"
        className={cn("w-full border-separate border-spacing-0 text-left text-sm", className)}
        {...props}
      />
    </div>
  );
}

export function AdminTableHead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-muted text-foreground", className)} {...props} />;
}

export function AdminTableHeader({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      className={cn(
        "border-b border-border px-3 py-2 text-xs font-semibold whitespace-nowrap first:pl-3 last:pr-3",
        className,
      )}
      {...props}
    />
  );
}

export function AdminTableBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("bg-card", className)} {...props} />;
}

export function AdminTableRow({ className, ...props }: ComponentProps<"tr">) {
  return (
    <tr
      className={cn(
        "group/admin-row transition-colors duration-[var(--motion-fast)] hover:bg-muted focus-within:bg-muted data-[selected=true]:bg-accent motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

export function AdminTableCell({ className, ...props }: ComponentProps<"td">) {
  return (
    <td
      className={cn("h-10 border-b border-border/80 px-3 py-1 align-middle first:pl-3 last:pr-3", className)}
      {...props}
    />
  );
}

export function AdminTableActionHeader({ className, ...props }: ComponentProps<"th">) {
  return (
    <AdminTableHeader
      data-slot="admin-table-action-header"
      className={cn("sticky right-0 z-10 w-px min-w-24 border-l bg-muted text-right", className)}
      {...props}
    />
  );
}

export function AdminTableActionCell({ className, ...props }: ComponentProps<"td">) {
  return (
    <AdminTableCell
      data-slot="admin-table-action-cell"
      className={cn(
        "sticky right-0 z-10 min-w-24 border-l border-border bg-card py-0 text-right transition-colors duration-[var(--motion-fast)] group-hover/admin-row:bg-muted group-focus-within/admin-row:bg-muted group-data-[selected=true]/admin-row:bg-accent motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

export function AdminTableEmpty({
  colSpan,
  children,
}: {
  colSpan: number;
  children: ReactNode;
}) {
  return (
    <AdminTableRow>
      <AdminTableCell colSpan={colSpan} className="h-28 text-center text-muted-foreground">
        {children}
      </AdminTableCell>
    </AdminTableRow>
  );
}
