"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { components, operations } from "@/api/types";
import type {
  AdminAccountsData,
  CaseStatus,
  CaseSummary,
  DecisionAction,
  ModerationAppeal,
  ModerationCaseDetail,
  OperationalSettings,
  ReasonCode,
  TargetType,
} from "@/api/admin-types";
import { expireAdminSession, getAdminSessionSnapshot } from "@/lib/admin-session-store";
import { envelope } from "@/api/hooks/admin/envelope";

export interface CaseFilters {
  status?: CaseStatus;
  targetType?: TargetType;
  reasonCode?: ReasonCode;
  cursor?: string;
  limit?: number;
}

export function useAdminCases(filters: CaseFilters) {
  return useQuery({
    queryKey: queryKeys.admin.cases(filters),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/admin/cases", {
        params: { query: { ...filters, limit: filters.limit ?? 30 } },
      });
      if (error) throw error;
      const result = envelope<CaseSummary[]>(data);
      // 证据只在打开案件后读取，队列缓存不保留每份举报附带的私聊快照。
      const items = result.data.map(item => ({
        ...item, reports: item.reports.map(report => ({ ...report, targetSnapshot: null })),
      }));
      return { items, meta: result.meta };
    },
  });
}

export function useAdminCase(id?: string) {
  return useQuery({
    queryKey: queryKeys.admin.case(id),
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await apiClient.GET("/api/v1/admin/cases/{id}", {
        signal, params: { path: { id: id! } },
      });
      if (error) throw error;
      return envelope<ModerationCaseDetail>(data).data;
    },
    enabled: Boolean(id),
  });
}

export interface ResolveCaseInput {
  id: string;
  outcome: "RESOLVED" | "DISMISSED";
  action?: DecisionAction;
  policyCode: ReasonCode;
  publicExplanation: string;
  internalNote?: string;
  suspendUntil?: string;
}

function refreshDecisions(client: ReturnType<typeof useQueryClient>) {
  for (const queryKey of [
    queryKeys.admin.casesRoot, queryKeys.admin.caseDetails, queryKeys.admin.appealsRoot,
    queryKeys.admin.usersRoot, queryKeys.admin.contentRoot, queryKeys.admin.hiddenContentRoot,
    queryKeys.admin.auditsRoot, queryKeys.admin.dashboard,
  ]) void client.invalidateQueries({ queryKey });
}

export function useResolveAdminCase() {
  const queryClient = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: async ({ id, ...body }: ResolveCaseInput) => {
      const { data, error } = await apiClient.POST("/api/v1/admin/cases/{id}/resolve", {
        params: { path: { id } },
        body,
      });
      if (error) throw error;
      return envelope<ModerationCaseDetail>(data).data;
    },
    onSuccess: (detail, variables) => {
      if (detail?.id === variables.id) queryClient.setQueryData(queryKeys.admin.case(variables.id), detail);
      refreshDecisions(queryClient);
    },
  });
}

export function useAdminAccounts(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.admin.accounts,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/admin/accounts");
      if (error) throw error;
      return envelope<AdminAccountsData>(data).data;
    },
    enabled,
  });
}

export function useAdminAccountActions() {
  const queryClient = useQueryClient();
  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.accounts }),
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.auditsRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.usersRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.userSearchRoot }),
  ]);
  const invite = useMutation({
    mutationFn: async (userId: string) => {
      const { data, error } = await apiClient.POST("/api/v1/admin/accounts/invites", { body: { userId } });
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
  const cancelInvite = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data, error } = await apiClient.DELETE("/api/v1/admin/accounts/invites/{id}", {
        params: { path: { id } },
        body: { reason },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
  const revoke = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data, error } = await apiClient.DELETE("/api/v1/admin/accounts/{id}", {
        params: { path: { id } },
        body: { reason },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
  const transfer = useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason: string }) => {
      const generation = getAdminSessionSnapshot().generation;
      const { data, error } = await apiClient.POST("/api/v1/admin/accounts/transfer-super-admin", {
        body: { userId, reason },
      });
      if (error) throw error;
      // 后端同时撤销移交双方会话。只清除发出操作的会话，避免迟到响应登出新账号。
      expireAdminSession(generation, "logout");
      return data;
    },
  });
  return { invite, cancelInvite, revoke, transfer };
}

export function useAdminUserSearch(rawQuery: string) {
  const query = rawQuery.trim();
  return useQuery({
    queryKey: queryKeys.admin.userSearch(query),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/admin/users/search", {
        params: { query: { q: query } },
      });
      if (error) throw error;
      return data.data.data;
    },
    enabled: Boolean(query) && Array.from(query).length <= 254,
    staleTime: 15_000,
  });
}

export function useAdminSettings() {
  return useQuery({
    queryKey: queryKeys.admin.settings,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/admin/operations/settings");
      if (error) throw error;
      return envelope<OperationalSettings>(data).data;
    },
  });
}

export function useUpdateAdminSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["UpdateSiteSettingsDto"]) => {
      const { data, error } = await apiClient.PATCH("/api/v1/admin/operations/settings", { body });
      if (error) throw error;
      return envelope<OperationalSettings>(data).data;
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.admin.settings, settings);
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.auditsRoot });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta });
    },
  });
}

export type AdminAppealFilters = NonNullable<
  operations["adminModerationAppealsList"]["parameters"]["query"]
>;

export function useAdminAppeals(filters: AdminAppealFilters) {
  return useQuery({
    queryKey: queryKeys.admin.appeals(filters),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/admin/appeals", {
        params: { query: { ...filters, limit: filters.limit ?? 20 } },
      });
      if (error) throw error;
      const result = envelope<ModerationAppeal[]>(data);
      return { items: result.data, meta: result.meta };
    },
  });
}

export function useResolveAdminAppeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, outcome, note }: { id: string; outcome: "UPHELD" | "OVERTURNED"; note: string }) => {
      const { data, error } = await apiClient.POST("/api/v1/admin/appeals/{id}/resolve", {
        params: { path: { id } },
        body: { outcome, note },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => refreshDecisions(queryClient),
  });
}
