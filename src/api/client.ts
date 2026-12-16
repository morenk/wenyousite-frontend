import createClient from "openapi-fetch";
import { fetchTextFontMetadata } from "./text-font-fetch";
import type { paths } from "./types";
import {
  clearAuthSession,
  getAuthAccessToken,
  getAuthSnapshot,
  getKnownUserId,
  isAuthUser,
  setAuthSession,
} from "@/lib/auth-store";
import { getAuthSessionSignal } from "@/lib/auth-session-signal";
import { getAdminCsrfToken } from "@/lib/admin-session-store";
import { fetchAdminRequest } from "@/api/admin-fetch";
export { setAdminCsrfToken } from "@/lib/admin-session-store";
import { API_ERROR_CODE } from "@/api/errors";

interface RefreshEnvelope {
  data?: {
    accessToken?: string;
    user?: unknown;
  };
}

type RefreshOutcome =
  | { status: "ready"; accessToken: string; userId: string | null }
  | { status: "rejected" }
  | { status: "unavailable" }
  | { status: "identity-changed" };

function getResponseUserId(user: unknown): string | null {
  if (typeof user !== "object" || user === null || !("id" in user)) return null;
  return typeof user.id === "string" ? user.id : null;
}

function getBaseUrl() {
  if (typeof window === "undefined") {
    return process.env.BACKEND_URL || "http://127.0.0.1:3000";
  }
  return "";
}

/** 这些端点用 HTTP 401 表示业务错误（凭证/验证码错误），需由页面 toast 提示，不能当会话过期处理 */
const BUSINESS_401_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/register/verify-and-complete",
  "/api/v1/auth/reset-password",
  "/api/v1/auth/change-password",
  "/api/v1/auth/change-email/request-code",
  "/api/v1/auth/change-email/verify",
]);

/**
 * 401 时判断是否应按会话过期处理（清除登录态并跳转登录页）。
 * 业务 401（如密码错误）或未携带 accessToken 的请求交由页面自行处理。
 */
export function isSessionExpired401(
  status: number,
  schemaPath: string,
  authHeader: string | null,
  errorCode?: number,
): boolean {
  return status === 401 &&
    errorCode === API_ERROR_CODE.TOKEN_EXPIRED &&
    !BUSINESS_401_PATHS.has(schemaPath) &&
    authHeader !== null;
}

const TERMINAL_SESSION_CODES = new Set<number>([
  API_ERROR_CODE.TOKEN_INVALID,
  API_ERROR_CODE.TOKEN_REVOKED,
  API_ERROR_CODE.TOKEN_THEFT_DETECTED,
  API_ERROR_CODE.ACCOUNT_LOCKED,
  API_ERROR_CODE.ACCOUNT_DEACTIVATED,
]);

export function isTerminalSession401(
  status: number,
  authHeader: string | null,
  errorCode?: number,
): boolean {
  return status === 401 && authHeader !== null &&
    errorCode !== undefined && TERMINAL_SESSION_CODES.has(errorCode);
}

async function readErrorCode(response: Response): Promise<number | undefined> {
  if (response.status !== 401) return undefined;
  try {
    const body = await response.clone().json() as { code?: unknown };
    return typeof body.code === "number" ? body.code : undefined;
  } catch {
    return undefined;
  }
}

/** 清除本地认证状态；仅浏览器执行。 */
function clearStoredAuth() {
  if (typeof window === "undefined") return;
  clearAuthSession();
}

function redirectToLogin() {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  if ((path === "/station" || path.startsWith("/station/")) && path !== "/station/invite") return;
  window.location.href = new URL("/login", window.location.origin).toString();
}

async function requestRefresh(
  fetchImpl: typeof fetch,
  origin: string,
  expectedUserId: string | null,
  isCurrent: () => boolean,
): Promise<RefreshOutcome> {
  const response = await fetchImpl(`${origin}/api/v1/auth/refresh`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Client-Platform": "web",
    },
    body: "{}",
  });
  if (!response.ok) {
    if (!isCurrent()) {
      return { status: "identity-changed" };
    }
    return response.status === 401
      ? { status: "rejected" }
      : { status: "unavailable" };
  }

  const envelope = (await response.json()) as RefreshEnvelope;
  if (!isCurrent()) return { status: "identity-changed" };
  const accessToken = envelope.data?.accessToken;
  if (!accessToken) return { status: "unavailable" };

  const responseUserId = getResponseUserId(envelope.data?.user);
  if (
    expectedUserId !== null &&
    responseUserId !== null &&
    responseUserId !== expectedUserId
  ) {
    return { status: "identity-changed" };
  }
  const currentUser = getAuthSnapshot().user;
  const user = isAuthUser(envelope.data?.user)
    ? envelope.data.user
    : currentUser?.id === (responseUserId ?? expectedUserId)
      ? currentUser
      : null;
  if (!user) return { status: "unavailable" };

  setAuthSession(user, accessToken, { announce: false });
  return {
    status: "ready",
    accessToken,
    userId: user.id,
  };
}

