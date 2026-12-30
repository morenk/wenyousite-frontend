import { cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { findSearchRange, rememberSearchMatch, useSearchMatch } from "../use-search-match";
import { searchExcerpt } from "@/lib/search-text";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("仅命中目标楼层，短暂强调后清除，重复定位不复用旧关键词", () => {
  vi.useFakeTimers();
  const highlights = new Map<string, Set<Range>>();
  vi.stubGlobal("CSS", { highlights });
  vi.stubGlobal("Highlight", class extends Set<Range> {
    constructor(...ranges: Range[]) { super(ranges); }
  });
  const { container } = render(<>
    <div id="floor-content-other">灯塔</div>
    <div id="floor-content-hit"><strong>灯</strong>塔</div>
  </>);
  rememberSearchMatch("post", "hit", "灯塔");
  const view = renderHook((id: string) => useSearchMatch("post", id), { initialProps: "other" });
  vi.advanceTimersByTime(60);
  expect(highlights.size).toBe(0);
  view.rerender("hit");
  vi.advanceTimersByTime(60);
  const range = Array.from(highlights.get("search-match") ?? [])[0];
  expect(range?.toString()).toBe("灯塔");
  expect(container.querySelector("strong")).toContainElement(range.startContainer.parentElement);
  vi.advanceTimersByTime(2500);
  expect(highlights.size).toBe(0);
  view.rerender("other");
  view.rerender("hit");
  vi.advanceTimersByTime(60);
  expect(highlights.size).toBe(0);
});

test("保留链接与选区，跨行内格式匹配字面关键词", () => {
  const { container } = render(<p>序言<strong>章[</strong><a href="#target">A]节</a></p>);
  const anchor = container.querySelector("a");
  const selection = document.getSelection()!;
  selection.selectAllChildren(anchor!);
  const before = selection.toString();
  const range = findSearchRange(container, "章[a]");
  expect(range?.toString()).toBe("章[A]");
  expect(anchor).toBe(container.querySelector("a"));
  expect(selection.toString()).toBe(before);
  selection.removeAllRanges();
});

test("不将相邻段落或隐藏标签误作连续命中，不暴露链接地址", () => {
  const { container } = render(<><p>灯</p><p>塔</p><span hidden>灯塔</span><a href="/灯塔">海岸</a></>);
  expect(findSearchRange(container, "灯塔")).toBeUndefined();
  expect(findSearchRange(container, "海岸")?.toString()).toBe("海岸");
});

test("从首个匹配向前保留完整 Unicode 字符，空词和无命中保留原文", () => {
  expect(searchExcerpt("序章🌙A+B后记", "a+b", 1)).toBe("…🌙A+B后记");
  expect(searchExcerpt("原文", " ")).toBe("原文");
  expect(searchExcerpt("原文", "其他")).toBe("原文");
});
