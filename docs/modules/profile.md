# 用户模块（资料 / 登录终端 / 关注拉黑 / 草稿箱）

## 1. 目标与范围

实现用户主页、关注/拉黑、草稿箱三个子功能，补齐全站所有 `Link href="/users/{id}"` 的死链落点。

**当前能力：**
- `/users/[id]` 用户资料使用路由分组共享 Layout 承载资料头部与吸顶 Tab；Tab 路由主动预取，切换时只替换内容区且资料头不卸载，慢速切换只显示局部骨架；概览展示创作活动汇总和允许公开的最近回复，动态列表只留在动态 Tab，未激活内容不挂载查询
- 关注/取消关注、拉黑/取消拉黑（仅登录，用户主页操作）
- 草稿箱：未发布帖列表（进入 `/threads/create` 草稿列表查看，可跳转继续编辑或删除）
- `/me` 设置首页左列为个人资料、等级与创作激励、偏好设置，右列为隐私与关系、账号与安全和单独的注销入口。宽度不足时自然折为单列。分组名称位于容器外，整行进入编辑，行高至少 64px，组内分隔线统一缩进。标签优先保持完整，简介摘要最多两行。首页不展示表单、保存栏或危险确认框。
- 账户入口、本人主页入口与页面标题统一为“设置”。设置首页取消横向分区导航；头像、用户名、简介、背景、公开范围、登录终端、黑名单与等级均按需打开统一 Dialog。图片裁剪、编辑器工具栏和账号管理按需加载，打开过程中在对应行显示等待状态，Escape 可取消等待。图片查看与裁剪在同一弹窗内切换，登录终端、黑名单仅打开时挂载查询。
- `/me/password` 修改密码页：当前密码/新密码/确认新密码（显示/隐藏切换 + 需求提示），成功后登出跳登录
- `/me/email` 更换邮箱页：当前密码二次认证 → 新邮箱 → 6 位验证码，成功后仅标记 me 缓存失效，清空已被后端撤销的登录态；重新登录后返回 `/me#security`
- `/me/security` 兼容跳转到 `/me#security`；`/me/appearance`、`/me/privacy` 与旧 `/me#profile-appearance` 保留并定位到相应设置行。首次获取资料和锚点变化时定位，后台刷新不拉回旧位置。密码、邮箱仍为独立页面，返回入口指向统一首页账号分组。
- 偏好设置的“编辑器工具栏”复用真实编辑器的默认/自定义收纳函数、主栏尺寸和展开托盘锚点；默认分隔线、底部表情及自定义空页脚与实际使用保持一致。弹窗预览按 Foundation 编辑器框架宽度和视口可用空间测量，主栏不横向滚动，保存的主栏项放不下时直接进入展开托盘。鼠标拖动或触屏长按时图标抬起、其他项实时腾位，松手后才修改表单；取消恢复原布局，点击或打开/关闭设置不修改偏好。键盘可用空格提起/放下、左右键排序、上下键跨栏和 Escape 取消。无区域标题、操作提示、模式切换或常驻位置操作按钮；More 固定，对齐双图标作为整体，表情可从原页脚拖入工具栏。排序保存到本浏览器 localStorage（`wenyousite-web-editor-toolbar-v1`），与 App 分别设置，不写账号 API；恢复默认后使用原自适应布局。无序/有序列表不属于候选。
- 登录终端的跨端安全约束见 `docs/modules/auth.md`
- 参与列表排除自建帖：只有被授予玩家身份（`playerMarked=true`）的帖子才计入，仅回复过而生成的候选成员关系不计入；本人可按“全部 / 公开帖 / 私密帖”分类，他人仅可见公开帖

资料、密码、邮箱与账号安全页面及其弹窗属于功能界面：标题使用系统字体 body 600，正文和控件使用系统字体 body，数字保留 utility 字体；字号与行高消费共享角色，设置行名称与当前值对齐，键盘焦点不叠加 outline 和 ring。

## 2. 页面与路由

| 路由 | 页面说明 | 权限 |
|------|----------|------|
| `/users/[id]` | 概览 Tab：资料头部 + 创作活动汇总 + 可见的最近回复 | 公开（OptionalAuth，登录态显示关系字段与操作） |
| `/users/[id]/moments` | 动态 Tab：完整用户动态瀑布流 | 公开（OptionalAuth） |
| `/users/[id]/threads` | 帖子 Tab：创建/参与二级切换；只挂载当前列表 | 公开（参与列表受 showPlayerBadges 控制） |
| `/users/[id]/bookmarks` | 收藏 Tab：只读收藏列表 | 公开（受 showBookmarks 控制；无权限时不挂载查询） |
| `/users/[id]/following` | 该用户关注的人列表 | 公开（OptionalAuth） |
| `/users/[id]/followers` | 该用户的粉丝列表 | 公开（OptionalAuth） |
| `/me` | 设置首页：资料、主页、安全与等级摘要及按需编辑入口 | Auth（仅本人） |
| `/me/appearance` | 兼容入口，重定向到 `/me#appearance` | Auth（仅本人） |
| `/me/privacy` | 兼容入口，重定向到 `/me#privacy` | Auth（仅本人） |
| `/me/password` | 修改密码（成功后登出跳登录） | Auth（仅本人） |
| `/me/email` | 更换邮箱（当前密码二次认证 + 验证码） | Auth（仅本人） |
| `/me/security` | 兼容入口，重定向到 `/me#security` | Auth（仅本人） |

