import type { CreateDraftArgs } from "@/api/hooks/use-save-draft";

/** 创建响应可能已丢失。只对原样重试复用 UUID，保持空闲位与指定槽位的语义独立。 */
export function nextDraftCreation(previous: CreateDraftArgs | null, content: string, slot?: number): CreateDraftArgs {
  if (previous && previous.content === content && previous.slot === slot) return previous;
  return { content, clientRequestId: crypto.randomUUID(), ...(slot === undefined ? {} : { slot }) };
}
