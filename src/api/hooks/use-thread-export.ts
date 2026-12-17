import { useMutation } from "@tanstack/react-query";

import { apiClient } from "@/api/client";
import { API_ERROR_CODE, getApiError } from "@/api/errors";
import type { components } from "@/api/types";

export type ThreadExportOptions = components["schemas"]["ThreadExportDto"];

export function isThreadExportMediaLimitError(error: unknown): boolean {
  const { status, code } = getApiError(error);
  return status === 413 && code === API_ERROR_CODE.THREAD_EXPORT_MEDIA_LIMIT;
}

export function filenameFromResponse(response: Response, threadId: string) {
  const header = response.headers.get("content-disposition");
  const encodedFilename = header?.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1]?.trim();
  if (encodedFilename) {
    try {
      return decodeURIComponent(encodedFilename);
    } catch {
      // 使用兼容 filename，避免异常响应头阻断下载。
    }
  }
  const filename = header?.match(/filename="([^"]+)"/i)?.[1];
  return filename || `wenyou-thread-${threadId}.zip`;
}

export function useThreadExport() {
  return useMutation({
    mutationFn: async ({
      threadId,
      options,
    }: {
      threadId: string;
      options: ThreadExportOptions;
    }) => {
      const { data, error, response } = await apiClient.POST(
        "/api/v1/threads/{id}/export",
        {
          params: { path: { id: threadId } },
          body: options,
          parseAs: "blob",
        },
      );
      if (!response.ok) {
        throw { ...getApiError(error), status: response.status };
      }
      if (!(data instanceof Blob) || data.size === 0) throw new Error("导出文件为空，请重试。");
      return { blob: data, filename: filenameFromResponse(response, threadId) };
    },
  });
}
