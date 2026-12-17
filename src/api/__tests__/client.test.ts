/** api client 401 会话过期判定测试 */

import { afterEach, beforeEach, describe, test, expect, vi } from "vitest";
import {
  apiClient,
  bootstrapAuthSession,
  createAuthenticatedFetch,
  isSessionExpired401,
  isTerminalSession401,
} from "@/api/client";
import {
  AUTH_SESSION_MARKER_KEY,
  clearAuthSession,
  getAuthAccessToken,
  getAuthSnapshot,
  setAuthSession,
  type AuthUser,
} from "@/lib/auth-store";

const user = (id: string, username = id): AuthUser => ({
  id,
  email: `${id}@example.com`,
  username,
  avatar: null,
  role: "USER",
});

beforeEach(() => {
  localStorage.clear();
  clearAuthSession({ announce: false });
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isSessionExpired401", () => {
  test("业务 401（登录密码错误）即使无 token 也不按会话过期处理", () => {
    expect(isSessionExpired401(401, "/api/v1/auth/login", null, 40110)).toBe(false);
  });

  test("业务 401（注册/重置/验证码错误）不按会话过期处理", () => {
    expect(
      isSessionExpired401(401, "/api/v1/auth/register/verify-and-complete", null, 40112),
    ).toBe(false);
    expect(isSessionExpired401(401, "/api/v1/auth/reset-password", null, 40112)).toBe(false);
  });

  test("业务 401（改密/换邮箱）即使携带 token 也不按会话过期处理", () => {
    expect(isSessionExpired401(401, "/api/v1/auth/change-password", "Bearer x", 40116)).toBe(false);
    expect(
      isSessionExpired401(401, "/api/v1/auth/change-email/request-code", "Bearer x", 40116),
    ).toBe(false);
    expect(isSessionExpired401(401, "/api/v1/auth/change-email/verify", "Bearer x", 40112)).toBe(false);
  });

  test("携带 token 的普通接口 401 判定为会话过期", () => {
    expect(isSessionExpired401(401, "/api/v1/threads/1", "Bearer x", 40101)).toBe(true);
    expect(isSessionExpired401(401, "/api/v1/notifications", "Bearer x", 40101)).toBe(true);
    expect(isSessionExpired401(401, "/api/v1/notifications", "Bearer x", 40102)).toBe(false);
  });

  test("未携带 token 的普通接口 401 不判定为会话过期", () => {
    expect(isSessionExpired401(401, "/api/v1/threads/1", null, 40101)).toBe(false);
  });

  test("非 401 状态码永不判定为会话过期", () => {
    expect(isSessionExpired401(403, "/api/v1/threads/1", "Bearer x", 40101)).toBe(false);
    expect(isSessionExpired401(404, "/api/v1/threads/1", "Bearer x", 40101)).toBe(false);
    expect(isSessionExpired401(200, "/api/v1/threads/1", "Bearer x", 40101)).toBe(false);
  });
});

describe("isTerminalSession401", () => {
  test("无效、撤销、盗用、锁定和注销会话均要求重新登录", () => {
    for (const code of [40102, 40103, 40104, 40105, 40106]) {
      expect(isTerminalSession401(401, "Bearer x", code)).toBe(true);
    }
  });

  test("access token 过期和未携带 token 不直接清理会话", () => {
    expect(isTerminalSession401(401, "Bearer x", 40101)).toBe(false);
    expect(isTerminalSession401(401, null, 40103)).toBe(false);
  });
});

