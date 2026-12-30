# 收藏模块

## 1. 目标与范围

实现收藏主题帖和动态、两套完全独立的私有收藏夹目录、我的收藏管理、他人主题帖/动态收藏公开查看（尊重 `showBookmarks` 隐私）。

**当前能力：**
- 主题帖与动态详情首次收藏时先选择收藏夹；已收藏时直接取消
- `/bookmarks` 我的收藏管理页（主题帖/动态分栏，各自使用可搜索纵向目录、移动、取消/撤销收藏和 cursor 分页；两套目录允许同名）
- 用户资料页 `/users/[id]/bookmarks` 收藏 Tab（公开主题帖/动态分栏，不暴露收藏夹；尊重 showBookmarks）
- 登录后全局导航显示“收藏”；主题帖详情页和个人资料相关区域继续保留上下文入口

### 本人楼层与回复

登录且服务端契约支持时，主楼层、原楼层与楼中楼通过更多菜单查询本人收藏状态。打开菜单才请求 `GET /post-bookmarks/{postId}`，同路径 PUT 收藏、DELETE 取消。状态不可见时不显示写入入口，临时错误可重试。

「我的收藏」的「楼层与回复」使用 `/bookmarks?type=posts`，独立于主题帖和动态目录，不进入他人资料。按账号隔离，使用 `GET /post-bookmarks` 的不透明游标分页。跳转前重查状态，按 `threadId` 和 `postId` 定位，有 `parentPostId` 时直达独立讨论。不可访问或已取消时移除旧摘要，拉黑和解除拉黑会重置缓存。

## 2. 页面与路由

| 路由 | 页面说明 | 权限 |
|------|----------|------|
| `/bookmarks` | 我的收藏管理（取消收藏） | Auth（仅本人） |
| `/users/[id]/bookmarks` | 该用户公开收藏 Tab（read-only） | 公开（OptionalAuth，showBookmarks 关闭时不发起列表请求） |

详情页操作区（点赞/订阅旁）加 `BookmarkButton`（登录显示）。

## 3. 涉及 API

| Method | Path | Guard | 用途 |
|--------|------|-------|------|
| GET | `/bookmarks?cursor=&limit=&folderId=` | AuthRead | 我的收藏列表（完整主题帖卡片 + `bookmarkId` / `bookmarkFolderId`） |
| GET | `/bookmarks/folders` | AuthRead | 获取主题帖收藏夹 |
| POST | `/bookmarks/folders` | Auth | 新建主题帖收藏夹 |
| PATCH / DELETE | `/bookmarks/folders/:id` | Auth | 重命名 / 删除自定义主题帖收藏夹 |
| POST | `/bookmarks` | AuthRead | 收藏主题帖；不传可选 `folderId` 时进入默认收藏夹 |
| PATCH | `/bookmarks/:id` | AuthRead | 移动到自己的其他收藏夹 |
| DELETE | `/bookmarks/:id` | AuthRead | 取消收藏（按记录 id） |
| GET | `/users/:id/bookmarks` | OptionalAuth | 该用户公开收藏（完整主题帖卡片；不返回私有收藏元数据） |
| GET | `/moments/bookmarks?folderId=` | AuthRead | 我的动态收藏（完整动态卡片 + `bookmarkFolderId`） |
| GET | `/moments/bookmark-folders` | AuthRead | 获取动态收藏夹 |
| POST | `/moments/bookmark-folders` | Auth | 新建动态收藏夹 |
| PATCH / DELETE | `/moments/bookmark-folders/:id` | Auth | 重命名 / 删除自定义动态收藏夹 |
| POST / DELETE | `/moments/:id/bookmark` | Auth | 收藏/取消动态；POST 可选 `folderId` |
| PATCH | `/moments/:id/bookmark` | Auth | 移动动态收藏 |
| GET | `/users/:id/moment-bookmarks` | OptionalAuth | 该用户公开的动态收藏；不返回私有收藏元数据 |
| GET | `/threads/:id` | AuthRead | 登录态附加 `isBookmarked` + `bookmarkId`（详情页按钮状态） |

## 4. 响应结构

响应结构以固定 OpenAPI 和 `src/api/types.ts` 的生成类型为事实源。

契约 `5.20.1-dev.20260911.1` 起，主题帖夹 `bookmarkCount`、动态夹 `momentBookmarkCount` 均表示当前用户可见的收藏总数，与对应列表共用可见性规则且不受分页影响。Web 直接展示服务端总数，不用已加载页的条数推算；数量为零的自定义夹仍保留目录入口。主题帖夹上弃用的兼容 `momentBookmarkCount` 同样按可见性计数，Web 继续使用独立动态夹端点。

