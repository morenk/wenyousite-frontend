import { createPortal } from "react-dom";
import { useState } from "react";
import { useConfirm } from "@/components/ui/confirm-provider";
import { Dialog, DialogPortal, DialogViewport, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bindAdminClient } from "@/api/hooks/admin/use-admin-auth";
import { acceptAdminSession, beginAdminSessionChange, expireAdminSession, getAdminSessionSnapshot } from "@/lib/admin-session-store";
import { queryKeys } from "@/api/query-keys";
import { StationFrame } from "./station-frame";
import type { AdminSessionData } from "@/api/admin-types";
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), replace: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: api }));
vi.mock("next/navigation", () => ({ usePathname: () => "/station/users", useRouter: () => ({ replace: api.replace }) }));
const session: AdminSessionData = { csrfToken: "csrf", user: { id: "admin", role: "ADMIN" }, session: { id: "a", createdAt: "", lastActiveAt: "", expiresAt: "2099-01-01T00:00:00Z", elevatedUntil: null } };
let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks(); client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  acceptAdminSession(session, beginAdminSessionChange());
  client.setQueryData(queryKeys.admin.session, session);
  client.setQueryData(queryKeys.admin.users({}), { sensitive: "旧用户信息" });
});
afterEach(() => { cleanup(); client.clear(); beginAdminSessionChange(); });
function show() { return render(<QueryClientProvider client={client}><StationFrame title="用户管理"><input aria-label="未保存理由" defaultValue="待保存理由" /><p>旧用户信息</p>{createPortal(<p>弹窗中的证据</p>, document.body)}</StationFrame></QueryClientProvider>); }
it.each([40117, 40118])("真实旧缓存存在时终态 %s 立即卸载后台并移除缓存", async (code) => {
  show(); expect(screen.getByText("旧用户信息")).toBeVisible();
  api.GET.mockResolvedValue({ error: { code }, response: { status: 401 } });
  await act(async () => { await client.refetchQueries({ queryKey: queryKeys.admin.session }); });
  expect(screen.queryByText("旧用户信息")).not.toBeInTheDocument();
  expect(client.getQueriesData({ queryKey: queryKeys.admin.root }).every(([, data]) => data === undefined)).toBe(true);
  expect(client.getQueryData(queryKeys.admin.users({}))).toBeUndefined();
  expect(api.replace).toHaveBeenCalledWith(expect.stringContaining("/station?returnTo="));
});
it("网络复核失败保留表单，禁用操作且重试成功后继续编辑", async () => {
  const view = show(); const input = screen.getByLabelText("未保存理由"); fireEvent.change(input, { target: { value: "仍在填写" } });
  api.GET.mockRejectedValueOnce(new TypeError("offline"));
  await act(async () => { await client.refetchQueries({ queryKey: queryKeys.admin.session }); });
  expect(getAdminSessionSnapshot().status).toBe("unavailable");
  expect(screen.getByLabelText("未保存理由")).toBe(input); expect(input).toHaveValue("仍在填写");
  expect(view.container.querySelector('[data-slot="station-workspace"]')).toHaveAttribute("inert");
  expect(screen.getByText("旧用户信息")).not.toBeVisible();
  expect(screen.getByText("弹窗中的证据")).not.toBeVisible();
  expect(api.replace).not.toHaveBeenCalled();
  let renew!: () => void;
  api.GET.mockImplementationOnce(() => new Promise(resolve => {
    renew = () => resolve({ data: { data: session } });
  }));
  const retry = screen.getByRole("button", { name: "重试" });
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  await waitFor(() => expect(retry).toBeDisabled());
  expect(getAdminSessionSnapshot().status).toBe("unavailable");
  expect(screen.getByText("弹窗中的证据")).not.toBeVisible();
  await act(async () => renew());
  await waitFor(() => expect(view.container.querySelector('[data-slot="station-workspace"]')).not.toHaveAttribute("inert"));
  expect(input).toHaveValue("仍在填写");
  expect(screen.getByText("弹窗中的证据")).toBeVisible();
});

it("页面离开后台后，在途请求确认过期仍清除Provider持有的缓存", () => {
  const dispose = bindAdminClient(client);
  const view = show(); view.unmount();
  expect(client.getQueryData(queryKeys.admin.users({}))).toEqual({ sensitive: "旧用户信息" });
  expireAdminSession(getAdminSessionSnapshot().generation);
  expect(client.getQueryData(queryKeys.admin.users({}))).toBeUndefined();
  expect(client.getQueryData(queryKeys.admin.session)).toBeUndefined();
  dispose();
});

it.each(["账号", "角色", "会话"])("同一标签切换%s后旧草稿、查询与已完成写入的缓存都清空", async kind => {
  show();
  fireEvent.change(screen.getByLabelText("未保存理由"), { target: { value: "旧会话草稿" } });
  const mutation = client.getMutationCache().build(client, { mutationFn: async () => "旧权限的操作结果" });
  await mutation.execute(undefined);
  expect(client.getMutationCache().getAll()).toHaveLength(1);
  act(() => {
    acceptAdminSession({
      ...session,
      user: { ...session.user, ...(kind === "账号" ? { id: "other" } : {}), role: kind === "角色" ? "SUPER_ADMIN" : "ADMIN" },
      session: { ...session.session, id: kind === "会话" ? "other" : "a" },
    }, getAdminSessionSnapshot().generation);
  });
  expect(screen.getByLabelText("未保存理由")).toHaveValue("待保存理由");
  expect(client.getQueryData(queryKeys.admin.users({}))).toBeUndefined();
  expect(client.getMutationCache().getAll()).toHaveLength(0);
});

it("未确认的危险操作随复核失败取消，恢复时弹窗草稿保留但不会继续提交", async () => {
  const commit = vi.fn();
  function Editor() {
    const confirm = useConfirm();
    const [reason, setReason] = useState("");
    return <section>
      <Dialog open>
        <DialogPortal>
          <DialogViewport>
            <DialogPopup>
              <DialogTitle>账号处置</DialogTitle>
              <input aria-label="操作理由" value={reason} onChange={event => setReason(event.target.value)} />
              <button onClick={async () => {
                if (await confirm({ title: "确认处罚", description: "确认本次操作？" })) commit();
              }}>提交</button>
            </DialogPopup>
          </DialogViewport>
        </DialogPortal>
      </Dialog>
    </section>;
  }
  render(<QueryClientProvider client={client}><StationFrame title="用户管理"><Editor /></StationFrame></QueryClientProvider>);
  fireEvent.change(await screen.findByLabelText("操作理由"), { target: { value: "待核对理由" } });
  fireEvent.click(screen.getByRole("button", { name: "提交" }));
  await screen.findByRole("alertdialog");
  api.GET.mockRejectedValueOnce(new TypeError("offline"));
  await act(async () => { await client.refetchQueries({ queryKey: queryKeys.admin.session }); });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  api.GET.mockResolvedValueOnce({ data: { data: session } });
  const retry = screen.getByRole("button", { name: "重试" });
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  expect(await screen.findByRole("textbox", { name: "操作理由" })).toHaveValue("待核对理由");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});
