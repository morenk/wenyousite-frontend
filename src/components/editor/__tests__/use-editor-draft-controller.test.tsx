import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { queryKeys } from "@/api/query-keys";
import { useEditorDraftController } from "@/components/editor/use-editor-draft-controller";
import { createQueryWrapper } from "@/test/query-client";

const { mockUseAuth, mockMeta, mockSaveDraft, mockToastSuccess, mockToastError } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockMeta: vi.fn(),
  mockSaveDraft: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/api/hooks/use-api-meta", () => ({ useApiMeta: () => mockMeta() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => mockUseAuth() }));
vi.mock("@/api/hooks/use-save-draft", () => ({
  useSaveDraft: () => ({ mutateAsync: mockSaveDraft }),
}));
vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mockMeta.mockReturnValue({ data: { markdownContractVersion: 5 } });
  mockUseAuth.mockReturnValue({ user: { id: "u1" } });
  mockSaveDraft.mockReset().mockResolvedValue({ id: "d1", version: 3, content: "正文" });
});

afterEach(() => {
  vi.useRealTimers();
});

async function flushAutoSave() {
  await act(async () => {
    vi.advanceTimersByTime(800);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("useEditorDraftController", () => {
  test.each(["center", "right"])("恢复 %s 对齐草稿时保留紧邻前文的合法 marker", (alignment) => {
    const content = `经历：\n[wenyousite-align-v1-${alignment}]: #\n草稿正文`;
    const onChange = vi.fn();
    const { client, Wrapper } = createQueryWrapper();
    client.setQueryData(queryKeys.meta, { markdownContractVersion: 5 });
    const { result } = renderHook(
      () => useEditorDraftController({ defaultValue: "", onChange }),
      { wrapper: Wrapper },
    );
    act(() => result.current.handleRestore({ content }));
    expect(result.current.restoredValue).toBe(content);
    expect(result.current.currentContent).toBe(content);
    expect(onChange).toHaveBeenLastCalledWith(content);
  });

  test("编辑、打开草稿与恢复快照保持外部值同步", () => {
    const onChange = vi.fn();
    const { Wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useEditorDraftController({ defaultValue: "初始正文", onChange }),
      { wrapper: Wrapper },
    );

    act(() => result.current.handleChange("当前正文"));
    act(() => result.current.handleOpenDrafts());
    expect(result.current.currentContent).toBe("当前正文");
    expect(result.current.draftOpen).toBe(true);

    act(() => result.current.handleChange("托盘打开后继续写"));
    expect(result.current.currentContent).toBe("托盘打开后继续写");

    act(() => result.current.handleRestore({
      content: "恢复正文",
      mediaAudios: [{ sourceUrl: "https://bucket.example/a.mp3", mediaId: "a", contentType: "audio/mpeg", size: 100, durationMs: 1000 }],
    }));
    expect(result.current.restoredValue).toBe("恢复正文");
    expect(result.current.restoredMediaAudios).toHaveLength(1);
    expect(result.current.currentContent).toBe("恢复正文");
    expect(result.current.version).toBe(2);
    expect(onChange).toHaveBeenLastCalledWith("恢复正文");
    expect(mockToastSuccess).toHaveBeenCalledWith("已恢复正文草稿");
  });

  test("未知历史正文保留原文，恢复不支持的草稿不覆盖当前输入", () => {
    const onChange = vi.fn();
    const { Wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useEditorDraftController({ defaultValue: "甲 [[widget:v9:future]]", onChange }),
      { wrapper: Wrapper },
    );
    expect(result.current.currentContent).toBe("甲 [[widget:v9:future]]");
    expect(onChange).not.toHaveBeenCalled();
    act(() => result.current.handleRestore({ content: "```\n旧代码\n```" }));
    expect(result.current.currentContent).toBe("甲 [[widget:v9:future]]");
    expect(onChange).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining("原草稿和当前输入已保留"));
  });

  test("已登录时窗口重新聚焦只刷新原子草稿状态", () => {
    const { client, Wrapper } = createQueryWrapper();
    const refetch = vi.spyOn(client, "refetchQueries");
    renderHook(() => useEditorDraftController({ defaultValue: "" }), { wrapper: Wrapper });

    act(() => window.dispatchEvent(new Event("focus")));

    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ queryKey: queryKeys.draftState }, { cancelRefetch: false });
  });

  test("自动保存完整保留首尾内容并串接服务端版本", async () => {
    mockSaveDraft
      .mockResolvedValueOnce({ id: "d1", version: 3, content: "第一版" })
      .mockResolvedValueOnce({ id: "d1", version: 4, content: "第二版" });
    const { Wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useEditorDraftController({ defaultValue: "" }),
      { wrapper: Wrapper },
    );

    act(() => result.current.handleAutoSaveChange(true));
    act(() => result.current.handleChange("  第一版  "));
    await flushAutoSave();
    expect(mockSaveDraft).toHaveBeenNthCalledWith(1, { content: "  第一版  ", slot: 1, clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(result.current.autoSaveStatus).toBe("saved");

    act(() => result.current.handleChange("第二版"));
    await flushAutoSave();
    expect(mockSaveDraft).toHaveBeenNthCalledWith(2, {
      draftId: "d1",
      content: "第二版",
      version: 3,
    });
  });

  test("空正文不自动保存", async () => {
    const { Wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useEditorDraftController({ defaultValue: "" }),
      { wrapper: Wrapper },
    );

    act(() => result.current.handleAutoSaveChange(true));
    act(() => result.current.handleChange("   "));
    await flushAutoSave();

    expect(mockSaveDraft).not.toHaveBeenCalled();
    expect(result.current.autoSaveStatus).toBe("idle");
  });

  test("自动保存失败后关闭开关并提示错误", async () => {
    mockSaveDraft.mockRejectedValueOnce(new Error("network"));
    const { Wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useEditorDraftController({ defaultValue: "" }),
      { wrapper: Wrapper },
    );

    act(() => result.current.handleAutoSaveChange(true));
    act(() => result.current.handleChange("失败正文"));
    await flushAutoSave();
    await act(async () => Promise.resolve());

    expect(result.current.autoSaveStatus).toBe("error");
    expect(result.current.autoSaveEnabled).toBe(false);
    expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining("network"));
  });
});


test("编码失效取消待发送的旧草稿，恢复后只保存当前有效正文", async () => {
  const { Wrapper } = createQueryWrapper();
  const flush = vi.fn<() => string | null>().mockReturnValue("A");
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "A", flush }), { wrapper: Wrapper });
  act(() => result.current.handleAutoSaveChange(true));
  act(() => result.current.handleValidityChange(false));
  flush.mockReturnValue(null);
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(result.current.autoSaveStatus).toBe("error");
  act(() => { result.current.handleValidityChange(true); result.current.handleChange("AB"); });
  flush.mockReturnValue("AB");
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ content: "AB", slot: 1, clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
});

