"use client";

import Link from "next/link";
import { MessagesSquare, UserRound } from "lucide-react";
import { authActionClass, AuthSwitch } from "@/components/auth/auth-actions";
import { buttonVariants } from "@/components/ui/button";
import { buildLoginHref } from "@/lib/login-redirect";
import { cn } from "@/lib/utils";

export type GuestEntryPath = "/account" | "/notifications" | "/messages";

export function hasGuestEntry(path: string): path is GuestEntryPath {
  return path === "/account" || path === "/notifications" || path === "/messages";
}

/** 会话确认后展示，页面本身不挂载用户资料、会话列表或其操作。 */
export function GuestEntry({ path }: { path: GuestEntryPath }) {
  const profile = path === "/account";
  const Icon = profile ? UserRound : MessagesSquare;
  const suffix = typeof window !== "undefined" && window.location.pathname === path
    ? window.location.search + window.location.hash
    : "";
  const next = path + suffix;
  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-card px-5 py-7 sm:py-10">
      <div className="mx-auto grid max-w-sm gap-3">
        <h1 className="mb-3 flex flex-col items-center gap-3 text-xl font-semibold">
          <span className="inline-flex size-14 items-center justify-center rounded-[var(--radius-panel)] bg-accent/60 text-brand-strong">
            <Icon className="size-7" aria-hidden />
          </span>
          {profile ? "我的" : "消息"}
        </h1>
        <Link href={buildLoginHref(next)} className={cn(buttonVariants(), authActionClass)}>登录</Link>
        <AuthSwitch register next={next} />
      </div>
    </section>
  );
}
