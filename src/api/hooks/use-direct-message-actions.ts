import { getAuthSnapshot } from "@/lib/auth-store";
import { isRecalled } from "@/lib/direct-message";
import { type InfiniteData, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import {
  appendDirectMessageToCache,
  redactDirectMessage,
  removeDirectMessageFromCache,
  replaceDirectMessageInCache,
} from "@/api/hooks/use-direct-messages";
import type {
  DirectMessage,
  DirectMessagePendingDraft,
  DirectMessageSendInput,
} from "@/lib/direct-message";

function toMessageBody(input: DirectMessageSendInput) {
  return {
    ...(input.content ? { content: input.content } : {}),
    ...(input.mediaId ? { mediaId: input.mediaId } : {}),
    ...(input.stickerAssetId ? { stickerAssetId: input.stickerAssetId } : {}),
    clientRequestId: input.clientRequestId,
  };
}

export function useStartDirectConversation(userId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: DirectMessageSendInput & { recipientId: string }) => {
      const { data, error } = await apiClient.POST("/api/v1/direct-conversations", {
        body: { ...toMessageBody(input), recipientId: input.recipientId },
      });
      if (error) throw error;
      if (!data) throw new Error("发起私聊响应为空");
      return data.data;
    },
    onSuccess: (result) => {
      appendDirectMessageToCache(
        queryClient,
        userId,
        result.conversation.id,
        [result.message],
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.directMessages.all });
    },
  });
}

