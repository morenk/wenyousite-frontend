import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PwaInstall } from "../pwa-install";
import { PwaStatus } from "../pwa-status";
import { getInstallPrompt, setInstallPrompt } from "@/lib/pwa-install";

afterEach(() => { cleanup(); setInstallPrompt(null); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("安全上下文注册同源离线 worker；浏览器拒绝时普通页面仍可使用", async () => {
  const register = vi.fn().mockRejectedValue(new Error("disabled by browser"));
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { onLine: true, serviceWorker: { register } });
  render(<PwaStatus />);
  await waitFor(() => expect(register).toHaveBeenCalledExactlyOnceWith("/sw.js", { updateViaCache: "none" }));
  expect(screen.queryByRole("status")).toBeNull();
});

test("断网只提示；恢复网络移除提示，不刷新页面或写业务数据", () => {
  let online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  const view = render(<PwaStatus />);
  expect(screen.queryByRole("status")).toBeNull();
  act(() => { online = false; window.dispatchEvent(new Event("offline")); });
  expect(screen.getByRole("status")).toHaveTextContent("网络已断开，请联网后重试");
  act(() => { online = true; window.dispatchEvent(new Event("online")); });
  expect(screen.queryByRole("status")).toBeNull();
  view.unmount();
  expect(document.documentElement.style.getPropertyValue("--app-viewport-height")).toBe("");
});

test("全局接收安装机会，离开首页后仍须点击才弹浏览器安装", async () => {
  const status = render(<PwaStatus />);
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: "dismissed" }) });
  act(() => { window.dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(true); expect(prompt).not.toHaveBeenCalled();
  status.unmount();
  render(<PwaInstall />);
  fireEvent.click(screen.getByRole("button", { name: "添加到主屏幕" }));
  await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
  await waitFor(() => expect(getInstallPrompt()).toBeNull());
});

test("软键盘与视口平移更新浮动输入边界；失焦恢复主导航", () => {
  const viewport = Object.assign(new EventTarget(), { height: 400, offsetTop: 20 });
  vi.stubGlobal("visualViewport", viewport); vi.stubGlobal("innerHeight", 800);
  render(<><PwaStatus /><input aria-label="正文" /></>);
  screen.getByRole("textbox").focus();
  expect(document.documentElement.dataset.keyboard).toBe("true");
  expect(document.documentElement.style.getPropertyValue("--app-viewport-height")).toBe("400px");
  viewport.offsetTop = 50; viewport.dispatchEvent(new Event("scroll"));
  expect(document.documentElement.style.getPropertyValue("--app-viewport-offset-top")).toBe("50px");
  screen.getByRole("textbox").blur();
  expect(document.documentElement.dataset.keyboard).toBe("false");
});

test("不支持浏览器安装事件时由用户展开简短手动操作，安装后隐藏", () => {
  render(<PwaInstall />);
  expect(screen.queryByRole("status")).toBeNull();
  const button = screen.getByRole("button", { name: "添加到主屏幕" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("status")).toHaveTextContent("Safari");
  fireEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("status")).toBeNull();
  act(() => { window.dispatchEvent(new Event("appinstalled")); });
  expect(screen.queryByRole("button")).toBeNull();
});