test("自动草稿队列等待期间失效，尚未发送的旧值不会覆盖最后有效草稿", async () => {
  const { Wrapper } = createQueryWrapper();
  let resolveSave!: (value: { id: string; version: number }) => void;
  mockSaveDraft.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; }));
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "" }), { wrapper: Wrapper });
  act(() => result.current.handleAutoSaveChange(true));
  act(() => result.current.handleChange("A"));
  await flushAutoSave();
  act(() => result.current.handleChange("AB"));
  await flushAutoSave();
  act(() => result.current.handleValidityChange(false));
  await act(async () => { resolveSave({ id: "d1", version: 2 }); });
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  expect(result.current.currentContent).toBe("AB");
  expect(result.current.autoSaveStatus).toBe("error");
});

test("同步失败取消待发送自动草稿，恢复后保存最新正文", async () => {
  const onSyncErrorChange = vi.fn();
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "初始正文", onSyncErrorChange }), { wrapper: createQueryWrapper().Wrapper });
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleChange("已同步修改"); });
  act(() => result.current.handleSyncError(true));
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(result.current.syncError).toBe(true);
  expect(onSyncErrorChange).toHaveBeenLastCalledWith(true);
  act(() => { result.current.handleChange("恢复后的最新正文"); result.current.handleSyncError(false); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mockSaveDraft).toHaveBeenCalledWith(expect.objectContaining({ content: "恢复后的最新正文" }));
});


test("即时变更使旧快照失效，800ms从实际编辑而非延后快照计时", async () => {
  const flush = vi.fn(() => "最终正文");
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "旧正文", flush }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true));
  await act(async () => vi.advanceTimersByTimeAsync(700));
  act(() => result.current.handleDocumentChange());
  await act(async () => vi.advanceTimersByTimeAsync(120));
  act(() => result.current.handleChange("最终正文"));
  await act(async () => vi.advanceTimersByTimeAsync(679));
  expect(mockSaveDraft).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ content: "最终正文", slot: 1, clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
});

test("组词期间取消队列，结束后保存最终快照且恢复草稿被保护", async () => {
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "正文" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleCompositionChange(true); result.current.handleDocumentChange(); });
  await flushAutoSave();
  act(() => result.current.handleRestore({ content: "覆盖" }));
  expect(result.current.currentContent).toBe("正文");
  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(result.current.syncError).toBe(false);
  act(() => { result.current.handleDocumentChange(); result.current.handleChange("最终词语"); result.current.handleCompositionChange(false); });
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ content: "最终词语", slot: 1, clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
});