export function useDirectMessageActions(
  conversationId: string,
  userId?: string,
  recipientId?: string,
) {
  const queryClient = useQueryClient();
  const invalidateConversation = () => {
    return Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.directMessages.conversation(userId, conversationId),
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.directMessages.lists(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.directMessages.unread(userId) }),
    ]);
  };

  const setPending = (draft: DirectMessagePendingDraft) => {
    if (!userId || !recipientId) return;
    const optimisticId = `optimistic:${draft.clientRequestId}`;
    replaceDirectMessageInCache(queryClient, userId, conversationId, optimisticId, {
      id: optimisticId,
      conversationId,
      senderId: userId,
      recipientId,
      content: draft.content ?? null,
      media: draft.optimisticMedia,
      sticker: null,
      recalledAt: null,
      createdAt: new Date().toISOString(),
      deliveryState: draft.deliveryState,
      uploadProgress: draft.uploadProgress ?? null,
    });
  };

  const removePending = (clientRequestId: string) => {
    removeDirectMessageFromCache(
      queryClient,
      userId,
      conversationId,
      `optimistic:${clientRequestId}`,
    );
  };

  const validateReply = (input: DirectMessageSendInput) => {
    if (!input.replyToMessageId) return;
    const key = queryKeys.directMessages.messages(userId, conversationId);
    const current = queryClient.getQueryState<InfiniteData<{ data: DirectMessage[] }>>(key);
    if (!userId || getAuthSnapshot().user?.id !== userId || !navigator.onLine ||
      !current?.data?.pages.some(page => page.data.some(item => item.id === input.replyToMessageId
        && item.conversationId === conversationId && !item.deliveryState && !isRecalled(item)))) {
      throw new Error("引用不可用，请重新选择");
    }
  };

  const send = useMutation({
    mutationFn: async (input: DirectMessageSendInput) => {
      validateReply(input);
      const { data, error } = await apiClient.POST(
        "/api/v1/direct-conversations/{id}/messages",
        {
          params: { path: { id: conversationId } },
          body: {
            ...toMessageBody(input),
            ...(input.replyToMessageId ? { replyToMessageId: input.replyToMessageId } : {}),
          },
        },
      );
      if (error) throw error;
      if (!data) throw new Error("发送消息响应为空");
      return data.data;
    },
    onMutate: async (input) => {
      validateReply(input);
      await queryClient.cancelQueries({
        queryKey: queryKeys.directMessages.messages(userId, conversationId),
      });
      if (!userId || !recipientId) return undefined;
      const optimisticId = `optimistic:${input.clientRequestId}`;
      const optimisticMessage: DirectMessage = {
        id: optimisticId,
        conversationId,
        senderId: userId,
        recipientId,
        content: input.content ?? null,
        media: input.optimisticMedia ?? null,
        sticker: input.optimisticSticker ?? null,
        recalledAt: null,
        createdAt: new Date().toISOString(),
        deliveryState: "sending",
      };
      if (input.optimisticAlreadyStaged) {
        replaceDirectMessageInCache(
          queryClient,
          userId,
          conversationId,
          optimisticId,
          optimisticMessage,
        );
      } else {
        appendDirectMessageToCache(
          queryClient,
          userId,
          conversationId,
          [optimisticMessage],
        );
      }
      return { optimisticId };
    },
    onError: (_error, input, context) => {
      if (!context?.optimisticId) return;
      if (input.optimisticAlreadyStaged && userId && recipientId) {
        replaceDirectMessageInCache(queryClient, userId, conversationId, context.optimisticId, {
          id: context.optimisticId,
          conversationId,
          senderId: userId,
          recipientId,
          content: input.content ?? null,
          media: input.optimisticMedia ?? null,
          sticker: input.optimisticSticker ?? null,
          recalledAt: null,
          createdAt: new Date().toISOString(),
          deliveryState: "failed",
        });
      } else {
        removeDirectMessageFromCache(
          queryClient,
          userId,
          conversationId,
          context.optimisticId,
        );
      }
    },
    onSuccess: (message, _input, context) => {
      if (context?.optimisticId) {
        replaceDirectMessageInCache(
          queryClient,
          userId,
          conversationId,
          context.optimisticId,
          message,
        );
      } else {
        appendDirectMessageToCache(queryClient, userId, conversationId, [message]);
      }
      invalidateConversation();
      queryClient.invalidateQueries({ queryKey: queryKeys.stickers(userId) });
    },
  });

  const handleRequest = useMutation({
    mutationFn: async (action: "ACCEPT" | "DECLINE") => {
      const { data, error } = await apiClient.PATCH(
        "/api/v1/direct-conversations/{id}/request",
        { params: { path: { id: conversationId } }, body: { action } },
      );
      if (error) throw error;
      if (!data) throw new Error("处理消息请求响应为空");
      return data.data;
    },
    onSuccess: invalidateConversation,
  });

  const setArchived = useMutation({
    mutationFn: async (archived: boolean) => {
      const { data, error } = await apiClient.PATCH(
        "/api/v1/direct-conversations/{id}/archive",
        { params: { path: { id: conversationId } }, body: { archived } },
      );
      if (error) throw error;
      if (!data) throw new Error("归档响应为空");
      return data.data;
    },
    onSuccess: invalidateConversation,
  });

  const markRead = useMutation({
    mutationFn: async (throughMessageId: string) => {
      const { error } = await apiClient.POST(
        "/api/v1/direct-conversations/{id}/read",
        { params: { path: { id: conversationId } }, body: { throughMessageId } },
      );
      if (error) throw error;
    },
    onSuccess: invalidateConversation,
  });

  const recall = useMutation({
    mutationFn: async (messageId: string) => {
      const { data, error } = await apiClient.DELETE("/api/v1/direct-messages/{id}", {
        params: { path: { id: messageId } },
      });
      if (error) throw error;
      if (!data) throw new Error("撤回响应为空");
      return data.data;
    },
    onSuccess: (_, messageId) => {
      redactDirectMessage(queryClient, userId, conversationId, messageId);
      queryClient.invalidateQueries({
        queryKey: queryKeys.directMessages.messages(userId, conversationId),
      });
      invalidateConversation();
    },
  });

  return { send, setPending, removePending, handleRequest, setArchived, markRead, recall };
}
