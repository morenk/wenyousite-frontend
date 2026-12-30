# 通知模块（列表 / 未读数 / 红点）

## 1. 目标与范围

实现站内通知的列表查看、未读标记与导航红点。全局导航分别提供「通知」和「私聊」，两个页面内部复用同一消息中心分类栏。

**当前能力：**
- `/notifications` 通知列表页：类型图标 + 结构化 payload 文案（旧通知回退 content）+ 相对时间 + 未读高亮 + 跳转 + 删除
- 后台系统通知按纯文本显示非空的 `payload.title` 与完整正文，保留换行。标题和正文相同只显示一次。旧数据只有正文时仍可阅读。
- 有效主题通知提供「查看主题帖」，按服务端 `target.threadId` 进入站内主题。短消息整条可点，正文超过 140 个 Unicode 码点或四行时，展开和收起只影响显示，独立链接负责跳转。越权或失效时只显示通知与不可访问提示，不尝试从旧字段恢复链接。
- 点击有效目标标记已读，未读系统通知没有可用目标时可单条标为已读。主题编号须为 1–200 个字母、数字、下划线或连字符，异常编号不拼接到链接。已读失败有提示，可再次操作，不阻止跳转。顶部「全部已读」仍覆盖全部分组。
- 导航栏「通知」显示通知未读数；「私聊」显示已接受会话未读与待处理请求合计（轮询刷新）
- 无限滚动（cursor 分页）+ loading / error / empty 三态
- 按 Foundation 分组过滤：全部、互动、订阅、系统
- 通知跳转精确打开主题帖楼层/楼中楼及动态主评论/楼中楼：帖子目标不在首屏分页时进入独立稳定阅读态，动态评论沿用评论上下文定位
- 已读操作使用乐观缓存更新，跳转不再依赖请求完成
- 页面重新获得焦点时刷新通知；下一页失败后暂停自动滚动，只保留一个针对该页的重试入口
- 「全部已读」按全局通知未读数显示。确认后标记本人所有分组的通知，包括未加载的页，私聊与消息请求不受影响。取消、离页、切换分组或账号、未读归零会让旧确认失效。离线确认不提交，恢复网络后需重新操作。
- payload 结构化渲染：`actorName`、动作和 `preview` 分段排版；点赞聚合继续使用后端生成的完整文案
- 删除、注销或越权目标保留为不可点击的已读历史；PRIVATE 主题通知按当前成员资格隔离

提及通知使用后端稳定 `eventKey` 幂等；同一次发言按 mention → 直接 reply → 管理者/订阅 new_post 原因去重。正文中的 `[@用户名](/users/{userId})` 由 MarkdownContent 渲染为本站用户链接，兼容历史纯文本提及。

登录且服务端支持时，分组旁提供「仅未读」，用 URL 参数 `unreadOnly=true` 保留选择。服务端在分页前过滤，每个账号、分组与未读筛选单独保存游标。标读项立即从未读视图消失，失败后恢复。即使已加载页没有剩余未读项，只要仍有下一页就保留翻页入口。旧服务不发送新参数。

## 2. 页面与路由

| 路由 | 页面说明 | 权限 |
|------|----------|------|
| `/notifications` | 通知列表 | 游客只显示登录和注册，通知数据仅限本人 |

通知页和私聊页共用「消息」标题。标题旁的「通知 / 私聊」入口显示当前分区和各自未读数，名称与全局导航一致。

## 3. 涉及 API

| Method | Path | Guard | 用途 |
|--------|------|-------|------|
| GET | `/notifications?cursor=&type=` | AuthRead | 通知列表（cursor 分页，按时间倒序，支持 type 过滤） |
| GET | `/notifications/unread` | AuthRead | 未读通知数量 `{ unreadCount }` |
| PATCH | `/notifications/:id` | AuthRead | 标记单条已读/未读（Body `{ isRead }`） |
| DELETE | `/notifications/:id` | AuthRead | 硬删除单条 |
| POST | `/notifications/read-all` | AuthRead | 确认后标记本人全部通知已读 |
| GET | `/posts/:id` | Public | 获取通知目标帖的主题/子贴/父楼上下文，用于精确定位 |
| GET | `/moments/:id/comments/:commentId/context` | OptionalAuth | 获取动态通知目标主评论与楼中楼上下文，用于精确定位 |