> 草稿箱不占独立路由：未发布帖列表位于 `/threads/create` 的草稿选择器，入口规则见 `docs/modules/thread-create.md`。

## 3. 涉及 API

| Method | Path | Guard | 用途 |
|--------|------|-------|------|
| GET | `/users/me` | AuthRead | 我的完整资料（含 email、隐私开关、_count） |
| PATCH | `/users/me` | Auth | 修改资料（username/bio/隐私开关），5次/分钟限流 |
| PATCH | `/users/me/avatar` | Auth | 设置头像（传入 mediaId） |
| DELETE | `/users/me/avatar` | Auth | 移除头像（置空 avatar，回到首字母占位） |
| PATCH | `/users/me/profile-cover` | Auth | 原子设置双画幅主页背景（Web 3:1 `mediaId` + 移动端 2:1 `mobileMediaId`） |
| DELETE | `/users/me/profile-cover` | Auth | 同时移除两端主页背景并恢复无背景的紧凑资料卡 |
| POST | `/auth/change-password` | Auth | 修改密码（旧+新），成功后退出全部登录终端并强制重新登录 |
| POST | `/auth/change-email/request-code` | Auth | 更换邮箱第一步：校验当前密码后向新邮箱发送验证码 |
| POST | `/auth/change-email/verify` | Auth | 更换邮箱第二步：验证码确认并更新邮箱 |
| GET | `/users/:id` | OptionalAuth | 用户公开资料；登录态额外返回 isFollowing/isFollowedBy/isBlocked/isBlockedBy |
| GET | `/users/:id/recent-replies` | OptionalAuth | 最近 10 条回复（仅 PUBLIC 帖），不分页，受 showRecentReplies 控制 |
| GET | `/users/:id/moments` | OptionalAuth | 用户发布的未删除动态，Cursor 分页并过滤双向拉黑关系 |
| GET | `/users/:id/created-threads` | OptionalAuth | 创建的帖子（本人可见全部含私密帖，他人仅 PUBLIC），按创建时间倒序，Cursor 分页 |
| GET | `/users/:id/activity-summary` | OptionalAuth | 创作活动汇总：可见动态、自建主题、玩家身份参与主题、回复总数；隐私项无权时为 null |
| GET | `/users/:id/played-threads` | OptionalAuth | 已获授玩家身份的非自建帖子，支持 `visibility=PUBLIC\|PRIVATE`；本人可见公开/私密帖，他人仅可见公开帖，按加入时间倒序和 Cursor 分页 |
| POST | `/users/follow/:id` | Auth | 关注（幂等，首次关注发通知） |
| POST | `/users/:id/tips` | Auth | 向该用户投入不少于 2 升温油（UUID 幂等） |
| DELETE | `/users/follow/:id` | Auth | 取消关注 |
| DELETE | `/users/me/followers/:id` | Auth/write | 移除指定粉丝，幂等且仅解除对方关注我 |
| GET | `/users/:id/following` | OptionalAuth | 该用户的关注列表（公开，用户不存在 404） |
| GET | `/users/:id/followers` | OptionalAuth | 该用户的粉丝列表（公开，用户不存在 404） |
| POST | `/users/me/block/:id` | Auth | 拉黑（幂等 upsert） |
| DELETE | `/users/me/block/:id` | Auth | 取消拉黑 |
| GET | `/users/me/blocks` | AuthRead | 我的黑名单 |
| GET | `/auth/sessions` | AuthRead | 当前用户活跃登录终端（Web / 移动端最多各一条） |
| DELETE | `/auth/sessions/:id` | AuthRead | 退出指定登录终端 |
| DELETE | `/users/me` | Auth | 注销账号并退出全部登录终端 |
| GET | `/threads/draft` | AuthRead | 我的未发布帖列表（草稿箱） |
| DELETE | `/threads/:id` | Auth | 删除草稿（草稿箱操作） |

> **无 body 写操作**：关注/拉黑等无 body 的 POST/DELETE，openapi-fetch 不发送 body 时不带 `Content-Type`，后端可正常解析；**不要**手动设 `Content-Type: application/json` + 空 body（后端 Fastify 返回 40001 "Body cannot be empty"）。

## 4. 响应结构

响应结构以固定 OpenAPI 和 `src/api/types.ts` 的生成类型为事实源。

### GET /users/me → UserMe

```json
{
  "code": 0, "message": "ok",
  "data": {
    "id": "<redacted-id>",
    "email": "<redacted-email>",
    "username": "testthread2",
    "avatar": null,
    "profileCover": null,
    "bio": null,
    "role": "USER",
    "showRecentReplies": true,
    "showPlayerBadges": true,
    "showBookmarks": true,
    "deletedAt": null,
    "createdAt": "2026-07-30T13:52:39.048Z",
    "updatedAt": "2026-07-30T13:52:39.048Z",
    "_count": { "following": 0, "followers": 0 }
  }
}
```

### GET /users/:id（登录态）→ UserPublic

