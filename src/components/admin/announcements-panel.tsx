"use client";

import { Plus } from "lucide-react";
import { parseAsStringLiteral, useQueryState, useQueryStates } from "nuqs";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { adminAnnouncementFilterParsers, adminAnnouncementUrlKeys } from "@/lib/admin-url-state";
import { AnnouncementCampaigns } from "./announcement-campaigns";
import { AnnouncementComposer } from "./announcement-composer";
import { AnnouncementHistory } from "./announcement-history";

export { announcementSchema as schema } from "@/lib/announcement-form";

const viewParser = parseAsStringLiteral(["direct"] as const).withOptions({ history: "push", shallow: true });

export function AnnouncementsPanel() {
  const [composerOpen, setComposerOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [view, setView] = useQueryState("view", viewParser);
  const [, setFilters] = useQueryStates(adminAnnouncementFilterParsers, { shallow: true, urlKeys: adminAnnouncementUrlKeys });

  return (
    <div data-slot="admin-announcements-workspace" data-layout="full-table" className="w-full">
      <Tabs
        value={view ?? "plans"} onValueChange={value => void setView(value === "direct" ? "direct" : null)}
        className="gap-0 overflow-hidden rounded-[var(--radius-card)] border border-border bg-card"
      >
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border pl-1.5 pr-3 py-1">
          <TabsList variant="line" aria-label="通知记录">
            <TabsTrigger value="plans">发送计划</TabsTrigger>
            <TabsTrigger value="direct">即时记录</TabsTrigger>
          </TabsList>
          <Button type="button" size="compact" onClick={() => setComposerOpen(true)}><Plus />新建通知</Button>
        </div>
        <TabsContent value="plans"><AnnouncementCampaigns key={revision} /></TabsContent>
        <TabsContent value="direct"><AnnouncementHistory key={revision} /></TabsContent>
      </Tabs>
      {composerOpen && (
        <AnnouncementComposer onClose={() => setComposerOpen(false)} onSent={direct => {
          setComposerOpen(false);
          setRevision(current => current + 1);
          if (!direct) void setFilters(null);
          void setView(direct ? "direct" : null);
        }} />
      )}
    </div>
  );
}
