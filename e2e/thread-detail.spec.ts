import { test } from "./fixtures/typography";
import { insertTestEditorImage } from "./fixtures/media";
import { expect, type Page } from "@playwright/test";
import { getPostDiscussionHref } from "../src/lib/post-navigation";
import { loginAsE2eUser, openFreshThreadDraft } from "./fixtures/auth";

// 固定可见的导航未读徽标，回归字数断言不得误选其他 tabular-nums 元素。
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/notifications/unread", (route) => route.fulfill({
    json: { code: 0, message: "ok", data: { unreadCount: 1 } },
  }));
});

/** 登录并发布一个测试帖，返回详情页 */
async function loginAndCreatePublishedThread(page: import("@playwright/test").Page) {
  await loginAsE2eUser(page);
  await openFreshThreadDraft(page);

  await page.locator("#title").fill("管理面板测试帖 " + Date.now());

  const editor = page.locator(".ProseMirror");
  await editor.click();
  await editor.pressSequentially("这是管理面板测试正文。", { delay: 20 });
  // 等待字数统计更新为非 0（markdownUpdated 已触发、form.content 已写入）
  await expect(page.locator(".tabular-nums").filter({ hasText: /^\d+\/10000$/ })).toHaveText(/^[1-9]\d*\/10000$/);

  await page.getByRole("button", { name: "发布", exact: true }).click();
  // 等待跳转到详情页（threadId 由后端生成，非 create）
  await page.waitForFunction(
    () => /\/threads\/[^/]+$/.test(location.pathname) && location.pathname !== "/threads/create",
    undefined,
    { timeout: 15000 },
  );
}

/** 在详情页用 MD 编辑器发布一楼新楼层 */
async function postFloor(page: import("@playwright/test").Page, content: string) {
  await page.getByRole("button", { name: "发表回复…" }).click();
  const editor = page.locator(".milkdown-editor .ProseMirror");
  await expect(editor.first()).toBeVisible();
  await editor.first().click();
  await editor.first().pressSequentially(content, { delay: 20 });
  // 等待字数统计更新为非 0（markdownUpdated 已触发）
  await expect(page.locator(".tabular-nums").filter({ hasText: /^\d+\/10000$/ })).toHaveText(/^[1-9]\d*\/10000$/);
  await page.getByRole("button", { name: "发布", exact: true }).click();
  await expect(page.getByText("发布成功").first()).toBeVisible({ timeout: 10000 });
}

