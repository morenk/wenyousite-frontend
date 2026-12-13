import { expect, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "./fixtures/isolation";
import { openFreshThreadDraft } from "./fixtures/auth";

/** 按实际可见控件数遍历，避免假定某个工具始终排在第几位。 */
async function reachWithArrows(scope: Locator, target: Locator) {
  await expect(target).toBeVisible();
  const count = await scope.locator("button:visible").count();
  for (let i = 0; i < count; i++) {
    if (await target.evaluate(button => button === document.activeElement)) break;
    await scope.page().keyboard.press("ArrowRight");
  }
  await expect(target).toBeFocused();
}

let geometryCheck = 0;
async function expectMenuTethered(trigger: Locator, menu: Locator) {
  const readGeometry = async () => {
    const [triggerBox, menuBox, motion] = await Promise.all([
      trigger.boundingBox(),
      menu.boundingBox(),
      menu.evaluate((element) => ({
        transform: getComputedStyle(element).transform,
        animations: element.getAnimations().map((animation) => ({
          playState: animation.playState,
          pending: animation.pending,
          currentTime: animation.currentTime,
          duration: animation.effect?.getComputedTiming().duration,
        })),
      })),
    ]);
    return { triggerBox, menuBox, motion };
  };
  const initial = await readGeometry();
  // 可见时 zoom 入场动画仍可能改变边框；只等待当前浮层自身的有限动画。
  await expect.poll(() => menu.evaluate((element) => element.getAnimations().filter((animation) =>
    animation.effect?.getComputedTiming().iterations !== Infinity
      && (animation.pending || animation.playState === "running"),
  ).length), { timeout: 2000, message: "浮层有限入场动画应结束后再测量定位" }).toBe(0);
  const settled = await readGeometry();
  const evidence = join(process.cwd(), ".e2e-results", "editor-menu-geometry", process.env.E2E_RUN_ID!);
  mkdirSync(evidence, { recursive: true });
  writeFileSync(join(evidence, `${test.info().project.name}-${test.info().repeatEachIndex}-${geometryCheck++}.json`), JSON.stringify({ initial, settled }));
  const { triggerBox, menuBox } = settled;
  expect(triggerBox).not.toBeNull();
  expect(menuBox).not.toBeNull();
  const verticalGap = menuBox!.y >= triggerBox!.y
    ? menuBox!.y - (triggerBox!.y + triggerBox!.height)
    : triggerBox!.y - (menuBox!.y + menuBox!.height);
  expect(verticalGap).toBeGreaterThanOrEqual(4);
  expect(verticalGap).toBeLessThanOrEqual(8);
  expect(Math.abs(
    menuBox!.x + menuBox!.width - (triggerBox!.x + triggerBox!.width),
  )).toBeLessThanOrEqual(8);
}

async function readEditorDividerMetrics(divider: Locator) {
  return divider.evaluate((element) => {
    const style = getComputedStyle(element);
    const line = getComputedStyle(element, "::before");
    const marker = getComputedStyle(element, "::after");
    const parent = element.parentElement!;
    const parentStyle = getComputedStyle(parent);
    const availableWidth = parent.clientWidth
      - Number.parseFloat(parentStyle.paddingLeft)
      - Number.parseFloat(parentStyle.paddingRight);

    return {
      selected: element.classList.contains("ProseMirror-selectednode"),
      widthRatio: element.getBoundingClientRect().width / availableWidth,
      paddingTop: Number.parseFloat(style.paddingTop),
      paddingBottom: Number.parseFloat(style.paddingBottom),
      height: Number.parseFloat(style.height),
      backgroundColor: style.backgroundColor,
      lineTop: Number.parseFloat(line.top),
      lineHeight: Number.parseFloat(line.height),
      markerTop: Number.parseFloat(marker.top),
      markerHeight: Number.parseFloat(marker.height),
    };
  });
}

const thread = {
  id: "t-dice-e2e",
  title: "未命名草稿",
  ownerId: "u-dice-e2e",
  category: "DEDUCTION",
  categoryInfo: { slug: "DEDUCTION", name: "演绎", isActive: true },
  status: "RECRUITING",
  visibility: "PUBLIC",
  published: false,
  publishedAt: null,
  pinned: false,
  pinnedAt: null,
  viewCount: 0,
  version: 1,
  likeCount: 0,
  defaultSubthreadId: "s-dice-e2e",
  createdAt: "2026-08-06T00:00:00.000Z",
  updatedAt: "2026-08-06T00:00:00.000Z",
  deletedAt: null,
  owner: { id: "u-dice-e2e", username: "骰子测试", avatar: null },
  subthreads: [
    {
      id: "s-dice-e2e",
      threadId: "t-dice-e2e",
      title: "主帖",
      sortOrder: 0,
      postingPolicy: "PARTICIPANTS",
      version: 1,
      lastPostAt: null,
      deletedAt: null,
      createdAt: "2026-08-06T00:00:00.000Z",
      bodyPost: null,
      _count: { posts: 0 },
      tags: [],
    },
  ],
  topicTags: [],
  _count: { members: 1, players: 1, posts: 0 },
};

test("编辑器格式、分隔线、窄栏、骰子与正文草稿工具在真实浏览器中正常工作", async ({ page }) => {
  let submittedBody = "";
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: {
          accessToken: "e2e-memory-token",
          user: {
            id: "u-dice-e2e",
            email: "dice-e2e@example.invalid",
            username: "骰子测试",
            avatar: null,
            role: "USER",
          },
        },
      },
    }),
  );

  await page.route("**/api/v1/meta", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: { markdownContractVersion: 4 },
      },
    }),
  );

  await page.route("**/api/v1/threads/draft", (route) =>
    route.fulfill({ json: { code: 0, message: "ok", data: [] } }),
  );
  await page.route("**/api/v1/thread-categories", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: [{
          id: "category-dice-e2e",
          slug: "MYSTERY",
          name: "悬疑推理",
          description: null,
          icon: "search",
          sortOrder: 0,
          isActive: true,
          mergedIntoId: null,
          createdAt: "2026-08-08T00:00:00.000Z",
          updatedAt: "2026-08-08T00:00:00.000Z",
        }],
      },
    }),
  );
  await page.route("**/api/v1/drafts/state", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: {
          drafts: [{
            id: "draft-editor-e2e",
            userId: "u-dice-e2e",
            slot: 1,
            content: "浏览器内的正文草稿",
            version: 1,
            createdAt: "2026-08-08T00:00:00.000Z",
            updatedAt: "2026-08-08T00:00:00.000Z",
          }],
          usedSlots: 1,
          maxSlots: 5,
          slots: [1],
        },
      },
    }),
  );
  await page.route("**/api/v1/notifications/unread", (route) =>
    route.fulfill({
      json: { code: 0, message: "ok", data: { unreadCount: 0 } },
    }),
  );
  await page.route("**/api/v1/direct-conversations/unread", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: { unreadMessageCount: 0, pendingRequestCount: 0, total: 0 },
      },
    }),
  );
  await page.route("**/api/v1/wallet", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: { balance: "0", receivedTipTotal: "0", receivedTipCount: 0 },
      },
    }),
  );
  await page.route("**/api/v1/wallet/check-in", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: {
          claimedNow: false,
          date: "2026-08-08",
          rewardAmount: "3",
          experienceAwarded: 0,
          balance: "0",
          progression: {
            level: 1,
            experience: 0,
            currentLevelExperience: 0,
            nextLevelExperience: 50,
          },
        },
      },
    }),
  );
  await page.route((url) => url.pathname === "/api/v1/threads", async (route) => {
    if (route.request().method() !== "POST") {
      return route.fulfill({
        json: { code: 0, message: "ok", data: [], meta: { cursor: null, hasMore: false } },
      });
    }
    await route.fulfill({ json: { code: 0, message: "ok", data: thread } });
  });
  await page.route("**/api/v1/threads/t-dice-e2e", (route) =>
    route.fulfill({ json: { code: 0, message: "ok", data: thread } }),
  );
  await page.route("**/api/v1/threads/t-dice-e2e/aggregate", async (route) => {
    submittedBody = (route.request().postDataJSON() as { content: string }).content;
    await route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: { ...thread, title: "骰子发布载荷测试", published: true },
      },
    });
  });

  await openFreshThreadDraft(page);

  const toolbar = page.getByRole("toolbar", { name: "正文格式工具栏" });
  await expect(toolbar.getByRole("button", { name: "删除线" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "无序列表" })).toHaveCount(0);
  await expect(toolbar.getByRole("button", { name: "居中对齐" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "骰子" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "更多" })).toHaveCount(0);

  const iconPaint = await toolbar.evaluate((element) =>
    [...element.querySelectorAll<SVGSVGElement>(".top-bar-item svg.lucide")]
      .filter((icon) => {
        const button = icon.closest<HTMLElement>(".top-bar-item");
        return button && getComputedStyle(button).display !== "none";
      })
      .map((icon) => ({
        fill: getComputedStyle(icon).fill,
        stroke: getComputedStyle(icon).stroke,
        svgCount: icon.closest(".top-bar-item")?.querySelectorAll("svg").length ?? 0,
      })),
  );
  expect(iconPaint.length).toBeGreaterThan(0);
  expect(iconPaint.every(({ fill, stroke, svgCount }) =>
    fill === "none" && stroke !== "none" && svgCount === 1,
  )).toBe(true);

  const editor = page.locator(".milkdown .ProseMirror");
  await editor.click();
  const boldButton = toolbar.getByRole("button", { name: "粗体" });
  await boldButton.click();
  await expect(boldButton).toHaveClass(/\bactive\b/u);
  await expect(boldButton.locator("svg.lucide")).toHaveCSS("fill", "none");
  await boldButton.click();
  await editor.fill("对齐测试段落");

  const host = page.locator(".milkdown-editor").first();
  await host.evaluate((element) => {
    element.style.width = "580px";
  });
  await expect(toolbar).toHaveAttribute("data-editor-density", "expanded");
  const dividers = await toolbar.locator(".top-bar-divider").evaluateAll(elements =>
    elements.map(element => element.getBoundingClientRect().width));
  expect(dividers.every(width => width === 0)).toBe(true);
  await host.evaluate((element) => { element.style.width = "500px"; });
  await expect(toolbar).toHaveAttribute("data-editor-density", "with-more");
  for (const label of ["行内代码", "引用", "分隔线", "骰子"]) {
    await expect(toolbar.getByRole("button", { name: label })).toBeVisible();
  }
  for (const label of ["链接", "无序列表", "有序列表", "居中对齐"]) {
    await expect(toolbar.getByRole("button", { name: label })).not.toBeVisible();
  }
  const styleButton = toolbar.getByRole("button", { name: "切换正文样式" });
  const moreButton = toolbar.getByRole("button", { name: "更多" });
  await styleButton.focus();
  await reachWithArrows(toolbar, moreButton);
  await page.keyboard.press("Enter");
  const moreMenu = page.getByRole("menu", { name: "更多正文格式" });
  await expect(moreMenu).toBeVisible();
  await expectMenuTethered(moreButton, moreMenu);
  await expect(moreMenu.getByRole("menuitem", { name: "链接" })).toBeVisible();
  for (const label of ["无序列表", "有序列表"]) {
    await expect(moreMenu.getByRole("menuitem", { name: label })).toHaveCount(0);
  }
  await expect(moreMenu.getByRole("menuitem", { name: "链接" }))
    .toHaveAttribute("tabindex", "-1");
  const alignmentPicker = moreMenu.getByRole("group", { name: "段落对齐" });
  await expect(alignmentPicker.getByRole("menuitemcheckbox", { name: "左对齐" })).toHaveCount(0);
  await expect(alignmentPicker.getByRole("menuitemcheckbox", { name: "居中对齐" }))
    .toHaveAttribute("aria-checked", "false");
  // 初始聚焦托盘，按钮自行提供键盘焦点样式；面板不叠加全局外框。
  await expect(moreMenu).toBeFocused();
  await expect(moreMenu).toHaveCSS("outline-style", "none");
  const compactMenu = await moreMenu.boundingBox();
  expect(compactMenu!.width).toBeLessThan(180);
  expect(compactMenu!.height).toBeLessThan(70);
  await moreMenu.screenshot({ path: join(process.cwd(), ".e2e-results", process.env.E2E_RUN_ID! + "-editor-more-menu.png"), animations: "disabled" });
  await expect(moreMenu).toHaveScreenshot("editor-more-menu.png", {
    animations: "disabled",
  });
  await reachWithArrows(moreMenu, moreMenu.getByRole("menuitem", { name: "链接" }));
  const linkHint = page.getByRole("tooltip", { name: "链接", exact: true });
  await expect(linkHint).toBeVisible();
  await alignmentPicker.getByRole("menuitemcheckbox", { name: "居中对齐" }).hover();
  // 键盘提示退出动画结束后，再检查鼠标悬停只保留当前提示。
  await expect(linkHint).toHaveCount(0);
  await expect(page.getByRole("tooltip")).toHaveText("居中对齐");
  await alignmentPicker.getByRole("menuitemcheckbox", { name: "居中对齐" }).click();
  await expect(editor.locator(":scope > p").first()).toHaveAttribute(
    "data-wenyou-align",
    "center",
  );
  await moreButton.click();
  await moreMenu.getByRole("menuitemcheckbox", { name: "居中对齐" }).click();
  await expect(editor.locator(":scope > p").first()).not.toHaveAttribute(
    "data-wenyou-align",
  );
  await moreButton.click();
  await moreMenu.getByRole("menuitemcheckbox", { name: "右对齐" }).click();
  await expect(editor.locator(":scope > p").first()).toHaveAttribute("data-wenyou-align", "right");
  await moreButton.click();
  await expect(moreMenu.getByRole("menuitemcheckbox", { name: "右对齐" }))
    .toHaveAttribute("aria-checked", "true");
  await moreMenu.getByRole("menuitemcheckbox", { name: "右对齐" }).click();
  await expect(editor.locator(":scope > p").first()).not.toHaveAttribute("data-wenyou-align");
  await moreButton.click();
  for (const label of ["行内代码", "引用", "分隔线", "骰子"]) {
    await expect(moreMenu.getByRole("menuitem", { name: label })).toHaveCount(0);
  }
  await editor.click();
  await expect(moreMenu).toHaveCount(0);

  await host.evaluate((element) => {
    element.style.width = "320px";
  });
  await expect(toolbar).toHaveAttribute(
    "data-editor-density",
    "compact",
  );
  const narrowMetrics = await toolbar.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    itemTops: [
      ...element.querySelectorAll<HTMLElement>(
        ".top-bar-heading-button, .top-bar-item",
      ),
    ].filter((item) => getComputedStyle(item).display !== "none")
      .map((item) => item.offsetTop),
  }));
  expect(
    Math.max(...narrowMetrics.itemTops) - Math.min(...narrowMetrics.itemTops),
  ).toBeLessThanOrEqual(4);
  expect(narrowMetrics.scrollWidth).toBeLessThanOrEqual(narrowMetrics.clientWidth + 1);
  await expect(toolbar.getByRole("button", { name: "更多" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "正文草稿" })).not.toBeVisible();
  const narrowDensity = await toolbar.getAttribute("data-editor-density");
  if (narrowDensity === "compact") {
    await expect(toolbar.getByRole("button", { name: "删除线" })).not.toBeVisible();
  } else {
    await expect(toolbar.getByRole("button", { name: "删除线" })).toBeVisible();
  }
  await moreButton.click();
  await expect(moreMenu.getByRole("menuitem", { name: "骰子" })).toBeVisible();
  await expectMenuTethered(moreButton, moreMenu);
  await editor.click();
  await expect(moreMenu).toHaveCount(0);
  const headingButton = toolbar.locator(".top-bar-heading-button");
  await headingButton.click();
  const headingMenu = page.getByRole("dialog", { name: "正文样式" });
  await expect(headingMenu).toBeVisible();
  await expect.poll(async () => {
    const triggerBox = await headingButton.boundingBox();
    const popupBox = await headingMenu.boundingBox();
    if (!triggerBox || !popupBox) return 999;
    const below = popupBox.y - triggerBox.y - triggerBox.height;
    const above = triggerBox.y - popupBox.y - popupBox.height;
    return Math.min(Math.abs(below - 6), Math.abs(above - 6));
  }).toBeLessThanOrEqual(1);
  const menuBox = await headingMenu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox!.x).toBeGreaterThanOrEqual(8);
  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(
    (await page.evaluate(() => window.innerWidth)) - 8,
  );
  await headingButton.click();
  await expect(headingMenu).toHaveCount(0);
  await host.evaluate((element) => {
    element.style.width = "";
  });
  await expect(toolbar).toHaveAttribute("data-editor-density", "expanded");

  await editor.fill("分隔线前");
  await toolbar.getByRole("button", { name: "分隔线" }).click();
  const editorDivider = editor.locator("hr").first();
  await expect(editorDivider).toBeVisible();
  await editorDivider.click();
  await expect(editorDivider).toHaveClass(/\bProseMirror-selectednode\b/u);

  const selectedDivider = await readEditorDividerMetrics(editorDivider);
  expect(selectedDivider.selected).toBe(true);
  expect(selectedDivider.widthRatio).toBeCloseTo(0.5, 2);
  expect(selectedDivider.paddingTop).toBe(0);
  expect(selectedDivider.paddingBottom).toBe(0);
  expect(selectedDivider.height).toBe(5);
  expect(selectedDivider.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(selectedDivider.lineHeight).toBe(1);
  expect(selectedDivider.markerHeight).toBe(5);
  expect(selectedDivider.lineTop).toBeCloseTo(selectedDivider.markerTop, 3);

  const trailingParagraph = editor.locator("hr + p");
  await expect(trailingParagraph).toHaveCount(1);
  await trailingParagraph.click();
  await page.keyboard.type("分隔线后");
  await expect(trailingParagraph).toHaveText("分隔线后");
  await expect(editorDivider).not.toHaveClass(/\bProseMirror-selectednode\b/u);

  const editingBelowDivider = await readEditorDividerMetrics(editorDivider);
  expect(editingBelowDivider.selected).toBe(false);
  expect(editingBelowDivider.widthRatio).toBeCloseTo(0.5, 2);
  expect(editingBelowDivider.lineTop).toBeCloseTo(
    editingBelowDivider.markerTop,
    3,
  );
  expect(editingBelowDivider.lineTop).toBeCloseTo(selectedDivider.lineTop, 3);
  expect(editingBelowDivider.markerTop).toBeCloseTo(selectedDivider.markerTop, 3);

  await editor.fill("需要删除的文字");
  await editor.selectText();
  const strikethroughButton = toolbar.getByRole("button", { name: "删除线" });
  await strikethroughButton.click();
  await expect(editor.locator("del")).toHaveText("需要删除的文字");
  await strikethroughButton.click();
  await expect(editor.locator("del")).toHaveCount(0);

  await editor.click();
  await editor.fill("玛利亚发财的概率：");
  const diceButton = toolbar.getByRole("button", { name: "骰子", exact: true });
  const popover = page.getByRole("dialog", { name: "插入骰子" });
  const quantity = popover.getByLabel("骰子数");
  const sides = popover.getByLabel("面数", { exact: true });
  const modifier = popover.getByLabel("修正");
  await styleButton.focus();
  await reachWithArrows(toolbar, toolbar.getByRole("button", { name: "链接", exact: true }));
  await page.keyboard.press("Home");
  await expect(styleButton).toBeFocused();
  await reachWithArrows(toolbar, diceButton);
  await page.keyboard.press("Space");
  await expect(quantity).toBeFocused();
  await page.keyboard.type("9");
  await expect(quantity).toHaveValue("9");
  await sides.fill("8");
  await sides.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(editor).toBeFocused();

  await diceButton.click();
  await expect(quantity).toHaveValue("1");
  await expect(sides).toHaveValue("20");
  await quantity.fill("01");
  await popover.getByRole("button", { name: "d100" }).click();
  await expect(quantity).toHaveValue("01");
  await modifier.fill("");
  await expect(popover.getByText("1d100 = ?")).toBeVisible();
  await popover.getByRole("button", { name: "插入", exact: true }).click();
  const inserted = editor.getByRole("note", { name: "骰子 1d100，待掷" });
  await expect(inserted).toHaveText("1d100 = ?");
  const nodeId = await inserted.getAttribute("data-node-id");
  expect(nodeId).toMatch(/^[0-9a-f-]{36}$/u);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor).toHaveText("玛利亚发财的概率：");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(inserted).toHaveAttribute("data-node-id", nodeId!);
  await diceButton.click();
  await expect(quantity).toHaveValue("1");
  await expect(sides).toHaveValue("100");
  await expect(modifier).toHaveValue("0");
  await popover.getByRole("button", { name: "取消" }).click();

  await page.getByRole("button", { name: "正文草稿" }).click();
  const draftPanel = page.getByRole("region", { name: "正文草稿" });
  await expect(draftPanel).toBeVisible();
  await expect(draftPanel).toContainText("浏览器内的正文草稿");
  await draftPanel.scrollIntoViewIfNeeded();
  const autoSaveSwitch = draftPanel.getByRole("switch", { name: "自动保存到草稿 1" });
  const switchGeometry = await autoSaveSwitch.evaluate((track) => {
    const thumb = track.querySelector<HTMLElement>(
      '[data-slot="content-drafts-autosave-thumb"]',
    );
    const trackRect = track.getBoundingClientRect();
    const thumbRect = thumb!.getBoundingClientRect();
    return {
      leftGap: thumbRect.left - trackRect.left,
      topGap: thumbRect.top - trackRect.top,
      bottomGap: trackRect.bottom - thumbRect.bottom,
    };
  });
  expect(switchGeometry.leftGap).toBeCloseTo(2, 0);
  expect(switchGeometry.topGap).toBeCloseTo(2, 0);
  expect(switchGeometry.bottomGap).toBeCloseTo(2, 0);
  expect(await draftPanel.evaluate((element) => getComputedStyle(element).position)).not.toBe("fixed");
  await expect(page.getByRole("dialog", { name: "正文草稿" })).toHaveCount(0);
  await page.getByRole("button", { name: "收起正文草稿" }).click();
  await expect(draftPanel).toHaveCount(0);
  await expect(editor).toBeVisible();

  await page.getByLabel("主题帖标题").fill("骰子发布载荷测试");
  await page.getByRole("button", { name: "发布", exact: true }).click();
  await expect.poll(() => submittedBody).toMatch(
    /^玛利亚发财的概率：\[\[dice:v1:[0-9a-f-]{36}:1d100\]\]$/u,
  );
  expect(submittedBody).toBe(`玛利亚发财的概率：[[dice:v1:${nodeId}:1d100]]`);
  expect(submittedBody).not.toContain("\\[\\[dice:v1:");
});