> `NotificationType`：reply / mention / new_post / thread_created / follow / like / tip / level_up / system。旧类型 `new_floor` / `subthread_created` 后端自动映射为 `new_post`。

通知筛选分组由 [`foundation.lock.json`](../../foundation.lock.json) 固定的 Foundation 契约中 `experiences.notifications` 定义，Web 直接消费生成产物，不在业务组件复制名称和成员：

| 分组 | 类型 |
|------|------|
| 互动 | reply / mention / follow / like |
| 订阅 | new_post / thread_created |
| 系统 | tip / level_up / system |

“全部”不发送 `type` 参数。历史 `reply,mention`、`follow,like`、`tip,level_up` 与 `system` URL 会归并到对应新分组；非法值回退“全部”。未知新增类型在 Foundation 升级前仍可从“全部”看到，客户端不猜测其分组。

## 4. 响应结构

列表项结构以后端 OpenAPI 契约和 `src/api/types.ts` 生成类型为准：

### GET /notifications?limit=20 → NotificationItem[]

```json
{
  "code": 0, "message": "ok",
  "data": [
    {
      "id": "cmsxxx",
      "type": "reply",
      "content": "morenk 回复了：楼中楼回复内容",
      "payload": { "schemaVersion": 1, "actorName": "morenk", "action": "reply", "preview": "楼中楼回复内容" },
      "target": { "kind": "post", "state": "ACTIVE", "threadId": "cmsttt", "postId": "cmsppp", "userId": null },
      "postId": "cmsppp",
      "threadId": "cmsttt",
      "fromUserId": "cmsuuu",
      "isRead": false,
      "createdAt": "2026-08-01T18:25:14.395Z",
      "post": { "id": "cmsppp", "floorNumber": 1, "parentPostId": null },
      "thread": { "id": "cmsttt", "title": "管理面板测试帖" },
      "fromUser": { "id": "cmsuuu", "username": "morenk", "avatar": null }
    }
  ],
  "meta": { "cursor": "cmsxxx", "hasMore": false }
}
```

> **内容与导航字段**：新通知的 `payload.schemaVersion` 固定为 `1`，结构化字段用于展示；`content` 只承担旧数据和未知类型降级。订阅来源的楼中楼更新沿用 `type=new_post` 并以开放式 `action=new_reply` 显示“发布了楼中楼回复”，因此进入“订阅”分组；直接回复仍为 `reply/action=reply`。`target.state` 是导航资格的唯一事实源：只有 `ACTIVE` 才按 `kind` 与对应 ID 导航；`CONTENT_DELETED` / `USER_DEACTIVATED` 返回 `kind=none`、空导航 ID 且强制已读，`NO_TARGET` 表示普通无目标系统通知。

### GET /notifications/unread

```json
{ "code": 0, "message": "ok", "data": { "unreadCount": 3 } }
```

### PATCH /notifications/:id / DELETE /notifications/:id / POST /notifications/read-all

```json
{ "code": 0, "message": "ok", "data": { "message": "已标记为已读" } }
```

## 5. 状态管理

| 状态 | 来源 | 管理方式 |
|------|------|----------|
| 通知列表 | `GET /notifications` | TanStack Query `useInfiniteQuery`（`queryKeys.notifications.list(type, userId)`，按用户隔离） |
| 未读数 | `GET /notifications/unread` | `AppChrome` 中的 `useQuery`（`queryKeys.notifications.unread(userId)`，按用户隔离，`refetchInterval: 30s`），通过 `unread-counts-context` 供列表和导航复用 |
| 单条已读、全部已读 | 各 mutation | 乐观更新当前用户的列表与未读数，失败时回滚，再后台校验 |
| 删除 | `remove` mutation | 确认后提交，成功时从本人各分组移除该条，已知未读只扣一次，再刷新列表及未读数，失败保留原通知 |

切换筛选或离开通知时，旧分类没有其他订阅后会中止列表 GET，并停止后续游标请求。回访时复用未过期的列表，已过期的列表从第一页按新游标依次刷新。已提交的标读和删除继续执行。

