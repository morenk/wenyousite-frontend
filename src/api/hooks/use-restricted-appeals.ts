"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient } from "@/api/client";
import { API_ERROR_CODE, getApiError } from "@/api/errors";
import type { components } from "@/api/types";
import { getAuthSnapshot, subscribeAuthStore } from "@/lib/auth-store";
import { readModerationDecisions, type UserModerationDecision } from "./use-moderation-actions";

type Verify = components["schemas"]["IssueAppealTokenDto"];
type Statement = components["schemas"]["CreateModerationAppealDto"];
type Access = { token: string; until: number; controller: AbortController; timer?: number };
type Phase = "verify" | "checking" | "loading" | "ready" | "submitting" | "error";

function denied(status: number, code?: number) {
  return status === 401 || code === API_ERROR_CODE.APPEAL_TOKEN_INVALID;
}

/** 密码和申诉令牌不作为 Query / Mutation 的键、变量、结果或错误。仅本次核验期间的两个请求可用。 */
export function useRestrictedAppeals() {
  const current = useRef<Access | null>(null);
  const [phase, setPhase] = useState<Phase>("verify");
  const [message, setMessage] = useState("");
  const [decisions, setDecisions] = useState<UserModerationDecision[]>([]);

  const dispose = useCallback(() => {
    const access = current.current;
    current.current = null;
    if (access) {
      access.token = "";
      access.controller.abort();
      window.clearTimeout(access.timer);
    }
  }, []);

  const reset = useCallback((reason = "申诉核验已失效，请重新核验") => {
    dispose();
    setDecisions([]);
    setPhase("verify");
    setMessage(reason);
  }, [dispose]);

  useEffect(() => {
    const previousUser = getAuthSnapshot().user?.id;
    const unsubscribe = subscribeAuthStore(() => {
      if (previousUser !== getAuthSnapshot().user?.id) reset("登录账号已变化，请重新核验");
    });
    const expire = () => { if (current.current?.until && Date.now() >= current.current.until) reset(); };
    const leave = () => reset("");
    document.addEventListener("visibilitychange", expire);
    window.addEventListener("pagehide", leave);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", expire);
      window.removeEventListener("pagehide", leave);
      dispose();
    };
  }, [dispose, reset]);

  const options = (access: Access) => ({
    credentials: "omit" as const,
    headers: { Authorization: `Bearer ${access.token}` },
    signal: access.controller.signal,
  });

  const active = (access: Access) => {
    if (current.current !== access) return false;
    if (access.token && access.until > Date.now()) return true;
    reset();
    return false;
  };

  async function refresh() {
    const access = current.current;
    if (!access || !active(access)) return;
    setPhase("loading");
    setMessage("");
    try {
      const { data, error, response } = await apiClient.GET("/api/v1/moderation/decisions/mine", options(access));
      if (!active(access)) return;
      if (denied(response.status, getApiError(error).code)) return reset();
      if (error || !data) throw new Error();
      setDecisions(readModerationDecisions(data.data));
      setPhase("ready");
    } catch {
      if (active(access)) setPhase("error");
    }
  }

  async function verify(body: Verify) {
    if (current.current) return;
    const access: Access = { controller: new AbortController(), token: "", until: 0 };
    current.current = access;
    setPhase("checking");
    setMessage("");
    try {
      const { data, error } = await apiClient.POST("/api/v1/moderation/appeal-token", {
        body, credentials: "omit", signal: access.controller.signal,
      });
      if (current.current !== access) return;
      if (error || !data) {
        const { code } = getApiError(error);
        reset(code === API_ERROR_CODE.RATE_LIMITED || code === API_ERROR_CODE.ACCOUNT_LOCKED
          ? "验证次数过多，请稍后再试" : "核验失败，请检查账号和密码");
        return;
      }
      const { appealToken, expiresAt } = data.data;
      access.until = Date.parse(expiresAt);
      if (typeof appealToken !== "string" || !appealToken.trim() || !(access.until > Date.now())) return reset();
      access.token = appealToken;
      access.timer = window.setTimeout(() => reset(), access.until - Date.now());
      await refresh();
    } catch {
      if (current.current === access) reset("暂时无法核验，请稍后重试");
    }
  }

  async function submit(body: Statement) {
    const access = current.current;
    if (phase !== "ready" || !access || !active(access)) return false;
    setPhase("submitting");
    try {
      const { data, error, response } = await apiClient.POST("/api/v1/moderation/appeals", { ...options(access), body });
      if (!active(access)) return false;
      const { code } = getApiError(error);
      if (denied(response.status, code)) {
        reset();
        return false;
      }
      if (code === API_ERROR_CODE.APPEAL_ALREADY_SUBMITTED || code === API_ERROR_CODE.APPEAL_WINDOW_CLOSED) {
        await refresh();
        return false;
      }
      if (error || !data) throw new Error();
      const { id, statement, createdAt, status } = data.data;
      const appeal = { id, statement, createdAt, status, handledAt: null, handledNote: null };
      setDecisions(items => items.map(item => item.id === body.decisionId ? { ...item, appeal } : item));
      setPhase("ready");
      return true;
    } catch {
      if (!active(access)) return false;
      setPhase("ready");
      throw new Error("申诉提交失败，请重试");
    }
  }

  return { phase, message, decisions, verify, refresh, submit, dispose };
}
