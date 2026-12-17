"use client";

import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { components } from "@/api/types";

const decisionList = z.array(z.object({
  id: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  action: z.string(),
  policyCode: z.string(),
  publicExplanation: z.string(),
  active: z.boolean(),
  reversedAt: z.string().nullable().default(null),
  createdAt: z.string(),
  appeal: z.object({
    id: z.string(),
    statement: z.string(),
    status: z.enum(["PENDING", "UPHELD", "OVERTURNED"]),
    handledNote: z.string().nullable().default(null),
    createdAt: z.string(),
    handledAt: z.string().nullable().default(null),
  }).nullable(),
}));

export type UserModerationDecision = z.infer<typeof decisionList>[number];

/** 公开决定的 appeal 兼容开放对象。只提取本人申诉页使用的公开字段。 */
export function readModerationDecisions(data: unknown) {
  const parsed = decisionList.safeParse(data);
  if (!parsed.success) throw new Error("治理决定读取失败");
  return parsed.data;
}

export function useSubmitReport() {
  return useMutation({
    mutationFn: async (body: components["schemas"]["CreateReportDto"]) => {
      const { data, error } = await apiClient.POST("/api/v1/reports", { body });
      if (error) throw error;
      return data.data;
    },
  });
}

export function useMyModerationDecisions(userId?: string) {
  return useQuery({
    queryKey: queryKeys.moderationDecisions(userId),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/moderation/decisions/mine");
      if (error) throw error;
      return readModerationDecisions(data.data);
    },
    enabled: Boolean(userId),
  });
}

export function useSubmitModerationAppeal(userId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["CreateModerationAppealDto"]) => {
      const { data, error } = await apiClient.POST("/api/v1/moderation/appeals", { body });
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.moderationDecisions(userId) }),
  });
}