describe("createAuthenticatedFetch", () => {
  test("其他标签页刚换号、当前页还没收到 storage 时，不用旧会话发送请求", async () => {
    setAuthSession(user("u1"), "local");
    localStorage.setItem(AUTH_SESSION_MARKER_KEY, JSON.stringify({ userId: "u2", revision: "second" }));
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    await expect(createAuthenticatedFetch(fetchImpl)(new Request("https://wenyou.site/api/v1/users/me", {
      method: "PATCH",
      headers: { Authorization: "Bearer local" },
    }))).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("页面启动通过 refresh cookie 恢复内存会话且不持久化 access token", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 0,
          data: { accessToken: "boot-token", user: user("u1") },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchImpl);

    await bootstrapAuthSession();

    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/auth/refresh"),
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        body: "{}",
      }),
    );
    expect(getAuthAccessToken()).toBe("boot-token");
    expect(getAuthSnapshot().user?.id).toBe("u1");
    expect(localStorage.getItem("accessToken")).toBeNull();
  });

  test("等待共享刷新期间已取消的退出立即结束，凭据刷新完成也不重放", async () => {
    setAuthSession(user("u1"), "local");
    let release!: (response: Response) => void;
    const refreshing = new Promise<Response>((resolve) => { release = resolve; });
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 40101 }), { status: 401 }))
      .mockReturnValueOnce(refreshing)
      .mockResolvedValue(new Response(null, { status: 200 }));
    const controller = new AbortController();
    const logout = createAuthenticatedFetch(fetchImpl)(new Request("https://wenyou.site/api/v1/auth/logout", {
      method: "POST",
      headers: { Authorization: "Bearer local" },
      signal: controller.signal,
    }));
    const rejected = vi.fn();
    logout.catch(rejected);
    try {
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
      controller.abort();
      await vi.waitFor(() => expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" })));
    } finally {
      release(new Response(JSON.stringify({ data: { accessToken: "updated", user: user("u1") } })));
    }
    await vi.waitFor(() => expect(getAuthAccessToken()).toBe("updated"));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("普通接口 401 时刷新 token 并重放原请求", async () => {
    setAuthSession(user("u1", "旧用户"), "old-token");
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 40101 }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 0,
            message: "ok",
            data: {
              accessToken: "new-token",
              user: user("u1", "新用户"),
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0 }), { status: 200 }));

    const authenticatedFetch = createAuthenticatedFetch(fetchImpl);
    const response = await authenticatedFetch(
      new Request("https://wenyou.site/api/v1/notifications", {
        headers: { Authorization: "Bearer old-token", "X-Markdown-Contract-Version": "6", "X-Text-Color-Version": "1" },
      }),
    );

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(new Request(fetchImpl.mock.calls[1][0]).url).toBe(
      "https://wenyou.site/api/v1/auth/refresh",
    );
    const retriedRequest = new Request(fetchImpl.mock.calls[2][0]);
    expect(retriedRequest.headers.get("Authorization")).toBe("Bearer new-token");
    expect(retriedRequest.headers.get("X-Markdown-Contract-Version")).toBe("6");
    expect(retriedRequest.headers.get("X-Text-Color-Version")).toBe("1");
    expect(getAuthAccessToken()).toBe("new-token");
    expect(getAuthSnapshot().user?.username).toBe("新用户");
    expect(localStorage.getItem("accessToken")).toBeNull();
  });

  test.each(["POST", "PUT"])("邀请 %s 遇到 401 后仅幂等获取允许重放", async (method) => {
    setAuthSession(user("u1"), "old-token");
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 40101 }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { accessToken: "new-token", user: user("u1") },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const response = await createAuthenticatedFetch(fetchImpl)(new Request(
      "https://wenyou.site/api/v1/threads/t1/invite-link",
      { method, headers: { Authorization: "Bearer old-token" } },
    ));
    expect(getAuthAccessToken()).toBe("new-token");
    expect(fetchImpl).toHaveBeenCalledTimes(method === "POST" ? 2 : 3);
    expect(response.status).toBe(method === "POST" ? 401 : 200);
  });

  test("刷新服务临时 5xx 时保留当前会话并等待后续请求重试", async () => {
    setAuthSession(user("u1"), "expired-token");
    const initialHref = window.location.href;
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 40101 }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 50000 }), { status: 500 }),
      );

    const authenticatedFetch = createAuthenticatedFetch(fetchImpl);
    const response = await authenticatedFetch(
      new Request("https://wenyou.site/api/v1/notifications", {
        headers: { Authorization: "Bearer expired-token" },
      }),
    );

    expect(response.status).toBe(401);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(getAuthAccessToken()).toBe("expired-token");
    expect(getAuthSnapshot().user?.id).toBe("u1");
    expect(window.location.href).toBe(initialHref);
  });

  test("刷新令牌被 401 拒绝时才清理会话并进入登录页", async () => {
    setAuthSession(user("u1"), "expired-token");
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 40101 }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 40102 }), { status: 401 }),
      );

    const authenticatedFetch = createAuthenticatedFetch(fetchImpl);
    const response = await authenticatedFetch(
      new Request("https://wenyou.site/api/v1/notifications", {
        headers: { Authorization: "Bearer expired-token" },
      }),
    );

    expect(response.status).toBe(401);
    expect(getAuthAccessToken()).toBeNull();
    expect(getAuthSnapshot().user).toBeNull();
    expect(window.location.href).toBe("http://localhost:3000/login");
  });

  test("并发 401 共享一次 refresh 请求", async () => {
    setAuthSession(user("u1"), "old-token");
    let refreshCalls = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const request = new Request(input);
      if (request.url.endsWith("/auth/refresh")) {
        refreshCalls += 1;
        await Promise.resolve();
        return new Response(
          JSON.stringify({
            code: 0,
            data: { accessToken: "new-token", user: user("u1") },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (request.headers.get("Authorization") === "Bearer old-token") {
        return new Response(JSON.stringify({ code: 40101 }), { status: 401 });
      }
      return new Response(null, { status: 200 });
    });

    const authenticatedFetch = createAuthenticatedFetch(fetchImpl);
    const createRequest = (path: string) =>
      new Request(`https://wenyou.site${path}`, {
        headers: { Authorization: "Bearer old-token" },
      });
    const responses = await Promise.all([
      authenticatedFetch(createRequest("/api/v1/notifications")),
      authenticatedFetch(createRequest("/api/v1/bookmarks")),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(refreshCalls).toBe(1);
  });

  test("其他标签页已完成刷新时复用新 access token，不重复轮转 refresh token", async () => {
    setAuthSession(user("u1"), "old-token");
    let refreshCalls = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const request = new Request(input);
      if (request.url.endsWith("/auth/refresh")) {
        refreshCalls += 1;
        return new Response(null, { status: 500 });
      }
      return request.headers.get("Authorization") === "Bearer old-token"
        ? new Response(JSON.stringify({ code: 40101 }), { status: 401 })
        : new Response(null, { status: 200 });
    });
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_name: string, callback: () => Promise<unknown>) => {
          setAuthSession(user("u1"), "token-from-other-tab", { announce: false });
          return callback();
        },
      },
    });

    const authenticatedFetch = createAuthenticatedFetch(fetchImpl);
    const response = await authenticatedFetch(
      new Request("https://wenyou.site/api/v1/notifications", {
        headers: { Authorization: "Bearer old-token" },
      }),
    );

    expect(response.status).toBe(200);
    expect(refreshCalls).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(new Request(fetchImpl.mock.calls[1][0]).headers.get("Authorization"))
      .toBe("Bearer token-from-other-tab");
  });

  test("等待跨标签页刷新期间切换账号时不重放旧请求或清除新账号", async () => {
    setAuthSession(user("u1"), "old-token");
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ code: 40101 }), { status: 401 }));
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_name: string, callback: () => Promise<unknown>) => {
          setAuthSession(user("u2"), "token-u2");
          return callback();
        },
      },
    });

    const authenticatedFetch = createAuthenticatedFetch(fetchImpl);
    const response = await authenticatedFetch(
      new Request("https://wenyou.site/api/v1/notifications", {
        headers: { Authorization: "Bearer old-token" },
      }),
    );

    expect(response.status).toBe(401);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(getAuthAccessToken()).toBe("token-u2");
    expect(getAuthSnapshot().user?.id).toBe("u2");
  });

  test.each(["旧终端失效", "等待刷新锁", "刷新回执迟到"])("%s时同账号重新登录，旧请求不影响新会话", async (stage) => {
    setAuthSession(user("u1"), "original");
    const relogin = () => {
      clearAuthSession();
      setAuthSession(user("u1"), "current");
    };
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_name: string, callback: () => Promise<unknown>) => {
          if (stage === "等待刷新锁") relogin();
          return callback();
        },
      },
    });
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const request = new Request(input);
      if (request.url.endsWith("/auth/refresh")) {
        relogin();
        return Response.json({ data: { accessToken: "expired-session", user: user("u1") } });
      }
      if (stage === "旧终端失效") relogin();
      return Response.json({ code: stage === "旧终端失效" ? 40103 : 40101 }, { status: 401 });
    });
    const response = await createAuthenticatedFetch(fetchImpl)(new Request("https://wenyou.site/api/v1/auth/logout", {
      method: "POST",
      headers: { Authorization: "Bearer original" },
    }));
    expect(response.status).toBe(401);
    expect(getAuthAccessToken()).toBe("current");
    expect(fetchImpl).toHaveBeenCalledTimes(stage === "刷新回执迟到" ? 2 : 1);
  });

  test("终态会话 401 不刷新，清理当前账号并跳转登录", async () => {
    setAuthSession(user("u1"), "revoked-token");
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: 40103 }), { status: 401 }),
    );

    const authenticatedFetch = createAuthenticatedFetch(fetchImpl);
    const response = await authenticatedFetch(
      new Request("https://wenyou.site/api/v1/notifications", {
        headers: { Authorization: "Bearer revoked-token" },
      }),
    );

    expect(response.status).toBe(401);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(getAuthAccessToken()).toBeNull();
    expect(getAuthSnapshot().user).toBeNull();
    expect(window.location.href).toBe("http://localhost:3000/login");
  });
});

