import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getVisibleDiscussionPosition, startDiscussionTargetReveal } from "../discussion-target-reveal";

let resize: () => void;
let mutate: () => void;
let absoluteTop: number;
let y: number;
const unobserve = vi.fn();
const disconnect = vi.fn();
const sessions: ReturnType<typeof startDiscussionTargetReveal>[] = [];
const tick = () => vi.advanceTimersByTime(20);
const start = () => {
  const session = startDiscussionTargetReveal("target");
  sessions.push(session);
  tick();
  return session;
};
function target(height = 1800) {
  const element = document.createElement("section");
  element.id = "target";
  element.style.scrollMarginTop = "24px";
  element.getBoundingClientRect = () => new DOMRect(0, absoluteTop - y, 600, height);
  document.body.append(element);
  return element;
}

beforeEach(() => {
  vi.useFakeTimers();
  absoluteTop = 1200;
  y = 0;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(12000);
  vi.spyOn(window, "scrollTo").mockImplementation((options: ScrollToOptions | number) => {
    if (typeof options === "object") y = options.top ?? y;
  });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe = vi.fn(); unobserve = unobserve; disconnect = disconnect;
  });
  vi.stubGlobal("MutationObserver", class {
    constructor(callback: () => void) { mutate = callback; }
    observe = vi.fn(); disconnect = disconnect;
  });
});
afterEach(() => {
  sessions.splice(0).forEach((session) => session.dispose());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("讨论目标几何", () => {
  test.each([[-550, 1176], [-40, 1216]])("跨次续读偏移 %s 仅在目标仍足够长时恢复", (offset, expected) => {
    target(160);
    sessions.push(startDiscussionTargetReveal("target", { offset }));
    tick();
    expect(y).toBe(expected);
  });
  test.each([0.25, 0.75])("小数高度 %s 下浏览器取整后仍以目标为阅读点", (fraction) => {
    absoluteTop += fraction;
    vi.mocked(window.scrollTo).mockImplementation((options: ScrollToOptions | number) => {
      if (typeof options === "object") y = Math.round(options.top ?? y);
    });
    const previous = document.createElement("section");
    previous.dataset.discussionItem = "previous";
    previous.dataset.discussionNumber = "2";
    previous.getBoundingClientRect = () => new DOMRect(0, -y, 600, absoluteTop);
    document.body.append(previous);
    const element = target();
    element.dataset.discussionItem = "target";
    element.dataset.discussionNumber = "3";
    start();
    expect(getVisibleDiscussionPosition()).toMatchObject({ id: "target", number: 3 });
    expect(element.getBoundingClientRect().top).toBeLessThanOrEqual(24);
    expect(element.getBoundingClientRect().top).toBeGreaterThan(23);
  });
  test("从小数滚动位置出发时保留已有的对齐精度，重新测量不会多滚一像素", () => {
    y = 120.25;
    absoluteTop += 0.25;
    const element = target();
    start();
    resize(); tick();
    expect(element.getBoundingClientRect().top).toBe(24);
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1176.25, behavior: "instant" });
  });
  test("无关 DOM 持续更新不推迟已稳定目标揭示", () => {
    target();
    const onStable = vi.fn();
    sessions.push(startDiscussionTargetReveal("target", { onStable, stableMs: 100 }));
    tick();
    for (let i = 0; i < 10; i++) { mutate(); resize(); tick(); }
    expect(onStable).toHaveBeenCalledOnce();
  });
  test.each([80, 600, 1800])("高度 %i 均从作者开头展示", (height) => {
    const element = target(height);
    start();
    expect(element.getBoundingClientRect().top).toBe(24);
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1176, behavior: "instant" });
    expect(element.scrollIntoView).not.toHaveBeenCalled();
  });
  test("末尾短目标受自然底部限制，整页很短时不滚动", () => {
    absoluteTop = 11700;
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(11800);
    const element = target(80);
    start();
    expect(y).toBe(11200);
    expect(element.getBoundingClientRect().bottom).toBeLessThanOrEqual(600);
    absoluteTop = 100;
    y = 0;
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(300);
    resize(); tick();
    expect(y).toBe(0);
  });
  test("双阅读栏同帧各量一次，取较大的实际避让高度", () => {
    const element = target();
    const measures = ["thread-reading", "discussion-position"].map((subject, index) => {
      const anchor = document.createElement("div");
      anchor.dataset.slot = subject === "thread-reading" ? "thread-reading-bar-anchor" : "discussion-position-anchor";
      anchor.style.top = "8px";
      const bar = document.createElement("nav");
      bar.dataset.slot = `${subject}-bar`;
      anchor.append(bar);
      document.body.prepend(anchor);
      return vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(48 + index * 8);
    });

    start();

    expect(element.getBoundingClientRect().top).toBe(88);
    for (const measure of measures) expect(measure).toHaveBeenCalledOnce();
  });
  test("揭开前复核虚拟行位移，未触发尺寸变化时也先校准再显示", () => {
    const element = target();
    const onStable = vi.fn();
    sessions.push(startDiscussionTargetReveal("target", { onStable, stableMs: 100 }));
    tick();
    absoluteTop += 300;

    vi.advanceTimersByTime(100);
    expect(element.getBoundingClientRect().top).toBe(24);
    expect(onStable).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(onStable).toHaveBeenCalledOnce();
  });
  test("阅读栏延迟出现和高度改变时避让最终高度", () => {
    const element = target(); start();
    const anchor = document.createElement("div");
    anchor.dataset.slot = "thread-reading-bar-anchor"; anchor.style.top = "8px";
    const bar = document.createElement("nav"); bar.dataset.slot = "thread-reading-bar";
    const height = vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(56);
    anchor.append(bar); document.body.prepend(anchor);
    mutate(); tick();
    expect(element.getBoundingClientRect().top).toBe(88);
    height.mockReturnValue(80); resize(); tick();
    expect(element.getBoundingClientRect().top).toBe(112);
    anchor.remove(); mutate(); tick();
    expect(element.getBoundingClientRect().top).toBe(24);
    expect(unobserve).toHaveBeenCalledWith(bar);
  });
  test("长楼中楼的收起悬浮入口不遮挡目标作者", () => {
    const element = target();
    const dock = document.createElement("div"); dock.dataset.slot = "moment-replies-collapse-dock";
    dock.style.top = "16px"; vi.spyOn(dock, "offsetHeight", "get").mockReturnValue(32);
    document.body.prepend(dock); start();
    expect(element.getBoundingClientRect().top).toBe(72);
    const unrelated = document.createElement("section");
    document.body.append(unrelated); unrelated.append(dock); mutate(); tick();
    expect(element.getBoundingClientRect().top).toBe(24);
  });
  test("前方图片撑高、分页插入和窗口变化后保持开头", () => {
    const element = target(); start();
    for (const notify of [resize, mutate, () => window.dispatchEvent(new Event("resize"))]) {
      absoluteTop += 400; notify(); tick();
      expect(element.getBoundingClientRect().top).toBe(24);
    }
    const calls = vi.mocked(window.scrollTo).mock.calls.length;
    resize(); mutate(); tick();
    expect(window.scrollTo).toHaveBeenCalledTimes(calls);
  });
  test.each(["wheel", "pointerdown", "touchstart", "keydown"])("%s 后不再自动拉回", (type) => {
    target(); const session = start(); const initial = y;
    window.dispatchEvent(new Event(type));
    absoluteTop += 500; resize(); mutate(); session.schedule(); tick();
    expect(y).toBe(initial);
    expect(disconnect).toHaveBeenCalled();
  });
  test("遮罩稳定前忽略用户输入，稳定揭开后才允许用户接管", () => {
    target();
    const onStable = vi.fn();
    const session = startDiscussionTargetReveal("target", {
      onStable,
      stableMs: 100,
      holdUntilStable: true,
    });
    sessions.push(session);
    tick();

    window.dispatchEvent(new Event("wheel"));
    absoluteTop += 300;
    resize();
    tick();
    expect(y).toBe(1476);
    expect(disconnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(onStable).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("wheel"));
    absoluteTop += 300;
    resize();
    tick();
    expect(y).toBe(1476);
    expect(disconnect).toHaveBeenCalled();
  });
  test("首次排队前用户接管、卸载和重新激活", () => {
    target(); const session = startDiscussionTargetReveal("target"); sessions.push(session);
    session.schedule(); window.dispatchEvent(new Event("wheel")); tick();
    expect(window.scrollTo).not.toHaveBeenCalled();
    session.dispose(); start(); expect(y).toBe(1176);
  });
  test("目标晚到时等待 DOM，目标移除后安全结束", () => {
    start(); expect(window.scrollTo).not.toHaveBeenCalled();
    const element = target(); mutate(); tick(); expect(y).toBe(1176);
    element.remove(); mutate(); tick(); expect(y).toBe(1176);
  });
  test("无观察器时仍能完成初始定位及窗口校准", () => {
    vi.stubGlobal("ResizeObserver", undefined); vi.stubGlobal("MutationObserver", undefined);
    const element = target(); element.style.scrollMarginTop = "auto"; start(); expect(y).toBe(1200);
    absoluteTop += 50; window.dispatchEvent(new Event("resize")); tick(); expect(y).toBe(1250);
  });
  test("分页使用固定屏幕锚点，吸顶栏显隐不重新解释该位置", () => {
    const element = target();
    const session = startDiscussionTargetReveal("target", { viewportTop: -36 });
    sessions.push(session); tick();
    expect(element.getBoundingClientRect().top).toBe(-36);
    const anchor = document.createElement("div");
    anchor.dataset.slot = "discussion-position-anchor"; anchor.style.top = "8px";
    const bar = document.createElement("nav"); bar.dataset.slot = "discussion-position-bar";
    vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(48);
    anchor.append(bar); document.body.prepend(anchor);
    absoluteTop += 400; mutate(); tick();
    expect(element.getBoundingClientRect().top).toBe(-36);
    anchor.remove(); mutate(); tick();
    expect(element.getBoundingClientRect().top).toBe(-36);
  });

  test("虚拟行仅变换位置时布局刷新仍校准，用户接管后停止", () => {
    const element = target();
    const session = startDiscussionTargetReveal("target", { viewportTop: 80 });
    sessions.push(session); tick();
    absoluteTop += 303; session.refresh(); tick();
    expect(element.getBoundingClientRect().top).toBe(80);
    expect(session.active).toBe(true);
    window.dispatchEvent(new Event("wheel"));
    expect(session.active).toBe(false);
    absoluteTop += 100; session.refresh(); tick();
    expect(element.getBoundingClientRect().top).toBe(180);
  });

  test.each(["touchmove", "pointermove"])("请求前已开始的手势由后续 %s 接管新保持器", (type) => {
    window.dispatchEvent(new Event(type === "touchmove" ? "touchstart" : "pointerdown"));
    const element = target();
    const session = startDiscussionTargetReveal("target", { viewportTop: 80 });
    sessions.push(session); tick();
    window.dispatchEvent(type === "pointermove" ? new MouseEvent(type, { buttons: 1 }) : new Event(type));
    absoluteTop += 200; session.refresh(); tick();
    expect(element.getBoundingClientRect().top).toBe(280);
  });
  test("鼠标悬停不解除分页保持器", () => {
    const element = target();
    const session = startDiscussionTargetReveal("target", { viewportTop: 80 });
    sessions.push(session); tick();
    window.dispatchEvent(new MouseEvent("pointermove", { buttons: 0 }));
    absoluteTop += 200; session.refresh(); tick();
    expect(element.getBoundingClientRect().top).toBe(80);
  });

});