test("同目标恢复使旧正文队列失效，已发响应只推进版本", async () => {
  let resolveSave!: (value: { id: string; version: number }) => void;
  mockSaveDraft.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; }));
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true, { id: "d1", version: 1 }));
  act(() => result.current.handleChange("A"));
  await flushAutoSave();
  act(() => result.current.handleChange("旧队列"));
  await flushAutoSave();
  act(() => result.current.handleRestore({ content: "恢复后的正文" }));
  await act(async () => resolveSave({ id: "d1", version: 2 }));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  expect(result.current.currentContent).toBe("恢复后的正文");
  expect(result.current.autoSaveStatus).not.toBe("saved");
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenLastCalledWith({ draftId: "d1", content: "恢复后的正文", version: 2 });
});

test.each(["toggle", "account"])("%s建立新保存会话，旧成功响应不能改变新目标", async (kind) => {
  let resolveSave!: (value: { id: string; version: number }) => void;
  mockSaveDraft.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; }));
  const { result, rerender } = renderHook(() => useEditorDraftController({ defaultValue: "" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true, { id: "old", version: 1 }));
  act(() => result.current.handleChange("A"));
  await flushAutoSave();
  if (kind === "account") {
    mockUseAuth.mockReturnValue({ user: { id: "u2" } });
    rerender();
    expect(result.current.autoSaveEnabled).toBe(false);
  } else act(() => result.current.handleAutoSaveChange(false));
  act(() => result.current.handleAutoSaveChange(true, { id: "new", version: 8 }));
  await act(async () => resolveSave({ id: "old", version: 2 }));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  act(() => result.current.handleChange("B"));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenLastCalledWith({ draftId: "new", content: "B", version: 8 });
});

test("手动更新槽位后以新版本保存后续输入", async () => {
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "A" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true, { id: "d1", version: 1 }));
  await act(async () => vi.advanceTimersByTimeAsync(400));
  act(() => result.current.handleAutoSaveChange(true, { id: "d1", version: 3 }));
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  act(() => result.current.handleChange("新输入"));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ draftId: "d1", content: "新输入", version: 3 });
});

test("卸载后取消尚未发送的保存", async () => {
  const { result, unmount } = renderHook(() => useEditorDraftController({ defaultValue: "A" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true));
  act(() => result.current.handleChange("尚未发送的输入"));
  unmount();
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
});


test("组词中切账号取消旧队列并清除组合状态，新账号编辑可重新开启保存", async () => {
  const { result, rerender } = renderHook(() => useEditorDraftController({ defaultValue: "旧正文" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleCompositionChange(true); result.current.handleDocumentChange(); });
  act(() => result.current.handleOpenDrafts());
  expect(result.current.draftOpen).toBe(true);
  mockUseAuth.mockReturnValue({ user: { id: "u2" } });
  rerender();
  expect(result.current.draftOpen).toBe(false);
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(result.current.autoSaveEnabled).toBe(false);
  act(() => result.current.handleAutoSaveChange(true, { id: "new", version: 1 }));
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  act(() => { result.current.handleDocumentChange(); result.current.handleChange("新账号正文"); });
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ draftId: "new", content: "新账号正文", version: 1 });
});

test.each([false, true])("彩色草稿supported=%s时恢复与自动保存受同一能力保护", async (supported) => {
  const content = '<span data-wenyou-color-v1="#D14343">**中文😀**</span>';
  mockMeta.mockReturnValue({ data: { markdownContractVersion: 5, capabilities: { textColorV1Supported: supported, textColorV1WriteEnabled: false } } });
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "原输入" }), { wrapper: createQueryWrapper().Wrapper });
  if (supported) act(() => result.current.handleAutoSaveChange(true));
  act(() => result.current.handleRestore({ content }));
  expect(result.current.currentContent).toBe(supported ? content : "原输入");
  if (supported) {
    await flushAutoSave();
    expect(mockSaveDraft).toHaveBeenCalledWith({ content, slot: 1, clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  } else {
    expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining("原草稿和当前输入已保留"));
    expect(mockSaveDraft).not.toHaveBeenCalled();
  }
});