```json
{
  "code": 0, "message": "ok",
  "data": {
    "id": "<redacted-id>",
    "username": "testuser",
    "avatar": null,
    "profileCover": null,
    "bio": null,
    "role": "USER",
    "showRecentReplies": true,
    "showPlayerBadges": true,
    "showBookmarks": true,
    "accountStatus": "ACTIVE",
    "createdAt": "2026-07-29T11:23:55.222Z",
    "_count": { "following": 0, "followers": 0 },
    "isFollowing": false, "isFollowedBy": false, "isBlocked": false, "isBlockedBy": false
  }
}
```

> 已注销用户的公开主页被屏蔽为 `{ id, username: "已注销用户", isDeactivated: true }`；帖子作者、楼主、成员、关注列表、收藏、搜索和通知中的用户摘要也统一显示“已注销用户”与灰色用户图标，不显示内部墓碑用户名或旧头像。注销事务会解除头像与双画幅背景的结构化媒体引用；后端在引用账本对账和宽限期后统一执行孤儿回收。

公开资料的 `accountStatus` 为 `ACTIVE / SUSPENDED / BANNED`。资料卡只在后两种状态显示“该用户已被暂时封禁 / 永久封禁”，不显示处罚原因或具体截止时间。

邮箱是否验证不属于公开身份状态：用户列表、主题/动态详情和个人资料卡均不显示验证徽标；未验证用户仍从本人账号安全入口或受限操作上下文进入验证流程。

用户公开资料、最近动态、创建帖、收藏和参与帖使用 60 秒新鲜期，并在离开页面后保留 30 分钟，返回上一页面时优先复用缓存；关注／粉丝列表使用查看者隔离的 60 秒新鲜期与默认缓存回收策略。其中会随身份变化的 OptionalAuth 数据在 query key 中加入查看者 ID，认证恢复或账号切换后不会复用匿名/其他账号的权限结果。关注、收藏、资料修改等写操作仍主动失效对应查询。

个人主页的创建帖、参与帖和公开收藏与首页、主题帖搜索统一消费完整 `ThreadListItemResponseDto` 基础卡片字段；页面只保留自己的查询 key、权限、排序和空态，不维护较窄的帖子传输模型。个人动态继续与动态首页、搜索和动态收藏共用 `MomentCardResponseDto`。

### GET /users/:id/recent-replies → RecentReply[]

```json
{
  "code": 0, "message": "ok",
  "data": [
    {
      "id": "<redacted-id>",
      "createdAt": "2026-08-01T18:25:14.395Z",
      "floorNumber": null,
      "parentPostId": "<redacted-id>",
      "content": "楼中楼回复内容",
      "threadId": "<redacted-id>",
      "thread": { "title": "管理面板测试帖 1785608711288" },
      "subthreadId": "<redacted-id>",
      "subthread": { "title": "管理面板测试帖 1785608711288" },
      "preview": "楼中楼回复内容"
    }
  ]
}
```

> `parentPostId` 为 null → 楼层回复，非 null → 楼中楼回复（楼层号 floorNumber=null）。`preview` 为 Markdown 剥离后的纯文本截断。

### GET /users/:id/played-threads?limit=3 → Thread[] + meta

```json
{
  "code": 0, "message": "ok",
  "data": [
    {
      "id": "<redacted-id>",
      "title": "管理面板测试帖 1785608711288",
      "ownerId": "<redacted-id>",
      "category": "DEDUCTION", "status": "RECRUITING", "visibility": "PUBLIC",
      "published": true, "publishedAt": "...", "pinned": false,
      "viewCount": 1, "version": 2, "likeCount": 0,
      "defaultSubthreadId": "...", "createdAt": "...", "updatedAt": "...", "deletedAt": null,
      "owner": { "id": "...", "username": "testuser", "avatar": null },
      "defaultSubthread": { "id": "...", "title": "...", "lastPostAt": "..." },
      "topicTags": [],
      "_count": { "members": 1, "posts": 2, "players": 1 }
    }
  ],
  "meta": { "cursor": "...", "hasMore": true }
}
```

### POST/DELETE 关注、拉黑

```json
// POST /users/follow/:id → 201
{ "code": 0, "message": "ok", "data": { "message": "已关注" } }
// DELETE /users/follow/:id → 200
{ "code": 0, "message": "ok", "data": { "message": "已取消关注" } }
// POST /users/me/block/:id → 201
{ "code": 0, "message": "ok", "data": { "message": "已拉黑" } }
// DELETE /users/me/block/:id → 200
{ "code": 0, "message": "ok", "data": { "message": "已取消拉黑" } }
```

