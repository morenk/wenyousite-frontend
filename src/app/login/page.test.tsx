import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "./page";
import { clearAuthSession, setAuthSession } from "@/lib/auth-store";

const calls = vi.hoisted(() => ({ login: vi.fn(), replace: vi.fn(), reset: vi.fn(), set: vi.fn(), get: vi.fn(), post: vi.fn(), notify: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: { GET: calls.get, POST: calls.post } }));
vi.mock("@/api/hooks/use-login", () => ({ useLogin: () => ({ mutateAsync: calls.login, reset: calls.reset }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: calls.replace }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ setAuth: calls.set }) }));
vi.mock("@/components/auth/auth-page-shell", () => ({
  AuthPageShell: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) => (
    <section><h1>{title}</h1>{children}{footer}</section>
  ),
}));
vi.mock("sonner", () => ({ toast: { error: calls.notify, success: calls.notify } }));

const decision = {
  id: "case1", targetType: "USER", targetId: "target", action: "SUSPEND_USER", policyCode: "SPAM",
  publicExplanation: "仅提供公开决定", active: true, createdAt: "2026-10-12T09:30:00Z", appeal: null,
};
const statement = "请重新查看背景和完整材料。";
const response = (data: unknown) => ({ data: { data }, response: { status: 200 } });
const verifyResponse = () => response({ appealToken: "appeal-only", expiresAt: new Date(Date.now() + 60_000).toISOString() });

beforeEach(() => {
  vi.resetAllMocks();
  clearAuthSession({ announce: false });
  sessionStorage.clear();
  localStorage.clear();
  calls.get.mockResolvedValue(response([decision]));
});
afterEach(() => { cleanup(); vi.useRealTimers(); clearAuthSession({ announce: false }); });
const click = (label: string) => fireEvent.click(screen.getByRole("button", { name: label }));
const input = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function restricted(code = 40108) {
  calls.login.mockRejectedValueOnce({ code });
  render(<LoginPage />);
  input("邮箱或用户名", "小河");
  input("密码", "login-input");
  click("登录");
  expect(await screen.findByText(code === 40108 ? "账号已暂停" : "账号已封禁")).toBeInTheDocument();
  expect(screen.getByLabelText("密码")).toHaveValue("");
  expect(calls.post).not.toHaveBeenCalled();
  click("查看决定与申诉");
  expect(screen.getByLabelText("再次输入密码")).toHaveValue("");
  expect(calls.post).not.toHaveBeenCalled();
}

function verify() {
  input("再次输入密码", "fresh-input");
  click("核验并查看决定");
}

