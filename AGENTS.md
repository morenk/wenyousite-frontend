# 温油站前端 — Codex 工作约定

## 1. 项目边界

- 本仓库是温油站 **Web / PWA 前端**，同时支持 PC 与手机浏览器；移动 Web 的导航与体验对齐 Flutter App，原生能力仍由 Flutter 项目承担。
- 技术主线：Next.js App Router、React、TypeScript、Tailwind CSS、TanStack Query、React Hook Form + Zod、Vitest、Playwright。
- 本文件继承工作区根 `AGENTS.md` 的环境边界、任务分支、评审和部署门禁；这里只补充 Web 专属约束。
- 公网运行拓扑以工作区 [README](https://github.com/morenk/wenyousite-workspace/blob/main/README.md) 为唯一事实源；脚本和依赖命令以 `package.json` 为准。
- 修改前先读受影响模块及其测试、`docs/modules/` 文档；不要为小改动复制新的流程说明。

## 2. 不可破坏的实现约束

### API 与契约

- 页面和组件不得直接 `fetch` 后端。请求统一经过 `src/api/client.ts` 的 `apiClient`，再由 `src/api/hooks/` 暴露。
- `contracts/openapi.json` 是已提交的后端契约快照，生成类型位于 `src/api/types.ts`；不要手改生成文件。
- 后端可观察接口变化必须先更新后端 OpenAPI，再执行契约同步/类型生成，并修正前端调用与测试。
- 浏览器固定访问同域 `/api/v1`。服务端代理使用 `BACKEND_URL`；不要新增代码未读取的 `NEXT_PUBLIC_*` API 地址。

常用契约命令：

```bash
pnpm contract:check
pnpm contract:sync
pnpm generate:api
```

### 认证与安全

- Access token 只保存在内存；Refresh token 只使用后端设置的 HttpOnly Cookie。禁止把凭证写入 localStorage、sessionStorage、日志或错误上报。
- 受保护页面使用现有 `RequireAuth`/认证状态，不自建第二套登录态。
- 所有未信任富文本、Markdown、URL 和上传内容沿用现有清洗与校验链路；不要用 `dangerouslySetInnerHTML` 绕过它。
- 不提交 `.env*`、密钥、测试账号密码或真实会话数据。需要环境变量时同步更新 `.env.example`。

### 数据、组件与交互

- 复用现有 Query Key、失效策略和错误处理；Mutation 必须明确成功后的缓存更新/失效及失败后的 UI 状态。
- 远程数据界面应覆盖 loading、error、empty、success；交互控件应有 disabled/pending 状态，避免重复提交。
- 表单统一使用 React Hook Form + Zod；服务端字段错误映射到对应控件，非字段错误显示为页面或表单级反馈。
- 样式组合使用现有 `cn()`；复用 `src/components/ui/` 与模块组件，避免在页面中堆积重复实现。
- 业务 UI 不得绕过语义 Token、共享 Select/Tabs/Dialog 或 `PageShell` 语义宽度；`pnpm design:check` 是静态门禁。
- 富文本编辑继续使用 Milkdown；除非任务明确要求，不引入第二套编辑器或平行数据格式。
- 保持 App Router 的 Server/Client Component 边界；仅在确需浏览器 API、状态或事件时添加 `"use client"`。
- 可观察行为、契约或运行方式改变时，更新对应 `docs/modules/` 文档；纯重构无需制造文档变更。
- 跨端审美、Token、字体与体验能力以 `foundation.lock.json` 锁定的 `morenk/wenyousite-foundation` 为唯一事实源；`docs/design-system.md` 只记录 Web 接入映射，`docs/modules/` 只描述当前可观察行为与验收约束。

## 3. 测试与质量门禁

按风险选择最小但充分的验证：

- 纯函数、Schema、Hook、缓存更新：Vitest 单元测试。
- 组件状态、表单、乐观更新、可访问性交互：Testing Library 组件测试。
- 路由、代理、认证跳转、跨页面核心旅程：Playwright 或等价端到端验证。
- API 契约变化：契约检查、生成类型编译与受影响模块测试。
- Bug 修复必须增加能复现该问题的回归测试，除非只能由外部基础设施验证；此时在交付说明中写清验证方法。下述局部低风险纯样式修复优先复用已有合适回归；没有相关逻辑或适用测试时，以必要视觉验证记录结果，不为形式新增仅断言 class 名称的测试。

开发反馈由 agent 在任务 Worktree 启动或复用普通 `pnpm dev`，显式配置 `BACKEND_URL`，选择空闲端口并通过 SSH 转发交付本机浏览器地址。无需快照、consumer 描述或专用会话控制器，也不需要先合并或运行 production build。启动前说明实际后端与数据环境；连接公网开发后端时按真实数据环境保护，自动化验收仍只读，登录可能触发自动签到等写入，不能用于自动化交互测试。

样式和排版连续反馈保留 Fast Refresh 与当前页面状态，只运行直接相关组件检查；不得每次保存执行全量门禁、构建或推送。agent 记录任务、Worktree、进程、源码 SHA/摘要、后端地址和视口，不接管其他任务会话；没有实际画面时明确标记待视觉验收。详见 [日常开发](docs/modules/development.md)。

局部低风险纯样式变更采用定向检查：

- 范围仅限背景色、间距、圆角或单个组件外观等可明确界定影响的展示调整；不涉及业务状态、API、权限、持久化、依赖、原生配置、共享契约，也不包含影响范围无法界定的全局主题修改。
- 从开发反馈到交付、合并前，均只做直接受影响组件的适用回归、必要视觉验证和相关静态检查；覆盖实际受影响的明暗主题、窄栏与控件状态。默认不运行 `pnpm check`、`pnpm check:full`、全量覆盖率、无关契约检查、全量 E2E，不因进入交付阶段恢复全量门禁。
- 已有合适回归优先复用；没有相关逻辑或适用测试时不为形式新增测试。只有变更实际扩大风险或检查失败提供了进一步排查证据时才扩大验证，并简述原因；已通过且源码与环境未变的检查不重复。
- 实际发布仍需一次正式 `pnpm build`；源码、依赖与构建环境未变且产物符合部署要求时复用已有正式构建，不重复构建，不以需要发布为由补跑无关全量测试。隔离 E2E 产物不能复用部署。
- 本例外只调整检查范围，不放宽线上数据保护、独立写入 E2E、负责人验收、合并及管理入口部署门禁。

其他代码任务实现过程中先跑受影响测试；反馈收敛后，交付前运行：

```bash
pnpm check
```

`pnpm check` 已覆盖 lint、类型、架构、契约、测试、文档和构建，以 `package.json` 当前定义为准。认证/权限、核心旅程或高风险跨端变更再运行：

```bash
pnpm check:full
```

- `pnpm check:full`、完整 E2E 和富文本真实 API 入口统一由隔离 runner 管理。候选使用独立 `.next-e2e` 目录；不得复用已部署的 `3001`、生产 `.next` 或线上后端 `3000`。
- 登录和写入前必须核验本轮 runId、资源登记、隔离后端身份及候选构建实际 `/api/v1` 代理；`E2E_ENV=test`、loopback 和专用账号都不能单独证明隔离。所有用例继承统一 fixture。
- 线上（含公网、Tailnet、loopback）默认只读，无定向写入测试例外；仅用 `pnpm test:smoke:readonly` 检查匿名健康、登录页和公开阅读。不得携带真实可写会话、自动签到、上传、发帖或回复。普通匿名阅读可能产生服务端访问日志和阅读统计，区别于测试业务写入。
- 测试成功、失败、超时均清理本轮登记资源；强杀后下一轮只回收已登记且确认失活的残留，清理失败不得报告通过。E2E 构建不能用于部署。
- 纯文档变更只做链接、格式、差异和规则一致性检查，不安装依赖、不运行测试或 `pnpm check`、不构建、不重启服务。
- 不通过降低断言、跳过用例、扩大 lint 警告基线来掩盖失败；修复根因或明确汇报阻塞。

## 4. 公网开发环境交付

`wenyou.site` 当前是**单一公网开发环境**。它使用 production build 运行以节省资源和保持稳定。环境性质不降低部署门禁：每次切换都必须由用户明确批准，并从已合并提交执行。

实时开发预览不改变公网服务；下面是反馈收敛后的交付链路：

1. 实现并按第 3 节完成适用的相关检查与必要视觉验证。
2. 局部低风险纯样式沿用第 3 节定向检查，合并前不补跑全量；实际发布时生成或复用一次符合部署要求的正式 `pnpm build` 产物。其他代码任务运行 `pnpm check`；认证/权限、核心旅程或高风险变更补充独立资源与隔离账号的 `pnpm check:full`。
3. 显式暂存本任务差异，复核 staged diff 与敏感信息，创建 `feat|fix|refactor|test|docs|chore(scope): 中文说明` 原子提交。
4. fetch 并确认任务分支基于最新 `origin/dev`，推送 `codex/YYYYMMDD-<目标>`；不得直接更新 `dev`。
5. 跨端、契约、权限或基础设施变化必须创建 PR；其他变化也由用户明确决定是否合并。
6. 用户合并并批准部署后，管理身份只从工作区干净且与 `origin/dev` 完全一致的提交组装不可变 release 并切换服务。
7. 检查公网健康、受影响页面/旅程和最近日志，并汇报提交 SHA、release 元数据与验证结果。

纯文档任务不构建、不切换服务，但完成文档检查后仍提交并推送任务分支。实际相关门禁失败时不得把分支交付为可合并；外部环境或无关既有失败只能在提供定向等价验证并明确记录后例外处理。

### 前端切换规则

- Next.js 使用 `output: "standalone"`，由宿主机 `wenyousite-frontend.service` 托管并只监听 `127.0.0.1:3001`；PostgreSQL/Redis 才由 Docker Compose 管理。
- `pnpm check` 已包含 `next build`；局部低风险纯样式可单独运行 `pnpm build`。源码、依赖和构建环境未变且产物符合部署要求时复用已有正式构建，不重复 build。
- 线上进程必须从 `/var/lib/wenyousite/frontend/releases/` 下的不可变 release 运行，不能直接运行会被 `next build` 重写的 `.next/standalone`。
- 用户合并并批准部署后，由管理身份使用切换脚本组装 static/public、写入 Git SHA 与 Build ID 元数据、预检并通过 systemd 切换 3001；脚本失败时保留或恢复上一成功版本。`wenyou-dev` 不得执行部署或重启服务。
- 切换脚本会拒绝错误分支、脏工作区、未跟踪文件、缺失 upstream、未推送提交和组装期间发生的源码变化；不得使用环境变量或手工重启绕过。
- 纯前端变化只切换前端；后端或契约同时变化时，先让兼容的后端与 Web 提交都存在于远端，再切换并验证后端，然后切换前端。

新宿主机首次安装或更新 unit：

```bash
cd /srv/wenyousite/wenyousite-frontend
install -m 0755 ops/wenyousite-frontend-start /usr/local/sbin/wenyousite-frontend-start
install -m 0644 ops/wenyousite-frontend.service /etc/systemd/system/wenyousite-frontend.service
systemctl daemon-reload
systemctl enable --now wenyousite-frontend.service
```

检查完成后的前端切换：

```bash
cd /srv/wenyousite/wenyousite-frontend
bash scripts/deploy-standalone.sh
```

切换后至少验证：

```bash
curl --fail --silent --show-error --head https://wenyou.site >/dev/null
curl --fail --silent --show-error https://wenyou.site/api/v1/health >/dev/null
journalctl -u wenyousite-frontend.service --no-pager -n 100
```

再验证本次实际受影响页面。启动失败、持续 5xx 或关键路径失败时，优先前滚修复；不要让损坏构建继续在线。

跨前后端的完整检查、迁移和切换可使用后端仓库的 `scripts/deploy.sh`；不要在前端再复制一套全栈部署脚本。

## 5. 参考文档

- [工作区运行拓扑](https://github.com/morenk/wenyousite-workspace/blob/main/README.md)
- [前端 API 与模块文档](docs/modules/api-contract.md)
- [后端前端接入指南](https://github.com/morenk/wenyousite-backend/blob/dev/docs/frontend-guide.md)
- [API 契约说明](https://github.com/morenk/wenyousite-backend/blob/dev/docs/api-contract.md)
- [前端 OpenAPI 快照](contracts/openapi.json)

详细设计放在对应代码和模块文档中；本文件只维护跨任务都必须遵守的约束。

## 合并后的任务清理

- 遵循[温油站治理仓库的共用清理规则](https://github.com/morenk/wenyousite-workspace/blob/main/AGENTS.md#合并后的任务清理)：用户授权合并后，完成变更、验收、文件和并发核验，即清理对应任务分支及临时 Worktree，无需重复确认；有待验收、遗漏变更或仍被使用的内容时保留并说明原因。
- 本仓库只在授权的 VPS 工作区执行清理，集成分支为 `dev`；主工作目录仅在空闲且干净时切回并 fast-forward 同步 `origin/dev`。不得清理主工作目录、永久 Worktree 或其他任务，不自动归档 Codex 任务。
- 此授权不包含其他任务的合并、创建或移动 Tag、发布 Release、晋级或部署，继续遵守本仓库原有门禁。

## 子任务默认审批方式

- 遵循[温油站治理仓库的统一审批规则](https://github.com/morenk/wenyousite-workspace/blob/main/AGENTS.md#子任务默认审批方式)：本仓库及其发出的协作子任务默认使用“帮我批准”（Auto-review），传递已有授权，普通开发操作不再逐条要求负责人确认。
- 分派时核验目标任务实际生效的审批策略与 `approvals_reviewer=auto_review`；不能仅凭输入框标签、父任务设置或提示词判断。工具无法配置或核验时明确报告，不把文档修改当成运行配置已生效。
- 自动审查拒绝处理、合并、发布、部署及负责人验收边界遵循治理规则与本仓库约定；本节不自动扩大任务范围。
