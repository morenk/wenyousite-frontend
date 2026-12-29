import { useEffect, useMemo } from "react";
import {
  type InfiniteData,
  type QueryClient,
  replaceEqualDeep,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { activeQuerySignal } from "@/api/hooks/active-query-signal";
import { queryKeys } from "@/api/query-keys";
import type { operations } from "@/api/types";
import { isRecalled, type DirectMessage } from "@/lib/direct-message";
import { canRetryNextPage } from "@/lib/list-query-state";

export type { DirectMessage } from "@/lib/direct-message";
type DirectMessagesResponse =
  operations["directConversationsMessages"]["responses"][200]["content"]["application/json"] & {
    // 只记录服务端历史或 after 已连续读到的末条，本人发送回执可能先于中间的来信到达。
    syncedThroughId?: string;
  };
type History = InfiniteData<DirectMessagesResponse, string | undefined>;

function syncedThrough(page?: DirectMessagesResponse) {
  return page?.syncedThroughId ?? page?.data.findLast((message: DirectMessage) => !message.deliveryState)?.id;
}

// 已撤回的同一条消息不能被同批稍后出现的旧副本还原。
function indexMessages(messages: DirectMessage[]) {
  const byId = new Map<string, DirectMessage>();
  for (const message of messages) {
    const known = byId.get(message.id);
    if (known && isRecalled(known)) continue;
    if (known?.replyTo?.isRecalled && !isRecalled(message) && message.replyTo?.id === known.replyTo.id) {
      byId.set(message.id, { ...message, replyTo: known.replyTo });
    } else byId.set(message.id, message);
  }
  return byId;
}

// 续页请求携带发起时的各页快照。提交时合并期间确认的撤回，同时覆盖不同页的重复项。
// 只替换本次结果中仍有的 ID，不把旧记录或旧分页游标带回新窗口。
function preserveRecalls(previous: History | undefined, next: History, extra: DirectMessage[] = [], removedId?: string): History {
  const removed = new Set<string>();
  if (removedId) removed.add(removedId);
  const recalled = new Map<string, DirectMessage>();
  for (const page of [...(previous?.pages ?? []), ...next.pages, { data: extra }]) {
    for (const message of page.data) {
      if (isRecalled(message)) {
        removed.add(message.id);
        recalled.set(message.id, message);
      }
      if (message.replyTo?.isRecalled) removed.add(message.replyTo.id);
    }
  }
  if (!removed.size) return next;
  // 撤回回执不一定带时间。只保留本地遮蔽标记，不伪造服务端时间。
  const pages = next.pages.map(page => ({
    ...page,
    data: page.data.map(item => {
      if (removed.has(item.id)) {
        const original = recalled.get(item.id) ?? item;
        return {
          ...original, content: null, media: null, sticker: null,
          ...(original.replyTo ? { replyTo: null } : {}),
          ...(!original.recalledAt ? { redacted: true } : {}),
        };
      }
      if (!item.replyTo || !removed.has(item.replyTo.id)) return item;
      return { ...item, replyTo: { ...item.replyTo, isRecalled: true, contentPreview: null } };
    }),
  }));
  return { ...next, pages };
}

function shareHistory(previous: unknown, next: unknown) {
  return replaceEqualDeep(previous, preserveRecalls(previous as History | undefined, next as History));
}

function updateHistory(
  client: QueryClient,
  userId: string | undefined,
  conversationId: string,
  update: (history: History) => History,
) {
  const queryKey = queryKeys.directMessages.messages(userId, conversationId);
  const query = client.getQueryCache().find<History>({ queryKey });
  if (!query?.state.data?.pages.length) return;
  const current = query.state.data;
  const next = update(current);
  if (next === current) return;
  // 错误态的 setState 和未挂载过时间线的缓存不经过 shareHistory。
  const data = query.state.status === "error" || query.options.structuralSharing !== shareHistory
    ? preserveRecalls(current, next) : next;
  // 增量、撤回对账和本地回执不代表历史读取成功。保留旧页的重试入口或权限错误。
  if (query.state.status === "error") query.setState({ data });
  else client.setQueryData(queryKey, data);
}

export function appendDirectMessageToCache(
  queryClient: QueryClient,
  userId: string | undefined,
  conversationId: string,
  incoming: DirectMessage[],
  after?: string,
) {
  if (incoming.length === 0) return;
  updateHistory(
    queryClient, userId, conversationId,
    (current) => {
      const previous = syncedThrough(current.pages[0]);
      if (after && previous !== after) return current;
      const incomingById = indexMessages(incoming);
      const known = new Set(current.pages.flatMap((page) => page.data.map((item) => item.id)));
      const next = [...incomingById.values()].filter((item) => !known.has(item.id));
      const pages = current.pages.map((page) => ({
        ...page,
        data: page.data.map((item) => incomingById.get(item.id) ?? item),
      }));
      pages[0] = {
        ...pages[0],
        syncedThroughId: after ? incoming.at(-1)?.id : previous,
        data: [...pages[0].data, ...next],
      };
      return { ...current, pages };
    },
  );
}

export function reconcileDirectMessagesInCache(
  queryClient: QueryClient,
  userId: string | undefined,
  conversationId: string,
  incoming: DirectMessage[],
) {
  // 对账快照可能早于刚重试成功的历史页。只同步已加载记录的撤回状态。
  if (!incoming.some(message => isRecalled(message) || message.replyTo?.isRecalled)) return;
  updateHistory(queryClient, userId, conversationId, current => preserveRecalls(undefined, current, incoming));
}

export function redactDirectMessage(client: QueryClient, userId: string | undefined, conversationId: string, id: string) {
  updateHistory(client, userId, conversationId, current => preserveRecalls(undefined, current, [], id));
}

export function removeDirectMessageFromCache(
  queryClient: QueryClient,
  userId: string | undefined,
  conversationId: string,
  messageId: string,
) {
  updateHistory(
    queryClient, userId, conversationId,
    (current) => ({
      ...current,
      pages: current.pages.map((page) => ({
        ...page,
        data: page.data.filter((message) => message.id !== messageId),
      })),
    }),
  );
}

export function replaceDirectMessageInCache(
  queryClient: QueryClient,
  userId: string | undefined,
  conversationId: string,
  messageId: string,
  replacement: DirectMessage,
) {
  updateHistory(
    queryClient, userId, conversationId,
    (current) => {
      let replaced = false;
      const pages = current.pages.map((page) => ({
        ...page,
        data: page.data.flatMap((message) => {
          if (message.id === replacement.id) return [];
          if (message.id !== messageId) return [message];
          replaced = true;
          return [replacement];
        }),
      }));
      pages[0] = {
        ...pages[0],
        syncedThroughId: syncedThrough(current.pages[0]),
        data: replaced ? pages[0].data : [...pages[0].data, replacement],
      };
      return { ...current, pages };
    },
  );
}

// 最新页可能只覆盖未读区间的尾部。以服务给出的首条 ID 为起点，
// 正向分页直到和最新页重叠，再把最早 ID 作为向前翻历史的独立游标。
async function withUnreadWindow(conversationId: string, first: string, latest: DirectMessagesResponse, signal: AbortSignal) {
  if (latest.data.some(message => message.id === first)) return latest;
  const recent = new Set(latest.data.map(message => message.id));
  const visited = new Set<string>();
  const pages: DirectMessage[] = [];
  let after: string | undefined;
  for (;;) {
    signal.throwIfAborted();
    const result = await apiClient.GET("/api/v1/direct-conversations/{id}/messages", {
      signal, params: { path: { id: conversationId }, query: {
        limit: 50, ...(after ? { after } : { fromMessageId: first }),
      } },
    });
    if (result.error) throw result.error;
    const batch: DirectMessagesResponse | undefined = result.data;
    if (!batch || (!after && batch.data[0]?.id !== first)) throw new Error("首条未读消息不可用");
    pages.push(...batch.data);
    if (!batch.meta.hasMore || batch.data.some(message => recent.has(message.id))) break;
    after = batch.data.at(-1)?.id;
    if (!after || visited.has(after)) throw new Error("未读消息分页未推进");
    visited.add(after);
  }
  const merged = [...indexMessages([...pages, ...latest.data]).values()];
  return { ...latest, data: merged, meta: { ...latest.meta, cursor: first, hasMore: true } };
}

export function useDirectMessages(conversationId?: string, userId?: string, options: {
  enabled?: boolean;
  firstUnread?: string;
  privateSession?: boolean;
} = {}) {
  const queryClient = useQueryClient();
  const history = useInfiniteQuery({
    queryKey: queryKeys.directMessages.messages(userId, conversationId),
    structuralSharing: shareHistory,
    queryFn: async ({ pageParam, signal }) => {
      if (!conversationId) throw new Error("缺少会话 ID");
      const { data, error } = await apiClient.GET(
        "/api/v1/direct-conversations/{id}/messages",
        {
          signal: await activeQuerySignal(signal),
          params: {
            path: { id: conversationId },
            query: { limit: 30, ...(pageParam ? { cursor: pageParam } : {}) },
          },
        },
      );
      if (error) throw error;
      if (!data) throw new Error("消息历史响应为空");
      if (!pageParam && options.firstUnread) {
        return withUnreadWindow(conversationId, options.firstUnread, data, signal);
      }
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.meta?.hasMore ? lastPage.meta.cursor ?? undefined : undefined,
    enabled: !!conversationId && !!userId && options.enabled !== false,
    staleTime: options.privateSession ? 0 : 10_000,
    ...(options.privateSession ? { gcTime: 0, refetchOnMount: "always" as const } : {}),
  });

  const messages = useMemo<DirectMessage[]>(() => {
    const pages = history.data?.pages ?? [];
    const unique = indexMessages([...pages].reverse().flatMap((page) => page.data));
    return [...unique.values()]
      // Each API page is chronological, but the cache is also fed by polling
      // and optimistic updates. Keep the rendered timeline chronological even
      // if a future merge source returns an overlapping window.
      .sort((left, right) => {
        const leftTime = Date.parse(left.createdAt);
        const rightTime = Date.parse(right.createdAt);
        if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) return 0;
        return leftTime - rightTime;
      });
  }, [history.data?.pages]);
  const after = syncedThrough(history.data?.pages[0]);
  const canSync = options.enabled !== false && (history.isSuccess || canRetryNextPage(history, messages.length));
  const updates = useQuery({
    queryKey: queryKeys.directMessages.updates(userId, conversationId, after),
    queryFn: async ({ signal }) => {
      if (!conversationId || !after) {
        throw new Error("缺少增量消息游标");
      }
      const { data, error } = await apiClient.GET(
        "/api/v1/direct-conversations/{id}/messages",
        {
          signal: await activeQuerySignal(signal),
          params: {
            path: { id: conversationId },
            query: { limit: 50, after },
          },
        },
      );
      if (error) throw error;
      if (!data) throw new Error("增量消息响应为空");
      return data;
    },
    gcTime: 0,
    enabled: canSync && !!conversationId && !!userId && !!after,
    refetchInterval: (query) => query.state.data?.meta?.hasMore ? 1_000 : 10_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    staleTime: 0,
  });

  // after 只返回新消息，不能感知旧消息被对方撤回；低频刷新最近一页用于状态对账。
  const reconciliation = useQuery({
    queryKey: queryKeys.directMessages.reconciliation(userId, conversationId),
    queryFn: async ({ signal }) => {
      if (!conversationId) throw new Error("缺少会话 ID");
      const { data, error } = await apiClient.GET(
        "/api/v1/direct-conversations/{id}/messages",
        {
          signal: await activeQuerySignal(signal),
          params: {
            path: { id: conversationId },
            query: { limit: 50 },
          },
        },
      );
      if (error) throw error;
      // 对账缓存只需要撤回证据，不另存正文、附件或引用摘要。
      return (data?.data ?? []).filter(item => item.recalledAt || item.replyTo?.isRecalled).map(item => ({
        ...item, content: null, sticker: null, media: null,
        ...(item.replyTo ? { replyTo: { ...item.replyTo, contentPreview: null } } : {}),
      }));
    },
    enabled: canSync && !!conversationId && !!userId,
    gcTime: 0,
    initialData: [] as DirectMessage[],
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    // 历史续页会基于请求开始时的快照提交，等它完成再合并这批增量。
    if (!canSync || history.isFetching || !conversationId || !after || !updates.data?.data.length) return;
    appendDirectMessageToCache(queryClient, userId, conversationId, updates.data.data, after);
  }, [canSync, conversationId, history.isFetching, after, queryClient, updates.data, userId]);

  useEffect(() => {
    if (!canSync || !conversationId || reconciliation.data.length === 0) return;
    reconcileDirectMessagesInCache(queryClient, userId, conversationId, reconciliation.data);
  }, [canSync, conversationId, queryClient, reconciliation.data, userId]);

  return {
    ...history,
    messages,
    refetchLatest: after ? updates.refetch : history.refetch,
    updatesError: updates.isError || reconciliation.isError,
    syncErrors: [updates.error, updates.failureReason, reconciliation.error, reconciliation.failureReason],
    syncing: updates.isFetching || reconciliation.isFetching,
    retrySync: () => {
      if (updates.isError && after) void updates.refetch();
      if (reconciliation.isError) void reconciliation.refetch();
    },
  };
}
