# 搜索模块

## 1. 目标与范围

实现全站搜索入口与结果页，并在主题帖详情中提供继承帖子访问权限的楼层搜索；两处复用分页协议、结果列表与精确定位能力。

**当前能力：**
- `/search` 搜索页：输入框（URL `q`、`tab` 同步）+ 四类结果 Tab（动态 / 主题 / 楼层 / 用户）
- 导航栏搜索图标入口
- loading / error / empty / data 四态
- `/threads/[id]` 帖内搜索面板：覆盖全部子贴与楼中楼，不离开当前主题帖即可检索和定位

## 2. 页面与路由

| 路由 | 页面说明 | 权限 |
|------|----------|------|
| `/search` | 搜索页（`?q=` 关键词同步） | 公开 |
| `/threads/[id]` | 排头或阅读栏的“搜索本帖”打开对话框 | 继承主题帖访问权限 |

首页与普通搜索入口进入 `/search`，默认选中主题。动态列表和详情的搜索入口进入 `/search?tab=moments`。手机与桌面使用同一套路由。

## 3. 涉及 API

| Method | Path | Guard | 用途 |
|--------|------|-------|------|
| GET | `/search/moments?q=&cursor=&limit=20` | OptionalAuth | 动态 Tab 按需查询，游标分页并按查看者过滤拉黑关系 |
| GET | `/search/threads?q=&cursor=&limit=20` | OptionalAuth | 主题帖 Tab 按需查询，返回完整首页卡片并按相关度游标分页 |
| GET | `/search/users?q=` | OptionalAuth | 用户 Tab 按需查询，最多 20 条 |
| GET | `/search/posts?q=&cursor=&limit=20&includeBody=true` | OptionalAuth | 楼层 Tab 按需查询，相关度游标分页 |
| GET | `/threads/:threadId/search/posts?q=&cursor=&limit=20&includeBody=true` | OptionalAuth | 搜索本帖全部子贴中的楼层与楼中楼 |
| GET | `/search?q=` | OptionalAuth | 旧客户端兼容聚合端点，新前端不调用 |

> 各 Tab 不会并发预取，只请求当前分类，切换后才请求对应端点。动态、主题帖与楼层都使用游标分页，动态与楼层关键词至少 2 个字符；楼层每页 20 条且每个主题帖最多 3 条。用户结果排除注销账号，动态、主题帖与楼层仅返回公开内容。主题帖结果与首页复用完整 `ThreadCard`，封面仍只使用 `coverImages[0]`。用户与楼层结果的独立卡片采用 Foundation 10px 圆角、8px 卡片间距；主题帖连续列表只保留行分隔线。

> 主题帖和楼层 Tab 属于用户显式搜索，因此仍展示已注销作者留下的公开历史内容；这些搜索结果不会写入首页 `threads` 发现缓存。

> Web 的全站和帖内内容搜索显式开启 `includeBody=true`，覆盖主贴、子贴正文与楼层。旧客户端省略时仍只返回楼层；响应 `kind=BODY` 显示“正文”并跳转到对应子贴，`FLOOR` 保持原有定位。

> 帖内搜索使用相同的短词限制、相关度排序和游标，但不套用“每个主题帖最多 3 条”；PRIVATE 帖仅成员可搜，未发布帖仅楼主可搜。搜索结果携带 `parentPostId`，楼中楼可直接进入独立讨论页。

## 4. 响应结构

聚合兼容端点与分类端点都以固定 OpenAPI 和 `src/api/types.ts` 的生成类型为事实源。

### GET /search?q=测试 → SearchResult

```json
{
  "code": 0, "message": "ok",
  "data": {
    "users": [
      {
        "id": "<redacted-id>",
        "username": "测试用户",
        "avatar": null,
        "bio": "一起写故事"
      }
    ],
    "threads": [
      {
        "id": "<redacted-id>",
        "title": "测试帖子喔",
        "category": "DEDUCTION",
        "createdAt": "2026-07-30T16:09:39.257Z",
        "owner": { "id": "<redacted-id>", "username": "morenk", "avatar": null },
        "_count": { "members": 1, "posts": 1 }
      }
    ],
    "posts": [
      {
        "id": "<redacted-id>",
        "floorNumber": 1,
        "content": "这是主题帖的正文预览内容…",
        "createdAt": "2026-07-29T11:34:53.501Z",
        "author": { "id": "<redacted-id>", "username": "testuser" },
        "thread": { "id": "<redacted-id>", "title": "智能排序测试帖" },
        "subthread": { "id": "<redacted-id>", "title": "主讨论区" }
      }
    ]
  }
}
```

> 用户结果只含公开展示所需的 `id/username/avatar/bio`；主题帖结果包含首页卡片所需的 `preview/status/pinned/topicTags/defaultSubthread/_count/tipTotal`，楼层项含 `floorNumber/thread/subthread` 供跳转。

## 5. 状态管理

切换关键词、关闭帖内搜索或离开搜索页时，最后一个使用该查询的视图卸载后，中止仍在进行的读取。其他视图仍在使用的同一请求继续执行，成功结果和已加载的分页继续按原有规则复用。

