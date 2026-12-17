import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider } from "@/lib/auth";
import { clearAuthSession, getAuthSnapshot, setAuthSession } from "@/lib/auth-store";
import StationInvitePage from "@/app/station/invite/page";

const state = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() }, accept: vi.fn(), reset: vi.fn(), search: "",
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/station/invite", useRouter: () => state.router,
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock("@/api/client", () => ({ bootstrapAuthSession: async () => {} }));
vi.mock("@/api/hooks/use-admin", () => ({
  useAcceptAdminInvite: () => ({ mutateAsync: state.accept, isPending: false, reset: state.reset }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const account = { id: "candidate", email: "member@example.invalid", username: "候选人", role: "USER", avatar: null } as const;
async function open(search = "token=sample") {
  state.search = search;
  render(<AuthProvider><StationInvitePage /></AuthProvider>);
  await screen.findByText(account.username);
  return screen.getByRole("button", { name: "接受邀请并进入站务台" });
}
beforeEach(() => {
  vi.resetAllMocks();
  setAuthSession(account, "placeholder");
});
afterEach(() => { cleanup(); clearAuthSession({ announce: false }); });

it.each(["", "token=%20%20", "token=bad%2Fpath", "token=one&token=two"])("邀请信息缺失或异常时不能提交 %#", async search => {
  const button = await open(search);
  expect(button).toBeDisabled();
  expect(screen.getByRole("alert")).toBeVisible();
  expect(state.accept).not.toHaveBeenCalled();
});

it("接受后仅通过 RequireAuth 前往站务登录，不被普通登录页截走，重复操作被阻止", async () => {
  let resolve!: () => void;
  state.accept.mockReturnValue(new Promise<void>(done => { resolve = done; }));
  const button = await open();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(state.accept).toHaveBeenCalledOnce();
  expect(button).toBeDisabled();
  await act(async () => resolve());
  await waitFor(() => expect(state.router.replace).toHaveBeenCalledWith("/station"));
  expect(state.router.replace.mock.calls.every(([href]) => href === "/station")).toBe(true);
  expect(state.router.push).not.toHaveBeenCalled();
  expect(getAuthSnapshot().user).toBeNull();
});

it("绑定账号不符时保留当前登录，允许重新核对，不显示服务端内部信息", async () => {
  state.accept.mockRejectedValueOnce({ code: 40400, message: "internal-danger" });
  const button = await open();
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("账号不匹配");
  expect(screen.queryByText(/internal/)).toBeNull();
  expect(getAuthSnapshot().user?.id).toBe(account.id);
  expect(state.router.replace).not.toHaveBeenCalled();
  expect(button).toBeEnabled();
});
