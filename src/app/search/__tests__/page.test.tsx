import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NuqsTestingAdapter, type UrlUpdateEvent } from "nuqs/adapters/testing";

vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/search/search-results", () => ({
  SearchResults: ({ keyword }: { keyword: string }) => keyword ? <div>结果:{keyword}</div> : null,
}));

import SearchPage from "@/app/search/page";

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("搜索页", () => {
  function renderPage({
    searchParams = "",
    onUrlUpdate,
  }: {
    searchParams?: string;
    onUrlUpdate?: (event: UrlUpdateEvent) => void;
  } = {}) {
    return render(
      <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate} hasMemory>
        <SearchPage />
      </NuqsTestingAdapter>,
    );
  }

  test("无关键词时只显示紧凑搜索排头", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "搜索" })).toBeInTheDocument();
    expect(screen.queryByText("查找动态、用户、主题帖和公开楼层内容。")).not.toBeInTheDocument();
    expect(screen.queryByText("输入关键词开始搜索")).not.toBeInTheDocument();
    expect(screen.queryByText(/^结果:/)).not.toBeInTheDocument();
  });

  test("URL 关键词回填输入框并传给结果组件", () => {
    renderPage({ searchParams: "?q=测试+主题" });

    expect(screen.getByDisplayValue("测试 主题")).toBeInTheDocument();
    expect(screen.getByText("结果:测试 主题")).toBeInTheDocument();
  });

  test("正文及楼层入口对视觉和读屏均明确搜索范围，换词保留分类", async () => {
    const onUrlUpdate = vi.fn();
    renderPage({ searchParams: "?tab=posts", onUrlUpdate });
    const input = screen.getByRole("textbox", { name: "搜索正文及楼层" });
    expect(input).toHaveAttribute("placeholder", "搜索正文及楼层");
    await userEvent.type(input, "山海{Enter}");
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.get("tab")).toBe("posts");
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.get("q")).toBe("山海");
  });

  test("提交时裁剪并编码关键词", async () => {
    const user = userEvent.setup();
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
    renderPage({ onUrlUpdate });
    const input = screen.getByPlaceholderText("搜索主题");

    await user.type(input, "  剧情 推理  ");
    await user.click(screen.getByRole("button", { name: "搜索" }));

    expect(onUrlUpdate).toHaveBeenCalledWith(expect.objectContaining({
      searchParams: new URLSearchParams("q=剧情+推理"),
    }));
    expect(await screen.findByText("结果:剧情 推理")).toBeInTheDocument();
  });

  test("空白搜索回到无参数路径", async () => {
    const user = userEvent.setup();
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
    renderPage({ searchParams: "?q=旧关键词", onUrlUpdate });
    const input = screen.getByDisplayValue("旧关键词");

    await user.clear(input);
    await user.type(input, "   ");
    await user.click(screen.getByRole("button", { name: "搜索" }));

    expect(onUrlUpdate).toHaveBeenCalledWith(expect.objectContaining({
      searchParams: new URLSearchParams(),
    }));
    expect(screen.queryByText(/^结果:/)).not.toBeInTheDocument();
  });
});