### GET /auth/sessions → 登录终端[]

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "id": "<stable-terminal-id>",
      "platform": "web",
      "deviceInfo": "<deprecated-raw-user-agent>",
      "isCurrent": true,
      "signedInAt": "2026-08-05T09:00:00.000Z",
      "lastActiveAt": "2026-08-05T09:15:00.000Z",
      "expiresAt": "2026-08-12T09:15:00.000Z",
      "createdAt": "2026-08-05T09:00:00.000Z"
    }
  ]
}
```

界面只依据 `platform` 映射“Web 端登录”或“移动端登录”，不展示已废弃的 `deviceInfo` 原始 UA。`id` 在 refresh token 轮转期间稳定；`signedInAt` 是本次终端登录时间，`lastActiveAt` 是最近登录/刷新时间，`createdAt` 仅为旧客户端兼容别名。

登录终端的登录、最近活动与到期时间使用精确模式，正文及悬停直接显示用户本地完整年月日和时分，便于核对安全记录。

### GET /threads/draft → Thread[]

```json
{ "code": 0, "message": "ok", "data": [ /* 我的未发布帖，含 defaultSubthread/topicTags/_count */ ] }
```

## 5. 状态管理

| 状态 | 来源 | 管理方式 |
|------|------|----------|
| 用户资料 | `GET /users/:id` | TanStack Query `useQuery`（`queryKeys.users.detailForViewer(id, viewerScope)`） |
| 创作活动汇总 | `GET /users/:id/activity-summary` | TanStack Query `useQuery`（按 viewerScope 隔离，60 秒新鲜期） |
| 最近动态 | `GET /users/:id/recent-replies` | TanStack Query `useQuery` |
| 创建的帖子 | `GET /users/:id/created-threads` | `useInfiniteQuery`（cursor 分页） |
| 参与的帖子 | `GET /users/:id/played-threads` | `useInfiniteQuery`（cursor 分页；query key 含 PUBLIC/PRIVATE/ALL 分类） |
| 我的资料 | `GET /users/me` | TanStack Query `useQuery` |
| 草稿列表 | `GET /threads/draft` | TanStack Query `useQuery`（`queryKeys.threadDrafts`） |
| 关注/拉黑状态 | 用户资料中的 isFollowing/isBlocked | 领域 mutation hook 统一更新/失效用户资料 |
| 编辑器工具栏 | 本机 localStorage | 版本化工具白名单；同页通知与跨标签页 storage 事件同步，坏值回退默认，未知/重复值过滤，新工具追加展开栏 |
| 登录终端 | `GET /auth/sessions` | `queryKeys.auth.sessions(userId)`；`staleTime=0`，退出成功后按稳定终端 ID 从缓存移除 |
| 黑名单 | `GET /users/me/blocks` | `queryKeys.users.blocks(userId)`，取消拉黑后失效缓存 |

登录终端与黑名单的 query key 包含当前用户 ID；AuthContext 中用户身份变化时，根 Provider 还会重新创建 QueryClient，从缓存容器层阻断其他私有数据在账号切换后串用。

头像与主页背景裁切共用上传操作生命周期和状态条：本地准备、媒体上传/处理、业务保存分别显示。准备和上传可“取消上传”并保留裁切供重试；底部“取消”仍表示确认放弃裁切。绑定开始后禁用取消、缩放和重复保存；卸载只忽略本地回调，不承诺撤回服务端请求。背景并行画幅必须全部结算后才解锁，失败重试复用成功画幅，换图、重新取景或取消后忽略旧操作结果。头像仍保留全站头像与帖内头像不同保存权属。

## 6. 组件清单

| 组件 | 路径 | 说明 |
|------|------|------|
| UserProfileShell | `src/components/user/user-profile-shell.tsx` | 由 `(profile)/layout.tsx` 持久挂载的资料头部、权限 Context 与吸顶路由 Tab；切换 Tab 时不卸载 |
| UserProfileTabFallback | `src/components/user/user-profile-tab-fallback.tsx` | Tab 路由慢速切换的局部内容骨架，不重复资料头部、导航或 PageShell |
| UserActivitySummaryCard | `src/components/user/user-activity-summary.tsx` | 概览四项创作统计；精确数字、隐私占位及动态/帖子/最近回复入口 |
| UserProfileCard | `src/components/user/user-profile-card.tsx` | 用户主页头部：有背景图时显示 3:1 背景墙和明确置顶的半覆盖头像；无背景图时回退紧凑默认资料卡 |
| ProfileCover | `src/components/user/profile-cover.tsx` | 背景图展示：支持 Web 3:1 / 移动端 2:1 占位；当前 `PROFILE_COVER` 不生成通用派生图，直接使用接口母版，历史响应若含 `mediumUrl` 则通过 `srcset` 按视口/DPR 选择，并保留原图回退与加载失败状态 |
| UserAvatar | `src/components/shared/user-avatar.tsx` | 共享头像组件：直接使用接口返回的 512×512 WebP 头像母版，不猜测不存在的派生图 URL；无图或加载失败时显示首个可读字符；匿名、已注销或不可用身份忽略旧 URL 并使用中性用户图标；公开资料不显示邮箱验证状态 |
| FollowButton | `src/components/user/follow-button.tsx` | 关注/取消关注切换（未登录跳 /login） |
| BlockButton | `src/components/user/block-button.tsx` | 拉黑/取消拉黑切换（全局无障碍确认框二次确认） |
| UserFollowList | `src/components/user/user-follow-list.tsx` | 关注/粉丝列表（头像 + 用户名链接 + 三态，复用两种列表） |
| FollowListPage | `src/components/user/follow-list-page.tsx` | 关注/粉丝子页面主体（用户名标题 + 返回链接 + 列表） |
| UserRecentReplies | `src/components/user/user-recent-replies.tsx` | 最近回复列表（**仅展示最近 5 条**；整卡通过共享 `getPostHref` 精确定位到对应楼层/楼中楼/正文；正文/楼层/楼中楼三态标识 + preview） |
| UserCreatedThreads | `src/components/user/user-created-threads.tsx` | 创建的帖子列表，复用首页 `ThreadList`/`ThreadCard` |
| UserPlayedThreads | `src/components/user/user-played-threads.tsx` | 复用首页主题帖列表；本人显示“全部 / 公开帖 / 私密帖”，他人不显示私密分类入口 |
| UserThreadsPage | `src/components/user/user-threads-page.tsx` | 帖子 Tab：创建/参与使用二级切换，只挂载当前无限列表 |
| UserBookmarksPage | `src/components/user/user-bookmarks-page.tsx` | 收藏 Tab：尊重公开权限，无权限时不发起收藏请求 |
| DraftList | `src/components/user/draft-list.tsx` | 草稿箱列表（标题/分类/更新时间/继续编辑/删除） |
| SettingsShell | `src/components/user/settings-shell.tsx` | 设置首页内容宽度与功能标题；密码、邮箱子页使用窄表单和返回设置入口 |
| ProfileEditForm | `src/components/user/profile-edit-form.tsx` | 统一设置分组与摘要，按需挂载独立编辑器，一次打开一个编辑弹窗 |
| EditorToolbarSettings | `src/components/user/editor-toolbar-settings.tsx` | 主栏/展开栏排序与区域移动，保存本机偏好或恢复默认，不发送资料写入 |
| UsernameEdit | `src/components/user/username-edit.tsx` | 用户名编辑弹窗，未改动不提交，保留修改冷却与服务端错误 |
| AvatarUploader | `src/components/user/avatar-uploader.tsx` | 头像上传器：预览（512×512 WebP 母版/首字母占位）→ 文件选择校验（仅 jpg/png/webp，排除 svg）→ 共享 Dialog 内用 react-easy-crop 1:1 裁剪 → canvas 优先导出 512×512 WebP，Safari 编码回退时按真实 PNG/JPEG 上传 → 预签名直传（真实字节进度、可取消、同 ID 恢复）→ `PATCH /me/avatar` 立即生效；绑定失败重试复用已上传 mediaId；「移除头像」调 `DELETE /me/avatar` |
| ProfileCoverUploader | `src/components/user/profile-cover-uploader.tsx` | 双画幅背景上传器：同一原图分别调整 Web 3:1 与移动端 2:1 取景框 → 并行生成 1920×640 / 1600×800 高质量图片（优先 WebP，按浏览器真实 PNG/JPEG 回退）→ 并行上传并聚合进度 → 原子绑定；支持失败续传、取消、更换和同时移除 |
| ChangePasswordForm | `src/components/user/change-password-form.tsx` | 修改密码表单（当前/新/确认密码，PasswordInput 显隐切换），成功后登出跳登录 |
| ChangeEmailForm | `src/components/user/change-email-form.tsx` | 更换邮箱表单（当前密码二次认证 → 新邮箱 → 验证码），成功后仅标记 me 缓存失效，清空已被后端撤销的登录态；重新登录后返回 `/me#security` |
| PasswordInput | `src/components/ui/password-input.tsx` | 密码输入框（Eye/EyeOff 显示/隐藏切换） |
| useSetAvatar | `src/api/hooks/use-set-avatar.ts` | 设置/移除头像 hook（PATCH/DELETE `/users/me/avatar`，成功后失效 me/user 缓存） |
| useSetProfileCover | `src/api/hooks/use-set-profile-cover.ts` | 设置/移除双画幅主页背景 hook（PATCH 同时发送 `mediaId` 与 `mobileMediaId`，DELETE 清除两端；成功后失效 me/user 缓存） |
| getCroppedBlob | `src/lib/avatar-crop.ts` | react-easy-crop 裁剪区域 → 512×512 Canvas Blob（优先 WebP，浏览器可回退 PNG） |
| useUserProfile | `src/api/hooks/use-user-profile.ts` | 用户公开资料 hook |
| useUserActivitySummary | `src/api/hooks/use-user-activity-summary.ts` | 按查看者隔离的主页创作汇总 hook |
| useUserFollowList | `src/api/hooks/use-user-follow-list.ts` | 关注/粉丝列表 hook（kind 复用） |
| useUserRecentReplies | `src/api/hooks/use-user-recent-replies.ts` | 最近动态 hook |
| useUserCreatedThreads | `src/api/hooks/use-user-created-threads.ts` | 创建的帖子 hook（cursor 分页） |
| useUserPlayedThreads | `src/api/hooks/use-user-played-threads.ts` | 参与帖子 hook（服务端 visibility 分类 + cursor 分页） |
| useFollowActions | `src/api/hooks/use-follow-actions.ts` | 关注/取消关注 mutation |
| useBlockActions | `src/api/hooks/use-block-actions.ts` | 拉黑/取消拉黑 mutation |
| useMe | `src/api/hooks/use-me.ts` | 我的资料 hook |
| useUpdateProfile | `src/api/hooks/use-update-profile.ts` | 修改资料 mutation |
| useDrafts | `src/api/hooks/use-drafts.ts` | 草稿列表 hook |
| UserProfilePage | `src/app/users/[id]/(profile)/page.tsx` | 用户资料概览：创作汇总与最近回复；URL 仍为 `/users/[id]` |
| MePage | `src/app/me/page.tsx` | 统一设置首页 |
| AccountSecurityPanel | `src/components/user/account-security-panel.tsx` | 双端登录终端、黑名单和账号注销三块安全操作；当前终端不可远程退出 |
| useAccountSecurity | `src/api/hooks/use-account-security.ts` | 登录终端列表/退出、黑名单/取消拉黑、注销账号 hooks |