未读数沿用全局 30 秒检查。停留在收件箱时，未读增加只标记本人列表过期；首屏顶部按原筛选补读一次，已向下滚动时等回到顶部再读。已翻页时保留位置和旧页，等重新聚焦或回访，不为新消息自动遍历所有游标。已读或删除进行时不抢先刷新。普通更新失败保留已显示的通知，可就地重试。访问被拒或游标失效则清除当前分组旧页，重读第一页；重试中及再次断网时不回显旧内容。

> **缓存按用户隔离**：未读数与列表 key 均由 `queryKeys` 工厂生成并包含 `userId`。登录切换账号时还会重建 QueryClient，从 key 与容器两层避免私有通知串号。

## 6. 组件清单

| 组件 | 路径 | 说明 |
|------|------|------|
| NotificationItem | `src/components/notification/notification-item.tsx` | 单条通知：类型图标 + payload/content 降级文案 + 时间 + 未读高亮 + 跳转 + 删除 |
| NotificationList | `src/components/notification/notification-list.tsx` | 通知列表：无限滚动 + 三态 + 全局「全部已读」+ 独立下一页重试 |
| useNotifications | `src/api/hooks/use-notifications.ts` | 通知列表 hook（cursor 分页，`{ type, userId }` 按用户隔离） |
| useUnreadCount | `src/api/hooks/use-unread-count.ts` | 未读数 hook（`userId` 按用户隔离，30s 轮询） |
| useNotificationActions | `src/api/hooks/use-notification-actions.ts` | 标记已读/删除/全部已读 mutation |
| NotificationsPage | `src/app/notifications/page.tsx` | 通知列表页 |

## 7. 跳转与交互规则

