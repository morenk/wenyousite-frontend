import { useState } from "react";
import { API_ERROR_CODE, hasApiErrorCode } from "@/api/errors";
import { isListAccessError } from "@/lib/list-query-state";

/** 失权或游标失效后，重试时断网也不能重新展示旧记录。 */
export function useDirectDataGuard(scope: string, query: {
  error: unknown;
  failureReason?: unknown;
  syncErrors?: unknown[];
  updatesError?: boolean;
  isError: boolean;
  isLoading: boolean;
}) {
  const [blocked, setBlocked] = useState<string | null>(null);
  const denied = [query.error, query.failureReason, ...(query.syncErrors ?? [])].some(error =>
    isListAccessError(error) || hasApiErrorCode(error, API_ERROR_CODE.INVALID_CURSOR));
  const hidden = denied || (blocked === scope && (query.isError || query.updatesError || query.isLoading));
  const next = hidden ? scope : null;
  if (blocked !== next) setBlocked(next);
  return hidden;
}