## 7. 表单与校验

### 资料与隐私编辑（/me）— PATCH /users/me

头像、主页背景、编辑器工具栏和账号管理按需加载。组件下载失败时可在当前弹窗重试，也可以关闭后继续使用其他设置。重试仍失败时提供手动刷新页面入口。

简介和隐私在同一页面内分别保存，复用 `profileSchema`，不包含 username：

- 简介仅提交 `{ bio }`，去除首尾空白，最多 255 字。当前后端不接受空字符串；清空已有简介或仅输入空白会在字段下提示，不发送无效请求，不显示成功。
- 隐私仅提交 `showRecentReplies`、`showPlayerBadges`、`showBookmarks` 三个布尔字段，切换复选框不会立即提交。
- 未改动时禁用保存；简介和隐私分别在弹窗中编辑，页脚只有取消与保存，失败在表单内提示。保存期间禁用重复提交，成功后关闭弹窗并刷新摘要。
- 资料重新获取和用户名保存后，只更新未编辑字段，保留正在编辑的简介/隐私草稿；请求失败保留输入并支持重试。
- 简介、隐私或用户名有草稿时，站内导航先确认放弃；刷新/关页使用浏览器原生提示。同文档历史返回/前进先恢复当前位置，再确认是否离开；保存期间阻止站内离开。

