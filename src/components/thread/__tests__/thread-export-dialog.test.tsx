import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { ThreadExportDialog } from "@/components/thread/thread-export-dialog";
import { createQueryWrapper } from "@/test/query-client";

const { mockPOST } = vi.hoisted(() => ({ mockPOST: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: { POST: mockPOST } }));

const archive = new Blob(["zip"], { type: "application/zip" });
const success = () => ({
  data: archive,
  response: new Response(null, {
    headers: { "content-disposition": "attachment; filename*=UTF-8''%E6%98%9F%E6%B5%B7.zip" },
  }),
});
const mediaLimit = () => ({
  error: { code: 41301, message: "档案图片超过 64 MiB 上限，可不含图片重试" },
  response: new Response(null, { status: 413 }),
});

function setup() {
  const onOpenChange = vi.fn();
  const { Wrapper } = createQueryWrapper();
  render(<ThreadExportDialog threadId="thread-1" open onOpenChange={onOpenChange} />, { wrapper: Wrapper });
  return { user: userEvent.setup(), onOpenChange };
}

beforeEach(() => {
  mockPOST.mockReset().mockResolvedValue(success());
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:archive"),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ThreadExportDialog", () => {
  test("只显示格式选择和必要操作，不保留六项开关、摘要与更多选项", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "导出帖子" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "HTML" })).toBeChecked();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/更多选项|含图片|Markdown 和 TXT/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "不含图片重试" })).not.toBeInTheDocument();
  });

  test.each([["TXT", "TXT"], ["Markdown", "MARKDOWN"], ["HTML", "HTML"]])(
    "%s 通过统一 API 请求完整元信息及图片，并使用服务端文件名下载 ZIP",
    async (label, format) => {
      const { user, onOpenChange } = setup();
      const anchors: HTMLAnchorElement[] = [];
      vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (this: HTMLAnchorElement) { anchors.push(this); });
      await user.click(screen.getByRole("radio", { name: label }));
      await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(mockPOST).toHaveBeenCalledWith("/api/v1/threads/{id}/export", {
        params: { path: { id: "thread-1" } },
        body: {
          format,
          includeAuthors: true,
          includeTimestamps: true,
          includeFloorNumbers: true,
          includeReplyTargets: true,
          includeSourceLinks: false,
          includeMedia: true,
        },
        parseAs: "blob",
      });
      expect(URL.createObjectURL).toHaveBeenCalledWith(archive);
      expect(anchors[0].download).toBe("星海.zip");
      expect(anchors[0].href).toBe("blob:archive");
      expect(anchors[0]).not.toBeInTheDocument();
    },
  );

  test("延迟释放下载 Blob URL，不留下临时链接", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    expect(mockPOST).toHaveBeenCalledWith("/api/v1/threads/{id}/export", expect.objectContaining({
      body: expect.objectContaining({ format: "HTML" }),
    }));
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:archive"), { timeout: 1600 });
    expect(document.querySelector('a[download]')).toBeNull();
  });

  test("请求中锁定格式和关闭操作，重复提交不重复请求", async () => {
    let finish!: (value: ReturnType<typeof success>) => void;
    mockPOST.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { user, onOpenChange } = setup();
    const form = screen.getByRole("button", { name: "下载 ZIP" }).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByRole("button", { name: "正在导出…" })).toBeDisabled());
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "关闭导出帖子" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(mockPOST).toHaveBeenCalledTimes(1);
    await act(async () => finish(success()));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  test("仅图片上限提供显式不含图片重试，不自动重试或改变格式", async () => {
    mockPOST.mockResolvedValueOnce(mediaLimit());
    const { user, onOpenChange } = setup();
    await user.click(screen.getByRole("radio", { name: "TXT" }));
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("图片超过打包上限，可不含图片重试。");
    expect(mockPOST).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "不含图片重试" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(mockPOST).toHaveBeenLastCalledWith("/api/v1/threads/{id}/export", expect.objectContaining({ body: expect.objectContaining({ format: "TXT", includeMedia: false }) }));
  });

  test.each([
    [413, "档案超过 10000 条内容或 16 MiB 正文上限"],
    [413, "Request Entity Too Large"],
    [403, "没有导出权限"],
    [429, "操作频繁，请稍后重试"],
  ])("%i 非图片错误保留提示和选择，不误导用户跳过图片", async (status, message) => {
    mockPOST.mockResolvedValueOnce({ error: { message }, response: new Response(null, { status }) });
    const { user, onOpenChange } = setup();
    await user.click(screen.getByRole("radio", { name: "Markdown" }));
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("radio", { name: "Markdown" })).toBeChecked();
    expect(screen.queryByRole("button", { name: "不含图片重试" })).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(mockPOST).toHaveBeenCalledTimes(1);
  });

  test("更换格式清除旧图片错误及恢复入口", async () => {
    mockPOST.mockResolvedValueOnce(mediaLimit());
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("radio", { name: "TXT" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "不含图片重试" })).not.toBeInTheDocument();
  });

  test("不含图片重试仍失败时不继续提供相同恢复操作", async () => {
    mockPOST.mockResolvedValue(mediaLimit());
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    await user.click(await screen.findByRole("button", { name: "不含图片重试" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("档案图片超过 64 MiB 上限");
    expect(screen.queryByRole("button", { name: "不含图片重试" })).not.toBeInTheDocument();
    expect(mockPOST).toHaveBeenCalledTimes(2);
  });

  test.each([undefined, new Blob([]), "not-a-blob"])("无有效档案时显示错误且不启动下载：%s", async (data) => {
    mockPOST.mockResolvedValueOnce({ data, response: new Response(null) });
    const { user, onOpenChange } = setup();
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("导出文件为空，请重试。");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("传输失败可重试，不关闭弹窗或自动重放", async () => {
    mockPOST.mockRejectedValueOnce(new TypeError("网络连接中断"));
    const { user, onOpenChange } = setup();
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("网络连接中断");
    expect(mockPOST).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  test("本地下载失败也显示错误并清理链接", async () => {
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(() => { throw new Error("浏览器无法开始下载"); });
    const { user, onOpenChange } = setup();
    await user.click(screen.getByRole("button", { name: "下载 ZIP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("浏览器无法开始下载");
    expect(document.querySelector('a[download]')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("取消不发送请求", async () => {
    const { user, onOpenChange } = setup();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockPOST).not.toHaveBeenCalled();
  });
});
