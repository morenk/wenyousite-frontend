import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperationsSettingsPanel } from "./operations-settings-panel";

const mocks = vi.hoisted(() => ({
  error: false, role: "SUPER_ADMIN", settings: vi.fn(), patch: vi.fn(), confirm: vi.fn(), reload: vi.fn(),
}));
vi.mock("@/api/hooks/use-admin", () => ({
  useAdminSession: () => ({ sessionStatus: mocks.error ? "unavailable" : "authenticated", isError: mocks.error, data: { user: { role: mocks.role } } }),
  useAdminSettings: () => ({ data: mocks.settings(), refetch: mocks.reload }),
  useUpdateAdminSettings: () => ({ mutateAsync: mocks.patch }),
}));
vi.mock("./high-risk-gate", () => ({ HighRiskGate: ({ children }: { children: React.ReactNode }) => <div data-testid="verified">{children}</div> }));
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => mocks.confirm }));

const original = {
  id: "default", updatedAt: "2026-06-21T12:22:01.786Z",
  maintenanceTitle: "临时维护", maintenanceContent: "维护期间只读",
  maintenanceStartsAt: "2020-02-01T11:22:33.123Z", maintenanceEndsAt: "2050-02-01T11:22:33.123Z",
  contentWritesPausedUntil: null, registrationPausedUntil: "2050-08-26T09:12:44.561Z",
};

const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByText("保存运行设置"));
const confirm = async () => fireEvent.click(await screen.findByText("确认保存"));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.error = false;
  mocks.role = "SUPER_ADMIN";
  mocks.settings.mockReturnValue(original);
});

afterEach(cleanup);

describe("运行设置", () => {
  it("普通管理员只读，查看当前公告不会触发升阶", () => {
    mocks.role = "ADMIN";
    render(<OperationsSettingsPanel />);
    expect(screen.queryByTestId("verified")).toBeNull();
    expect(screen.queryByText("保存运行设置")).toBeNull();
    expect(screen.getByText("临时维护")).toBeInTheDocument();
    expect(screen.getByText("维护期间只读")).toBeInTheDocument();
    expect(screen.getByText("展示中")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("超级管理员先升阶再修改，确认前不写入，保存只发变化字段和原始版本", async () => {
    mocks.patch.mockResolvedValueOnce({ ...original, maintenanceTitle: "调整时段", updatedAt: "2026-06-21T12:22:01.854Z" });
    render(<OperationsSettingsPanel />);
    expect(screen.getByTestId("verified")).toBeInTheDocument();
    change("公告标题", "  调整时段  ");
    save();
    const review = await screen.findByRole("dialog", { name: "确认运行设置" });
    expect(within(review).getByText("调整时段")).toBeInTheDocument();
    expect(within(review).getByText(original.maintenanceContent)).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
    await confirm();
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith({ maintenanceTitle: "调整时段", expectedUpdatedAt: original.updatedAt }));
  });

  it("未改动的失效旧公告不阻塞单独恢复注册，日期保留毫秒", async () => {
    const expired = { ...original, maintenanceEndsAt: "2020-12-12T12:12:12.345Z" };
    mocks.settings.mockReturnValue(expired);
    mocks.patch.mockResolvedValueOnce({ ...expired, registrationPausedUntil: null });
    render(<OperationsSettingsPanel />);
    change("暂停截止时间", "");
    save();
    await confirm();
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith({ registrationPausedUntil: null, expectedUpdatedAt: original.updatedAt }));
  });

  it("清空只影响公告四项，冲突保留待提交值并可重新载入", async () => {
    const latest = { ...original, maintenanceTitle: "升级中", updatedAt: "2026-06-21T12:44:12.123Z" };
    mocks.patch.mockRejectedValueOnce({ code: 40900, status: 409, message: "设置已变更" });
    mocks.confirm.mockResolvedValueOnce(true);
    mocks.reload.mockResolvedValueOnce({ data: latest });
    render(<OperationsSettingsPanel />);
    fireEvent.click(screen.getByText("清空公告"));
    save();
    await confirm();
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith({
      maintenanceTitle: null, maintenanceContent: null, maintenanceStartsAt: null,
      maintenanceEndsAt: null, expectedUpdatedAt: original.updatedAt,
    }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("公告标题")).toHaveValue("");
    mocks.settings.mockReturnValue(latest);
    fireEvent.click(screen.getByText("重新载入"));
    await waitFor(() => expect(screen.getByLabelText("公告标题")).toHaveValue("升级中"));
  });

  it("登录状态复核失败不能丢草稿或提交，原身份恢复后保留输入", () => {
    const view = render(<OperationsSettingsPanel />);
    change("公告正文", "正在核对内容");
    mocks.error = true;
    view.rerender(<OperationsSettingsPanel />);
    expect(screen.getByText("保存运行设置")).toBeDisabled();
    mocks.error = false;
    view.rerender(<OperationsSettingsPanel />);
    expect(screen.getByLabelText("公告正文")).toHaveValue("正在核对内容");
    expect(screen.getByText("保存运行设置")).toBeEnabled();
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it("后台更新不能覆盖草稿，也不能用新版本提交旧草稿", async () => {
    const view = render(<OperationsSettingsPanel />);
    change("公告正文", "编辑中的正文");
    mocks.settings.mockReturnValue({ ...original, maintenanceContent: "其他人的修改", updatedAt: "2026-06-21T13:12:00.000Z" });
    view.rerender(<OperationsSettingsPanel />);
    expect(screen.getByLabelText("公告正文")).toHaveValue("编辑中的正文");
    save();
    expect(await screen.findByText("重新载入")).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
    expect(screen.queryByText("确认保存")).toBeNull();
  });

  it("暂停过期、公告缺项与结束早于开始均不允许提交", async () => {
    render(<OperationsSettingsPanel />);
    change("暂停截止时间", "2001-01-01T00:00");
    change("只读截止时间", "2001-01-01T00:00");
    change("公告正文", "  ");
    change("开始", "2052-01-01T00:00");
    save();
    for (const label of ["暂停截止时间", "只读截止时间", "公告正文", "结束"]) {
      await waitFor(() => expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true"));
    }
    expect(mocks.patch).not.toHaveBeenCalled();
  });
});
