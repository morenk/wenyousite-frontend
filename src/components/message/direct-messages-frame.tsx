"use client";

import { usePathname } from "next/navigation";
import { PageShell } from "@/components/layout/page-shell";
import { MessageCenterHeader } from "@/components/message/message-center-header";
import { DirectConversationList } from "@/components/message/direct-conversation-list";

export function DirectMessagesFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const selectedId = pathname.match(/^\/messages\/([^/]+)$/)?.[1];

  return (
    <PageShell width="workspace" className="flex h-screen min-h-0 flex-col overflow-hidden">
      <MessageCenterHeader />
      <section aria-label="私聊" className="grid min-h-0 flex-1 grid-cols-[clamp(5rem,24%,11rem)_minmax(0,1fr)] overflow-hidden rounded-[var(--radius-card)] bg-card">
        <DirectConversationList selectedId={selectedId} overview={pathname === "/messages"}>
          {children}
        </DirectConversationList>
      </section>
    </PageShell>
  );
}
