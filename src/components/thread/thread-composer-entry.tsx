/** 主题帖编辑入口：统一登录提示、轻量触发器与编辑器挂载容器。 */

"use client";

import { LogIn } from "lucide-react";

import { ThreadComposerOutlet } from "@/components/thread/thread-composer";
import {
  useThreadComposerSession,
  type ThreadComposerSession,
} from "@/components/thread/thread-composer-context";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { WenyouIcon, type WenyouIconId } from "@/components/ui/wenyou-icon";
import { useLoginRedirect } from "@/hooks/use-login-redirect";
import { useAuth } from "@/lib/auth";

interface ThreadComposerEntryProps {
  anchorId: string;
  iconId: WenyouIconId;
  composerSession: ThreadComposerSession;
}

export function ThreadComposerEntry({
  anchorId,
  iconId,
  composerSession,
}: ThreadComposerEntryProps) {
  const { user } = useAuth();
  const redirectToLogin = useLoginRedirect();
  const { session, open } = useThreadComposerSession();
  const isActive = session?.anchorId === anchorId;

  const label = user ? "发表回复…" : "登录后参与讨论";

  return (
    <div>
      {!user || !isActive ? (
        <Tooltip content={label} className="sm:hidden">
          <Button
            type="button"
            variant="outline"
            aria-label={label}
            className="max-w-full gap-2 bg-card px-3 text-muted-foreground hover:text-foreground max-sm:size-10 max-sm:p-0"
            onClick={() => user ? void open(composerSession) : redirectToLogin()}
          >
            {user ? <WenyouIcon id={iconId} className="size-4" /> : <LogIn className="size-4" />}
            <span className="max-sm:sr-only">{label}</span>
          </Button>
        </Tooltip>
      ) : null}
      {user ? <ThreadComposerOutlet anchorId={anchorId} resizeEdge="top" /> : null}
    </div>
  );
}
