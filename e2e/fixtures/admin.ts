import { expect, type Page } from "@playwright/test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
  privateJSON,
  readAdminFixtures,
  requireIsolationRunner,
} from "../../scripts/e2e-isolation-gate.mjs";
type AdminRole = "ADMIN" | "SUPER_ADMIN";
export async function loginIsolatedAdmin(page: Page, path: string, role: AdminRole = "ADMIN") {
  const run = await requireIsolationRunner(),
    fixture = readAdminFixtures(run),
    account = fixture.accounts.find(
      (item: { role: string }) => item.role === role,
    )!;
  const before = new Set(readdirSync(fixture.mailboxPath));
  try {
    await page.goto(path);
    await page.getByLabel("账号", { exact: true }).fill(account.email);
    await page.getByLabel("密码", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "继续", exact: true }).click();
    await page.getByLabel("6 位验证码").waitFor();
    const code = await readCode(fixture.mailboxPath, account.email, before);
    await page.getByLabel("6 位验证码").fill(code);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByRole("navigation", { name: "管理功能" }).waitFor();
  } catch {
    throw new Error("本轮管理员登录失败（敏感诊断已隐藏）");
  }
}
async function readCode(mailbox: string, email: string, before: Set<string>) {
  let code: string | undefined;
  await expect
    .poll(() => {
      for (const name of readdirSync(mailbox).filter(
        (name) => !before.has(name),
      )) {
        const mail = privateJSON(join(mailbox, name));
        if (mail.to === email)
          code = String(mail.html).match(/>([0-9]{6})</)?.[1];
      }
      return Boolean(code);
    })
    .toBe(true);
  return code!;
}
export async function elevateIsolatedAdmin(page: Page, role: AdminRole = "ADMIN") {
  const run = await requireIsolationRunner(),
    fixture = readAdminFixtures(run),
    account = fixture.accounts.find(
      (item: { role: string }) => item.role === role,
    )!,
    before = new Set(readdirSync(fixture.mailboxPath));
  const send = page.getByRole("button", { name: "发送邮箱验证码", exact: true });
  if (!(await send.isVisible())) return;

  const challenge = async () => {
    const [response] = await Promise.all([
      page.waitForResponse(res => res.request().method() === "POST"
        && new URL(res.url()).pathname === "/api/v1/admin/auth/step-up/challenge"),
      send.click(),
    ]);
    return response;
  };
  let phase = "申请验证码";
  try {
    let issued = await challenge();
    // 同一出口每分钟限一次。仅在明确限流后按服务端要求等候，再申请一次，不重放凭据。
    if (issued.status() === 429) {
      phase = "限流冷却";
      const seconds = Number(await issued.headerValue("retry-after"));
      if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 60) throw new Error();
      const notice = page.getByRole("alert").filter({ hasText: /\d{2}:\d{2}:\d{2} 后可发送/ });
      await expect(notice).toBeVisible();
      await expect(send).toBeDisabled();
      await expect(send).toBeEnabled({ timeout: (seconds + 5) * 1000 });
      await expect(notice).toHaveCount(0);
      issued = await challenge();
    }
    if (!issued.ok()) {
      phase = `申请验证码 ${issued.status()}`;
      throw new Error();
    }
    phase = "接收邮件";
    await page.getByLabel("邮箱验证码", { exact: true })
      .fill(await readCode(fixture.mailboxPath, account.email, before));
    phase = "确认验证码";
    await page.getByRole("button", { name: "确认验证码", exact: true }).click();
  } catch {
    throw new Error(`本轮管理员提权失败（${phase}，敏感诊断已隐藏）`);
  }
}
