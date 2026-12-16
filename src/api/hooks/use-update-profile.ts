/** 修改个人资料 API hook（PATCH /users/me：username/bio/隐私开关） */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { accountWriteOptions } from "./account-write-options";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";

export interface UpdateProfileArgs {
  username?: string;
  bio?: string;
  showRecentReplies?: boolean;
  showPlayerBadges?: boolean;
  showBookmarks?: boolean;
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    ...accountWriteOptions,
    mutationFn: async (args: UpdateProfileArgs) => {
      const { data, error } = await apiClient.PATCH("/api/v1/users/me", {
        body: args,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.me }),
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all }),
    ]),
  });
}
