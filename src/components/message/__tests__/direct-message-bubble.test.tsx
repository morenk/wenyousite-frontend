import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DirectMessageBubble } from "@/components/message/direct-message-bubble";
import type { DirectMessage } from "@/api/hooks/use-direct-messages";

vi.mock("@/components/shared/image-lightbox", () => ({
  ImageLightbox: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>原图遮罩</button>
  ),
}));

function message(overrides: Partial<DirectMessage> = {}): DirectMessage {
  return {
    id: "m1",
    conversationId: "c1",
    senderId: "u1",
    recipientId: "u2",
    content: "访问 https://example.com 了解详情",
    media: null,
    sticker: null,
    recalledAt: null,
    createdAt: "2026-08-06T20:00:00.000Z",
    ...overrides,
  };
}

afterEach(() => cleanup());

describe("DirectMessageBubble", () => {
  test("消息纯文本中的字体载体保持字面文本，不能注册或激活字体", () => {
    const content = '<span data-wenyou-font-v1="great-vibes">ABC</span>';
    const { container } = render(<DirectMessageBubble message={message({ content })} mine={false} />);
    expect(container).toHaveTextContent(content);
    expect(container.querySelector("[data-wenyou-font-v1], [style*='font-family']")).toBeNull();
  });

  test("按纯文本展示正文并将链接安全地变为可点击链接", () => {
    const { container } = render(<DirectMessageBubble message={message()} mine={false} />);
    expect(screen.getByText(/访问/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "https://example.com" })).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow",
    );
    expect(container.querySelector("time")).not.toBeInTheDocument();
    expect(container.querySelector("p")).toHaveClass("text-base", "leading-7");
  });

  test("只激活站内传送门并保留普通外链策略", () => {
    render(
      <DirectMessageBubble
        message={message({
          content: "查看 [主线](/threads/cmsewdo0h000x7qv6aa77ll1v) 和 https://example.com",
        })}
        mine={false}
      />,
    );

    expect(screen.getByRole("link", { name: "站内传送门：主线" })).toHaveAttribute(
      "href",
      "/threads/cmsewdo0h000x7qv6aa77ll1v",
    );
    expect(screen.getByRole("link", { name: "https://example.com" })).toHaveAttribute(
      "target",
      "_blank",
    );
    expect(screen.queryByText(/\[主线\]/u)).not.toBeInTheDocument();
  });

  test("展示旧消息时不保留会撑宽气泡的行尾空白", () => {
    const { container } = render(
      <DirectMessageBubble
        message={message({ content: "第一行   \r\n第二行\t  " })}
        mine={false}
      />,
    );
    expect(container.querySelector("p")?.textContent).toBe("第一行\n第二行");
  });

  test("短文本气泡独立于时间行按正文宽度收缩", () => {
    render(<DirectMessageBubble message={message({ content: "嗨" })} mine />);
    const bubble = screen.getByText("嗨").parentElement;

    expect(bubble).toHaveClass("w-fit", "max-w-full");
    expect(bubble?.parentElement).toHaveClass("flex", "flex-col", "items-end");
  });

  test("乐观消息展示发送状态且不能提前撤回", () => {
    render(
      <DirectMessageBubble
        message={message({ content: "立即显示", deliveryState: "sending" })}
        mine
        canRecall
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("发送中…");
    expect(screen.queryByRole("button", { name: "撤回" })).not.toBeInTheDocument();
  });

  test("陌生消息请求的图片默认不加载，点击后才展示", () => {
    render(
      <DirectMessageBubble
        message={message({ content: null, media: {
          id: "media1",
          url: "https://cdn.example.com/image.jpg",
          thumbnailUrl: null,
          mediumUrl: "https://cdn.example.com/image_md.webp",
          contentType: "image/jpeg",
          width: 100,
          height: 100,
          animated: false,
        } })}
        mine={false}
        hideRequestImage
      />,
    );
    expect(screen.queryByRole("img", { name: "私聊图片" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "点击查看陌生人图片" }));
    expect(screen.getByRole("img", { name: "私聊图片" })).toBeInTheDocument();
  });

  test("撤回消息不再暴露原正文和图片", () => {
    render(<DirectMessageBubble message={message({ recalledAt: "2026-08-06T20:01:00Z" })} mine />);
    expect(screen.getByText("你撤回了一条消息")).toBeInTheDocument();
    expect(screen.queryByText(/example.com/)).not.toBeInTheDocument();
  });

  test("普通图片可打开和关闭原图，撤回按钮调用回调", () => {
    const onRecall = vi.fn();
    render(
      <DirectMessageBubble
        message={message({ media: {
          id: "media1",
          url: "https://cdn.example.com/image.jpg",
          thumbnailUrl: null,
          mediumUrl: null,
          contentType: "image/jpeg",
          width: null,
          height: null,
          animated: false,
        } })}
        mine
        canRecall
        onRecall={onRecall}
      />,
    );
    fireEvent.click(screen.getByRole("img", { name: "私聊图片" }));
    fireEvent.click(screen.getByRole("button", { name: "原图遮罩" }));
    expect(screen.queryByRole("button", { name: "原图遮罩" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "撤回" }));
    expect(onRecall).toHaveBeenCalled();
  });

  test("GIF 动图直接使用原图 URL，避免被静态中图替代", () => {
    const gifUrl = "https://cdn.example.com/animated.GIF?version=1#preview";
    render(
      <DirectMessageBubble
        message={message({ media: {
          id: "media1",
          url: gifUrl,
          thumbnailUrl: "https://cdn.example.com/animated_thumb.webp",
          mediumUrl: "https://cdn.example.com/animated_md.webp",
          contentType: "image/gif",
          width: 320,
          height: 180,
          animated: true,
        } })}
        mine={false}
      />,
    );

    expect(screen.getByRole("img", { name: "私聊图片" })).toHaveAttribute("src", gifUrl);
  });

  test("普通图片优先使用后端返回的中图 URL，不猜测对象键", () => {
    render(
      <DirectMessageBubble
        message={message({ media: {
          id: "media1",
          url: "https://cdn.example.com/original.jpeg",
          thumbnailUrl: "https://images.example.com/thumb.webp",
          mediumUrl: "https://images.example.com/mobile-safe-medium.webp",
          contentType: "image/jpeg",
          width: 1600,
          height: 900,
          animated: false,
        } })}
        mine={false}
      />,
    );

    expect(screen.getByRole("img", { name: "私聊图片" })).toHaveAttribute(
      "src",
      "https://images.example.com/mobile-safe-medium.webp",
    );
  });

  test("静态私聊表情使用缩略图并遵循共享 128px 上限", () => {
    render(
      <DirectMessageBubble
        message={message({
          content: null,
          sticker: {
            id: "sticker-1",
            url: "https://cdn.example.com/sticker.webp",
            thumbnailUrl: "https://cdn.example.com/sticker_thumb.webp",
            mediumUrl: "https://cdn.example.com/sticker.webp",
            contentType: "image/webp",
            width: 512,
            height: 320,
            animated: false,
            frameCount: 1,
            durationMs: 0,
          },
        })}
        mine={false}
      />,
    );

    const sticker = screen.getByRole("img", { name: "私聊表情" });
    expect(sticker).toHaveAttribute(
      "src",
      "https://cdn.example.com/sticker_thumb.webp",
    );
    expect(sticker).toHaveClass("sticker-display");
    expect(sticker.getAttribute("style")).toContain("--sticker-display-max");
  });
});