### GET /bookmarks?limit=3 → { ...thread, bookmarkId }

```json
{
  "code": 0, "message": "ok",
  "data": [
    {
      "id": "<redacted-id>",
      "title": "管理面板测试帖",
      "category": "DEDUCTION",
      "status": "RECRUITING",
      "visibility": "PUBLIC",
      "published": true,
      "pinned": false,
      "tipTotal": "0",
      "createdAt": "2026-08-01T18:25:11.069Z",
      "updatedAt": "2026-08-01T18:25:11.069Z",
      "deletedAt": null,
      "owner": { "id": "<redacted-id>", "username": "testuser", "avatar": null, "level": 1 },
      "defaultSubthread": { "id": "<redacted-id>", "title": "主贴", "lastPostAt": null },
      "topicTags": [],
      "_count": { "members": 1, "players": 1, "posts": 3 },
      "preview": "主题帖正文摘要",
      "coverImages": [],
      "bookmarkId": "<redacted-id>",
      "bookmarkFolderId": "<redacted-id>"
    }
  ],
  "meta": { "cursor": "<redacted-id>", "hasMore": false }
}
```

### POST /bookmarks / DELETE /bookmarks/:id

```json
// POST → 201
{ "code": 0, "message": "ok", "data": { "id": "cmsbh...", "userId": "...", "threadId": "...", "createdAt": "..." } }
// DELETE → 200
{ "code": 0, "message": "ok", "data": { "message": "已取消收藏" } }
```

### GET /threads/:id（登录态附加）

```json
{ "isBookmarked": true, "bookmarkId": "<redacted-id>", "...": "..." }
```

> 私密帖：非参与人收藏返回 404；`/users/:id/bookmarks` 对他人只暴露 PUBLIC + 查看者参与中的私密帖。

> 合同 `5.1.0-dev.20260817.1` 起，收藏与首页、搜索、个人创建/参与列表共用 `ThreadListItemResponseDto` 基础字段；我的收藏只在基础卡片上叠加管理 ID。

## 5. 状态管理

| 状态 | 来源 | 管理方式 |
|------|------|----------|
| 我的收藏 | `GET /bookmarks` | 按 folderId 分 key 的 `useInfiniteQuery` |
| 主题帖收藏夹 | `GET /bookmarks/folders` | 独立 Query Key；新建先将响应加入已有目录缓存，再失效目录；移动后失效主题帖目录计数与列表 |
| 动态收藏夹 | `GET /moments/bookmark-folders` | 独立 Query Key；新建先将响应加入已有目录缓存，再失效目录；移动后失效动态目录计数与列表 |
| 他人收藏 | `GET /users/:id/bookmarks` | `useInfiniteQuery`（`queryKeys.users.bookmarks(id)`，404→error 显示未公开） |
| 他人动态收藏 | `GET /users/:id/moment-bookmarks` | 独立 `useInfiniteQuery`；不读取本人分类信息 |
| 详情页收藏态 | `GET /threads/:id` 的 isBookmarked/bookmarkId | `useQuery`（`queryKeys.threads.detail(id)`） |
| 收藏/取消 | POST/DELETE | 领域 mutation hook 统一更新详情并失效收藏列表 |

## 6. 组件清单

| 组件 | 路径 | 说明 |
|------|------|------|
| BookmarkButton | `src/components/user/bookmark-button.tsx` | 详情页收藏/取消切换 |
| BookmarkFolderPickerDialog | `src/components/user/bookmark-folder-picker-dialog.tsx` | 选择现有分类或就地新建后确认收藏 |
| BookmarkFolderManagement | `src/components/user/bookmark-folder-management.tsx` | 当前自定义夹标题旁的管理菜单，重命名与删除确认弹窗 |
| BookmarkFolderBar | `src/components/user/bookmark-folder-bar.tsx` | 当前内容类型的纵向目录、名称搜索、数量与新建入口 |
| CreateBookmarkFolderButton | `src/components/user/create-bookmark-folder-button.tsx` | RHF + Zod 新建弹窗；按当前内容类型调用独立端点 |
| BookmarkThreadCard | `src/components/user/bookmark-thread-card.tsx` | 连续收藏列表行（标题/封面/作者/分类/时间/目录/更多操作）；封面复用可见封面同时播放 |
| BookmarkList | `src/components/user/bookmark-list.tsx` | 我的主题帖收藏列表与分页 |
| BookmarkMomentList | `src/components/user/bookmark-moment-list.tsx` | 按需加载动态收藏瀑布流，使用页面并行获取的数据 |
| BookmarkMomentCard | `src/components/user/bookmark-moment-card.tsx` | 动态收藏卡片、移动与取消收藏 |
| UserBookmarksSection | `src/components/user/user-bookmarks-section.tsx` | 资料页收藏 Tab 复用首页主题帖列表卡片，保持只读（404=未公开） |
| UserBookmarksPage | `src/components/user/user-bookmarks-page.tsx` | 收藏 Tab 页面与权限门；无权限时不挂载列表查询 |
| useBookmarks | `src/api/hooks/use-bookmarks.ts` | 我的收藏 hook |
| useUserBookmarks | `src/api/hooks/use-user-bookmarks.ts` | 他人收藏 hook |
| useBookmarkActions | `src/api/hooks/use-bookmark-actions.ts` | 收藏/取消收藏 mutation |
| BookmarksPage | `src/app/bookmarks/page.tsx` | 我的收藏管理页；主题帖/动态分类复用共享 `Tabs` |