test("颜色能力撤回时保留原文并取消待发自动草稿", async () => {
  const content = '<span data-wenyou-color-v1="#D14343">原文</span>';
  mockMeta.mockReturnValue({ data: { markdownContractVersion: 5, capabilities: { textColorV1Supported: true } } });
  const { result, rerender } = renderHook(() => useEditorDraftController({ defaultValue: "初始正文" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleChange(content); });
  mockMeta.mockReturnValue({ data: { markdownContractVersion: 5 } });
  rerender();
  await flushAutoSave();
  expect(result.current.currentContent).toBe(content);
  expect(result.current.restoredValue).toBe(content);
  expect(result.current.textColorSupported).toBe(false);
  expect(mockSaveDraft).not.toHaveBeenCalled();
});

test.each([[true,true,true],[true,false,false],[false,true,false],[false,false,false],[undefined,undefined,false]])("颜色入口支持=%s，新写=%s时开放=%s", (supported, write, expected) => {
  mockMeta.mockReturnValue({ data: { markdownContractVersion: 5, capabilities: { textColorV1Supported: supported, textColorV1WriteEnabled: write } } });
  const { Wrapper } = createQueryWrapper();
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "正文" }), { wrapper: Wrapper });
  expect(result.current.textColorWriteEnabled).toBe(expected);
});
test("新写开关变化立即关闭入口而保留草稿正文", () => {
  const content = '<span data-wenyou-color-v1="#D14343">彩色正文</span>';
  mockMeta.mockReturnValue({ data: { markdownContractVersion: 5, capabilities: { textColorV1Supported: true, textColorV1WriteEnabled: true } } });
  const { Wrapper } = createQueryWrapper();
  const { result, rerender } = renderHook(() => useEditorDraftController({ defaultValue: content }), { wrapper: Wrapper });
  expect(result.current.textColorWriteEnabled).toBe(true);
  mockMeta.mockReturnValue({ data: { markdownContractVersion: 5, capabilities: { textColorV1Supported: true, textColorV1WriteEnabled: false } } });
  rerender();
  expect(result.current.textColorWriteEnabled).toBe(false);
  expect(result.current.currentContent).toBe(content);
  expect(result.current.textColorSupported).toBe(true);
});

test.each([
  ["已有正文", undefined],
  ["已有正文", { id: "remote", version: 4 }],
  ["", { id: "remote", version: 4 }],
  ["", undefined],
])("开启时以当前正文 %s 为基线，保留原槽位 %j 到下一次编辑", async (initial, draft) => {
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: initial }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true, draft));
  await flushAutoSave();
  act(() => { result.current.handleDocumentChange(); result.current.handleChange(initial); });
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(result.current.autoSaveStatus).toBe("idle");
  act(() => result.current.handleChange("编辑后的正文"));
  await act(async () => { await vi.advanceTimersByTimeAsync(799); });
  expect(mockSaveDraft).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  expect(mockSaveDraft).toHaveBeenCalledWith(expect.objectContaining(draft
    ? { draftId: draft.id, version: draft.version, content: "编辑后的正文" }
    : { slot: 1, content: "编辑后的正文" }));
});

test("关闭取消等待，重新开启和组词取消都不应保存未变化的正文", async () => {
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "开头" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleChange("本地编辑"); });
  act(() => result.current.handleAutoSaveChange(false));
  await flushAutoSave();
  act(() => result.current.handleAutoSaveChange(true, { id: "old", version: 1 }));
  act(() => { result.current.handleCompositionChange(true); result.current.handleCompositionChange(false); });
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  act(() => result.current.handleRestore({ content: "本地编辑" }));
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  act(() => result.current.handleRestore({ content: "新恢复正文" }));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ draftId: "old", version: 1, content: "新恢复正文" });
});

test("切换编辑目标取消排队，原开关和草稿托盘不跟随新编辑器", async () => {
  const { result, rerender } = renderHook(
    (editorKey: string) => useEditorDraftController({ defaultValue: "原文", editorKey }),
    { initialProps: "a", wrapper: createQueryWrapper().Wrapper },
  );
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleOpenDrafts(); result.current.handleChange("旧目标正文"); });
  rerender("b");
  await flushAutoSave();
  expect(result.current.autoSaveEnabled).toBe(false);
  expect(result.current.draftOpen).toBe(false);
  expect(mockSaveDraft).not.toHaveBeenCalled();
});

test("保存发送后撤销回开关基线，仍要把撤销同步到新版本", async () => {
  const pending = Promise.withResolvers<{ id: string; version: number }>();
  mockSaveDraft.mockReturnValueOnce(pending.promise);
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "原文" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleChange("改写"); });
  await flushAutoSave();
  act(() => result.current.handleChange("原文"));
  await act(async () => { pending.resolve({ id: "d1", version: 1 }); await pending.promise; });
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledTimes(2);
  expect(mockSaveDraft).toHaveBeenLastCalledWith({ draftId: "d1", version: 1, content: "原文" });
});