async function refreshWithLock(
  fetchImpl: typeof fetch,
  origin: string,
  accessTokenAtFailure: string | null,
  expectedUserId: string | null,
  session?: AbortSignal,
): Promise<RefreshOutcome> {
  const isCurrent = () => !session?.aborted && getKnownUserId() === expectedUserId;
  const refresh = async () => {
    if (!isCurrent()) {
      return { status: "identity-changed" } as const;
    }
    const latestAccessToken = getAuthAccessToken();
    if (
      accessTokenAtFailure &&
      latestAccessToken &&
      latestAccessToken !== accessTokenAtFailure
    ) {
      return {
        status: "ready",
        accessToken: latestAccessToken,
        userId: expectedUserId,
      } as const;
    }
    return requestRefresh(fetchImpl, origin, expectedUserId, isCurrent);
  };

  if (!navigator.locks) return refresh();
  return navigator.locks.request("wenyousite-auth-refresh", refresh);
}

let bootstrapPromise: Promise<RefreshOutcome> | null = null;

/** 页面启动时用 httpOnly refresh cookie 恢复仅驻留内存的 access token。 */
export async function bootstrapAuthSession(): Promise<void> {
  if (typeof window === "undefined" || getAuthAccessToken()) return;
  const expectedUserId = getKnownUserId();
  bootstrapPromise ??= refreshWithLock(
    globalThis.fetch,
    window.location.origin,
    null,
    expectedUserId,
  ).finally(() => {
    bootstrapPromise = null;
  });
  const outcome = await bootstrapPromise;
  if (outcome.status === "rejected") clearStoredAuth();
}

