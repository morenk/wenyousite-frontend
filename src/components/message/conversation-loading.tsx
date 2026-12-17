import { LoadingState } from "@/components/shared/loading-state";

/** 消息工作区共用左侧会话列表，等待区域只占右栏。 */
export function ConversationLoading() {
  return <LoadingState label="正在加载会话" className="min-h-0 py-0 [&>span]:sr-only" />;
}