| 状态 | 来源 | 管理方式 |
|------|------|----------|
| 动态结果 | `GET /search/moments?q=&cursor=` | `useInfiniteQuery`，仅动态 Tab 激活且关键词不少于 2 字符时 enabled；缓存按查看者隔离 |
| 主题帖结果 | `GET /search/threads?q=&cursor=` | `useInfiniteQuery`，仅主题帖 Tab 激活时 enabled，每页显式请求 20 条 |
| 用户结果 | `GET /search/users?q=` | `useQuery`，仅用户 Tab 激活时 enabled |
| 楼层结果 | `GET /search/posts?q=&cursor=` | `useInfiniteQuery`，仅楼层 Tab 激活且关键词不少于 2 字符时 enabled |
| 帖内楼层结果 | `GET /threads/:threadId/search/posts?q=&cursor=` | `useThreadSearchPosts`；仅提交有效关键词后请求，按 threadId 隔离缓存 |
| 已提交关键词和分类 | URL `q`、`tab` | nuqs 管理。提交关键词追加历史，切换分类替换当前历史。`tab` 支持 `moments`、`threads`、`posts`、`users`，缺省及无效值按 `threads` 处理 |
| 输入框 | 组件本地 | 非受控 ref（表单 `key={q}` 随已提交 URL 关键词重挂载） |

搜索结果按查看者隔离，离开页面后保留 30 分钟缓存；切换账号时不复用上一位查看者的占位结果。拉黑或解除后取消相关在途查询并清除旧结果，再按当前权限重取。关键词变化时结果组件本身不重挂载；新请求期间保留上一组已完成结果、显示列表顶部更新线，避免内容区先清空再跳动。

## 6. 组件清单

| 组件 | 路径 | 说明 |
|------|------|------|
| SearchResults | `src/components/search/search-results.tsx` | 基于共享 `Tabs` 的四类结果、分类 loading/error/empty、短词提示与动态/主题帖/楼层加载更多 |
| ThreadCover | `src/components/thread/thread-cover.tsx` | 与首页共用的主题帖单封面 |
| useSearchThreads / useSearchUsers | `src/api/hooks/use-search.ts` | 主题帖游标分页与用户一次性分类查询 hooks |
| ThreadList / ThreadCard | `src/components/thread/` | 首页与搜索共同使用的主题帖列表、卡片及四态反馈 |
| useSearchMoments | `src/api/hooks/use-search.ts` | 动态游标分页 hook，缓存键包含当前查看者 |
| useSearchPosts | `src/api/hooks/use-search.ts` | 楼层游标分页 hook，透传 `meta.cursor` |
| useThreadSearchPosts | `src/api/hooks/use-search.ts` | 帖内楼层分页 hook，与全站楼层共享分页核心 |
| PostSearchResultList | `src/components/search/post-search-result-list.tsx` | 全站与帖内共享的楼层结果、统一 Markdown 纯文本预览、加载更多和精确定位列表 |
| ThreadPostSearch | `src/components/thread/thread-post-search.tsx` | 帖内搜索对话框，处理输入、加载、失败、空结果和结果列表 |
| SearchPage | `src/app/search/page.tsx` | 紧凑排头合并页面标题与搜索表单；下方承载结果四态 |

## 7. 交互规则

帖内搜索标题使用“搜索本帖内容”，不另设检索范围副标题；仍搜索正文、楼层与楼中楼，保留最少字符限制和结果类型。

