"use client";

import { useState } from "react";
import { toast } from "sonner";

import { getApiErrorMessage, isContentUnavailableError } from "@/api/errors";
import { Button } from "@/components/ui/button";
import type { DiscussionPosition } from "@/components/shared/discussion-virtual-list";

interface Props {
  position: DiscussionPosition;
  onResume: (postId: string, offset: number) => Promise<boolean | undefined>;
  onUnavailable: () => void;
}

export function ContinueReading({ position, onResume, onUnavailable }: Props) {
  const [pending, setPending] = useState(false);
  const resume = async () => {
    setPending(true);
    try {
      await onResume(position.id, position.offset);
    } catch (error) {
      if (isContentUnavailableError(error)) {
        onUnavailable();
        toast.error("上次阅读的楼层已不可用");
      } else {
        toast.error(getApiErrorMessage(error, "暂时无法继续阅读，请重试"));
      }
    } finally { setPending(false); }
  };
  return (
    <Button className="mb-3" variant="secondary" size="sm" disabled={pending} pending={pending} onClick={resume}>
      继续阅读 #{position.number}
    </Button>
  );
}