- 先检查 `target.state=ACTIVE`，再按 `target.kind` 分支：`post` → 通过共享 `getPostHref` 精确定位楼层/楼中楼；`thread` → `/threads/{threadId}`；`moment` → 动态/评论；`user` → `/users/{userId}`；`none` 不可点。关联对象只用于历史提示，不得覆盖 state 重新生成链接。
- **失效历史不跳转**：`CONTENT_DELETED` 显示删除提示，`USER_DEACTIVATED` 显示注销提示；两者不渲染链接或未读圆点，不再发送标记已读请求。后台通知只展示一次不可用提示，标题和正文仍可读。
- 详情页读取 `post` 参数后通过 `GET /posts/:id` 查询目标上下文。主题、父楼和精确回复在每次挂载时都强制复核，期间只显示稳定骨架与“正在定位目标楼层”，不展示缓存正文；403/404 会关闭编辑器、清除主题/楼层/回复缓存并显示统一不可访问态，绝不回落到仍可回复的父楼页面。复核成功后挂载完整讨论，在不透明遮罩下按 cursor 加载到真实目标；目标稳定对齐后才揭开，详情响应不会注入分页列表。
- 动态详情及 `reply ?? comment` 上下文同样在挂载时复核。目标不在已加载分页时直接注入并去重；目标 403/404 时丢弃缓存上下文和回复编辑目标，只保留重新验证后的动态与普通评论并提示“目标回复不存在或不可见”。
- 点击通知（有跳转目标）：若未读，立即乐观标记为已读并异步提交，不阻塞跳转。请求未完成时再次打开不重复标读。
- 删除按钮与通知正文独立。选择「删除通知」后用共享确认框提示不可恢复。取消或按 Esc 回到触发按钮，原通知的已读状态和导航位置不变。
- 只有确认「删除」才发送一次 DELETE。确认和请求期间，同一条通知不能重复删除、跳转或标读。切换账号、替换条目或离开列表后，未完成的确认失效。失败时提示并允许重新确认。
- 类型图标：reply/mention/new_post/thread_created → MessageSquare/AtSign/PenLine/FilePlus；follow → UserPlus；like → Heart；tip → Fuel；level_up → TrendingUp；system → Megaphone
- 有操作者（`fromUser`）时左侧显示接口返回的头像母版（无则首字符占位）；系统通知无操作者时保留类型图标
- 未读圆点位于头像或类型图标右上角，同时保留背景高亮和读屏标识。窄栏将正文排到图标下方，避免与删除按钮重叠。
- 互动通知将操作者与动作放在首行，摘要另起一行。楼层通知只在目标有效、关联主题 ID 一致且主题未删除时补充来源。已有子贴名或文案含主题名时省略重复来源。
- 鼠标悬停或键盘焦点进入通知时显示删除按钮。触屏可直接操作，确认与取消流程相同。
- 类型筛选由 URL `?type=` 驱动；nuqs 将历史组合归并为 Foundation 当前分组，切换时把规范组合写入浏览历史；非法值回退「全部」，点击导航栏「通知」入口回到 `/notifications`（无参数）即重置为「全部」
- 类型筛选栏在任何状态下（加载中/出错/空数据）都保持渲染，空类型时不会丢失导航栏；「全部已读」只看 `/notifications/unread` 的全局计数，当前筛选为空或未读项尚未分页加载时仍可操作。窄栏优先排下四个筛选按钮，「全部已读」折为图标并保留可访问名称。
- 互动通知的历史摘要展示时移除残留图片 Markdown；仅当结构化 `payload.preview` 明确等于 `1.00` 时移除尾部比例 alt，避免误删正常数字正文
- 互动摘要展示时顺带还原 Milkdown 序列化残留的反斜杠转义（`\<`/`\>` → `<`/`>`）及硬换行反斜杠（`\`+换行 → 换行），兼容已入库的旧通知，避免预览出现孤立 `\`

## 8. 错误处理

| 错误码 | 场景 | UI 行为 |
|--------|------|---------|
| 40100 | 未登录 | apiClient 拦截器跳 /login（页面另有登录守卫） |
| 网络错误 | 列表加载失败 | 错误态 + 重试按钮 |
| 网络错误 | 加载下一页失败 | 保留已加载通知，暂停自动加载。列表末尾可手动重试同一页，请求期间禁用按钮 |
| 访问受限或游标失效 | 下一页无法继续 | 隐藏旧内容，重试时从第一页重新读取 |
| 其他 | 标记/删除失败 | toast 后端 message 或"操作失败，请稍后重试" |

## 9. 权限与访问控制

| 场景 | 处理 |
|------|------|
| 未登录访问 /notifications | 等待 isInitialized 后显示登录与注册，不挂载通知列表 |
| 仅本人 | 列表/未读均为当前登录用户数据 |
| 系统通知 | 无操作者时使用系统图标，只有有效目标允许跳转；缺少目标的未读通知可单条标读 |

## 10. 验收标准

- `/notifications` 列表展示通知（图标 + 文案 + 时间 + 未读高亮）
- 未读通知有醒目标识；点击已读并跳转
- 「全部已读」先展示作用范围，取消不提交，确认后只清零通知未读，失败回滚。
- 单条删除覆盖取消、Esc 返回焦点、连点、失败重试和过期确认。
- 无限滚动加载更多；下一页失败时暂停自动触发并只重试下一页
- 导航栏「通知」显示未读徽标，读数随操作更新
- 游客停留在消息首页，进入登录或注册后保留站内目的地
- 类型筛选、精确定位与刷新策略（本轮）
- 帖子通知在目标重新校验后进入完整讨论；遮罩期间停用无限滚动哨兵并串行定位，真实卡片稳定后揭开、播报并聚焦
- 乐观已读缓存更新（失败时自动回滚）
- payload 结构化渲染（actorName/action/preview 分段，旧数据回退 content）

## 列表布局

通知使用共享 `StackList` 和 `StackListRow`，同一纸面内以缩进分隔线区分相邻通知。列表外框使用 Foundation `--radius-card`，分页与重试入口独立于列表。

## 帖内身份辅助展示

通知的操作者主名称与头像继续使用站内资料；仅当服务端返回 `payload.rpIdentity.nickname` 时在账号名后辅助显示「以…」。服务端关闭或撤回展示授权后省略该投影，Web 不从旧正文、作者缓存或用户目录自行恢复。通知跳转、去重、已读与订阅仍按原账号 ID。
