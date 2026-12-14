import { expect, type Page } from "@playwright/test";
import { test } from "./fixtures/isolation";
import { elevateIsolatedAdmin, loginIsolatedAdmin } from "./fixtures/admin";
import { readAdminFixtures, requireIsolationRunner } from "../scripts/e2e-isolation-gate.mjs";

test.use({ trace: "off", screenshot: "off", video: "off", timezoneId: "Asia/Shanghai" });

async function loginAsReporter(page: Page) {
  const fixtures = readAdminFixtures(await requireIsolationRunner());
  const reporter = fixtures.accounts.find((item: { role: string }) => item.role === "SUPER_ADMIN");
  try {
    await page.goto("/login");
    await page.getByLabel("邮箱或用户名").fill(reporter.email);
    await page.getByLabel("密码", { exact: true }).fill(reporter.password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.waitForURL("/");
  } catch { throw new Error("隔离举报人登录失败，敏感诊断已隐藏"); }
}

test("用户举报、案件暂停、受限登录申诉、站务撤销和恢复普通登录", async ({
  page, browser, isolationNetwork,
}) => {
  test.setTimeout(180_000);
  const run = await requireIsolationRunner();
  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL, proxy: { server: isolationNetwork.origin },
    serviceWorkers: "block", timezoneId: "Asia/Shanghai",
  });
  const admin = await context.newPage();
  const userId = run.credentials.E2E_USER_ID;
  const detailURL = "/station/users/" + encodeURIComponent(userId);
  const caseDetail = "隔离举报复核 " + Date.now();
  const explanation = "公开决定说明 " + Date.now();
  const statement = "请重新核实该内容的上下文 " + Date.now();
  const review = "重新核实，撤销原决定。";
  let suspended = false;
  try {
    const reporter = await context.newPage();
    await loginAsReporter(reporter);
    await reporter.goto("/report?targetType=USER&targetId=" + encodeURIComponent(userId));
    await reporter.getByLabel("补充说明").fill(caseDetail);
    const report = reporter.waitForResponse(result =>
      result.request().method() === "POST" && new URL(result.url()).pathname === "/api/v1/reports");
    await reporter.getByRole("button", { name: "提交举报" }).click();
    expect((await report).ok()).toBe(true);
    await reporter.close();

    await loginIsolatedAdmin(admin, "/station/cases");
    await admin.getByRole("row").filter({ hasText: caseDetail }).getByRole("button", { name: "处理" }).click();
    const dialog = admin.getByRole("dialog", { name: "用户治理案件" });
    await dialog.getByRole("combobox", { name: "处置动作" }).click();
    await admin.getByRole("option", { name: "暂停账号" }).click();
    await dialog.getByLabel("暂停至").fill(new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 16));
    await dialog.getByLabel("公开说明").fill(explanation);
    const resolve = admin.waitForResponse(result =>
      result.request().method() === "POST" && /^\/api\/v1\/admin\/cases\/[^/]+\/resolve$/.test(new URL(result.url()).pathname));
    await dialog.getByRole("button", { name: "确认并结案" }).click();
    suspended = (await resolve).ok();
    expect(suspended).toBe(true);
    await admin.goto(detailURL);
    await expect(admin.getByText(explanation, { exact: true })).toBeVisible();

    let issues = 0;
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/v1/moderation/appeal-token") issues++;
    });
    await page.goto("/login");
    try {
      await page.getByLabel("邮箱或用户名").fill(run.credentials.E2E_EMAIL);
      await page.getByLabel("密码", { exact: true }).fill(run.credentials.E2E_PASSWORD);
    } catch { throw new Error("本轮受限用户填写失败，敏感诊断已隐藏"); }
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByRole("button", { name: "查看决定与申诉" }).click();
    expect(issues).toBe(0);
    const password = page.getByLabel("再次输入密码");
    expect((await password.inputValue()).length).toBe(0);
    try { await password.fill(run.credentials.E2E_PASSWORD); }
    catch { throw new Error("申诉重新核验输入失败，敏感诊断已隐藏"); }
    await page.getByRole("button", { name: "核验并查看决定" }).click();
    const decision = page.getByRole("article").filter({ hasText: explanation });
    await decision.getByLabel("申诉理由").fill(statement);
    await decision.getByRole("button", { name: "提交申诉" }).click();
    await expect(decision.getByText("待复核", { exact: true })).toBeVisible();
    expect(issues).toBe(1);

    await admin.goto("/station/appeals");
    await admin.getByRole("row").filter({ hasText: statement }).getByRole("button", { name: "复核" }).click();
    await admin.getByRole("button", { name: "发送邮箱验证码", exact: true }).or(admin.getByLabel("复核意见")).first().waitFor();
    await elevateIsolatedAdmin(admin);
    await admin.getByLabel("复核意见").fill(review);
    await admin.getByRole("button", { name: "推翻并撤销处置" }).click();
    const outcome = admin.waitForResponse(result =>
      result.request().method() === "POST" && /^\/api\/v1\/admin\/appeals\/[^/]+\/resolve$/.test(new URL(result.url()).pathname));
    await admin.getByRole("alertdialog").getByRole("button", { name: "确认撤销" }).click();
    expect((await outcome).ok()).toBe(true);
    suspended = false;
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await expect(decision.getByText(review, { exact: false })).toBeVisible();
    await expect(decision.getByRole("button", { name: "提交申诉" })).toHaveCount(0);
    expect(issues).toBe(1);
    await page.getByRole("button", { name: "返回登录" }).click();
    try { await page.getByLabel("密码", { exact: true }).fill(run.credentials.E2E_PASSWORD); }
    catch { throw new Error("恢复登录输入失败，敏感诊断已隐藏"); }
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.waitForURL("/");
  } finally {
    try {
      if (suspended) {
        // 同轮其他验收共用一个普通用户；断言中断时经真实站务流程恢复，runner 最终销毁整轮资源。
        await admin.goto(detailURL);
        await admin.getByRole("button", { name: "修改状态" }).click();
        await admin.getByLabel("解除理由").fill("本轮隔离验收恢复初始账号状态");
        await admin.getByRole("button", { name: "解除处罚" }).click();
        await admin.getByRole("alertdialog").getByRole("button", { name: "确认解除" }).click();
        await expect(admin.getByRole("dialog")).toHaveCount(0);
      }
    } finally { await context.close(); }
  }
});