**独立用户名修改**（`UsernameEdit`，`usernameSchema`）：
- 首页只读展示当前用户名，点用户名行打开独立弹窗
- 输入值 trim 后与当前用户名相同 → 保存禁用，不发请求
- 不同则校验后 `PATCH /users/me { username }`。成功后读取当前登录会话最新的资料和凭据，仅合并用户名并用 `setAuth` 同步导航栏，保留保存期间的自动续期和其他资料更新。
- `username`: 2-24 位，字母/数字/中文，禁标点符号与特殊字符

> 用户名修改需间隔 7 天以上，不足时后端返回剩余天数提示；冲突返回 409（code 40900）。限流 5 次/分钟。

## 8. 错误处理

| 错误码 | 场景 | UI 行为 |
|--------|------|---------|
| 404 | 用户不存在 / 已注销 / 隐私开关关闭 | 资料不存在时显示页面空态；查看他人资料时依据公开资料中的隐私开关隐藏对应 Tab/二级入口，不发起收藏、参与帖或最近回复请求 |
| 40100 | 未登录关注/拉黑 | apiClient 拦截器自动跳 /login |
| 40000 | PATCH /users/me 校验失败 | 字段或表单内显示后端 message，保留输入 |
| 40900 | 用户名冲突（后端 ConflictException 409） | "用户名已被占用" |
| 42900 | 资料修改限流 | 表单内显示“操作太频繁，请稍后再试”并保留输入 |
| 网络错误 | fetch 失败 | 显示错误提示 + 重试按钮 |

## 9. 权限与访问控制

| 场景 | 处理 |
|------|------|
| 未登录查看用户主页 | 显示公开资料，不显示关注/拉黑按钮 |
| 查看自己主页 | 显示“设置”入口（跳 /me），不显示关注/拉黑按钮 |
| 查看自己的参与列表 | 只返回已获授玩家身份的非自建帖子（可含私密帖），可按全部/公开帖/私密帖分类 |
| 查看他人的参与列表 | 不显示分类控件；后端仅返回 PUBLIC 且 playerMarked=true 的帖子，绝不返回私密帖 |
| 关注/拉黑他人 | 仅登录；isFollowing/isBlocked 为 true 时按钮切换为取消态；成功后重置用户、内容、搜索、通知与私聊缓存；双方不可见且禁止互动，历史记录保留，解除后按当前权限恢复；失败显示错误 Toast |
| 隐私开关关闭（showRecentReplies/showPlayerBadges/showBookmarks） | 概览不挂载最近回复；帖子页隐藏参与入口；收藏 Tab 隐藏，直达时显示未公开且不发请求 |
| 草稿箱 | 仅本人（登录守卫，isInitialized 后再判断） |
| /me | 仅本人（未登录跳 /login） |
| 注销账号 | 必须输入“注销账号”并再次确认。成功后清空本地登录态并跳首页。 |

用户名、登录终端、黑名单、修改密码、更换邮箱和注销账号的操作都绑定发起账号与原页面。换号或退出后，旧确认和回执立即失效，即使随后切回原账号也不会恢复。离开设置后不再执行旧确认、弹出提示或指定跳转。若同一登录会话已经成功修改密码、更换邮箱或注销账号，仍会清除本地失效的登录态。

## 10. 验收标准

