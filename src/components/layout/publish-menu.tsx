/** 全站统一发布入口：用一枚“便笺折角”按钮承载主题帖与动态两种创作方式。 */

"use client";

import { Popover } from "@base-ui/react/popover";
import { NAVIGATION_ICONS, NAVIGATION_LABELS } from "@wenyousite/foundation/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useState } from "react";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { buildLoginHref } from "@/lib/login-redirect";

const MomentComposer = dynamic(
  () => import("@/components/moment/moment-composer").then((module) => module.MomentComposer),
  { ssr: false },
);

export function PublishMenu({ userId, compact = false, mobile = false }: { userId?: string; compact?: boolean; mobile?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);

  return (
    <>
      <Popover.Root open={menuOpen} onOpenChange={setMenuOpen} modal={mobile}>
        <Tooltip content={NAVIGATION_LABELS.publish} side="right">
      <Popover.Trigger
          render={
            <button
              type="button"
              aria-label="打开发布菜单"
              title={NAVIGATION_LABELS.publish}
              className={cn(
                "group relative isolate flex w-full items-center justify-center rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40",
                mobile
                  ? "min-h-14 min-w-0 flex-col gap-0.5 text-xs text-muted-foreground"
                  : "mt-5 h-12 overflow-hidden bg-action-primary text-action-primary-foreground transition-[background-color,transform] duration-[var(--motion-fast)] ease-[var(--ease-standard)] hover:bg-[color-mix(in_srgb,var(--action-primary)_86%,var(--brand-strong))] active:translate-y-px",
                !compact && !mobile && "xl:justify-start xl:gap-2.5 xl:px-4",
              )}
            />
          }
        >
          {mobile ? <>
            <span aria-hidden="true" className="flex h-8 w-12 items-center justify-center rounded-[var(--radius-control)] bg-action-primary text-action-primary-foreground"><WenyouIcon id="action.add" className="size-5" /></span>
            <span className="text-xs">发布</span>
          </> : <><span
            aria-hidden="true"
            className="absolute inset-y-0 right-0 -z-10 w-16 bg-secondary/35 [clip-path:polygon(38%_0,100%_0,100%_100%,0_100%)] transition-transform duration-[var(--motion-standard)] ease-[var(--ease-standard)] group-hover:translate-x-1"
          />
          <WenyouIcon id={NAVIGATION_ICONS.publish} className="size-5" />
          <span className={cn(
            "hidden text-[1.0625rem] font-semibold tracking-[0.12em]",
            !compact && !mobile && "xl:inline",
          )}>{NAVIGATION_LABELS.publish}</span>
          <WenyouIcon id="navigation.expand" className={cn(
            "hidden size-4 transition-transform duration-[var(--motion-fast)] group-aria-expanded:rotate-180",
            !compact && !mobile && "xl:ml-auto xl:block",
          )} /></>}
        </Popover.Trigger>
      </Tooltip>

        <Popover.Portal>
          {mobile ? <Popover.Backdrop data-slot="mobile-publish-backdrop" className="fixed inset-0 z-[var(--layer-popup)]" /> : null}
          <Popover.Positioner side={mobile ? "top" : "right"} align={mobile ? "center" : "start"} sideOffset={12} className="z-[var(--layer-popup)]">
            <Popover.Popup className="w-64 rounded-[var(--radius-panel)] bg-popover p-2 text-popover-foreground shadow-popover outline-none">
              {mobile ? <Popover.Close className="sr-only" aria-label="关闭发布菜单" /> : null}
              <div className={mobile ? "sr-only" : "px-3 pb-2 pt-2"}>
                <Popover.Title className="text-base font-semibold tracking-wide">选择发布方式</Popover.Title>
              </div>
              <nav className="grid gap-1" aria-label="发布选项">
                <Link
                  href={userId ? "/threads/create" : buildLoginHref("/threads/create")}
                  onClick={() => setMenuOpen(false)}
                  className="group/item flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                >
                  <WenyouIcon id="status.file" className="size-5 text-brand-strong" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-semibold">发布主题帖</span>
                  </span>
                  <WenyouIcon id="navigation.next" className="size-4 text-muted-foreground transition-transform group-hover/item:translate-x-0.5" />
                </Link>
                {mobile || !userId ? <Link
                  href={userId ? "/moments/create" : buildLoginHref("/moments/create")}
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] px-3 py-2.5 text-[0.9375rem] font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                ><WenyouIcon id="status.gallery" className="size-5 text-brand-strong" />发布动态</Link> : <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setComposerOpen(true);
                  }}
                  className="group/item flex w-full items-center gap-3 rounded-[var(--radius-control)] px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                >
                  <WenyouIcon id="status.gallery" className="size-5 text-brand-strong" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-semibold">发布动态</span>
                  </span>
                  <WenyouIcon id="navigation.next" className="size-4 text-muted-foreground transition-transform group-hover/item:translate-x-0.5" />
                </button>}
              </nav>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      {composerOpen && userId ? (
        <MomentComposer open userId={userId} onClose={() => setComposerOpen(false)} />
      ) : null}
    </>
  );
}