## 7. 交互规则

选择收藏夹弹窗在操作标题下仅显示目标内容名称，不重复解释选择动作。个人主页收藏类型切换与本人的“我的收藏夹”、新建收藏夹入口同行，不重复“收藏”标题。

- 详情页按钮：已收藏直接取消；未收藏打开“收藏到”弹窗，预选默认夹，可选择或就地新建后确认
- 可操作收藏未选中时使用中性描边，选中后仅使用 Foundation 金色实心书签，容器保持透明；文字保持正文色，请求中保留原状态视觉，并通过稳定“收藏”名称与 `aria-pressed` 暴露状态
- 收藏与取消收藏不显示普通成功 Toast。管理页取消后提供 10 秒的撤销入口，恢复到原收藏夹。离开列表或同一账号刷新凭据后仍可撤销，失败时保留错误反馈和重试入口。
- 退出或切换账号会立即撤下撤销提示。即使切回原账号，旧操作也不能再次提交撤销，迟到的收藏和目录操作回执不会弹出提示、关闭弹窗或触发导航。已提交的操作仍按原流程完成缓存同步。
- `/bookmarks` 在“我的收藏”标题同行切换主题帖和动态。保留右侧账户栏，左侧目录占中列 24%，宽度限制在 80–176px，与内容间距 12px。目录固定“全部收藏”在首位，名称最多两行并以共享 Tooltip 展示全文。目录独立滚动，搜索和新建入口保持可见。
- 搜索仅筛选当前类型的目录，不改变主区选择或汇总数量。唯一匹配时可按 Enter 选中，输入法组词阶段不触发。向下键从搜索框进入结果，上下键移动焦点，Escape 清空搜索。清空筛选和恢复历史目录时只在目录内定位选中项。
- 主动更换分类或收藏夹后从首项浏览，重复选择同一目录不新增历史记录。主题帖使用连续列表，标题和缩略图共用详情入口，明确悬停、聚焦或按下时沿用主题帖首屏预取策略，不预读会计入浏览量的详情。
- 选中动态时才加载瀑布流组件，加载期间主区显示占位，目录与内容请求可同时进行。文字动态的完整标题仅在封面显示一次，图片动态仍保留封面下的标题。
- 当前类型和目录分别写入 `type` / `folder` URL 参数；刷新和历史返回恢复定位，两个类型在页内分别记住选择；无效目录回到全部；仅挂载当前类型的列表
- 动态列表组件仅在切换至动态收藏时加载。下载失败时在内容区提供重试，目录和分类切换保持可用。重试仍失败时可手动刷新页面。
- 空的自定义收藏夹仍显示在目录中，不按收藏数量过滤；新建失败保留名称和弹窗供重试，目录加载失败显示重试并保留 URL 定位
- 仅当前选中的自定义夹标题旁显示紧凑“更多收藏夹操作”；全部和默认夹无入口，侧栏不重复管理按钮。菜单支持方向键、Escape 和关闭后焦点归还；长名称换行，按钮不受挤压
- 重命名弹窗预填并聚焦全选名称，使用 RHF + Zod 校验 trim 后 1–24 字符，Enter 保存。失败保留输入和弹窗，名称错误关联输入，其他错误显示在表单内；成功不弹提示，保持 ID/URL，原地更新目录和标题并清空目录搜索
- 删除须二次确认：“收藏夹内的收藏会移到默认收藏夹，收藏内容不会删除。”确认按钮为危险色，初始焦点在取消。失败不离开当前夹。成功时若仍停留在原目录，按响应 `destinationFolderId` 进入同类型默认夹，以 replace 更新 URL，并显示一次简短提示，焦点落回内容标题。若已离开，后续仅同步缓存，不改变当前位置与焦点
- 写入期间保留当前收藏内容，仅禁用管理按钮与弹窗内操作并显示局部进度，防止 Escape 或重复提交中断反馈
- 重命名先更新对应目录缓存；列表通过稳定 folderId 解析新名称。删除先移除目录并将可见计数加到目标夹、迁移已加载私有收藏的归属及目标夹列表快照，清除被删夹查询，然后后台失效当前类型的目录和私有列表。动态列表同时限制在当前用户作用域，不触及另一类型、其他用户和公开收藏缓存；目标夹先展示合并去重的已知记录并清空旧分页 cursor，防止自动翻页跳过迁入记录，最终顺序、计数及分页由后台从首屏请求校准
- 新建成功时，若原表单仍打开且没有切换地址，清除目录搜索并进入新收藏夹。已关闭或重新打开的表单不接收上一次请求结果。主区显示目录名称与数量，全部视图在条目中标注所属目录
- 本人资料收藏页标题区显示“我的收藏夹”，进入 `/bookmarks?type=当前类型` 查看全部私有目录；按当前分栏显示“新建主题帖收藏夹”或“新建动态收藏夹”，在原弹窗中完成新建时打开对应类型与新夹 URL。他人资料收藏页不显示管理操作
- 每条收藏的“更多收藏操作”菜单提供移动和取消；移动复用带名称搜索的收藏夹选择弹窗，当前夹不可重复提交，失败保留选项与错误；操作后同步当前列表与目录计数
- 资料页收藏 Tab 以主题帖/动态分栏公开展示，始终不显示收藏夹归类；未公开时隐藏主 Tab，直达路由不发起列表请求
- 私密帖仅参与人可收藏（后端校验）