describe("受限账号主动申诉", () => {
  it.each([40108, 40109])("状态 %s 时不会重放密码，新核验不触发普通登录，提交后展示复核结果", async (code) => {
    await restricted(code);
    calls.post.mockResolvedValueOnce(verifyResponse()).mockResolvedValueOnce(response({
      id: "appeal", status: "PENDING", statement, createdAt: decision.createdAt,
    }));
    verify();
    await screen.findByText(decision.publicExplanation);
    expect(calls.post).toHaveBeenCalledWith("/api/v1/moderation/appeal-token", expect.objectContaining({
      body: { account: "小河", password: "fresh-input" }, credentials: "omit",
    }));
    expect(calls.get).toHaveBeenCalledWith("/api/v1/moderation/decisions/mine", expect.objectContaining({
      headers: { Authorization: "Bearer appeal-only" }, credentials: "omit",
    }));
    input("申诉理由", statement);
    const form = screen.getByLabelText("申诉理由").closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(await screen.findByText("待复核")).toBeInTheDocument();
    expect(calls.post).toHaveBeenCalledTimes(2);
    expect(calls.post).toHaveBeenLastCalledWith("/api/v1/moderation/appeals", expect.objectContaining({
      body: { decisionId: "case1", statement }, headers: { Authorization: "Bearer appeal-only" }, credentials: "omit",
    }));
    expect(screen.queryByText("提交申诉")).toBeNull();
    calls.get.mockResolvedValueOnce(response([{ ...decision, active: false, appeal: {
      id: "appeal", status: "OVERTURNED", statement, createdAt: decision.createdAt, handledNote: "复核无误",
    } }]));
    click("刷新");
    expect(await screen.findByText(/复核无误/)).toBeInTheDocument();
    expect(calls.set).not.toHaveBeenCalled();
    expect(calls.replace).not.toHaveBeenCalled();
    expect(calls.login).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length + localStorage.length).toBe(0);
    click("返回登录");
    expect(screen.queryByText(decision.publicExplanation)).toBeNull();
    expect(screen.getByLabelText("密码")).toHaveValue("");
  });

  it("并发提交只核验一次，已在其他页面提交的申诉自动取回且不重复提交", async () => {
    await restricted();
    calls.post.mockResolvedValueOnce(verifyResponse());
    verify();
    click("核验并查看决定");
    await screen.findByText(decision.publicExplanation);
    expect(calls.post).toHaveBeenCalledTimes(1);
    calls.post.mockResolvedValueOnce({ response: { status: 409 }, error: { code: 40921 } });
    calls.get.mockResolvedValueOnce(response([{ ...decision, appeal: {
      id: "existing", status: "PENDING", statement: "原有的已提交申诉", createdAt: decision.createdAt,
    } }]));
    input("申诉理由", statement);
    click("提交申诉");
    await screen.findByText("原有的已提交申诉");
    expect(screen.queryByText("提交申诉")).toBeNull();
    expect(calls.post).toHaveBeenCalledTimes(2);
    expect(calls.notify).not.toHaveBeenCalled();
  });

  it("核验失败、空记录和令牌过期可恢复，不能提交旧身份陈述", async () => {
    await restricted();
    calls.post.mockResolvedValueOnce({ error: { code: 40100, message: "internal" } }).mockResolvedValueOnce(verifyResponse());
    calls.get.mockResolvedValueOnce(response([]));
    verify();
    expect(await screen.findByText("核验失败，请检查账号和密码")).toBeInTheDocument();
    expect(screen.queryByText(/internal/)).toBeNull();
    verify();
    expect(await screen.findByText("近 30 天没有治理决定")).toBeInTheDocument();
    click("刷新");
    await screen.findByText(decision.publicExplanation);
    calls.post.mockResolvedValueOnce({ response: { status: 401 }, error: { code: 40120 } });
    input("申诉理由", statement);
    click("提交申诉");
    await screen.findByText("申诉核验已失效，请重新核验");
    expect(screen.queryByText(decision.publicExplanation)).toBeNull();
    expect(screen.getByLabelText("再次输入密码")).toHaveValue("");
    expect(calls.post).toHaveBeenCalledTimes(3);
  });

  it("身份变化后清除旧页面，迟到的响应不能带回前一账号的决定", async () => {
    await restricted();
    calls.post.mockResolvedValueOnce(verifyResponse());
    let finish!: (value: unknown) => void;
    calls.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    verify();
    await waitFor(() => expect(calls.get).toHaveBeenCalledOnce());
    const signal = calls.get.mock.calls[0][1].signal;
    act(() => setAuthSession({ id: "u2", email: "u2@example.test", role: "USER", username: "另一用户", avatar: null }, "normal"));
    expect(signal.aborted).toBe(true);
    await act(async () => finish(response([decision])));
    expect(screen.queryByText(decision.publicExplanation)).toBeNull();
    expect(screen.getByText("登录账号已变化，请重新核验")).toBeInTheDocument();
  });

  it("主动刷新保留已输入的申诉理由，刷新失败时不能提交过期状态", async () => {
    await restricted();
    calls.post.mockResolvedValueOnce(verifyResponse());
    verify();
    await screen.findByText(decision.publicExplanation);
    input("申诉理由", statement);
    calls.get.mockRejectedValueOnce(new Error("internal"));
    click("刷新");
    await screen.findByText("重试");
    expect(screen.getByLabelText("申诉理由")).toHaveValue(statement);
    expect(screen.getByRole("button", { name: "提交申诉" })).toBeDisabled();
    click("重试");
    await waitFor(() => expect(screen.getByRole("button", { name: "提交申诉" })).toBeEnabled());
    expect(screen.getByLabelText("申诉理由")).toHaveValue(statement);
    click("返回登录");
  });

  it("专用接口读取失败可主动重试，不重发密码，切换账号立即卸载", async () => {
    await restricted();
    calls.post.mockResolvedValueOnce(verifyResponse());
    calls.get.mockRejectedValueOnce(new Error("internal"));
    verify();
    await screen.findByText("重试");
    click("重试");
    await screen.findByText(decision.publicExplanation);
    expect(calls.post).toHaveBeenCalledOnce();
    click("返回登录");
    input("邮箱或用户名", "清风");
    expect(screen.queryByText("查看决定与申诉")).toBeNull();
    expect(screen.queryByText(decision.publicExplanation)).toBeNull();
  });
});

it("注册和找回密码是可独立导航的操作", () => {
  render(<LoginPage />);
  expect(screen.getByRole("link", { name: "注册账号" })).toHaveAttribute("href", "/register");
  expect(screen.getByRole("link", { name: "找回密码" })).toHaveAttribute("href", "/forgot-password");
  expect(screen.queryByText(/还没有账号/)).toBeNull();
});
