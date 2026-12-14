"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { components, operations } from "@/api/types";
import { recipientLimit } from "@/lib/announcement-form";

export function useAdminTaxonomy() {
  return useQuery({
    queryKey: queryKeys.admin.taxonomy,
    queryFn: async () => {
      const [categories, tags] = await Promise.all([
        apiClient.GET("/api/v1/admin/thread-categories"),
        apiClient.GET("/api/v1/admin/tags"),
      ]);
      if (categories.error) throw categories.error;
      if (tags.error) throw tags.error;
      return { categories: categories.data.data, tags: tags.data.data };
    },
  });
}

export function useAdminTaxonomyActions() {
  const queryClient = useQueryClient();
  const refreshReferences = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.taxonomy }),
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.dashboard }),
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.contentRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.auditsRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.threads.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.threads.details }),
    queryClient.invalidateQueries({ queryKey: queryKeys.draftState }),
    queryClient.invalidateQueries({ queryKey: queryKeys.threadDrafts }),
    queryClient.invalidateQueries({ queryKey: queryKeys.bookmarks.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.users.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions }),
    queryClient.invalidateQueries({ queryKey: queryKeys.search.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.invitePreviews }),
  ]);
  const refreshCategories = () => Promise.all([
    refreshReferences(),
    queryClient.invalidateQueries({ queryKey: queryKeys.threadCategories }),
  ]);
  const refreshTags = (id?: string) => Promise.all([
    refreshReferences(),
    queryClient.invalidateQueries({ queryKey: queryKeys.topicTagsRoot }),
    id && queryClient.invalidateQueries({ queryKey: queryKeys.topicTag(id) }),
  ]);
  const createCategory = useMutation({
    mutationFn: async (body: components["schemas"]["CreateThreadCategoryDto"]) => {
      const { data, error } = await apiClient.POST("/api/v1/admin/thread-categories", { body });
      if (error) throw error;
      return data;
    },
    onSuccess: refreshCategories,
  });
  const updateCategory = useMutation({
    mutationFn: async ({ id, ...body }: components["schemas"]["UpdateThreadCategoryDto"] & { id: string }) => {
      const { data, error } = await apiClient.PATCH("/api/v1/admin/thread-categories/{id}", {
        params: { path: { id } },
        body,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: refreshCategories,
  });
  const createTag = useMutation({
    mutationFn: async (body: components["schemas"]["CreateManagedTagDto"]) => {
      const { data, error } = await apiClient.POST("/api/v1/admin/tags", { body });
      if (error) throw error;
      return data;
    },
    onSuccess: () => refreshTags(),
  });
  const updateTag = useMutation({
    mutationFn: async ({ id, ...body }: components["schemas"]["UpdateManagedTagDto"] & { id: string }) => {
      const { data, error } = await apiClient.PATCH("/api/v1/admin/tags/{id}", {
        params: { path: { id } },
        body,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, { id }) => refreshTags(id),
  });
  return { createCategory, updateCategory, createTag, updateTag };
}

export type NotificationCampaignFilters = NonNullable<
  operations["notificationCampaignList"]["parameters"]["query"]
>;

export function useNotificationCampaigns(filters: NotificationCampaignFilters) {
  return useQuery({
    queryKey: queryKeys.admin.announcements(filters),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/admin/notification-campaigns", {
        params: { query: { ...filters, limit: filters.limit ?? 20 } },
      });
      if (error) throw error;
      return { items: data.data, meta: data.meta };
    },
  });
}

export type DirectNotification = components["schemas"]["AdminSystemNotificationHistoryItemDto"];
export type RecipientPreview = components["schemas"]["AdminRecipientCountResponseDto"];
export type DirectNotificationInput = Pick<components["schemas"]["SendSystemNotificationDto"], "content" | "threadId"> & {
  recipientIds: string[];
  payload: { title: string };
};

export function useDirectNotificationHistory(cursor?: string) {
  return useQuery({
    queryKey: queryKeys.admin.directNotifications(cursor),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/admin/notifications/system/history", {
        params: { query: { source: "DIRECT", cursor, limit: 20 } },
      });
      if (error) throw error;
      // 旧后端忽略筛选，不能把其中的非人工系统消息放进管理台。
      if (data.data.source !== "DIRECT") throw new Error("即时记录不可用");
      return { items: data.data.data, meta: { cursor: data.data.cursor, hasMore: data.data.hasMore } };
    },
    retry: false,
  });
}

/** 老协议省略或传空 recipientIds 表示广播。在网络请求前独立于表单再检查一次。 */
async function directRequest(
  mode: "preview" | "send",
  input: DirectNotificationInput,
) {
  const { recipientIds, payload, content, threadId } = input;
  if (!Array.isArray(recipientIds) || !recipientIds.length || recipientIds.length > recipientLimit ||
    !recipientIds.every(id => typeof id === "string" && /^[a-z0-9]{24,26}$/.test(id)) ||
    new Set(recipientIds).size !== recipientIds.length) {
    throw new Error("收件人无效");
  }
  const body = { content, payload, recipientIds, ...(threadId ? { threadId } : {}) };
  const { data, error } = mode === "preview"
    ? await apiClient.POST("/api/v1/admin/notifications/system/preview", { body })
    : await apiClient.POST("/api/v1/admin/notifications/system", { body });
  if (error) throw error;
  return data.data;
}

export function useNotificationCampaignActions() {
  const queryClient = useQueryClient();
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.announcementsRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.auditsRoot }),
  ]);
  const preview = useMutation({
    mutationFn: async (body: components["schemas"]["PreviewNotificationCampaignDto"]) => {
      const { data, error } = await apiClient.POST("/api/v1/admin/notification-campaigns/preview", { body });
      if (error) throw error;
      return data.data;
    },
  });
  const previewDirect = useMutation({
    mutationFn: (body: DirectNotificationInput) => directRequest("preview", body),
  });
  const sendDirect = useMutation({
    mutationFn: (body: DirectNotificationInput) => directRequest("send", body),
    retry: false,
    onSettled: refresh,
  });
  const create = useMutation({
    mutationFn: async (body: components["schemas"]["CreateNotificationCampaignDto"]) => {
      const { data, error } = await apiClient.POST("/api/v1/admin/notification-campaigns", { body });
      if (error) throw error;
      return data.data;
    },
    retry: false,
    onSettled: refresh,
  });
  const cancel = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.DELETE("/api/v1/admin/notification-campaigns/{id}", {
        params: { path: { id } },
      });
      if (error) throw error;
      return data;
    },
    retry: false,
    onSettled: refresh,
  });
  return { preview, previewDirect, sendDirect, create, cancel };
}