## 8. 错误处理

| 错误码 | 场景 | UI 行为 |
|--------|------|---------|
| 404 | 私密帖非参与人收藏 / 收藏不存在 / 他人未公开收藏 | toast 后端 message；资料页区块显示"该用户未公开收藏" |
| 409 | 重复收藏 | toast 后端 message |
| 40100 | 未登录收藏 | apiClient 跳 /login（页面另有登录守卫） |
| 网络错误 | 列表加载失败 | 错误态 + 重试按钮 |
| 我的主题帖收藏 | 下一页临时加载失败 | 保留已加载收藏，暂停自动加载。列表末尾可手动重试同一页，请求期间禁用按钮 |
| 我的主题帖收藏 | 访问受限或游标失效 | 隐藏旧内容，重试时从第一页重新读取 |

## 9. 权限与访问控制

| 场景 | 处理 |
|------|------|
| 收藏/取消 | 仅登录（详情页按钮登录显示；/bookmarks 登录守卫） |
| 我的收藏 | 本人全部可见可管理 |
| 他人收藏 | 主题帖与动态公开接口共同强制 showBookmarks；未公开 404 → 前端占位 |
| 私密帖收藏 | 仅参与人（后端校验，非参与人 404） |

## 10. 验收标准

- 主题帖与动态详情首次收藏均弹出收藏夹选择，已收藏再次点击直接取消
- 可操作收藏按钮正确呈现金色选中态；导航入口、收藏列表指标等只读书签继续使用通用导航/信息色
- `/bookmarks` 两类内容均支持收藏夹筛选、新建、重命名、删除、移动、取消收藏与 cursor 分页；删除只迁移收藏，不删除收藏内容
- 主题帖夹与动态夹从不同端点读取和创建，可分别新建同名目录，切换分栏不会把一侧选中的 folderId 带到另一侧
- 登录后全局导航栏显示收藏入口
- 用户资料页公开主题帖和动态收藏但不公开分类；本人可进入我的收藏夹或新建后直接进入空夹；他人未公开时隐藏入口且直达显示占位
- 私密帖收藏权限由后端保证

自有收藏与个人主页公开收藏遵循[列表动图封面策略](home.md#11-列表动图封面)，点击封面进入详情，省流量偏好全站共用。

新建与管理收藏夹统一以Unicode码点校验1–24个字符，支持上限内完整emoji名称。

手机小于 768px 时，收藏目录与内容纵向排列，目录限高并独立滚动，保留目录搜索、新建、改名、删除与类型切换；桌面继续使用目录与内容双栏。