const fullDisplay = { url: "https://cdn.example.com/complete.webp", contentType: "image/webp" as const, width: 1200, height: 900, bytes: 5000, animated: true, frameCount: 3, durationMs: 4500, loopCount: 2 };

test("陌生私信揭示后使用完整WebP，失败不降级原GIF", () => {
  const media = { id: "gif", url: "/source.gif", thumbnailUrl: "/still.webp", mediumUrl: "/medium.webp", contentType: "image/gif", width: 1200, height: 900, animated: true, display: fullDisplay };
  render(<DirectMessageBubble message={message({ content: "", media })} mine={false} hideRequestImage />);
  expect(screen.queryByAltText("私聊图片")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "点击查看陌生人图片" }));
  expect(screen.getByAltText("私聊图片")).toHaveAttribute("src", fullDisplay.url);
  fireEvent.error(screen.getByAltText("私聊图片"));
  expect(document.querySelector('img[src="/source.gif"]')).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重试图片" }));
  expect(screen.getByAltText("私聊图片")).toHaveAttribute("src", fullDisplay.url);
});

const copyText = vi.hoisted(() => vi.fn());
vi.mock("@/lib/plain-text-clipboard", () => ({ copyPlainText: copyText }));

test("长消息折叠不丢尾行，复制原文后撤回隐藏操作", async () => {
  const content = "风停了。  \n".repeat(9) + "这里是尾行  ";
  copyText.mockResolvedValueOnce(true);
  const view = render(<DirectMessageBubble message={message({ content })} mine={false} />);
  const toggle = screen.getByRole("button", { name: "展开全文" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText(/尾行/)).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(/尾行/)).toBeVisible();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button", { name: "复制全文" }));
  await screen.findByRole("button", { name: "展开全文" });
  expect(copyText).toHaveBeenCalledWith(content, { privateText: true });
  view.rerender(<DirectMessageBubble message={message({ content, recalledAt: "2026-08-06T20:01:00Z" })} mine={false} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(view.container).not.toHaveTextContent("风停了");
});

test("复制失败直接展开，仍可手动选取尾部文字", async () => {
  copyText.mockResolvedValueOnce(false);
  const content = "正文".repeat(120) + "尾行";
  render(<DirectMessageBubble message={message({ content })} mine />);
  fireEvent.click(screen.getByRole("button", { name: "复制全文" }));
  expect(await screen.findByText(/尾行/)).toBeVisible();
  expect(screen.getByRole("button", { name: "收起" })).toHaveAttribute("aria-expanded", "true");
});

test("引用只展示一层服务端纯文本摘要，原消息撤回后隐藏残留摘要", () => {
  const replyTo = { id: "m0", senderId: "u2", contentPreview: "约在港口见面", isRecalled: false };
  const onReply = vi.fn();
  const view = render(<DirectMessageBubble mine message={message({ replyTo })} onReply={onReply} />);
  expect(screen.getByText("约在港口见面")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "引用回复" }));
  expect(onReply).toHaveBeenCalledWith("m1");
  view.rerender(<DirectMessageBubble mine message={message({ replyTo: { ...replyTo, isRecalled: true } })} />);
  expect(screen.queryByText("约在港口见面")).toBeNull();
  expect(screen.getByText("原消息已撤回")).toBeVisible();
});