帖子和收藏 Tab 内不再重复同名标题；本人的“我的收藏夹”和新建收藏夹按钮与收藏类型切换同行；前者进入当前类型的私有目录，新建成功直接进入新夹。隐私项使用“公开最近回复 / 公开参与的主题帖 / 公开收藏”，只有收藏项附“收藏夹名称与归类仅自己可见。”；无说明的控件不输出 aria-describedby。头像裁剪仅显示预览与缩放；背景裁剪保留同图分别裁剪、一起保存的规则。

- `/users/[id]` 展示资料卡（头像/用户名/Bio/关注粉丝数）；不展示入站时间
- 资料头部下方提供概览/动态/帖子/收藏路由 Tab，滚动时保持可达；隐私 Tab 按权限隐藏
- 概览仅请求活动汇总和允许公开的最近回复，不挂载动态瀑布流、帖子、收藏或参与列表
- `/users/[id]/moments` 展示完整动态瀑布流，继续使用 cursor 分页与虚拟化
- `/users/[id]/threads` 在创建/参与之间二级切换，只挂载当前列表；两类列表复用首页主题帖卡片与加载状态
- `/users/[id]/bookmarks` 复用首页主题帖卡片只读展示允许访问的收藏；本人显示“我的收藏夹”与新建入口，新建成功进入对应类型的新夹；无权限时不发起收藏请求
- 「关注 N」「粉丝 N」可点击进入 `/users/[id]/following` / `/users/[id]/followers` 列表页
- 关注/粉丝列表展示用户名 + 头像，空态/错误态有占位
- 登录态显示关注/拉黑按钮，点击后状态即时更新（isFollowing/isBlocked + 计数）
- 未登录不显示关注/拉黑按钮；点击其他需登录操作跳 /login
- 关注/拉黑自己不显示按钮
- 最近回复列表渲染（正文/楼层/楼中楼三态标识 + 帖子链接 + preview），**仅展示最近 5 条**，为空/未公开有占位；点击通过共享 `getPostHref` 精确定位到对应楼层/楼中楼/正文；资料头部、创作概览、最近回复及其加载骨架统一使用 Foundation 10px 内容卡圆角，贴边封面由外框裁切；概览两张独立卡和独立回复卡使用 8px 间距，主题帖连续列表只保留分隔线
- 创建的帖子列表使用首页信息层级渲染作者、更新时间、分类/状态、标题、预览、标签与统计，cursor 分页加载
- 参与的帖子列表复用首页信息层级并显示私密徽章，cursor 分页加载，不含自建帖；本人可按全部/公开帖/私密帖分类，他人仅见公开玩家帖
- 已注销用户在全站用户摘要中统一显示“已注销用户”与灰色用户图标
- 全站 `/users/{id}` 链接可正常跳转
- 草稿箱（`/threads/create` 草稿列表）列出我的未发布帖，可跳转编辑、可删除
- `/me` 首页只展示摘要；点击进入编辑，未改动不可提交，用户名、简介与公开范围统一使用“取消／保存”页脚。公开范围摘要列出具体公开项目（最近回复、参与主题帖、收藏），不以“全部公开”概括账号。简介和公开范围分别保存，成功刷新摘要并关闭，失败保留输入；后台刷新不得覆盖草稿。
- `/me/appearance`、`/me/privacy` 与旧外观锚点正确跳转到合并页对应位置；背景默认电脑端预览，切换移动端后正确显示独立背景或旧背景兜底
- 登录终端弹窗以“Web 端登录/移动端登录”展示双端登录终端，不显示原始 UA
- 登录终端弹窗正确标记当前终端，并可退出另一登录终端
- 登录终端登录时间在 token 轮转后保持不变，账号切换不复用旧账号缓存
- 黑名单弹窗可查看并取消拉黑，加载、失败重试与空状态均可见
- 注销入口位于首页底部独立行；弹窗输入确认文字后仍需最终确认，失败保留状态，成功清空登录态

编辑弹窗有未保存修改时，关闭、Escape、遮罩或离页均先确认；提交期间禁止关闭与重复写入。关闭后焦点返回入口；简介字段校验失败后，待控件恢复可编辑再将焦点返回输入框。分组首尾行与单行组的高亮贴合圆角，表单焦点只有一层，错误态保留错误色。明暗主题验收覆盖 1024–1920px 桌面视口、长文本与 200% 缩放。

`e2e/settings-workspace.spec.ts` 使用合成 API 数据检查布局、弹窗、草稿保护、失败重试和裁剪；其中 200% 使用 CSS zoom 模拟，不能替代浏览器原生缩放验收。`e2e/settings-real-api.spec.ts` 使用正式一次性隔离 runner，通过本地邮件收件箱注册临时账号，验证简介和隐私持久化、终端撤销、取消拉黑、邮箱验证码及冷却、密码修改后退出、注销二次确认。账号与邮件随 runner 回收，不借用负责人正在操作的日常开发数据。普通 E2E runner 关闭对象存储，图片成功上传与绑定需另用具备隔离媒体服务的环境验收。

简介上限255按Unicode码点计数，与后端一致；不支持清空已填写简介的约束不变。

## 本人关注与粉丝管理

