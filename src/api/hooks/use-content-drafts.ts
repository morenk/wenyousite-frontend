/** 正文草稿 API hook（GET /drafts/state，全局 5 槽位草稿池） */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { components } from "@/api/types";

/** 正文草稿实体（Draft 模型，userId + slot 联合唯一） */
export type DraftItem = components["schemas"]["DraftResponseDto"];
export type DraftState = components["schemas"]["DraftStateResponseDto"];

/** 始终从同一份有序列表推导槽位摘要，避免缓存内出现两套事实。 */
export function draftStateFromDrafts(
  drafts: DraftItem[],
  maxSlots = 5,
): DraftState {
  const orderedDrafts = [...drafts].sort((left, right) => left.slot - right.slot);
  return {
    drafts: orderedDrafts,
    usedSlots: orderedDrafts.length,
    maxSlots,
    slots: orderedDrafts.map((draft) => draft.slot),
  };
}

export const draftStateQueryOptions = {
  queryKey: queryKeys.draftState,
  queryFn: async (): Promise<DraftState> => {
    const { data, error } = await apiClient.GET("/api/v1/drafts/state");
    if (error) throw error;
    if (!Array.isArray(data?.data?.drafts)) throw new Error("草稿刷新失败，请重试");
    return data.data;
  },
  staleTime: 10 * 1000,
} as const;

export function useContentDrafts() {
  const client = useQueryClient();
  const { data, isLoading, isSuccess, isError, error, refetch } = useQuery({
    ...draftStateQueryOptions,
    select: (state) => state.drafts,
  });

  // 确认框打开时，窗口聚焦、其他托盘或自动保存仍可能推进缓存版本。
  function currentDraft(expected: DraftItem) {
    const state = client.getQueryState<DraftState>(queryKeys.draftState);
    const found = state?.data?.drafts.find(item =>
      item.id === expected.id && item.slot === expected.slot && item.userId === expected.userId,
    );
    if (state?.status !== "success" || state.fetchStatus !== "idle" || found?.version !== expected.version) {
      throw new Error("草稿已变化，请重试");
    }
    return found;
  }

  return { data, isLoading, isSuccess, isError, error, refetch, currentDraft };
}
