import { NAVIGATION_LABELS } from "@wenyousite/foundation/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { MessageCenterTabs } from "@/components/message/message-center-tabs";

export function MessageCenterHeader() {
  return (
    <div data-slot="message-center-header" className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <PageHeader purpose="functional" title={NAVIGATION_LABELS.messages} className="mb-0 max-md:sr-only" />
      <MessageCenterTabs />
    </div>
  );
}