本人公开主页进入 `/users/[id]/following` 或 `/users/[id]/followers` 时显示“关注／粉丝”共享页签与计数，保留深链、返回入口和各自的滚动位置；他人列表继续浏览。采用无卡片外框或阴影的紧凑扁平列表，头像 36px，昵称单行省略，等级使用现有元信息样式，分隔线从昵称处起。行内不重复展示关系，也不另起操作行。

资料卡和本人关系页签直接展示资料响应的 `_count.following` / `_count.followers`，统计口径为当前查看者可见且未注销的账号，与对应列表一致。计数由服务端提供，客户端不按列表长度重算或额外请求列表补数；已有资料刷新和关系变更后的缓存失效负责更新显示。游客资料可能命中最长五分钟的服务端缓存，客户端不绕过该缓存。契约来源及消费者验证见 [API 契约](api-contract.md#本人关系管理兼容扩展)。

- 复用 [Foundation 控件角色与 Web 映射](../design-system.md)：关注／回关使用 `Button default` 主操作，已关注／互相关注使用 `secondary` 浅底状态，更多使用 `ghost` 图标；本次关系控件与菜单项的实际点击区域均至少 48px。色彩、圆角、弹层与阴影沿用现有 Token，不增加全局样式变体。
- 状态按钮与更多图标打开同一个右对齐锚定菜单。菜单顺序为私聊、取消关注、移除粉丝、拉黑、举报；私聊仅在现有 `/meta` 的 `capabilities.directMessages === true` 时显示，取消关注仅在已关注时显示，移除粉丝仅在对方关注我时显示（包括关注页的互关用户）。先关闭菜单，再进入对应操作或既有私聊／用户举报入口。
- 关注列表取消关注后移出该行。粉丝列表回关后显示互关；取消关注仅改变自己的方向，该粉丝仍在原位；移除粉丝仅解除对方关注我，保留我的关注，不发送通知且允许对方再次关注。
- 移除粉丝、拉黑均用共享 Dialog 确认，默认聚焦取消，最终提交统一使用 destructive；提交中禁止关闭和重复写入。拉黑不取消任何关注方向，按服务端可见性重新读取相关列表、资料和内容缓存。
- 菜单支持方向键、Home／End、Escape 和触发位置焦点恢复。菜单直接写入后若行仍在，焦点进入该行当前可用关系按钮；移行后进入下一行或列表标题。账号或目标失效时关闭原菜单与确认框，旧响应不修改当前界面。
- 同一查看者与目标共享关注、取消关注、移除、拉黑和取消拉黑的忙碌状态；跨页签或组件不能发起冲突操作。成功后取消旧读取，更新或重取列表并失效资料与本人计数。
- 网络中断或服务端结果不明不重放写入：关注类操作只读核对完整列表，拉黑类操作只信任目标资料的权威 `isBlocked`。确认目标态后正常收敛；投影相反或读回失败仍保留结果不明锁，仅提供“刷新核实”。缓存重置不会释放锁；用户显式只读核实完成后才能继续，既有主页按钮也有核实入口。
- 可选 `viewerIsFollowing` 与 `viewerIsFollowedBy` 缺失时显示“状态未知”，不猜测关注方向或开放关系菜单。

契约来自 Backend `ea1ff7e2c6baeae6bf0316e87812ba37bc823d7a`，本次菜单复用已发布的私聊、拉黑、举报与能力端点，不新增 API 字段。Foundation 交互依据 [已提交规范](https://github.com/morenk/wenyousite-foundation/blob/7263db135530326ac42b206eeffbf6f179513a91/docs/interaction.md#本人关注与粉丝管理)，当时运行依赖锁定 v7.1.0，现行版本以 `foundation.lock.json` 为准。组件、hook 与隔离浏览器回归覆盖菜单顺序、权限与能力、焦点、方向、确认、跨挂载防重、切账号、旧响应和未知结果核对；浏览器写入仅使用正式隔离 runner。

### 列表失败与离页保护

最近回复、创建帖、参与帖、收藏及关注列表区分空结果、读取失败和访问失效。创建帖列表的 404 表示用户不存在；最近回复、参与帖与收藏按对应契约区分用户不存在或未公开，不将网络或服务错误解释为隐私关闭；临时刷新失败保留已加载内容并提供重试，401/403/404 访问失效隐藏旧内容。共享主题/动态列表在错误期间暂停自动续页，重试成功后恢复。

设置与帖子管理共用 `useNavigationGuard`，各自保留保存锁、确认文案和管理编辑器的 flush/版本复核。各浏览器统一按本次文档记录的真实 history 位置先恢复再确认，在 React 消费导航前拦截并保留 Next state，不插入哨兵项。站内链接、站外链接、后退和前进共享并发保护；新窗口、下载与当前页面锚点不触发放弃。刷新/关闭由浏览器原生保护；未知的其他文档历史项依赖原生离页事件，不猜测前后距离。

## 手机“我的”

公开 `/account` 是手机主分支：游客可登录、注册、切换外观、自愿下载与添加到主屏幕；已登录时展示本人头像、关注／粉丝、钱包、等级经验、收藏、草稿、温油和设置，以及主题／动态／参与／回复内容。全部复用现有 Hook 与列表组件。`/me` 保留原受保护账号设置路由，手机设置末尾提供外观、PWA 安装、自愿下载和退出。未新增认证状态或 API。
