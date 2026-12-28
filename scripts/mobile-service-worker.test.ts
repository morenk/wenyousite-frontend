// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";

function worker() {
  const handlers = new Map<string, (event: Record<string, unknown>) => void>();
  const addAll = vi.fn().mockResolvedValue(undefined);
  const caches = { open: vi.fn().mockResolvedValue({ addAll }), keys: vi.fn().mockResolvedValue(["wenyou-offline-v0", "other-cache"]), delete: vi.fn().mockResolvedValue(true), match: vi.fn().mockResolvedValue(new Response("offline")) };
  const fetch = vi.fn().mockResolvedValue(new Response("private response"));
  const claim = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self: { addEventListener: (name: string, callback: (event: Record<string, unknown>) => void) => handlers.set(name, callback), location: { origin: "https://example.test" }, clients: { claim } }, caches, fetch, URL, Response });
  return { handlers, caches, fetch, claim, addAll };
}
test("只预缓存通用离线页及固定资源，只清理自身旧版本", async () => {
  const w = worker(); let pending: Promise<unknown> = Promise.resolve();
  const waitUntil = (promise: Promise<unknown>) => { pending = promise; };
  w.handlers.get("install")!({ waitUntil }); await pending;
  expect(w.addAll).toHaveBeenCalledWith(["/offline.html", "/offline.css", "/pwa-icon-192.png"]);
  w.handlers.get("activate")!({ waitUntil }); await pending;
  expect(w.caches.delete).toHaveBeenCalledExactlyOnceWith("wenyou-offline-v0"); expect(w.claim).toHaveBeenCalledOnce();
});
test.each([
  ["/api/v1/users/me", "GET", "cors"], ["/api/v1/auth/refresh", "POST", "cors"],
  ["/api/v1/threads", "GET", "navigate"], ["/station", "GET", "navigate"],
  ["/station/login", "GET", "navigate"], ["/upload", "POST", "cors"],
  ["https://external.test/image", "GET", "no-cors"], ["/_next/static/app.js", "GET", "cors"],
])("不截获业务、站务及外部资源：%s %s", (path, method, mode) => {
  const w = worker(); const respondWith = vi.fn();
  w.handlers.get("fetch")!({ request: { url: new URL(path, "https://example.test").href, method, mode }, respondWith });
  expect(respondWith).not.toHaveBeenCalled(); expect(w.caches.match).not.toHaveBeenCalled(); expect(w.fetch).not.toHaveBeenCalled();
});
test("导航始终联网，私密响应不写缓存；网络错误才返回通用离线页，HTTP 错误不被改写", async () => {
  const w = worker(); let response: Promise<Response> = Promise.resolve(new Response());
  const event = { request: { url: "https://example.test/messages/private", method: "GET", mode: "navigate" }, respondWith: (value: Promise<Response>) => { response = value; } };
  w.handlers.get("fetch")!(event); expect(await (await response).text()).toBe("private response");
  expect(w.caches.open).not.toHaveBeenCalled(); expect(w.caches.match).not.toHaveBeenCalled();
  w.fetch.mockRejectedValueOnce(new Error("offline"));
  w.handlers.get("fetch")!(event); expect(await (await response).text()).toBe("offline");
  w.fetch.mockResolvedValueOnce(new Response("server error", { status: 503 }));
  w.handlers.get("fetch")!(event); expect((await response).status).toBe(503);
});