test.each([false, true])("所有API读取包含Markdown6能力，SSR=%s也不被earlyreturn跳过", async (ssr) => {
  if (ssr) vi.stubGlobal("window", undefined);
  const sent: Request[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: Request) => { sent.push(input); return Response.json({ data: {} }); }));
  await apiClient.GET("/api/v1/meta", { baseUrl: "http://localhost" });
  await apiClient.POST("/api/v1/threads/{id}/export", { baseUrl: "http://localhost", params: { path: { id: "t1" } }, body: { format: "BOTH", includeAuthors: true, includeTimestamps: true, includeFloorNumbers: true, includeReplyTargets: true, includeSourceLinks: true, includeMedia: false } });
  expect(sent).toHaveLength(2);
  for (const request of sent) {
    expect(request.headers.get("X-Markdown-Contract-Version")).toBe("6");
    expect(request.headers.get("X-Text-Color-Version")).toBe("1");
  }
});

describe("受限账号申诉专用请求", () => {
  test("不携 Cookie、普通 Bearer 或站务 CSRF，不跳转，不重放密码或刷新普通登录态", async () => {
    setAuthSession(user("viewer"), "ordinary");
    const sent: { input: Request; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: Request, init: RequestInit) => {
      sent.push({ input, init });
      return Response.json({ code: 40120, message: "已过期" }, { status: 401 });
    }));
    const baseUrl = location.origin;
    const isolated = { baseUrl, credentials: "omit" as const };
    await apiClient.POST("/api/v1/moderation/appeal-token", { baseUrl, body: { account: "example", password: "dummy-value" } });
    const headers = { Authorization: "Bearer restricted" };
    await apiClient.GET("/api/v1/moderation/decisions/mine", { ...isolated, headers });
    await apiClient.POST("/api/v1/moderation/appeals", { ...isolated, headers, body: { decisionId: "decision", statement: "请复核我的申诉。" } });
    expect(sent).toHaveLength(3);
    for (const [index, { input: request, init }] of sent.entries()) {
      expect(init).toMatchObject({ credentials: "omit", redirect: "error", cache: "no-store" });
      expect(request.headers.get("Authorization")).toBe(index ? "Bearer restricted" : null);
      expect(request.headers.has("X-CSRF-Token")).toBe(false);
    }
    expect(getAuthAccessToken()).toBe("ordinary");
    expect(getAuthSnapshot().user?.id).toBe("viewer");
    expect(location.pathname).not.toBe("/moderation");
  });

  test("仅允许本站专用路径，既有普通申诉请求仍依赖当前普通账号", async () => {
    setAuthSession(user("viewer"), "ordinary");
    const sent: Request[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: Request) => {
      sent.push(input);
      return Response.json({ data: [] });
    }));
    await expect(apiClient.GET("/api/v1/moderation/decisions/mine", {
      baseUrl: "https://external.example", credentials: "omit", headers: { Authorization: "Bearer restricted" },
    })).rejects.toThrow();
    expect(sent).toHaveLength(0);
    await apiClient.GET("/api/v1/moderation/decisions/mine", { baseUrl: location.origin });
    expect(sent).toHaveLength(1);
    expect(sent[0].headers.get("Authorization")).toBe("Bearer ordinary");
    expect(sent[0].credentials).not.toBe("omit");
  });
});
