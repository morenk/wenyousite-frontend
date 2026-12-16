import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ThreadComposerProvider, useThreadComposer, type ThreadComposerSession } from "../thread-composer-context";
import { useThreadComposerNavigation } from "../use-thread-composer-navigation";

type Blocker = { isBlocked: () => boolean; request: (replay: () => void) => void };
const mocks = vi.hoisted(() => ({
  router: { push: vi.fn() },
  confirm: vi.fn(),
  blocker: null as Blocker | null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("@/lib/navigation-history", () => ({
  trackNavigationHistory: () => ({
    addBlocker: (value: Blocker) => {
      mocks.blocker = value;
      return () => { mocks.blocker = null; };
    },
  }),
}));

const edit: ThreadComposerSession = {
  type: "edit", key: "edit:p1", anchorId: "edit:p1", label: "编辑楼层",
  postId: "p1", subthreadId: "s1", version: 1, initialContent: "原文",
};
const reply: ThreadComposerSession = {
  type: "create-floor", key: "floor:s1", anchorId: "floor:s1", label: "发表回复",
  subthreadId: "s1", initialContent: "",
};

function setup() {
  return renderHook(() => {
    useThreadComposerNavigation();
    return useThreadComposer();
  }, { wrapper: ThreadComposerProvider });
}

function navigate(search = false) {
  const link = document.createElement("a");
  link.href = search ? "/threads/thread?post=p2" : "/notifications";
  if (search) link.dataset.threadSearchResult = "";
  document.body.append(link);
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  link.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.confirm.mockResolvedValue(false);
});
afterEach(() => { cleanup(); document.body.replaceChildren(); });

test("浏览器后退先读取最后输入，取消保留编辑，放弃后只重放一次", async () => {
  const { result, unmount } = setup();
  const replay = vi.fn();
  expect(mocks.blocker?.isBlocked()).toBe(false);
  await act(async () => { await result.current.open(edit); });
  const flush = vi.fn(() => { result.current.setContent("最后一字"); return true; });
  act(() => { result.current.registerCloseGuard(flush); });
  expect(mocks.blocker?.isBlocked()).toBe(true);
  await act(async () => {
    mocks.blocker!.request(replay);
    mocks.blocker!.request(replay);
  });
  expect(mocks.confirm).toHaveBeenCalledOnce();
  expect(result.current.content).toBe("最后一字");
  expect(replay).not.toHaveBeenCalled();
  const unload = new Event("beforeunload", { cancelable: true });
  act(() => { window.dispatchEvent(unload); });
  expect(unload.defaultPrevented).toBe(true);
  mocks.confirm.mockResolvedValue(true);
  await act(async () => { mocks.blocker!.request(replay); });
  expect(result.current.session).toBeNull();
  expect(replay).toHaveBeenCalledOnce();
  unmount();
  expect(mocks.blocker).toBeNull();
});

test("在途提交和未完成的编辑器同步阻止遍历，允许离开时保留本地回复", async () => {
  const { result } = setup();
  const replay = vi.fn();
  await act(async () => { await result.current.open(reply); });
  act(() => {
    result.current.setContent("留到下次继续写");
    result.current.setPending(true);
  });
  await act(async () => { mocks.blocker!.request(replay); });
  expect(replay).not.toHaveBeenCalled();
  act(() => { result.current.setPending(false); });
  const remove = result.current.registerCloseGuard(() => false);
  await act(async () => { mocks.blocker!.request(replay); });
  expect(replay).not.toHaveBeenCalled();
  remove();
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
  await act(async () => { mocks.blocker!.request(replay); });
  expect(replay).toHaveBeenCalledOnce();
  expect(mocks.confirm).not.toHaveBeenCalled();
  await act(async () => { await result.current.open(reply); });
  expect(result.current.content).toBe("留到下次继续写");
});

test("输入与链接点击同一任务发生时，先让编辑器接收文档变更再保存回复", async () => {
  const { result } = setup();
  await act(async () => { await result.current.open(reply); });
  let markdown = "";
  const editor = document.createElement("div");
  const observer = new MutationObserver(() => {
    markdown = editor.textContent ?? "";
    result.current.onDocumentChange();
  });
  observer.observe(editor, { childList: true });
  const remove = result.current.registerCloseGuard(() => {
    result.current.setSessionContent(reply.key, markdown);
    return true;
  });
  try {
    await act(async () => {
      editor.textContent = "刚刚输入的最后一段";
      expect(navigate().defaultPrevented).toBe(true);
    });
    expect(mocks.router.push).toHaveBeenCalledOnce();
    expect(result.current.session).toBeNull();
    await act(async () => { await result.current.open(reply); });
    expect(result.current.content).toBe("刚刚输入的最后一段");
  } finally {
    observer.disconnect();
    remove();
  }
});

test("普通链接先核实编辑，搜索结果仍交给帖内定位流程", async () => {
  const { result } = setup();
  await act(async () => { await result.current.open(edit); });
  act(() => result.current.setContent("编辑中"));
  await act(async () => { expect(navigate().defaultPrevented).toBe(true); });
  expect(mocks.router.push).not.toHaveBeenCalled();
  const existing = vi.fn((event: MouseEvent) => event.preventDefault());
  document.addEventListener("click", existing, { once: true });
  await act(async () => { navigate(true); });
  expect(existing).toHaveBeenCalledOnce();
  expect(mocks.confirm).toHaveBeenCalledOnce();
  mocks.confirm.mockResolvedValue(true);
  await act(async () => { navigate(); });
  expect(mocks.router.push).toHaveBeenCalledWith(new URL("/notifications", location.href).href);
});
