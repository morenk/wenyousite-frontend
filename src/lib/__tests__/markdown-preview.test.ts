import MarkdownIt from "markdown-it";
import { describe, expect, test, vi } from "vitest";
import { formatMarkdownPreview } from "@/lib/markdown-preview";

const NODE_ID = "0f16151d-6e9e-415d-b9ae-c91829a52888";

describe("formatMarkdownPreview", () => {
  test("骰子协议只显示方括号包裹的表达式", () => {
    expect(
      formatMarkdownPreview(
        `玛利亚发财概率为：[[dice:v1:${NODE_ID}:2d50]]。`,
      ),
    ).toBe("玛利亚发财概率为：[2d50]。");
  });

  test("Markdown 链接保留文字，隐藏目标地址", () => {
    expect(
      formatMarkdownPreview(
        "查看 [温油站](https://wenyou.site) 或 https://example.com/path。",
      ),
    ).toBe("查看 [温油站] 或 [链接]。");
  });

  test("图片、格式标记和换行转换为紧凑纯文本", () => {
    expect(
      formatMarkdownPreview(
        "## 标题\n\n**重点** ![截图](https://example.com/a.png)",
      ),
    ).toBe("标题 重点 [图片]");
  });

  test("传送门摘要保留自定义名称，裸链接使用默认名称", () => {
    const threadId = "cmsewdo0h000x7qv6aa77ll1v";
    expect(formatMarkdownPreview(
      `[设定 A](/threads/${threadId}) 和 https://wenyou.site/threads/${threadId}`,
    )).toBe("设定 A 和 传送门");
    expect(formatMarkdownPreview(`https://wenyou.site/threads/${threadId}。`)).toBe("传送门。");
  });

  test("空格实体和软换行在紧凑预览中统一折叠", () => {
    expect(
      formatMarkdownPreview(
        "另一种形式的开\n始？\n\n&#x20;  没有死亡的人，无法给出答案。",
      ),
    ).toBe("另一种形式的开 始？ 没有死亡的人，无法给出答案。");
  });

  test("实体只解码一遍，不展开用户原本输入的二次实体", () => {
    expect(formatMarkdownPreview("&amp;lt;")).toBe("&lt;");
  });
});

test.each([
  ["**土地**_`culti`_", "土地culti"],
  ["**土地***`culti`*", "土地culti"],
  ["a_`x`_b", "a_x_b"],
  ["a~`x`~b", "a~x~b"],
  ["[a*`x`*b](https://example.com)", "[a*x*b]"],
  ["&#87;ENYOUCODEPLACEHOLDER0END `*x*`", "WENYOUCODEPLACEHOLDER0END *x*"],
  ["WENYOU**CODE**PLACEHOLDER0END `&amp;`", "WENYOUCODEPLACEHOLDER0END &amp;"],
  ["&#xE000; `&#xE000;`", "\ue000 &#xE000;"],
  ["*`a*b`*", "a*b"],
  ["***``a`*b``***", "a`*b"],
  ["*`&amp; &#x2A;`*", "&amp; &#x2A;"],
  ["[~~`a*b`~~](https://example.com/test)", "[a*b]"],
  [String.raw`\*字面\*`, "*字面*"],
  ["`https://example.com`", "https://example.com"],
])("组合格式预览只去除语法且保留字面内容：%s", (source, expected) => {
  expect(formatMarkdownPreview(source)).toBe(expected);
});

test.each(["/users/u1", "/users/u1?identityMode=ACCOUNT", "/users/u1?rpIdentityId=c00000000000000000000000a"])(
  "摘要只投影规范提及，保留同址 %s 的普通链接文字", (sourceHref) => {
    const source = "[**@旧名**](" + sourceHref + ") [\\@旧名](" + sourceHref + ") [@旧名](" + sourceHref + ")";
    const mentionIdentities = [{ userId: "u1", label: "旧名", sourceHref, displayName: "新名", identityId: null }];
    expect(formatMarkdownPreview(source, { mentionIdentities })).toBe("[@旧名] [@旧名] [@新名]");
  },
);

test.each(["*白鸦*", "反`号`", "&amp;"])("角色昵称%s在摘要中按字面和完整源目标投影", (nickname) => {
  const href = "/users/u1?rpIdentityId=c00000000000000000000000a";
  const source = "😀***[@" + nickname + "](" + href + ")***";
  expect(formatMarkdownPreview(source)).toBe("😀[@" + nickname + "]");
  expect(formatMarkdownPreview(source, { mentionIdentities: [{ userId: "u1", label: nickname, sourceHref: href, displayName: "账号", identityId: null }] })).toBe("😀[@账号]");
});

test("首屏普通摘要只解析一轮，保留格式、链接与换行处理", () => {
  const parse = vi.spyOn(MarkdownIt.prototype, "parse");
  try {
    for (let i = 0; i < 20; i++) {
      const text = "**主题" + i + "**\r\n文字 [原文](https://example.com)";
      expect(formatMarkdownPreview(text)).toBe("主题" + i + " 文字 [原文]");
    }
    expect(parse).toHaveBeenCalledTimes(20);
  } finally {
    parse.mockRestore();
  }
});