test.describe("主题帖管理面板", () => {
  test("帖主管理子贴全流程", async ({ page }) => {
    await loginAndCreatePublishedThread(page);

    // 进入管理面板
    await page.getByRole("button", { name: "更多帖子信息与操作" }).click();
    await page.getByRole("button", { name: "管理主题帖" }).click();
    await expect(page.getByText("返回帖子")).toBeVisible();
    await page.getByRole("tab", { name: /子贴内容/ }).click();
    await expect(page.locator("aside").getByRole("button", { name: "添加子贴", exact: true })).toBeVisible();

    // 添加子贴
    await page.locator("aside").getByRole("button", { name: "添加子贴", exact: true }).click();
    const subInput = page.getByPlaceholder("主帖 / 设定区 / 剧情区");
    await expect(subInput).toBeVisible();
    await subInput.fill("设定区");
    await page.getByRole("button", { name: "添加", exact: true }).click();
    await expect(page.getByText("子贴已创建").first()).toBeVisible({ timeout: 10000 });

    // 新子贴出现在目录树
    await expect(page.locator("aside").getByText("设定区")).toBeVisible({ timeout: 10000 });

    // 新建后自动选中并打开内联元数据与正文画布
    await expect(page.getByLabel("子贴标题")).toHaveValue("设定区");

    // 编辑正文并保存
    const editor = page.locator(".milkdown-editor .ProseMirror");
    await editor.click();
    await editor.pressSequentially("设定区世界观设定。", { delay: 20 });
    await expect(page.locator(".tabular-nums").filter({ hasText: /\/10000$/ })).toHaveText("9/10000");
    await page.getByRole("button", { name: "保存子贴" }).click();
    await expect(page.getByText("子贴修改已保存").first()).toBeVisible({ timeout: 10000 });

    // 删除刚创建的子贴
    await page.getByRole("button", { name: "删除子贴「设定区」" }).click();
    await page.getByRole("button", { name: "删除子贴", exact: true }).click();
    await expect(page.getByText("子贴已删除").first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator("aside").getByText("设定区")).not.toBeVisible();

    // 返回浏览
    await page.getByText("返回帖子").click();
    await page.getByRole("button", { name: "更多帖子信息与操作" }).click();
    await expect(page.getByRole("button", { name: "管理主题帖" })).toBeVisible();
  });

  test("拖拽排序子贴", async ({ page }) => {
    await loginAndCreatePublishedThread(page);

    // 进入管理面板
    await page.getByRole("button", { name: "更多帖子信息与操作" }).click();
    await page.getByRole("button", { name: "管理主题帖" }).click();
    await expect(page.getByText("返回帖子")).toBeVisible();
    await page.getByRole("tab", { name: /子贴内容/ }).click();

    const aside = page.locator("aside");

    // 添加两个非默认子贴（等待每个子贴真实出现在树中，不依赖 toast）
    for (const title of ["设定区", "剧情区"]) {
      await page.locator("aside").getByRole("button", { name: "添加子贴", exact: true }).click();
      await page.getByPlaceholder("主帖 / 设定区 / 剧情区").fill(title);
      await page.getByRole("button", { name: "添加", exact: true }).click();
      await expect(aside.getByText(title)).toBeVisible({ timeout: 10000 });
    }

    // 拖拽"设定区"到"剧情区"之后；主帖不在可排序目录中
    const handle = aside.getByRole("button", { name: "拖动子贴「设定区」排序" });
    const target = aside.getByRole("button", { name: "选择子贴「剧情区」" });
    const from = await handle.boundingBox();
    const to = await target.boundingBox();
    if (!from || !to) throw new Error("无法获取拖拽元素位置");

    const reorderResponse = page.waitForResponse(
      (res) =>
        res.url().includes("/subthreads/reorder") &&
        res.request().method() === "PUT",
      { timeout: 10000 },
    );

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
      steps: 12,
    });
    await page.mouse.up();

    // 等待 reorder 请求成功返回
    const reorderRes = await reorderResponse;
    expect(reorderRes.status()).toBe(200);

    // 树中只保留真实子贴；默认主帖继续由帖子设置页管理
    await expect(aside.getByText("主帖", { exact: true })).not.toBeVisible();
    await expect(aside.getByText("设定区")).toBeVisible();
    await expect(aside.getByText("剧情区")).toBeVisible();
  });

  test("子贴目录不提供主帖落点并支持键盘排序", async ({ page }) => {
    await loginAndCreatePublishedThread(page);

    await page.getByRole("button", { name: "更多帖子信息与操作" }).click();
    await page.getByRole("button", { name: "管理主题帖" }).click();
    await expect(page.getByText("返回帖子")).toBeVisible();
    await page.getByRole("tab", { name: /子贴内容/ }).click();

    const aside = page.locator("aside");

    // 添加两个非默认子贴
    let sourceSubthreadId = "";
    let targetSubthreadId = "";
    for (const title of ["设定区", "剧情区"]) {
      await page.locator("aside").getByRole("button", { name: "添加子贴", exact: true }).click();
      await page.getByPlaceholder("主帖 / 设定区 / 剧情区").fill(title);
      const created = page.waitForResponse((response) =>
        response.url().endsWith("/subthreads") && response.request().method() === "POST");
      await page.getByRole("button", { name: "添加", exact: true }).click();
      targetSubthreadId = (await (await created).json()).data.id;
      sourceSubthreadId ||= targetSubthreadId;
      await expect(aside.getByText(title)).toBeVisible({ timeout: 10000 });
    }

    await expect(aside.getByText("主帖", { exact: true })).not.toBeVisible();
    const reorderResponse = page.waitForResponse(
      (response) => response.url().includes("/subthreads/reorder") &&
        response.request().method() === "PUT",
    );
    // 新建子贴会在正文编辑器就绪后自动获焦，先等待该流程完成再开始键盘排序。
    await expect(page.getByRole("textbox", { name: "子贴正文", exact: true })).toBeFocused();
    const handle = aside.getByRole("button", { name: "拖动子贴「设定区」排序" });
    await handle.focus();
    await expect(handle).toBeFocused();
    await page.keyboard.press("Space");
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    // aria-pressed 先于 dnd-kit 的落点测量完成；等待首次碰撞公告后再发送移动键。
    await expect(aside.getByRole("status")).toContainText(`was moved over droppable area ${sourceSubthreadId}`);
    // 键盘传感器在启动后异步注册监听器；跨过绘制帧再验证单次方向键。
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.keyboard.press("ArrowDown");
    await expect(aside.getByRole("status")).toContainText(`was moved over droppable area ${targetSubthreadId}`);
    await page.keyboard.press("Space");
    await expect(handle).not.toHaveAttribute("aria-pressed", "true");
    expect((await reorderResponse).status()).toBe(200);
    await expect(aside.getByRole("button", { name: "选择子贴「剧情区」" })).toContainText("01");
  });
});