// 单个请求可以超时或取消，其他请求仍可共用正在进行的刷新。
function waitForRefresh(
  refresh: Promise<RefreshOutcome>,
  request: AbortSignal,
  session?: AbortSignal,
): Promise<RefreshOutcome> {
  const signal = session ? AbortSignal.any([request, session]) : request;
  return new Promise((resolve, reject) => {
    const abort = () => session?.aborted ? resolve({ status: "identity-changed" }) : reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    refresh.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/** 创建支持 refresh cookie 单飞轮换与原请求重放的 fetch。 */
export function createAuthenticatedFetch(fetchImpl: typeof fetch): typeof fetch {
  let refreshing: { session?: AbortSignal; promise: Promise<RefreshOutcome> } | undefined;

  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const schemaPath = new URL(request.url).pathname;
    if (schemaPath.startsWith("/api/v1/admin/")) {
      return typeof window === "undefined" ? fetchImpl(request) : fetchAdminRequest(request, fetchImpl);
    }
    const userIdAtRequest = typeof window === "undefined" ? null : getKnownUserId();
    const authorization = request.headers.get("Authorization");
    const viewer = typeof window === "undefined" || !authorization ? null : getAuthSnapshot().user?.id;
    // 另一标签页更换了账号，storage 事件可能还未到达。禁止用新账号重放旧请求。
    if (viewer && viewer !== userIdAtRequest) {
      throw new DOMException("登录账号已切换", "AbortError");
    }
    const session = viewer ? getAuthSessionSignal() : undefined;
    const retryRequest = request.clone();
    const response = await fetchImpl(request);
    if (typeof window === "undefined" || response.status !== 401) return response;

    const errorCode = await readErrorCode(response);
    // 退出后即便重新登录同一账号，旧终端的 401 也不能影响新终端。
    if (session?.aborted || getKnownUserId() !== userIdAtRequest) return response;
    if (isTerminalSession401(response.status, authorization, errorCode)) {
      clearStoredAuth();
      redirectToLogin();
      return response;
    }
    if (
      !isSessionExpired401(
        response.status,
        schemaPath,
        authorization,
        errorCode,
      )
    ) {
      return response;
    }

    if (!refreshing || refreshing.session !== session) {
      const accessToken = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : null;
      const promise = refreshWithLock(
        fetchImpl, new URL(request.url).origin, accessToken, userIdAtRequest, session,
      ).finally(() => {
        if (refreshing?.promise === promise) refreshing = undefined;
      });
      refreshing = { session, promise };
    }
    const refreshOutcome = await waitForRefresh(refreshing.promise, request.signal, session);
    if (
      session?.aborted ||
      refreshOutcome.status === "identity-changed" ||
      (refreshOutcome.status === "rejected" && getKnownUserId() !== userIdAtRequest) ||
      (refreshOutcome.status === "ready" &&
        ((userIdAtRequest !== null &&
          refreshOutcome.userId !== userIdAtRequest) ||
          getKnownUserId() !== refreshOutcome.userId))
    ) {
      return response;
    }
    if (refreshOutcome.status === "rejected") {
      clearStoredAuth();
      redirectToLogin();
      return response;
    }
    if (refreshOutcome.status === "unavailable") return response;

    // 重置邀请是非幂等轮换；即使刷新认证成功也交还原响应，由界面取回当前链接。
    if (request.method === "POST" && /^\/api\/v1\/threads\/[^/]+\/invite-link$/.test(schemaPath)) {
      return response;
    }

    const headers = new Headers(retryRequest.headers);
    headers.set("Authorization", `Bearer ${refreshOutcome.accessToken}`);
    return fetchImpl(new Request(retryRequest, { headers }));
  };
}

// 延迟读取全局 fetch，让浏览器补丁与 MSW 测试拦截器都能在运行时生效。
const authenticatedFetch = createAuthenticatedFetch((input, init) =>
  globalThis.fetch(input, init));

/** 仅申诉登录及明确隔离的本人申诉请求不使用普通或站务会话。 */
function appealRequest(request: Request) {
  const { pathname } = new URL(request.url);
  if (request.method === "POST" && pathname === "/api/v1/moderation/appeal-token") return "issue";
  if (request.credentials !== "omit") return;
  if ((request.method === "GET" && pathname === "/api/v1/moderation/decisions/mine") ||
      (request.method === "POST" && pathname === "/api/v1/moderation/appeals")) return "restricted";
}

export const apiClient = createClient<paths>({
  baseUrl: getBaseUrl(),
  fetch: async (request) => {
    const appeal = appealRequest(request);
    if (appeal) {
      if (typeof window === "undefined" || new URL(request.url).origin !== window.location.origin)
        throw new Error("申诉核验仅支持站内请求");
      const { headers } = request;
      headers.delete("X-CSRF-Token");
      if (appeal === "issue") headers.delete("Authorization");
      else if (!headers.get("Authorization")?.startsWith("Bearer ")) throw new Error("请重新核验账号");
      return globalThis.fetch(request, { credentials: "omit", redirect: "error", cache: "no-store" });
    }
    const path=new URL(request.url).pathname;
    if(/^\/api\/v1\/meta\/text-fonts(?:\/runtime-policy|\/v2(?:\/runtime-policy|\/versions\/tfv_[a-f0-9]{32})?)?$/u.test(path))return fetchTextFontMetadata(request);
    if(/^\/api\/v1\/meta\/text-fonts\/v2\/versions\/tfv_[a-f0-9]{32}\/assets\//u.test(path)){
      const headers=new Headers(request.headers);headers.delete("Authorization");
      const response=await globalThis.fetch(new Request(request,{headers,credentials:"omit",redirect:"error",cache:"no-store"}));
      if(!response.ok){await response.body?.cancel();return new Response(null,{status:response.status,statusText:response.statusText,headers:response.headers});}
      return response;
    }
    const response=await authenticatedFetch(request);
    if(/^\/api\/v1\/admin\/text-fonts\/versions\/tfv_[a-f0-9]{32}\/assets\//u.test(path)&&!response.ok){await response.body?.cancel();return new Response(null,{status:response.status,statusText:response.statusText,headers:response.headers});}
    return response;
  },
});

apiClient.use({
  onRequest({ request }) {
    request.headers.set("X-Markdown-Contract-Version", "6");
    request.headers.set("X-Text-Color-Version", "1");
    request.headers.set("X-Text-Font-Version", "2");
    if (typeof window === "undefined") return;

    const url = new URL(request.url);
    if (appealRequest(request)) {
      request.headers.set("X-Client-Platform", "web");
      return;
    }
    const admin = url.pathname.startsWith("/api/v1/admin/");
    const token = admin ? null : getAuthAccessToken();
    if (admin) request.headers.delete("Authorization");
    if (token) {
      request.headers.set("Authorization", `Bearer ${token}`);
    }
    request.headers.set("X-Client-Platform", "web");
    const adminCsrfToken = getAdminCsrfToken();
    if (
      adminCsrfToken &&
      url.pathname.startsWith("/api/v1/admin/") &&
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)
    ) {
      request.headers.set("X-CSRF-Token", adminCsrfToken);
    }
  },
});

export type ApiClient = typeof apiClient;
