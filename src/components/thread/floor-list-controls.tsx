"use client";

import type { ComponentProps } from "react";
import { DiscussionListControls } from "@/components/shared/discussion-list-controls";

type FloorListControlsProps = Omit<ComponentProps<typeof DiscussionListControls>, "subject">;

export function FloorListControls(props: FloorListControlsProps) {
  return <DiscussionListControls {...props} subject="楼层" />;
}