test.describe("已发布帖统一管理", () => {
  test("帖主在管理界面编辑标题，保存后留在管理界面", async ({ page }) => {
    await loginAndCreatePublishedThread(page);
    const threadUrl = page.url();

    // 详情页只保留统一管理入口，默认打开帖子设置页签
    await expect(page.getByRole("button", { name: "编辑" })).not.toBeVisible();
    await page.getByRole("button", { name: "更多帖子信息与操作" }).click();
    await page.getByRole("button", { name: "管理主题帖" }).click();
    await expect(page).toHaveURL(`${threadUrl}/edit`);
    await expect(page.getByRole("tab", { name: "帖子设置" })).toBeVisible();

    // 修改标题
    const titleInput = page.locator("#title");
    const newTitle = "已编辑标题 " + Date.now();
    await titleInput.fill(newTitle);

    // 保存修改
    await page.getByRole("button", { name: "保存帖子" }).click();
    await expect(page.getByText("帖子修改已保存").first()).toBeVisible({ timeout: 10000 });

    // 保存后仍在管理界面，返回帖子后显示新标题
    await expect(page).toHaveURL(`${threadUrl}/edit`);
    await page.getByRole("button", { name: "返回帖子" }).click();
    await expect(page.locator("h1")).toHaveText(newTitle, { timeout: 10000 });
  });

  test("旧编辑链接复用统一管理界面，匿名访问仍跳登录", async ({ page }) => {
    await loginAndCreatePublishedThread(page);
    const threadUrl = page.url();
    const threadId = threadUrl.split("/").pop();

    // 已发布帖旧链接进入相同管理面板
    await page.goto(`/threads/${threadId}/edit`);
    await expect(page.getByRole("tab", { name: "帖子设置" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByLabel("主题帖标题")).not.toHaveValue("");

    // 登出后访问应跳转登录
    await page.context().clearCookies();
    await page.goto(`/threads/${threadId}/edit`);
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("楼层编辑与删除", () => {
  test("编辑中浏览器后退先确认，取消保留最后输入，放弃后可前进", async ({ page }) => {
    test.setTimeout(100_000);
    await loginAndCreatePublishedThread(page);
    await postFloor(page, "第一段已发表的文字");
    await postFloor(page, "第二段已发表的文字");
    const initial = page.url();
    const sort = page.getByRole("button", { name: "楼层排序" });
    await sort.click();
    await expect(sort).toContainText("最新在前");
    await expect(page).toHaveURL((url) => url.searchParams.get("order") === "NEWEST");
    const sorted = page.url();
    const floor = page.locator('[id^="post-"]').filter({ hasText: "第二段已发表的文字" });
    await floor.getByRole("button", { name: "更多楼层操作" }).click();
    await page.getByRole("menuitem", { name: "编辑" }).click();
    const editor = page.locator(".milkdown-editor .ProseMirror");
    await expect(editor).toBeVisible();
    await editor.click();
    await editor.press("End");
    await page.keyboard.insertText("未保存的最后一字");
    await expect(editor).toContainText("未保存的最后一字");

    const dialog = page.getByRole("alertdialog", { name: "放弃未提交内容" });
    let logoutRequests = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/auth/logout") logoutRequests++;
    });
    await page.getByRole("button", { name: "退出", exact: true }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(editor).toContainText("未保存的最后一字");
    await expect(page).toHaveURL(sorted);
    expect(logoutRequests).toBe(0);

    await page.evaluate(() => history.back());
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(sorted);
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(editor).toContainText("未保存的最后一字");
    await expect(sort).toContainText("最新在前");

    await page.evaluate(() => history.back());
    await dialog.getByRole("button", { name: "放弃内容" }).click();
    await expect(page).toHaveURL(initial);
    await expect(sort).toContainText("最早在前");
    await expect(editor).toHaveCount(0);
    await expect(floor).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(sorted);
    await expect(sort).toContainText("最新在前");
    await expect(editor).toHaveCount(0);
    await expect(page.getByText("未保存的最后一字", { exact: false })).toHaveCount(0);
    expect(logoutRequests).toBe(0);
  });

  test("作者编辑楼层正文", async ({ page }) => {
    await loginAndCreatePublishedThread(page);

    // 发布一楼楼层
    await postFloor(page, "待编辑的楼层正文");

    // 找到刚发布的楼层卡片（含该正文）
    const originalFloor = page.locator('[id^="post-"]').filter({ hasText: "待编辑的楼层正文" });
    await expect(originalFloor).toHaveCount(1);
    const floorId = await originalFloor.getAttribute("id");
    expect(floorId).toBeTruthy();
    const floorCard = page.locator(`[id="${floorId}"]`);
    await expect(floorCard).toBeVisible();

    // 从卡片右上角操作菜单进入编辑
    await floorCard.getByRole("button", { name: "更多楼层操作" }).click();
    await page.getByRole("menuitem", { name: "编辑" }).click();
    const editEditor = floorCard.locator(".milkdown-editor .ProseMirror");
    await expect(editEditor).toBeVisible();
    // 全选删除后键入（fill 不触发 ProseMirror 的 markdownUpdated）
    await editEditor.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await editEditor.pressSequentially("编辑后的楼层正文", { delay: 20 });
    // 等待 markdownUpdated 异步写入编辑器内容 + React state flush
    await expect(editEditor).toContainText("编辑后的楼层正文", { timeout: 10000 });
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "保存" }).click();

    // 等待保存提示并验证新正文渲染（自动重试直到楼层列表刷新完成）
    await expect(page.getByText("已保存").first()).toBeVisible({ timeout: 10000 });
    await expect(
      page.getByText("编辑后的楼层正文").first(),
    ).toBeVisible({ timeout: 10000 });
  });

  test("作者删除楼层", async ({ page }) => {
    await loginAndCreatePublishedThread(page);

    // 发布一楼楼层（楼层均可删除，子贴正文由后端拦截）
    await postFloor(page, "待删除的楼层正文");

    const floorCard = page
      .locator('[id^="post-"]')
      .filter({ hasText: "待删除的楼层正文" });
    await expect(floorCard).toHaveCount(1);
    await expect(floorCard).toBeVisible();

    // 从卡片右上角操作菜单删除，并在站内确认框确认
    await floorCard.getByRole("button", { name: "更多楼层操作" }).click();
    await page.getByRole("menuitem", { name: "删除" }).click();
    await page.getByRole("button", { name: "删除", exact: true }).click();

    await expect(page.getByText("楼层已删除").first()).toBeVisible({ timeout: 10000 });
    await expect(
      page.locator('[id^="post-"]').filter({ hasText: "待删除的楼层正文" }),
    ).toHaveCount(0, { timeout: 10000 });
  });
});

async function openFloorDiscussion(page: Page, content: string) {
  const floor = page.locator('[id^="post-"]').filter({ hasText: content }).first();
  await expect(floor).toBeVisible();
  const postId = (await floor.getAttribute("id"))!.slice("post-".length);
  const threadId = new URL(page.url()).pathname.split("/")[2];
  await page.goto(getPostDiscussionHref(threadId, postId));
  await expect(page.getByRole("region", { name: "楼层回复，共 0 条" })).toBeVisible();
  await page.getByRole("button", { name: "发表回复…", exact: true }).click();
}

test.describe("楼中楼回复", () => {
  test("独立楼中楼编辑器上传图片后工具栏仍可见", async ({ page }) => {
    await loginAndCreatePublishedThread(page);
    await postFloor(page, "图片上传测试楼层");

    await openFloorDiscussion(page, "图片上传测试楼层");

    const imageButton = await insertTestEditorImage(page);

    await expect(page.locator(".milkdown-image-block img").first()).toBeVisible({ timeout: 45000 });
    await expect(page.locator(".milkdown-top-bar").first()).toBeVisible();
    await expect(imageButton).toBeVisible();
  });

  test("进入独立楼中楼页面并回复原楼层", async ({ page }) => {
    await loginAndCreatePublishedThread(page);

    // 发布一楼楼层
    await postFloor(page, "主楼正文");

    await openFloorDiscussion(page, "主楼正文");
    const replyEditor = page.locator(".milkdown-editor .ProseMirror").first();
    await expect(replyEditor).toBeVisible({ timeout: 10000 });

    await replyEditor.click();
    await replyEditor.pressSequentially("楼中楼回复内容", { delay: 20 });
    // 等待 markdownUpdated 写入 + React state flush（编辑器字数计数变为非 0，忽略导航未读徽标）
    await expect(page.locator(".tabular-nums").filter({ hasText: /^\d+\/10000$/ })).toHaveText(/^[1-9]\d*\/10000$/);
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "回复", exact: true }).click();

    // 等待回复成功 + 回复内容渲染
    await expect(page.getByText("回复成功").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("楼中楼回复内容").first()).toBeVisible({ timeout: 10000 });

    // 独立讨论页回复数更新为 1
    await expect(page.getByRole("region", { name: "楼层回复，共 1 条" })).toBeVisible({ timeout: 10000 });
  });
});


test("主题帖临时回复跨目标、收起与独立楼中楼导航续写", async ({ page }) => {
  test.setTimeout(120000);
  await loginAndCreatePublishedThread(page);
  await postFloor(page, "临时稿目标甲");
  await postFloor(page, "临时稿目标乙");
  await page.getByRole("button", { name: "发表回复…", exact: true }).click();
  const floatingEditor = page.getByRole("textbox", { name: "楼层正文", exact: true });
  await expect(floatingEditor).toBeVisible();
  expect(await page.getByText("请先完成或移除音频上传", { exact: true }).count()).toBe(0);
  const floatingBorder = page.getByRole("separator", { name: "调整编辑器高度" });
  await expect(floatingBorder).toHaveAttribute("data-resize-edge", "top");
  await expect(floatingBorder.locator("svg")).toHaveCount(0);
  const floatingBefore = (await floatingEditor.boundingBox())!;
  const borderBox = (await floatingBorder.boundingBox())!;
  await page.mouse.move(borderBox.x + borderBox.width / 2, borderBox.y + borderBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(borderBox.x + borderBox.width / 2, borderBox.y + borderBox.height / 2 - 120, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await floatingEditor.boundingBox())!.height).toBeGreaterThan(floatingBefore.height + 100);
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  await expect(floatingEditor).toHaveCount(0);
  const floorA = page.locator('[id^="post-"]').filter({ hasText: "临时稿目标甲" }).first();
  const floorB = page.locator('[id^="post-"]').filter({ hasText: "临时稿目标乙" }).first();
  const targetB = (await floorB.getAttribute("id"))!.slice("post-".length);
  await floorA.getByRole("button", { name: "回复", exact: true }).click();
  await page.getByRole("textbox", { name: "回复正文", exact: true }).fill("在甲楼写到一半");
  const resizableEditor = page.getByRole("textbox", { name: "回复正文", exact: true });
  const beforeResize = await resizableEditor.boundingBox();
  const handle = page.getByRole("separator", { name: "调整编辑器高度" });
  await handle.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const handleBox = (await handle.boundingBox())!;
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2 + 160, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await resizableEditor.boundingBox())!.height).toBeGreaterThan(beforeResize!.height + 140);
  await expect(resizableEditor).toHaveText("在甲楼写到一半");
  const status = page.locator('[data-slot="milkdown-editor-footer-status"]');
  await expect(status.getByRole("button", { name: "回复", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "收起", exact: true })).toHaveCount(0);
  await floorB.getByRole("button", { name: "回复", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "回复正文", exact: true })).toHaveText("在甲楼写到一半");
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  await floorB.getByRole("button", { name: "回复", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "回复正文", exact: true })).toHaveText("在甲楼写到一半");
  const sent = page.waitForRequest((request) => request.method() === "POST" && /\/subthreads\/[^/]+\/posts$/.test(new URL(request.url()).pathname));
  await floorB.getByRole("button", { name: "回复", exact: true }).last().click();
  expect((await sent).postDataJSON()).toMatchObject({ content: "在甲楼写到一半", parentPostId: targetB, replyToPostId: targetB });
  await expect(page.getByText("回复成功").first()).toBeVisible();
  const discussionLink = floorB.getByRole("link", { name: /展开楼中楼/ });
  await expect(discussionLink).toBeVisible();
  await floorA.getByRole("button", { name: "回复", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "回复正文", exact: true });
  await expect(editor).toBeEmpty();
  // 不等待字数/120ms 快照，在同一浏览器任务中输入并点击真实 Next Link。
  const href = await discussionLink.getAttribute("href");
  await editor.evaluate((element, target) => {
    element.focus();
    document.execCommand("insertText", false, "最后一段立即切页");
    const link = Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).find((item) => item.getAttribute("href") === target);
    if (!link) throw new Error("缺少独立楼中楼链接");
    link.click();
  }, href);
  await page.waitForURL((url) => url.pathname.endsWith(`/posts/${targetB}/replies`));
  await page.getByRole("button", { name: "发表回复…", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "回复正文", exact: true })).toHaveText("最后一段立即切页");
});
