import { AdminStepUpLimit } from "@/api/admin-step-up-limit";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HighRiskGate } from "./high-risk-gate";

const calls = vi.hoisted(() => ({ challenge: vi.fn(), verify: vi.fn(), session: vi.fn() }));
vi.mock("@/api/hooks/use-admin", () => ({
  useAdminSession: calls.session,
  useAdminStepUp: () => ({
    challenge: { mutateAsync: calls.challenge, isPending: false },
    verify: { mutateAsync: calls.verify, isPending: false, reset: vi.fn() },
  }),
}));

const state = (role = "ADMIN", elevatedUntil?: string) => ({
  sessionStatus: "authenticated",
  data: { user: { role, id: "admin" }, session: { elevatedUntil } },
});
const renderGate = (superOnly = false) => render(<HighRiskGate superOnly={superOnly}>站务表单</HighRiskGate>);
const action = (name: string) => screen.getByRole("button", { name });
const codeField = () => screen.getByLabelText("邮箱验证码");
const enter = (code: string) => fireEvent.change(codeField(), { target: { value: code } });

beforeEach(() => {
  vi.resetAllMocks();
  calls.session.mockReturnValue(state());
  calls.challenge.mockResolvedValue({ challengeId: "fresh", expiresIn: 600 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("高风险验证", () => {
  it("普通管理员直接打开超级管理员入口也不发送验证码，已有升阶不能绕过角色", () => {
    calls.session.mockReturnValue(state("ADMIN", new Date(Date.now() + 60_000).toISOString()));
    renderGate(true);
    expect(screen.getByText("仅超级管理员可访问")).toBeInTheDocument();
    expect(screen.queryByText("站务表单")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(calls.challenge).not.toHaveBeenCalled();
  });

  it("本地到期后收起操作，无需刷新或后台轮询", () => {
    vi.useFakeTimers();
    calls.session.mockReturnValue(state("SUPER_ADMIN", new Date(Date.now() + 800).toISOString()));
    renderGate(true);
    expect(screen.getByText("站务表单")).toBeVisible();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByText("站务表单")).toBeNull();
    expect(action("发送邮箱验证码")).toBeEnabled();
    expect(calls.challenge).not.toHaveBeenCalled();
  });

  it("首次发送失败可恢复，重发后清空旧验证码；校验错误不暴露内部信息", async () => {
    calls.challenge.mockRejectedValueOnce(new Error("internal")).mockResolvedValueOnce({ challengeId: "old", expiresIn: 600 });
    calls.verify.mockRejectedValueOnce(new Error("internal"));
    renderGate();
    fireEvent.click(action("发送邮箱验证码"));
    expect(await screen.findByRole("alert")).toHaveTextContent("发送失败");
    fireEvent.click(action("发送邮箱验证码"));
    await screen.findByLabelText("邮箱验证码");
    enter("123");
    fireEvent.click(action("确认验证码"));
    await screen.findByText("请输入 6 位数字验证码");
    expect(calls.verify).not.toHaveBeenCalled();
    fireEvent.click(action("重新发送"));
    await waitFor(() => expect(codeField()).toHaveValue(""));
    enter("123456");
    fireEvent.click(action("确认验证码"));
    await screen.findByText("验证码无效或已过期");
    expect(screen.queryByText("internal")).toBeNull();
    expect(calls.verify).toHaveBeenCalledWith({ challengeId: "fresh", code: "123456" });
    expect(codeField()).toHaveValue("");
  });

  it("升阶邮件限流提示本地时刻，到期解锁且必须手动再发", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 5, 12, 33, 55));
    calls.challenge.mockRejectedValueOnce(new AdminStepUpLimit("12"));
    renderGate();
    await act(async () => { fireEvent.click(action("发送邮箱验证码")); });
    expect(screen.getByRole("alert")).toHaveTextContent("12:34:07 后可发送");
    expect(action("发送邮箱验证码")).toBeDisabled();
    act(() => vi.advanceTimersByTime(11_999));
    expect(action("发送邮箱验证码")).toBeDisabled();
    act(() => vi.advanceTimersByTime(2));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(action("发送邮箱验证码")).toBeEnabled();
    expect(calls.challenge).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(action("发送邮箱验证码")); });
    expect(codeField()).toBeVisible();
    expect(calls.challenge).toHaveBeenCalledTimes(2);
  });

  it("重发冷却不阻断现有验证码，确认冷却独立计时", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 16, 11, 20, 0));
    renderGate();
    await act(async () => { fireEvent.click(action("发送邮箱验证码")); });
    enter("123456");
    calls.challenge.mockRejectedValueOnce(new AdminStepUpLimit("60"));
    await act(async () => { fireEvent.click(action("重新发送")); });
    expect(action("重新发送")).toBeDisabled();
    expect(action("确认验证码")).toBeEnabled();
    expect(codeField()).toHaveValue("123456");
    calls.verify.mockRejectedValueOnce(new AdminStepUpLimit("2"));
    await act(async () => { fireEvent.click(action("确认验证码")); });
    expect(calls.verify).toHaveBeenCalledWith({ challengeId: "fresh", code: "123456" });
    expect(action("确认验证码")).toBeDisabled();
    expect(screen.getByText("11:20:02 后可确认")).toBeVisible();
    act(() => vi.advanceTimersByTime(2_001));
    expect(action("确认验证码")).toBeEnabled();
    expect(action("重新发送")).toBeDisabled();
    expect(calls.verify).toHaveBeenCalledTimes(1);
  });

  it.each([null, "", "0", "-1", "1.5", "1e1", "61", "57883", "unknown"])(
    "无效等待时间沿用短提示且不锁按钮 %s", async value => {
      calls.challenge.mockRejectedValueOnce(new AdminStepUpLimit(value));
      renderGate();
      fireEvent.click(action("发送邮箱验证码"));
      expect(await screen.findByRole("alert")).toHaveTextContent("请求过于频繁，请稍后再试");
      expect(action("发送邮箱验证码")).toBeEnabled();
    },
  );

  it("快速重复验证只提交一次，验证期间不能重发", async () => {
    calls.verify.mockReturnValue(new Promise(() => {}));
    renderGate();
    fireEvent.click(action("发送邮箱验证码"));
    await screen.findByLabelText("邮箱验证码");
    enter("123456");
    const form = codeField().closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(calls.verify).toHaveBeenCalled());
    expect(calls.verify).toHaveBeenCalledTimes(1);
    expect(action("重新发送")).toBeDisabled();
  });
});