test("手动保存推进版本时不重复保存，同期新输入按新版本继续", async () => {
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "基线" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true));
  act(() => result.current.handleAutoSaveChange(true, { id: "d1", version: 2 }, "基线"));
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  act(() => result.current.handleChange("后续输入"));
  act(() => result.current.handleAutoSaveChange(true, { id: "d1", version: 3 }, "基线"));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ draftId: "d1", version: 3, content: "后续输入" });
});

test.each(["中间输入", "![图片](https://example.test/image.png)"])("等待发送期间删除 %s 回到开启时的正文，不覆盖远端旧稿", async edit => {
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "原文" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => result.current.handleAutoSaveChange(true, { id: "old", version: 1 }));
  act(() => { result.current.handleDocumentChange(); result.current.handleChange("原文" + edit); });
  await act(async () => { await vi.advanceTimersByTimeAsync(450); });
  act(() => { result.current.handleDocumentChange(); result.current.handleChange("原文"); });
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
});

test("自动创建响应不明确，失败后明确重新开启才复用原幂等键重试", async () => {
  mockSaveDraft.mockRejectedValueOnce(new Error("断线"));
  const { result } = renderHook(() => useEditorDraftController({ defaultValue: "原文" }), { wrapper: createQueryWrapper().Wrapper });
  act(() => { result.current.handleAutoSaveChange(true); result.current.handleChange("修改"); });
  await flushAutoSave();
  expect(result.current.autoSaveEnabled).toBe(false);
  expect(result.current.autoSaveStatus).toBe("error");
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledOnce();
  act(() => result.current.handleAutoSaveChange(true));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledTimes(2);
  const first = mockSaveDraft.mock.calls[0]![0];
  expect(first.clientRequestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(mockSaveDraft.mock.calls[1]![0]).toEqual(first);
  expect(result.current.autoSaveStatus).toBe("saved");
});

function withCloudDraft(content: string, version = 3) {
  const { client, Wrapper } = createQueryWrapper();
  const first = { id: "slot-one", userId: "u1", slot: 1, version, content };
  client.setQueryData(queryKeys.draftState, { drafts: [first], maxSlots: 5, usedSlots: 1, slots: [1] });
  const view = renderHook(() => useEditorDraftController({ defaultValue: "原本地正文" }), { wrapper: Wrapper });
  return { ...view, client, first };
}

test("恢复槽位 1 已有内容后建立新基线，重新编辑回开启时正文仍按最新版本保存", async () => {
  const { result, client, first } = withCloudDraft("云端旧正文");
  act(() => result.current.handleAutoSaveChange(true, { id: first.id, version: first.version }));
  const latest = { ...first, version: 4, content: "云端新正文" };
  client.setQueryData(queryKeys.draftState, { drafts: [latest], maxSlots: 5, usedSlots: 1, slots: [1] });
  act(() => result.current.handleRestore({ content: latest.content }));
  await flushAutoSave();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  act(() => result.current.handleChange("原本地正文"));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ draftId: latest.id, version: 4, content: "原本地正文" });
});

test("失败重开时，云端已是本地正文则不重复写入，后续变化继续使用新版本", async () => {
  const { result, client, first } = withCloudDraft("云端原文");
  mockSaveDraft.mockRejectedValueOnce(new Error("响应丢失"));
  act(() => { result.current.handleAutoSaveChange(true, first); result.current.handleChange("网络断开前正文"); });
  await flushAutoSave();
  expect(result.current.autoSaveStatus).toBe("error");
  const latest = { ...first, version: 4, content: "网络断开前正文" };
  client.setQueryData(queryKeys.draftState, { drafts: [latest], maxSlots: 5, usedSlots: 1, slots: [1] });
  act(() => result.current.handleAutoSaveChange(true, { id: latest.id, version: latest.version }));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledOnce();
  expect(result.current.autoSaveEnabled).toBe(true);
  act(() => result.current.handleChange("新正文"));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledTimes(2);
  expect(mockSaveDraft).toHaveBeenLastCalledWith({ draftId: latest.id, version: 4, content: "新正文" });
});

test("恢复其他草稿实际改变正文时，仍同步到启用中的槽位 1", async () => {
  const { result, first } = withCloudDraft("云端原文");
  act(() => result.current.handleAutoSaveChange(true, first));
  act(() => result.current.handleRestore({ content: "恢复槽位 2" }));
  await flushAutoSave();
  expect(mockSaveDraft).toHaveBeenCalledExactlyOnceWith({ draftId: first.id, version: first.version, content: "恢复槽位 2" });
});