- 输入框提交 → nuqs 更新 `q`；空白输入移除参数，非空值由适配器统一编码
- 搜索表单的 `key={q}` 使输入框随 URL 变化重挂载（含浏览器前进/后退）；结果区保持同一查询观察者以承接旧内容
- 四类结果通过共享 `Tabs` 切换并继承方向键、Home/End 与 ARIA 语义。切换时保留关键词，已加载结果由 TanStack Query 缓存。打开详情时在当前文档记录查看者、历史项及滚动位置，返回后恢复，用户主动滚动时停止校准。
- 手机使用「动态 / 主题 / 楼层 / 用户」短标签，桌面附带图标。楼层分类的输入提示和无障碍名称明确包含正文及楼层。
- 用户名和主题帖允许单字符。单字符进入动态或楼层时不请求接口，提示至少 2 个字符，提供“搜主题”“搜用户”直接切换。
- 从当前响应的纯文本中优先截取命中片段并按字面量高亮。正文及楼层沿用 Markdown 摘要与身份投影。主题仅使用标题与现有预览，动态仅使用标题和 `contentExcerpt`，缺少命中时不补取详情、不猜测内容。换词加载期间不以新词标记旧结果。
- 在当前标签页打开结果后，等目标内容可见再定位首处匹配文字。支持 CSS Custom Highlight 的浏览器短暂强调该范围，不改动 DOM、链接或用户选区。没有匹配文字时保留原有定位。关键词只在文档内短暂交接，不附加到详情地址，不写入浏览器存储。修饰键和新标签页仍按原链接打开。
- 主题帖每页加载 20 条并滚动触底续页；楼层每页加载 20 条，`meta.hasMore=true` 时显示“加载更多楼层”
- 楼层内容卡片不暴露 Markdown 协议或链接地址：骰子显示为 `[表达式]`，标签链接显示为 `[标签]`，裸链接显示为 `[链接]`
- 用户项 → `/users/{id}`；主题帖项 → `/threads/{id}`；楼层项通过共享 `getPostHref` 携带目标帖子 ID 和 `parentPostId`，主楼层进入所属子贴完整列表并遮罩定位真实卡片，楼中楼直达对应独立讨论页并在完整回复列表中定位
- 主题帖搜索直接复用首页列表卡片，状态、标签、摘要、统计和温油展示一致；封面不单独打开灯箱，图片懒加载并优先使用 `_feed.webp`
- 全站楼层搜索换词期间仅保留同一查看者仍有权访问的占位结果，暂停续页。帖内搜索切换主题帖、查看者或已提交关键词后，等待当前查询结果，不沿用旧楼层和游标。
- 从排头或阅读栏打开“搜索本帖”对话框，输入框直接接收焦点。提交有效关键词后才发请求，Esc 取消保留页面位置。同帖正文与主楼层跳转保留排序和前进后退记录。重复选中当前正文时不新增历史，命中位置在屏幕外时滚至匹配段落。楼中楼直达独立回复页，离开编辑前先确认未提交内容。
- 帖内结果在当前页打开前要经过编辑器的离开检查。正文命中新子贴时才额外复核一次主题目录。换词、关闭搜索或切换目标会取消这次复核。异帖结果、目录已失效或编辑者取消时不自动跳转。
- 空关键词 → 显示可操作的搜索排头与分类栏，不再追加重复引导；无结果 → "没有找到相关内容"
- 页面标题、输入框和按钮已足以表达搜索能力，不额外展示检索范围副标题；具体结果分类由 Tab 直接呈现

## 8. 错误处理

| 场景 | UI 行为 |
|------|---------|
| 首屏请求失败、访问受限或游标失效 | 隐藏旧结果，重试时从第一页重新查询 |
| 全站或帖内楼层续页临时失败 | 保留已加载楼层和定位入口，在列表末尾重试同一游标；请求中禁用按钮 |
| 空关键词 | 保持结果区为空，搜索框继续可直接操作 |
| 分类无结果 | 当前 Tab 显示对应空态，其他 Tab 仍可切换 |
| 楼层关键词不足 2 字符 | 显示补充关键词提示，不发请求 |

## 9. 权限与访问控制

`/search` 公开，无需登录。用户结果不返回邮箱等敏感字段且排除已注销账号；所有搜索按可选登录身份过滤双向拉黑关系，全站帖子结果不包含私密帖。帖内搜索继承当前主题帖权限：公开帖允许匿名，PRIVATE 帖仅成员可用，未发布帖仅楼主可用，无权访问时后端统一返回 404。

## 10. 验收标准

- `/search` 输入关键词搜索动态标题/正文、用户名、主题帖标题与楼层内容
- 结果分「动态」「主题」「楼层」「用户」四个 Tab，均可切换和跳转
- 分类栏与结果面板在页面主内容列中纵向排列，各分类列表与结果卡片占满可用宽度
- 首页入口默认只请求主题，动态入口默认只请求动态。其余分类在首次激活 Tab 时才请求
- 动态与楼层单字符不请求，至少 2 字符才执行正文搜索
- 主题帖与楼层每页 20 条，可使用游标加载更多，分类不显示伪总数
- 后端保证每个主题帖最多返回 3 条楼层并按相关度优先排序
- 楼层搜索结果可直接定位到具体楼层或楼中楼回复
- 楼层搜索预览以方括号占位展示骰子和链接，不显示内部协议或裸 URL
- URL `?q=` 与输入框同步（前进/后退生效）
- loading / error / empty 三态
- 导航栏搜索图标入口
- 主题帖详情可搜索全部子贴中的主楼层和楼中楼
- 帖内搜索复用全站短词、游标、结果列表与帖子导航组件，且不限制为 3 条
- 私密帖与未发布帖的帖内搜索继承主题帖访问权限
- 已注销作者的公开历史主题帖和楼层仍可被显式搜索

正文搜索在数据库执行超过两秒时返回可重试错误，不以截断结果伪装成功；页面沿用错误态和重试入口。

搜索主题帖封面与首页共用 [可见封面同时播放](home.md#11-列表动图封面)，使用 coverMedia 静态首帧；缺失元数据不请求原动画。

## 帖内身份

帖子搜索结果作者使用该条发言 `author.rpIdentity` 的历史投影，缺失则使用账号；摘要只按 `mentionIdentities` 的账号 ID 与原标签组合投影结构化提及。普通文字、代码及全站用户搜索仍保留原本语义，搜索定位 URL 不携带昵称。身份和主题开关更改时失效搜索缓存。
