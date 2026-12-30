import Link from "next/link";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useSearchReturn } from "../use-search-return";

function Results({ viewer = "v", tab = "posts", ready = true }: {
  viewer?: string;
  tab?: string;
  ready?: boolean;
}) {
  const remember = useSearchReturn("海港", tab, viewer, ready);
  return (
    <div onClickCapture={remember}>
      <Link href="/threads/t1?post=p1" onClick={(event) => event.preventDefault()}>海港</Link>
    </div>
  );
}

let top: number;
const move = vi.fn();
beforeEach(() => {
  top = 831;
  vi.useFakeTimers();
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => top);
  move.mockReset().mockImplementation(({ top: delta }: ScrollToOptions) => { top += delta ?? 0; });
  vi.stubGlobal("scrollBy", move);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("等待原查看者与原分类加载完成，仅恢复一次，并采用第二次离开时的最新位置", () => {
  const first = render(<Results />);
  fireEvent.click(first.getByRole("link"));
  first.unmount();
  top = 489;
  const returned = render(<Results viewer="other" />);
  vi.advanceTimersByTime(60);
  returned.rerender(<Results tab="users" />);
  vi.advanceTimersByTime(60);
  returned.rerender(<Results ready={false} />);
  vi.advanceTimersByTime(60);
  expect(move).not.toHaveBeenCalled();
  returned.rerender(<Results />);
  vi.advanceTimersByTime(60);
  expect(top).toBe(831);
  expect(move).toHaveBeenCalledOnce();
  top = 960;
  fireEvent.click(returned.getByRole("link"));
  returned.unmount();
  top = 0;
  render(<Results />);
  vi.advanceTimersByTime(60);
  expect(top).toBe(960);
  expect(move).toHaveBeenCalledTimes(2);
});

test("用户主动滚动时中止恢复，修饰键打开链接不记录位置", () => {
  const first = render(<Results />);
  fireEvent.click(first.getByRole("link"));
  first.unmount();
  top = 50;
  const returned = render(<Results />);
  fireEvent.wheel(window);
  vi.advanceTimersByTime(60);
  expect(move).not.toHaveBeenCalled();
  fireEvent.click(returned.getByRole("link"), { ctrlKey: true });
  returned.unmount();
  top = 100;
  render(<Results />);
  vi.advanceTimersByTime(60);
  expect(move).not.toHaveBeenCalled();
});
