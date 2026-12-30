import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ContinueReading } from "../continue-reading";
import { firstNewFloor, useFloorProgress } from "../use-floor-progress";

const error = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error } }));

const scope = { accountId: "a", threadId: "t", subthreadId: "s", enabled: true, targeted: false, latest: 30 };
const position = { id: "p8", number: 8, offset: -84 };
function rows() {
  const nodes = render(<div id="thread-floor-list-start">
    <div data-discussion-item="pin" data-discussion-number="200" />
    {[8, 9, 10].map(n => <div key={n} data-index={n} data-discussion-item={`p${n}`}
      data-discussion-number={n}>正文不能写入阅读记录</div>)}
  </div>).container.querySelectorAll<HTMLElement>("[data-discussion-item]");
  const layout = (index: number, y: number) => {
    nodes[index].getBoundingClientRect = () => new DOMRect(0, y, 320, 180);
  };
  layout(0, -200);
  layout(1, -60);
  layout(2, 120);
  layout(3, window.innerHeight + 20);
  return layout;
}
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

test("仅稳定可见的实际楼层和偏移落盘，切号、主题和子贴隔离，重新打开首帧不覆盖", () => {
  const layout = rows();
  const hook = renderHook(useFloorProgress, { initialProps: scope });
  hook.result.current.record(position);
  vi.advanceTimersByTime(500);
  expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual({ latest: 30 });
  vi.advanceTimersByTime(250);
  const entry = { position, latest: 30 };
  expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual(entry);
  expect(hook.result.current.previous).toBeUndefined();
  for (const change of [{ accountId: "b" }, { subthreadId: "other" }, { threadId: "other" }]) {
    hook.rerender({ ...scope, ...change });
    expect(hook.result.current.previous).toBeUndefined();
  }
  hook.rerender(scope);
  expect(hook.result.current.previous).toEqual(position);
  layout(1, 20);
  const earlier = { ...position, offset: -4 };
  hook.result.current.record(earlier);
  vi.advanceTimersByTime(800);
  expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual(entry);
  window.dispatchEvent(new Event("wheel"));
  hook.result.current.record(earlier);
  vi.advanceTimersByTime(800);
  expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual({ ...entry, position: earlier });
  act(() => hook.result.current.forget());
  expect(hook.result.current.previous).toBeUndefined();
  expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual({ latest: 30 });
});

test("滑过、实际位置已移动、遮罩、切换范围及未登录均不误记", () => {
  const layout = rows();
  const hook = renderHook(useFloorProgress, { initialProps: scope });
  hook.result.current.record(position);
  layout(1, 0);
  vi.advanceTimersByTime(800);
  layout(1, -60);
  hook.result.current.record(position);
  document.getElementById("thread-floor-list-start")!.setAttribute("inert", "");
  vi.advanceTimersByTime(800);
  document.getElementById("thread-floor-list-start")!.removeAttribute("inert");
  hook.result.current.record(position);
  hook.rerender({ ...scope, subthreadId: "other" });
  vi.advanceTimersByTime(800);
  hook.rerender({ ...scope, accountId: "" });
  hook.result.current.record(position);
  vi.advanceTimersByTime(800);
  expect(localStorage.length).toBe(2);
  for (const key of Object.keys(localStorage)) expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ latest: 30 });
});

test("上次确认到 100 楼且读到 20，重新访问可续读 20，旧分页不新增，新楼从 101 开始", () => {
  const row = render(<div id="thread-floor-list-start">
    <div data-discussion-item="p20" data-discussion-number="20" data-index="4" />
  </div>).container.querySelector<HTMLElement>("[data-index]")!;
  row.getBoundingClientRect = () => new DOMRect(0, 4, 300, 200);
  const first = renderHook(() => useFloorProgress({ ...scope, latest: 100 }));
  const point = { id: "p20", number: 20, offset: -20 };
  first.result.current.record(point);
  vi.advanceTimersByTime(800);
  first.unmount();
  const visit = renderHook(() => useFloorProgress({ ...scope, latest: 105 }));
  expect(visit.result.current.previous).toEqual(point);
  const previous = visit.result.current.boundary;
  expect(previous).toBe(100);
  const items = (numbers: number[]) => numbers.map(n => ({ id: `p${n}`, floorNumber: n }));
  expect(firstNewFloor(items([21, 22, 23]), previous, true)).toBeUndefined();
  expect(firstNewFloor(items([100, 101, 102]), previous, true)).toBe("p101");
  expect(firstNewFloor(items([102, 101, 100]), previous, true)).toBe("p101");
});

test("不足一屏也确认访问上界，置顶不成为续读点，撤权只清除当前账号的当前主题", () => {
  const layout = rows();
  layout(0, 24);
  const first = renderHook(() => useFloorProgress({ ...scope, latest: 200 }));
  first.result.current.record({ id: "pin", number: 200, offset: 0 });
  vi.advanceTimersByTime(800);
  first.unmount();
  const short = renderHook(() => useFloorProgress({ ...scope, latest: 201 }));
  expect(short.result.current.previous).toBeUndefined();
  expect(short.result.current.boundary).toBe(200);
  short.unmount();
  renderHook(() => useFloorProgress({ ...scope, accountId: "b" })).unmount();
  renderHook(() => useFloorProgress({ ...scope, subthreadId: "another" })).unmount();
  renderHook(() => useFloorProgress({ ...scope, revoked: true, enabled: false })).unmount();
  expect(localStorage.length).toBe(1);
  expect(localStorage.key(0)).toContain('"b"');
});

test("损坏记录或禁用存储不阻止阅读", () => {
  rows();
  vi.spyOn(localStorage, "getItem").mockReturnValue("not-json");
  const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("full"); });
  const hook = renderHook(() => useFloorProgress(scope));
  expect(hook.result.current.previous).toBeUndefined();
  hook.result.current.record(position);
  vi.advanceTimersByTime(800);
  expect(write).toHaveBeenCalledTimes(2);
  expect(localStorage.length).toBe(0);
});

test("续读仅点选时请求，等待期间禁用，网络失败可重试，已删除才移除入口", async () => {
  const gate = Promise.withResolvers<void>();
  const resume = vi.fn().mockReturnValueOnce(gate.promise).mockRejectedValueOnce({ status: 404 });
  const forget = vi.fn();
  render(<ContinueReading position={position} onResume={resume} onUnavailable={forget} />);
  expect(resume).not.toHaveBeenCalled();
  const button = screen.getByRole("button", { name: "继续阅读 #8" });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  await act(async () => { gate.reject(new TypeError()); });
  expect(resume).toHaveBeenCalledWith("p8", -84);
  expect(forget).not.toHaveBeenCalled();
  expect(button).toBeEnabled();
  await act(async () => { fireEvent.click(button); });
  expect(forget).toHaveBeenCalledOnce();
  expect(error).toHaveBeenLastCalledWith("上次阅读的楼层已不可用");
});

test("新增从上次访问的编号上界之后的第一个存活楼层开始，倒序、缺号和分页中段不误标", () => {
  const items = [1, 4, 6, 7].map(n => ({ id: `p${n}`, floorNumber: n }));
  expect(firstNewFloor(items, 4, false)).toBe("p6");
  expect(firstNewFloor([...items].reverse(), 4, true)).toBe("p6");
  expect(firstNewFloor(items.slice(2), 4, true)).toBeUndefined();
  expect(firstNewFloor(items.slice(2), 5, true)).toBe("p6");
  expect(firstNewFloor(items, 7, false)).toBeUndefined();
  expect(firstNewFloor(items, undefined, false)).toBeUndefined();
});
