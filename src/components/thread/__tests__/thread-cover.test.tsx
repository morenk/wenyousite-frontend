import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import fixture from "../../../../contracts/thread-cover-media-v1-fixtures.json";
import { ThreadCover } from "../thread-cover";

const playback = vi.hoisted(() => ({ active: false, generation: 0, use: vi.fn() }));
vi.mock("@/hooks/use-cover-playback", () => ({
  useCoverPlayback: (enabled: boolean, identity: string) => {
    playback.use(enabled, identity);
    return { ref: { current: null }, active: enabled && playback.active, generation: playback.generation, size: { width: 320, height: 180, dpr: 2 } };
  },
}));
beforeEach(() => { playback.active = false; playback.use.mockClear(); });
afterEach(cleanup);

const media = { url: "/animation.gif", animated: true, posterUrl: "/poster.webp" };
const animation = (container: HTMLElement) => container.querySelector("img[data-cover-animation]");
const poster = (container: HTMLElement) => container.querySelector("img[data-cover-poster]");

describe("ThreadCover共享契约", () => {
  for (const sample of fixture.cases) {
    test(sample.name, () => {
      const descriptor = "coverMedia" in sample ? sample.coverMedia : undefined;
      const { container } = render(<ThreadCover image={sample.coverImages[0]} media={descriptor} />);
      expect(container.querySelectorAll("img")).toHaveLength(descriptor?.posterUrl ? 1 : 0);
      if (descriptor?.posterUrl) expect(poster(container)).toHaveAttribute("src", descriptor.posterUrl);
      expect(animation(container)).toBeNull();
    });
  }
  test("只展示第一张封面的半宽16:9区域，原图无法冒充动画poster", () => {
    const { container, rerender } = render(<ThreadCover image={media.url} media={media} />);
    expect(container.firstChild).toHaveClass("aspect-video", "w-1/2");
    expect(poster(container)).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(playback.use).toHaveBeenLastCalledWith(false, expect.any(String));
    rerender(<ThreadCover image={media.url} media={{ ...media, posterUrl: media.url }} />);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    rerender(<ThreadCover image="/different.gif" media={media} />);
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });
  test("poster失败保留占位，不回退原图；空封面不占空间", () => {
    const { container, rerender } = render(<ThreadCover image={media.url} media={media} />);
    fireEvent.error(poster(container)!);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.firstChild).toBeInTheDocument();
    expect(playback.use).toHaveBeenLastCalledWith(false, expect.any(String));
    rerender(<ThreadCover image={null} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("ThreadCover动画生命周期", () => {
  test("静态首帧成功后才参与选中，未选中不挂载原图；加载成功隐藏poster避免透明残影", () => {
    const view = render(<ThreadCover image={media.url} media={media} />);
    fireEvent.load(poster(view.container)!);
    expect(playback.use).toHaveBeenLastCalledWith(true, expect.any(String));
    expect(animation(view.container)).toBeNull();
    playback.active = true;
    view.rerender(<ThreadCover image={media.url} media={media} />);
    expect(animation(view.container)).toHaveAttribute("src", media.url);
    expect(poster(view.container)).not.toHaveClass("invisible");
    fireEvent.load(animation(view.container)!);
    expect(poster(view.container)).toHaveClass("invisible");
    expect(animation(view.container)).not.toHaveClass("invisible");
    playback.active = false;
    view.rerender(<ThreadCover image={media.url} media={media} />);
    expect(animation(view.container)).toBeNull();
    expect(poster(view.container)).not.toHaveClass("invisible");
  });
  test("离选中后迟到动画load不复活；新一轮选中必须重新等待当前动画load", () => {
    const view = render(<ThreadCover image={media.url} media={media} />);
    fireEvent.load(poster(view.container)!);
    playback.active = true; view.rerender(<ThreadCover image={media.url} media={media} />);
    const stale = animation(view.container)!;
    playback.active = false; view.rerender(<ThreadCover image={media.url} media={media} />);
    fireEvent.load(stale);
    expect(animation(view.container)).toBeNull();
    playback.active = true; view.rerender(<ThreadCover image={media.url} media={media} />);
    expect(poster(view.container)).not.toHaveClass("invisible");
    expect(animation(view.container)).toHaveClass("invisible");
  });
  test("切换媒体后旧poster load不使新媒体提前参与播放", () => {
    const view = render(<ThreadCover image={media.url} media={media} />);
    const stale = poster(view.container)!;
    const next = { ...media, url: "/next.gif", posterUrl: "/next-poster.webp" };
    view.rerender(<ThreadCover image={next.url} media={next} />);
    fireEvent.load(stale);
    expect(playback.use).toHaveBeenLastCalledWith(false, expect.any(String));
    fireEvent.load(poster(view.container)!);
    expect(playback.use).toHaveBeenLastCalledWith(true, expect.any(String));
  });
  test("动画加载失败恢复首帧并停止同媒体反复重试", () => {
    const view = render(<ThreadCover image={media.url} media={media} />);
    fireEvent.load(poster(view.container)!);
    playback.active = true; view.rerender(<ThreadCover image={media.url} media={media} />);
    fireEvent.error(animation(view.container)!);
    expect(animation(view.container)).toBeNull();
    expect(poster(view.container)).toHaveAttribute("src", media.posterUrl);
    expect(playback.use).toHaveBeenLastCalledWith(false, expect.any(String));
    view.rerender(<ThreadCover image={media.url} media={media} />);
    expect(animation(view.container)).toBeNull();
  });
});

describe("列表动画预览播放源", () => {
  test("按选中像素需求播放preview，原URL关联保持，普通重渲染不换实例，失败只恢复poster", () => {
    const descriptor = { ...media, previewVariants: [
      { url: "/preview480.webp", width: 480, height: 270, bytes: 100 },
      { url: "/preview800.webp", width: 800, height: 450, bytes: 200 },
    ] };
    const view = render(<ThreadCover image={media.url} media={descriptor} />);
    expect(animation(view.container)).toBeNull();
    fireEvent.load(poster(view.container)!);
    playback.active = true;
    view.rerender(<ThreadCover image={media.url} media={descriptor} />);
    const selected = animation(view.container);
    expect(selected).toHaveAttribute("src", "/preview800.webp");
    expect(view.container.firstChild).toHaveAttribute("data-cover-url", media.url);
    view.rerender(<ThreadCover image={media.url} media={{ ...descriptor }} className="test" />);
    expect(animation(view.container)).toBe(selected);
    fireEvent.error(selected!);
    expect(animation(view.container)).toBeNull();
    expect(poster(view.container)).toHaveAttribute("src", media.posterUrl);
    expect(view.container.querySelector('img[src="/animation.gif"]')).toBeNull();
  });
  test.each([null, [], [{ url: "/invalid.webp", width: 0, height: 270, bytes: 100 }]])("没有有效preview时仅可信原图路径可播放：%j", (previewVariants) => {
    const descriptor = { ...media, previewVariants };
    const view = render(<ThreadCover image={media.url} media={descriptor} />);
    fireEvent.load(poster(view.container)!);
    playback.active = true;
    view.rerender(<ThreadCover image={media.url} media={descriptor} />);
    expect(animation(view.container)).toHaveAttribute("src", media.url);
    view.rerender(<ThreadCover image={media.url} media={{ ...descriptor, animated: null }} />);
    expect(animation(view.container)).toBeNull();
  });
});

const fullDisplay = { url: "https://cdn.example.com/complete.webp", contentType: "image/webp" as const, width: 1200, height: 900, bytes: 5000, animated: true, frameCount: 3, durationMs: 4500, loopCount: 2 };

test("没有小预览时用完整display，失败不退回原GIF", () => {
  playback.active = true;
  const descriptor = { ...media, display: fullDisplay };
  const view = render(<ThreadCover image={media.url} media={descriptor} />);
  fireEvent.load(poster(view.container)!);
  expect(animation(view.container)).toHaveAttribute("src", fullDisplay.url);
  fireEvent.error(animation(view.container)!);
  expect(animation(view.container)).toBeNull();
  expect(view.container.querySelector(`img[src="${media.url}"]`)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "重试封面动图" }));
  expect(animation(view.container)).toHaveAttribute("src", fullDisplay.url);
});

test.each([null, "/pending-poster.webp"])("完整display不等待静态poster：%s", (posterUrl) => {
  playback.active = true;
  const descriptor = { ...media, posterUrl, display: fullDisplay };
  const view = render(<ThreadCover image={media.url} media={descriptor} />);
  expect(animation(view.container)).toHaveAttribute("src", fullDisplay.url);
  if (poster(view.container)) fireEvent.error(poster(view.container)!);
  expect(animation(view.container)).toHaveAttribute("src", fullDisplay.url);
  playback.active = false;
  view.rerender(<ThreadCover image={media.url} media={descriptor} />);
  expect(animation(view.container)).toBeNull();
  expect(view.container.querySelector(`img[src="${media.url}"]`)).toBeNull();
});

test("反复进出视口复用同一首帧节点，动画每轮重新等待加载，换图后重建", () => {
  const view = render(<ThreadCover image={media.url} media={media} />);
  const first = poster(view.container)!;
  fireEvent.load(first);
  const posters = new Set([first]);
  for (let i = 0; i < 3; i++) {
    playback.active = true;
    playback.generation++;
    view.rerender(<ThreadCover image={media.url} media={media} />);
    posters.add(poster(view.container)!);
    expect(poster(view.container)).not.toHaveClass("invisible");
    fireEvent.load(animation(view.container)!);
    expect(poster(view.container)).toHaveClass("invisible");
    playback.active = false;
    view.rerender(<ThreadCover image={media.url} media={media} />);
    posters.add(poster(view.container)!);
    expect(animation(view.container)).toBeNull();
    expect(poster(view.container)).not.toHaveClass("invisible");
  }
  expect(posters.size).toBe(1);
  const next = { ...media, url: "/new.gif", posterUrl: "/new.webp" };
  view.rerender(<ThreadCover image={next.url} media={next} />);
  expect(poster(view.container)).not.toBe(first);
  expect(poster(view.container)).toHaveAttribute("src", next.posterUrl);
});

test("同一卡片切回旧地址时，先前失败不阻止新一轮封面加载", () => {
  const view = render(<ThreadCover image={media.url} media={media} />);
  fireEvent.error(poster(view.container)!);
  view.rerender(<ThreadCover image={media.url} media={media} />);
  expect(poster(view.container)).toBeNull();
  const next = { ...media, url: "/new.gif", posterUrl: "/new.webp" };
  view.rerender(<ThreadCover image={next.url} media={next} />);
  expect(poster(view.container)).toHaveAttribute("src", next.posterUrl);
  view.rerender(<ThreadCover image={media.url} media={media} />);
  expect(poster(view.container)).toHaveAttribute("src", media.posterUrl);
  expect(playback.use).toHaveBeenLastCalledWith(false, expect.any(String));
  fireEvent.load(poster(view.container)!);
  expect(playback.use).toHaveBeenLastCalledWith(true, expect.any(String));
});
