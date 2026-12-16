# 主题帖详情与楼层模块

编辑成功使用服务端返回正文即时回填已有阅读缓存，防止进行中的旧读取覆盖；新建成功不等待后台列表和统计刷新。定位稳定窗口只由目标几何变化重置。会话、版本、分页与性能验收约束见[性能与动效接入](performance-motion.md)。

楼层、正文和回复的内容及展示参数不变时，阅读位置或分页状态变化不重复解析 Markdown。编辑正文、更新图片展示资源或骰子结果时仍按新数据重新渲染。含音频的正文切换路径时释放旧播放器，不缓存跨帖或跨账号的正文。

## 1. 目标与范围

实现主题帖详情页，展示帖子头部信息、排头卡内的子贴目录切换、楼层列表（分页）、Markdown 渲染、发布新楼层，以及将已发布主题帖导出为本地档案。

子贴目录状态写入稳定 URL：非默认子贴使用 `?subthread={id}`，默认子贴移除该参数；切换目录使用 shallow history replace，不发起 RSC 路由请求，并保留左右游标。从吸顶栏切换子贴或从搜索结果进入正文时，直接滚到正文开头并交接键盘焦点。当前子贴的相邻目录以及用户聚焦、悬停或按下的目标会预取首屏楼层，缓存命中时切换不重复请求。主楼层默认从早到晚，时间顺序使用与动态评论相同的单击按钮切换；最新在前时写入 `order=NEWEST`，使用 history push 并在页面内导航时保留。复制当前子贴链接只保留内容坐标，不携带排序状态。`post` 精确楼层参数优先于 `subthread`，二者并存时清理 `subthread`；进入带有目标的详情时先重新校验访问权限和归属，再在遮罩下按 ID 读取目标附近的窗口。真实卡片稳定对齐后才揭开。无效子贴参数回落默认目录并清理。目录菜单不设置搜索框，打开后直接聚焦当前子贴项，可用方向键浏览、滚动承载几十个子贴并复制当前子贴链接。正文中的主题、子贴、楼层和回复链接统一按[站内传送门](./internal-references.md)内联显示。

内容浏览不维护阅读进度、楼层更新数或内容未读状态；子贴目录只展示楼层总数。通知中心的未读状态属于独立通知能力，继续保留。

同一账号在同一主题帖的普通楼层、楼中楼和不同子贴共用一份未发表临时回复稿。切换回复对象或收起后再次打开会先同步并恢复正文及身份，发送目标取当前入口；主题页与独立楼中楼阅读页之间的客户端导航同样保留。不同主题分别保存，切换账号或登出清除内存稿，刷新或关闭页面不承诺恢复；不改变云正文草稿协议。编辑已发布正文单独回填并保留原来的放弃确认，不覆盖临时回复稿；保存原帖也不清除回复稿。新回复发送成功清空，明确业务失败保留；访问失效关闭时清除。输入法选词、未同步正文和上传保护继续阻止目标切换。发送结果不明时连原目标、正文、身份及请求 UUID 一起保留，只能回原回复入口重试确认，不可带到另一个回复对象。

浏览时仅在正文列右下角显示「发表回复」或登录入口，窄窗以带文字提示的图标显示。编辑期间恢复全宽并给末尾内容预留实际高度。用户点击发表、回复或编辑后，页面按目标位置挂载全局唯一的上下文编辑器。同一时刻详情页最多存在一个 Milkdown 实例。 底部回复入口和编辑态移除多余白色卡片，编辑态仅保留共享编辑器的一层边框，不再套「发表回复」卡片或显示收起按钮；发布／回复／保存操作位于字数右侧。回复对象与编辑状态通过 `headerContent` 置于编辑器外框内、工具栏上方的轻量浅底栏，长名称自然换行；身份入口与结果不明的错误提醒仍保留。打开编辑器的同一次点击不触发收起或音频恢复检查；点击编辑器外区域在点击事件完成后通过既有关闭保护收起，只关闭原会话而不影响同次点击切换的新目标，新回复保留临时稿，编辑已发表正文仍需确认放弃改动。编辑器自身的浮层、草稿与身份选择交互不会触发收起；组词、上传、同步失败和结果不明的请求继续受到保护。

平台管理员在公开主题帖头部以及每个楼层、楼中楼回复的更多菜单中可打开“站务隐藏”。提交使用管理员当前普通 Bearer 登录态，服务端实时校验角色，不要求独立站务会话；成功后立即移除已隐藏目标的详情缓存，并异步刷新楼层、回复、用户内容列表和审计查询，不等待必然返回 404 的目标详情重试。主题帖隐藏后返回首页，楼层或回复隐藏后留在当前阅读位置并由刷新后的查询移除。

Milkdown 通过客户端动态模块按需加载，编辑器样式不进入全局 CSS。编辑能力遵循 [`markdown-content-protocol.md`](./markdown-content-protocol.md) 的工具栏白名单：PC 一行容得下时直接平铺全部常用能力并隐藏“更多”，实际溢出时保留核心能力并把低频项收入“更多”；工具栏外格式静默保留为字面文本。增强代码编辑器、表格行列 UI、公式、AI 和块编辑不进入编辑器包。主题和收藏卡片在短暂停留、键盘聚焦或按下时预取默认子贴首屏楼层。略过在途请求及已偏离首屏的缓存窗口，只有进入主题才读取会记录浏览量的详情。

**当前能力：**
- 主题帖详情页 `/threads/[id]`
- 详情排头卡（无外边框的 card 纸面；标题下只列举无胶囊主题标签，低频工具置顶，长标题均衡换行，带子贴目录的工具带使用浅色圆角底，单子贴工具带与正文之间保留浅色分隔线，正文作者使用 32px 头像，与首段保留清晰间隔，正文行宽与富文本样式保持不变）
- 排头卡子贴目录切换，并提供左右游标快速切换相邻子贴
- 排头与吸顶阅读条复用同一子贴目录。切换按钮显示目录图标、当前子贴名和展开箭头，宽屏同时显示楼层数。同名时也保留子贴标题。窄栏截断长标题，完整名称保留在无障碍名称和目录选项中。
- 阅读条用短淡入淡出显示和收起。目录外的阅读工具单图标按钮按下时只缩小图标，点击范围保持不变。开启减少动态效果后直接切换，无缩放。
- 排头卡与紧凑阅读书签条都提供“跳到最新发言”；阅读条省略重复的主题标题，只保留子贴切换、最新发言、本帖搜索和回顶入口
- 主题详情与完整楼中楼页共用 Foundation background 主阅读面（明色白底、暗色随主题适配），覆盖主楼层、排序与回复区；单条楼层和完整回复保持透明连续条目及柔和底部分隔。内嵌楼中楼预览整体左缩进 12px，使用与动态嵌套回复相同的 muted/55 浅灰底色及 card 圆角；不为主楼层或完整回复列表另套卡框，首屏骨架沿用连续列表结构
- 楼层列表（cursor 分页 + 滚动加载 + 单击切换最早/最新在前 + 只看某人；首屏按 BODY → 置顶楼层 → 普通楼层显示）
- 帖内管理者可将主楼层置顶到当前子贴（每个子贴最多 10 条；置顶不改变原楼层号）
- 楼层 Markdown 渲染（react-markdown + remark-gfm）
- 通过全局唯一的上下文 Milkdown 发布、回复或编辑楼层
- 点赞/取消点赞主题帖
- 点赞未选中时使用中性描边，选中后使用 Foundation 鲜粉实心心形与柔和粉底；计数保持正文色，请求中保留原状态视觉
- 公开主题帖累计获得温油，登录且非楼主用户可通过“加油”输入整数升数投入
- 当前用户点赞状态 `isLiked`，不得使用全站 `likeCount` 推断
- Loading / Error / Empty / 404 状态
- 排头和吸顶阅读条共用“搜索本帖”对话框。输入框打开即聚焦，结果区独立滚动，Esc 取消时保留原阅读位置并把焦点交还入口。选中结果定位到所属子贴、楼层或楼中楼，修饰键打开新标签页时保留本页搜索。
- 两层楼中楼、楼层编辑和权限删除；子贴正文由后端阻止当作普通楼层删除
- 管理面板可授予/收回玩家身份；普通登录用户从头部统一面板管理官方更新与玩家订阅
- 帖内订阅：THREAD 为楼主/协作者官方更新；USER 可同时订阅多名 `PARTICIPANT + playerMarked=true` 的普通玩家。楼主/协作者自动接收且不显示面板
- 私密帖邀请：楼主复制当前邀请链接或主动重置，受邀用户在 `/join/[token]` 预览并加入；已加入用户再次打开同一邀请会直接进入主题帖
- 公开帖发言即参与，不提供手动加入入口；已标记玩家可退出玩家身份
- OWNER/COLLABORATOR 可从头部“更多帖子信息与操作”打开导出配置；首屏选择 TXT、Markdown 或两者及普通图片，作者、北京时间、主楼层号、回复目标和来源链接收在“更多导出选项”中；ZIP 及正文文件按帖子标题命名，分类使用展示名称，楼中楼标记为回复，表情仅保留文字

## 2. 页面与路由

| 路由 | 页面说明 | 权限 |
|------|----------|------|
| `/threads/[id]` | 主题帖详情页（含子贴、楼层） | 公开（PRIVATE 帖非成员返回 404） |
| `/threads/[id]?post={postId}` | 精确定位主楼层；未知父楼上下文时兼容识别并转入楼中楼 | 继承主题帖访问权限 |
| `/threads/[id]/posts/[postId]/replies?post={replyId}` | 独立楼中楼阅读页：原楼层作为讨论正文，楼中楼回复作为连续楼层 | 继承主题帖访问权限 |
| `/threads/[id]/edit` | 兼容编辑路由：草稿使用 ThreadCreateForm；已发布帖复用统一管理面板并默认进入「帖子设置」 | OWNER/COLLABORATOR；草稿仅 OWNER |

## 3. 涉及 API

| Method | Path | Guard | 用途 |
|--------|------|-------|------|
| GET | `/thread-categories` | Public | 解析动态分类 slug 的名称与顺序 |
| GET | `/threads/:id` | OptionalAuth | 主题帖详情（含子贴列表、owner、_count；登录时附加 isBookmarked/isLiked） |
| POST | `/threads/:id/export` | Auth | OWNER/COLLABORATOR 导出已发布主题帖 ZIP；Web 通过 `useThreadExport` 接收 Blob 并保存文件 |
| GET | `/threads/:threadId/posts/latest` | OptionalAuth | 跨全部存活子贴按创建时间定位最新有效主楼层或楼中楼回复 |
| GET | `/threads/:threadId/search/posts` | OptionalAuth | 帖内楼层搜索（至少 2 字符，相关度游标分页，继承主题帖权限） |
| DELETE | `/threads/:id` | Auth | 删除主题帖：未发布帖硬删除，已发布帖软删除，仅 OWNER |
| GET | `/subthreads/:subthreadId/posts/window` | OptionalAuth | 主题阅读窗口，按首屏、楼层 ID 或编号定位，支持前后续读 |
| GET | `/subthreads/:subthreadId/posts` | Public | 楼层列表（cursor 分页，`order=OLDEST\|NEWEST`，含最多 5 条内联 replies） |
| POST | `/posts/:id/pin` | Auth | OWNER/COLLABORATOR 幂等置顶当前子贴的主楼层（每个子贴最多 10 条） |
| DELETE | `/posts/:id/pin` | Auth | OWNER/COLLABORATOR 幂等取消主楼层置顶 |
| GET | `/subthreads/:subthreadId/posts/authors` | OptionalAuth | 当前子贴中实际发布过未删除主楼层的楼主、协作者与已标记玩家 |
| POST | `/subthreads/:subthreadId/posts` | Auth | 发布新楼层/楼中楼回复（kind=FLOOR，发帖自动成为参与人=玩家候选池；`replyToPostId` 必须同时带 `parentPostId` 且属于同一主楼层） |
| GET | `/posts/:id/replies/window` | OptionalAuth | 独立楼中楼窗口，按首屏、回复 ID 或编号定位，支持前后续读 |
| GET | `/posts/:id/replies` | Public | 楼中楼回复列表（cursor 分页，支持正/倒序与玩家、楼主、协作者作者筛选） |
| GET | `/posts/:id/replies/authors` | OptionalAuth | 当前主楼层下实际发布过未删除回复的楼主、协作者与已标记玩家 |
| GET | `/posts/:id` | Public | 查询通知目标帖的主题、子贴与父楼上下文 |
| PUT | `/subthreads/:subthreadId/body` | Auth | upsert 子贴正文（管理面板保存正文：无正文创建 kind=BODY，有正文乐观锁更新） |
| POST | `/threads/:id/like` | Auth | 点赞主题帖（幂等） |
| DELETE | `/threads/:id/like` | Auth | 取消点赞 |
| POST | `/threads/:id/tips` | Auth | 向主题帖楼主投入不少于 2 升温油（UUID 幂等） |
| GET | `/threads/:threadId/members` | OptionalAuth | 参与人列表；按主题帖可见性校验 |
| PATCH | `/threads/:threadId/members/:userId` | Auth | 楼主任免协作者；楼主/协作者管理玩家标记 |
| POST | `/threads/:threadId/members/join` | Auth | 旧客户端兼容端点（deprecated；Web 不调用） |
| DELETE | `/threads/:threadId/members/me` | AuthRead | 退出玩家身份（保留参与人候选记录） |
| PUT | `/threads/:id/invite-link` | Auth | 已发布私密帖楼主获取当前邀请，无则原子创建 |
| POST | `/threads/:id/invite-link` | Auth | 楼主确认后主动重置邀请 token |
| GET | `/threads/join-by-link/:token` | AuthRead | 预览私密帖邀请并返回 `alreadyJoined` |
| POST | `/threads/join-by-link/:token` | Auth | 幂等地通过邀请加入私密帖 |
| GET | `/subscriptions` | Auth | 我的订阅列表 |
| POST | `/subscriptions` | Auth | 创建订阅（THREAD/USER） |
| DELETE | `/subscriptions/:id` | Auth | 取消订阅 |

> **「参与」语义**：回复后后端自动写入参与人记录，公开帖 Web 不再提供显式加入。`DELETE members/me` 只取消 `playerMarked`，参与记录和私密帖成员资格永久保留。元数据显示的 `_count.players` 为被授予玩家身份（`playerMarked=true`）的人数。

> **候选池管理**：参与人记录只表示用户曾回复过主题帖，用于楼主选定玩家；管理操作不会删除参与人记录，仅通过角色字段管理协作者身份、通过 `playerMarked` 管理玩家标记。

> **ID 校验说明**：后端所有 ID 为 Prisma `cuid()` 生成的 CUID（非 UUID），DTO 校验统一使用 `@IsCuid`（替代 `@IsUUID`，后者会因 CUID 不含连字符而拒绝请求）。

> **分类显示契约**：`thread.category` 是可空的动态 slug，不再是封闭枚举。主题列表和管理表单通过 `GET /thread-categories` 显示管理员配置的名称，并使用 Foundation 统一中性呈现；分类 API 不包含颜色字段。未知 slug 显示原 slug，空值显示“未分类”，不能导致页面崩溃。详情排头不重复展示分类或招募状态。

> **通知精确定位**：主楼层使用详情页 `?post=`，楼中楼通知直接进入 `/threads/{threadId}/posts/{parentPostId}/replies?post={replyId}`。请求期间显示固定高度骨架与“正在定位目标楼层”，主题、父楼和目标回复每次挂载都强制向服务端复核，复核前不渲染缓存正文或回复入口；复核因离线暂停时继续等待，回复先于原楼层返回不清缓存或关闭草稿，恢复后按链接中的楼层和回复 ID 核对归属。任一目标返回 403/404 时关闭当前编辑器、清除相关正文缓存并显示统一不可访问态，不能回落到仍可回复的父楼页面。验证通过后挂载完整讨论，在不透明遮罩下直接定位到服务器返回的目标窗口；目标卡片进入 DOM 并稳定对齐后才一次揭开，绝不把详情响应伪装或注入为列表项。楼中楼继续使用独立讨论路由，但同样展示完整回复列表。

目录和定位目标可能先后返回。复核完成前保留链接中的子贴，不用旧归属判断目标失效或清空草稿。手动切换排序或作者筛选后丢弃旧窗口的跳号位置。跳号自动清除筛选时保留一次“回到刚才”，可恢复原筛选和偏移。

> **楼中楼订阅通知**：直接被回复者继续收到互动类 `reply/action=reply`；管理者与 THREAD/USER 订阅来源收到订阅类 `new_post/action=new_reply`，显示“发布了楼中楼回复”。同一用户按 mention → reply → 订阅更新优先级只收到一条。

> **楼中楼链接契约**：楼中楼回复可通过 `/threads/{threadId}/posts/{parentPostId}/replies?post={replyId}` 精确定位；回复卡片右上角操作菜单提供复制链接入口。该 URL 仅依赖现有 Post 字段，不新增 API。

> **目标稳定阅读态**：通知、传送门、搜索结果和最新发言生成的 `?post=` 坐标都进入完整讨论。页面先强制复核主题、父楼与目标归属，再以不透明遮罩隐藏且 `inert` 化阅读区；遮罩期间普通边缘续读暂停，直接读取目标附近窗口，不逐页扫描。真实目标卡片进入 DOM 后持续按块开头对齐，布局稳定约 180ms 才一次揭开、播报定位完成并以 `preventScroll` 聚焦卡片；揭开后仍跟随迟到媒体和前方布局变化，直到用户首次滚轮、指针、触摸或键盘输入才释放。定位期间只显示简短加载状态，不解释窗口读取或遮罩过程；等待约 5 秒或定位失败时解除滚动限制，入口离屏则将其带到视口内一次，允许向上读正文。失败时可重试，重试中仍可返回。主楼层重试会刷新当前窗口和地址中指定的目标。楼中楼重试会刷新回复窗口和原楼层，仅在地址中指定回复时额外复核该回复。目标切换、后退及重复点击会启动新的定位会话，URL 保持兼容，列表消费独立窗口 API。

> **主楼层链接契约**：主楼层可通过 `/threads/{threadId}?post={postId}` 精确定位；楼层卡片右上角操作菜单提供复制链接入口。该 URL 仅依赖现有 Post 字段，不新增 API。

> **楼层置顶契约**：只有 `kind=FLOOR` 且 `parentPostId=null` 的主楼层可置顶，置顶归属当前 `subthreadId`，每个子贴最多 10 条。列表首屏将最多 10 条置顶楼层追加到 `limit` 之前，再返回普通楼层；后续 cursor 页只返回普通楼层。置顶楼层按 `pinnedAt` 从新到旧排列，`order=OLDEST|NEWEST` 不改变置顶区顺序；原 `floorNumber` 不变。置顶卡片复用普通 `FloorCard`，仍预览所属楼中楼前 3 条并显示「展开楼中楼（N 条）」；楼中楼回复没有置顶操作。

> **卡片操作契约**：子贴回复串的主楼层与楼中楼回复共用同一套右上角三点菜单。“复制内容”按 clipboard v2 同时写入受限站内结构与可见文本（合法顶层块保留对齐），“复制链接”写入当前定位地址；两者始终可用。编辑仅作者可用；删除仅作者或帖内管理者可用并与普通操作分组。回复不藏在更多菜单中：登录用户可从卡片底部右侧带 `action.reply` 图标与“回复”文字的按钮原位打开编辑器，底部左侧显示发布时间。动态评论区继续使用带 Tooltip 的纯图标形态，以保持信息流密度。

> **作者导航契约**：该条发言带有 RP 快照且功能未关闭时，作者头像和用户名先打开身份卡；该条使用站内身份、旧响应无快照或功能已关闭时，直接进入 `/users/{userId}`。不根据作者当前是否拥有 RP 决定旧发言入口。头像入口保留键盘焦点和无障碍名称。

> **统一导航契约**：`src/lib/post-navigation.ts` 集中生成主楼层、楼中楼讨论和目标回复地址，供搜索、通知、个人动态、复制链接、讨论列表及兼容重定向复用。各业务组件只负责呈现或触发导航，不再自行拼接帖子定位 URL。

> **最新发言定位**：排头卡工具带与冻结阅读条共用同一动作，并统一使用 Foundation `navigation.explore` 导航指南针图标。点击时按需调用 `postsFindLatestInThread`，只以创建时间判断最新，编辑旧内容不会顶帖。`parentPostId=null` 时复用主楼层 `?post=` 完整列表定位，否则直达父楼层的独立回复页；最新发言接口本身不遍历子贴或分页，进入页面后由定位遮罩读取所属范围的目标窗口。接口成功后先处理未提交编辑器确认，再关闭搜索、清除可能遮蔽目标的主楼层作者筛选并导航；取消放弃编辑时留在原位。加载中两个入口同步禁用，已知 `_count.posts=0` 时禁用；删除竞态或空主题显示明确 toast。

> **主题帖链接契约**：公开主题帖可通过 `/threads/{threadId}` 访问根页面，详情头部提供复制主题帖链接入口。私密帖不显示普通复制链接；“复制邀请链接”单按钮只放在管理台「帖子设置」，详情头部不重复提供邀请与删除入口。

> **档案导出契约**：导出只允许已发布主题帖的 OWNER/COLLABORATOR。弹窗首屏选择 TXT、Markdown、两者及普通媒体，其他选项收在“更多导出选项”；服务端按选择生成以帖子标题命名的 `.md`/`.txt`、可选 `media/` 与 `export-notes.txt`，ZIP 外层也使用帖子标题命名。标题中的文件系统禁用字符由服务端清理，分类使用展示名称，时间固定为北京时间，楼中楼不伪造楼层号，表情只保留替代文字。Web 不自行拼接正文或打包，避免与移动端产生不同的历史档案格式。

> **主题标签导航**：详情标题下只列举 `#标签名` 纯文本链接，不使用胶囊、边框或填充，字号沿用原元信息行；每个标签链接到 `/tags/{tagId}`。标签页只列出关联该标签的公开已发布主题帖，私密帖不会因标签关系出现在公开列表中。

> **邀请分享契约**：已发布私密帖楼主在帖子设置只看到“复制邀请链接”按钮，不设独立卡片、标题、说明或重置入口。每次点击向服务端 PUT 获取或创建，不依赖本地保存，重开页面和跨设备复用当前链接；请求锁持续到剪贴板操作结束。成功只显示短 toast，不常驻链接或成功文字；只有剪贴板失败时才在按钮下显示手动复制提示和完整、可选择、自动换行的 URL，不打开 Sheet。取链失败通过 toast 提示重试，绝不回退 POST，包含旧后端 PUT 404。凭据不持久化，切号、路由/帖子变更和卸载时清空，迟到响应不再复制或提示；服务端可见性刷新为公开时立即隐藏邀请并清理。旧 POST/operationId/生成类型继续兼容，本界面不调用重置；旧链接在其他兼容客户端主动轮换后统一失效，已加入成员仍能直接访问主题帖。

> **邀请重复访问契约**：`/join/[token]` 读取预览响应的 `alreadyJoined`。每次挂载都先复核 token，完成前不展示缓存概要或依据旧缓存跳转；本次复核失败时，即使缓存仍标记已加入，也显示失效页而不永久加载。本次复核确认已是成员时显示加载过渡并立即 `replace` 到 `/threads/{threadId}`。加入接口保持幂等；若确认页停留期间 token 失效，POST 的 403/404 会立即切换到“邀请链接无效或已失效”，不会进入主题。普通 `/threads/{id}` 链接绝不触发邀请预览，非成员统一按不存在处理。

> **邀请传送门契约**：合法的 `/join/{16 位 token}` 及 `https://wenyou.site` / `https://www.wenyou.site` 同源绝对地址可在帖子、动态和评论中显示为站内传送门；解析阶段不请求邀请预览或私密帖元数据。公开主题、子贴正文、楼层和回复提交邀请传送门前确认，失败重试同一邀请内容时不重复打断；私密主题不弹公开分享确认。发布邀请传送门等同于分享该邀请凭据，目标可见性仍由加入页和既有权限逻辑决定。

## 4. 响应结构示例

### GET /threads/:id → ThreadDetail

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "id": "<redacted-id>",
    "title": "快照测试帖",
    "ownerId": "<redacted-id>",
    "category": "RPG",
    "status": "RECRUITING",
    "visibility": "PUBLIC",
    "published": false,
    "publishedAt": null,
    "pinned": false,
    "pinnedAt": null,
    "viewCount": 0,
    "version": 1,
    "likeCount": 0,
    "isLiked": false,
    "defaultSubthreadId": "<redacted-id>",
    "createdAt": "2026-07-30T17:07:26.204Z",
    "updatedAt": "2026-07-30T17:07:26.215Z",
    "deletedAt": null,
    "owner": { "id": "<redacted-id>", "username": "testthread2", "avatar": null },
    "subthreads": [
      {
        "id": "<redacted-id>",
        "threadId": "<redacted-id>",
        "title": "快照测试帖",
        "sortOrder": 0,
        "postingPolicy": "PARTICIPANTS",
        "version": 1,
        "lastPostAt": null,
        "deletedAt": null,
        "createdAt": "2026-07-30T17:07:26.207Z",
        "_count": { "posts": 0 },
        "tags": [],
        "bodyPost": { "id": "<redacted-id>", "content": "这是一段正文内容（快照验证）", "version": 1 }
      }
    ],
    "topicTags": [
      { "id": "...", "threadId": "...", "tagId": "...", "tag": { "id": "...", "name": "测试", "color": null, "createdAt": "..." } }
    ],
    "_count": { "members": 1, "players": 1, "posts": 0 }
  }
}
```

### GET /subthreads/:subthreadId/posts?limit=5 → FloorList

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "id": "<redacted-id>",
      "threadId": "<redacted-id>",
      "subthreadId": "<redacted-id>",
      "authorId": "<redacted-id>",
      "floorNumber": 1,
      "parentPostId": null,
      "replyToPostId": null,
      "content": "正文内容...",
      "version": 1,
      "createdAt": "2026-07-30T16:13:06.198Z",
      "updatedAt": "2026-07-30T16:13:06.198Z",
      "deletedAt": null,
      "author": { "id": "<redacted-id>", "username": "morenk", "avatar": null },
      "_count": { "replies": 0 },
      "replies": []
    }
  ],
  "meta": { "cursor": "<redacted-id>", "hasMore": false }
}
```

### POST /subthreads/:subthreadId/posts → Created Post

```json
{
  "id": "<redacted-id>",
  "threadId": "<redacted-id>",
  "subthreadId": "<redacted-id>",
  "authorId": "<redacted-id>",
  "floorNumber": 1,
  "parentPostId": null,
  "replyToPostId": null,
  "content": "后来补的首楼",
  "version": 1,
  "createdAt": "2026-07-30T17:07:26.306Z",
  "updatedAt": "2026-07-30T17:07:26.306Z",
  "deletedAt": null,
  "author": { "id": "<redacted-id>", "username": "testthread2", "avatar": null }
}
```

### GET /posts/:id/replies?limit=5 → ReplyList

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "id": "<redacted-id>",
      "threadId": "<redacted-id>",
      "subthreadId": "<redacted-id>",
      "authorId": "<redacted-id>",
      "floorNumber": null,
      "parentPostId": "<redacted-id>",
      "replyToPostId": "<redacted-id>",
      "replyTo": {
        "id": "<redacted-id>",
        "authorId": "<redacted-id>",
        "author": { "id": "<redacted-id>", "username": "morenk", "avatar": null }
      },
      "content": "回复 @morenk 的内容",
      "version": 1,
      "createdAt": "2026-07-30T17:07:26.306Z",
      "updatedAt": "2026-07-30T17:07:26.306Z",
      "deletedAt": null,
      "author": { "id": "<redacted-id>", "username": "testthread2", "avatar": null }
    }
  ],
  "meta": { "cursor": "<redacted-id>", "hasMore": false }
}
```

> **replyTo 字段**：后端 `GET /posts/:id/replies` 与 `GET /subthreads/:id/posts` 内嵌回复均带 `replyToPost` 关联（含目标回复 `author`），前端 `PostData.replyToPost` 据此渲染「回复 @xxx」上下文。字段事实以固定 OpenAPI 和生成类型为准。

### POST /threads/:id/like → ThreadDetail (partial)

```json
{
  "id": "<redacted-id>",
  "title": "快照测试帖",
  "likeCount": 1,
  ...
}
```

## 5. 状态管理

| 状态 | 来源 | 管理方式 |
|------|------|----------|
| 主题帖详情 | `GET /threads/:id` | TanStack Query `useQuery`；query key 含查看者 ID，认证恢复后重新读取权限字段 |
| 楼层列表 | `GET /subthreads/:subthreadId/posts` | TanStack Query `useInfiniteQuery` |
| 楼层置顶 | `Post.pinnedAt` + `POST/DELETE /posts/:id/pin` | `usePinPost` mutation；成功后刷新楼层列表和帖子详情缓存 |
| 楼层顺序 | 用户切换最早/最新在前 | URL `order` + TanStack Query key；默认 `OLDEST` 不写入 URL |
| 楼层作者 | `GET /subthreads/:subthreadId/posts/authors` | 本地 `authorId` + TanStack Query key；切换子贴时清空，不写入 URL |
| 最新发言目标 | `GET /threads/:threadId/posts/latest` | `useMutation` 每次点击重新读取，不持久缓存；按 `parentPostId` 进入主楼层或独立回复页 |
| 当前选中子贴 | 用户通过目录、搜索结果或左右游标切换 | URL `subthread` 参数 + 本地派生（默认 `defaultSubthreadId`） |
| 当前编辑会话 | 用户点击发表/回复/编辑 | `ThreadComposerProvider`（全页唯一 session + content + pending） |
| 点赞状态 | `GET /threads/:id` 的 `isLiked` + `POST/DELETE /threads/:id/like` | useMutation + query invalidation；`likeCount` 仅用于展示总数 |
| 订阅状态 | `GET /subscriptions` + `GET /threads/:id/members` | 常驻统一入口由任一 THREAD/USER 订阅决定选中态；面板打开后才加载成员，分别展示加载、失败重试、无候选与多玩家开关；楼主/协作者隐藏控件；操作后面板保持打开 |
| 当前用户帖内权限 | `GET /threads/:id` 的 `currentMembership` + `capabilities` | 与详情共用缓存，只查询当前用户成员关系；不为权限判断预取全量成员 |
| 帖内搜索 | `GET /threads/:threadId/search/posts` | `useThreadSearchPosts` 游标分页；面板开关与待提交输入为详情页/组件本地状态 |
| 主题帖档案 | `POST /threads/:id/export` | `useThreadExport` mutation；成功后通过 Blob 下载，失败在弹窗内保留选项并提示 |
| 表情收藏 | `GET /stickers` 与导入/排序/删除端点 | `useStickers` 用户级缓存；编辑器点选插入，正文图片可快速收藏 |
| 动态分类 | `GET /thread-categories` | 全局 Query 缓存；详情、列表和管理表单共用同一 slug → 展示映射 |
| 管理视图 | `/threads/[id]/edit` | `view=settings|subthreads|members` 与可选 `subthread={id}` URL 状态；默认参数省略，切换使用 history replace 并在离开前检查未保存内容 |

## 6. 组件清单

| 组件 | 路径 | 说明 |
|------|------|------|
| ThreadDetailPage | `src/app/threads/[id]/page.tsx` | 详情页主逻辑；管理入口关闭当前编辑器后导航到 workspace 编辑路由 |
| ThreadDetailHeader | `src/components/thread/thread-detail-header.tsx` | 两段式排头卡：上层展示标题、无胶囊主题标签与分享/管理工具，下层以工具带合并弹性子贴目录、最新发言、搜索与紧凑互动操作；常规宽度单行，窄内容列目录独占一行，其余控件换行；点赞与收藏相邻 |
| ThreadExportDialog | `src/components/thread/thread-export-dialog.tsx` | 主题档案导出配置弹窗；只负责选项与 Blob 下载，不复制后端正文转换逻辑 |
| ThreadReadingBar | `src/components/thread/thread-reading-bar.tsx` | 排头卡离开视口后的帖内阅读书签条；省略重复的主题标题，保留子贴目录、最新发言、搜索和回顶，并遵循减少动态效果设置 |
| ThreadSubscriptionControls | `src/components/thread/thread-subscription-controls.tsx` | 普通用户统一管理官方更新与多名玩家订阅；成员候选延迟加载，任一订阅激活时使用透明容器上的品牌深紫实心订阅图标 |
| ThreadPostSearch | `src/components/thread/thread-post-search.tsx` | 内联搜索全部子贴与楼中楼；处理短词、分页及四态 |
| PostSearchResultList | `src/components/search/post-search-result-list.tsx` | 与全站搜索共用的结果列表、加载更多和精确帖子导航 |
| SubthreadSwitcher | `src/components/thread/subthread-tabs.tsx` | 排头卡与阅读书签条共用的子贴目录；弹出紧凑的固定高度纵向菜单，显示当前项与各子贴楼层数；左右游标在首尾循环衔接 |
| SubthreadBody | `src/components/thread/subthread-body.tsx` | 当前子贴标题与正文（kind=BODY）在主题文档容器内连续阅读；不显示“主帖正文 / 子贴 n/N”等重复定位文案，正文不进入楼层列表 |
| FloorCard | `src/components/thread/floor-card.tsx` | 单条楼层卡片；主楼层提供置顶标记与管理者操作，仍预览最多 3 条楼中楼；作者可编辑，作者或楼主/协作者可删除；正文图片可收藏为表情 |
| FloorList | `src/components/thread/floor-list.tsx` | 楼层列表（仅 kind=FLOOR，无限滚动，cursor 分页；置顶区先于普通楼层） |
| DiscussionTargetMask | `src/components/thread/discussion-target-mask.tsx` | `?post=` 新鲜校验后的完整列表定位遮罩；串行 cursor 翻页、失败/慢提示、稳定揭开、读屏播报与焦点交接 |
| FloorListControls | `src/components/thread/floor-list-controls.tsx` | 主楼层轻量筛选工具行；范围化作者下拉与单击时间顺序按钮始终可见并覆盖加载、失败、空候选四态 |
| ThreadComposerProvider | `src/components/thread/thread-composer-context.tsx` | 全页唯一编辑会话；同主题新回复共享临时稿、编辑原帖脏内容确认和提交锁 |
| ThreadComposer | `src/components/thread/thread-composer.tsx` | 按当前会话创建楼层、回复或编辑帖子；唯一挂载 MilkdownEditor |
| ThreadComposerOutlet | `src/components/thread/thread-composer.tsx` | 放置在楼层/回复上下文中的轻量插槽，仅活动目标渲染编辑器 |
| FloorForm | `src/components/thread/floor-form.tsx` | 新楼层轻量入口；点击后才在底部浮层中展开唯一编辑器 |
| FloatingComposerDock | `src/components/thread/floating-composer-dock.tsx` | 主回复串与楼中楼共用的视口底部浮动输入坞；对齐内容列、自动留白、其他卡片编辑时隐藏 |
| ReplyDiscussion | `src/components/thread/reply-discussion.tsx` | 独立楼中楼阅读主体：原楼层保留 `#n` 定位与标准操作菜单，作者可直接在本页编辑原楼层；下方连续展示回复列表与共享浮动输入坞，不重复显示楼中楼说明标题 |
| ReplyCard | `src/components/thread/reply-card.tsx` | 主楼层内联预览与完整回复列表共用的楼中楼卡片；统一原位回复、复制、编辑、删除与站务操作 |
| getPostHref / getPostDiscussionHref | `src/lib/post-navigation.ts` | 共享帖子导航契约：统一主楼层定位、楼中楼直达及 URL 编码 |
| ReplyForm | `src/components/thread/reply-form.tsx` | 楼中楼浮动回复入口：登录用户按需打开统一编辑器，未登录显示登录提示 |
| ReplyList | `src/components/thread/reply-list.tsx` | 楼中楼连续列表，各条保留显式原位回复按钮与 `#n` 顺序定位；独立阅读时单击切换最早/最新在前，并只看当前主楼层下实际回复过的角色作者；作者可编辑，作者或楼主/协作者可删除 |
| ThreadPermissionsProvider | `src/components/thread/thread-permissions-context.tsx` | 复用详情中的当前成员与 capability 投影，计算楼主、协作者、参与人和管理权限 |
| MemberManager | `src/components/thread/member-manager.tsx` | 成员权限表：本地搜索/筛选，楼主可任免协作者，楼主/协作者可授予或收回玩家标记 |
| ManagementPanel | `src/components/thread/management-panel.tsx` | 楼主/协作者统一桌面管理台：帖子设置、子贴内容、成员权限三个 URL 页签，持续保存状态与快捷保存 |
| useManagementPanelController | `src/components/thread/use-management-panel-controller.ts` | 管理台 reducer、URL 恢复、未保存导航保护、联合保存/冲突恢复与 mutation 编排 |
| SubthreadTree | `src/components/thread/subthread-tree.tsx` | 管理台左栏章节目录（真实顺序、权限/楼层摘要、@dnd-kit 鼠标与键盘排序） |
| SubthreadForm | `src/components/forms/subthread-form.tsx` | 新建子贴 Dialog（焦点圈定、Esc/遮罩关闭）+ 共享 Select（title + postingPolicy + Zod 校验）；已有子贴在正文画布上方内联编辑元数据 |
| useFloors | `src/api/hooks/use-floors.ts` | 楼层列表 hook；顺序与作者进入 query key 和每页请求 |
| useLatestThreadPost | `src/api/hooks/use-latest-thread-post.ts` | 无缓存的按需定位 hook；返回主楼层/楼中楼稳定导航所需的最小上下文 |
| useLikeThread | `src/api/hooks/use-like-thread.ts` | 点赞/取消点赞 hook |
| useCreateSubthread | `src/api/hooks/use-create-subthread.ts` | 管理面板：添加子贴 |
| useUpdateSubthread | `src/api/hooks/use-update-subthread.ts` | 管理面板：编辑子贴 |
| useDeleteSubthread | `src/api/hooks/use-delete-subthread.ts` | 管理面板：删除子贴 |
| useReorderSubthreads | `src/api/hooks/use-reorder-subthreads.ts` | 管理面板：拖拽排序 |
| useUpsertBody | `src/api/hooks/use-upsert-body.ts` | 管理面板：写入子贴正文（upsert：无正文创建、有正文乐观锁更新） |
| useCreatePost | `src/api/hooks/use-create-post.ts` | 楼层回复发布（FloorForm） |
| useUpdatePost | `src/api/hooks/use-update-post.ts` | 编辑楼层正文（乐观锁 version） |
| useDeletePost | `src/api/hooks/use-delete-post.ts` | 删除楼层/回复（作者或楼主/协作者；BODY 由后端拦截） |
| usePinPost | `src/api/hooks/use-pin-post.ts` | OWNER/COLLABORATOR 置顶或取消置顶主楼层 |
| useSyncThreadTags | `src/api/hooks/use-sync-thread-tags.ts` | 细粒度标签增删兼容 hook；当前管理台通过聚合写入原子保存标签，不调用此 hook |
| useReplies | `src/api/hooks/use-replies.ts` | 楼中楼回复列表（排序、作者筛选条件进入 query key 与 cursor 分页请求） |
| useFloorAuthors / useReplyAuthors | `src/api/hooks/use-discussion-authors.ts` | 与列表首页并行读取范围化作者候选，不从当前已加载分页推导 |
| useMembers | `src/api/hooks/use-members.ts` | 仅成员管理页或普通用户打开订阅面板后加载全量参与人列表 |
| useUpdateMember | `src/api/hooks/use-update-member.ts` | 改参与人角色/玩家标记 |
| useSubscriptions | `src/api/hooks/use-subscriptions.ts` | 我的订阅列表 |

> 楼层卡片固定展示 API 内联数据中的前 3 条楼中楼回复；每条预览右上角保留完整三点菜单，登录用户可在底部原位回复。发布时间与主楼层回复入口位于正文和预览之间，使用留白而非分割线组织层级。预览正文始终完整显示，不按文字长度裁切或绘制渐变；只要真实回复数大于零，即使只有 1 条，也始终显示安静的「展开楼中楼（N 条）」入口进入独立讨论页。没有楼中楼回复时不显示空状态文案。
| useSubscriptionMutations | `src/api/hooks/use-subscription-mutations.ts` | 创建/取消订阅 |
| ThreadEditForm | `src/components/forms/thread-edit-form.tsx` | 管理台「帖子设置」双栏表单；协作者可改标题/分区/状态/标签/主帖正文，可见性仅楼主；邀请与删除归入楼主侧栏并上报统一保存状态 |
| EditThreadPage | `src/app/threads/[id]/edit/page.tsx` | 兼容路由：未发布草稿继续使用发布表单，已发布帖复用统一管理面板 |
| useEditorMentionController | `src/components/editor/use-editor-mention-controller.ts` | Milkdown 的提及 DOM 监听、键盘导航、原子删除与插入事务 |

帖子管理、帖子设置、子贴编辑、成员权限及导出设置弹窗的标题统一使用系统字体 body 600，包括管理中显示的帖子与子贴名称；正式阅读标题保留系统字体 display 500，创建与草稿续写页面保留原角色、字号、行高和字重，字体家族统一为系统字体。

## 6.1 帖主管理面板

标签输入与创建页共用 `TagInput`：输入框提示“标签由空格或回车分隔”，不显示框外教学说明；空格、回车或逗号确认，输入法选词期间不确认；保留候选、删除及校验反馈。

管理视图直接展示字段、目录和成员筛选，不重复 Tab 标题或显示“正文画布”等说明层。子贴正文仅保留“正文”标签；保存快捷键在按钮 Tooltip 中提示。成员即时生效及保存/冲突状态继续显示；协作者可见性字段保留“仅楼主可修改可见性。”，不另设能力介绍卡。公开帖或选为私密但尚未保存的帖子不显示邀请入口；私密帖只显示复制按钮，不增加邀请卡片与常驻说明。删除影响在操作确认中说明。

帖主/协作者在详情头部只看到一个「管理主题帖」按钮，点击进入 `/threads/[id]/edit` 的 **共同创作管理台**。该路由只面向 PC，固定使用 72px 图标导航且不显示右侧信息栏；验收最小宽度为 1024px，不提供移动抽屉或触控排序。管理台包含「帖子设置 / 子贴内容 / 成员权限」三个页签并默认打开「帖子设置」；「返回帖子」回到主题帖详情。

```
┌─ 共同创作管理台 ─────────────────────────────────────────────┐
│ [← 返回帖子]  {帖子标题} [楼主/协作者]   已保存   [保存当前页] │
│ 帖子设置 ｜ 子贴内容 N ｜ 成员权限 N                         │
├──────────────────────────────────────────────────────────────┤
│ 设置：标题、标签、主帖正文            │ 发布/可见性/访问权限 │
│ 子贴：约 18rem 章节目录                │ 元数据 + 正文画布    │
│ 成员：搜索与角色筛选后的桌面权限表                           │
└──────────────────────────────────────────────────────────────┘
```

- 顶栏持续显示「已保存 / 有未保存修改 / 保存中 / 保存失败 / 内容冲突」，页签以状态点标记未保存修改；帖子与子贴均支持 `Ctrl/Cmd+S`，成员权限修改即时生效。
- 「帖子设置」采用内容主栏与 18rem 发布侧栏。标题、分区、状态、标签和主帖正文通过 `PATCH /threads/:id/aggregate` 原子保存；可见性仅楼主可改。协作者仍能看到只读可见性及字段旁的楼主专属修改提示。
- 私密帖邀请与删除主题帖集中到帖子设置：单个复制按钮通过 PUT 复用当前链接，成功仅短 toast，剪贴板失败才展开可完整换行选择的手动 URL；不提供重置操作，刚改为私密但尚未保存时不显示邀请。删除确认包含帖子标题、子贴/楼层影响及不可恢复说明，成功后 replace 到首页。
- 「子贴内容」左栏只展示真实子贴，使用真实顺序号、短发帖权限和楼层数；当前项以品牌竖线标记。鼠标和键盘拖拽均先本地排序，失败回滚。提交排序时自动把默认子贴补在首位，继续满足 `sortOrder=0` 约束。
- 子贴标题与发帖权限在右侧正文画布上方内联编辑。顶栏「保存子贴」按实际变更分别提交元数据和正文；部分成功只提交成功部分的新基线，并明确提示剩余失败项。新建后立即选中、写入 URL 并聚焦正文；删除当前项后选择相邻章节。
- 「成员权限」使用桌面表格，默认按楼主、协作者、玩家、其他参与人排序；支持用户名搜索与「全部 / 协作者 / 玩家 / 其他参与人」筛选。协作权限和玩家标记是独立维度：任免协作者需站内确认，玩家标记直接切换；每行 mutation 独立 pending、乐观更新并在失败时回滚。
- 乐观锁冲突不清空本地输入。帖子和子贴均提供「复制本地正文 / 载入最新版本」，载入前再次确认。普通正文和链接复制优先使用 Clipboard API，受限时尝试受控 DOM 复制并恢复焦点与选区；两种方式均失败时保留失败反馈。邀请凭据仍沿用身份与生命周期检查，富文本复制保留站内剪贴板协议。
- 帖子设置或当前子贴有未保存内容时，页签切换、子贴切换、返回帖子、工作区链接、浏览器后退、刷新和关闭均受保护；保存、排序、创建、删除或图片上传期间禁止离开。
- 管理上下文由 URL 恢复：默认设置页省略参数；子贴使用 `?view=subthreads&subthread={id}`，成员使用 `?view=members`。无效子贴安全回落首个真实子贴并规范化 URL，切换统一使用 history replace。
- `/threads/[id]/edit` 是已发布帖管理的唯一页面入口，同时兼容历史收藏和直达链接；草稿续写/发布流程不变。

## 6.2 阅读排版

主题帖正文、楼层和独立回复遵循 `foundation.lock.json` 对应的 Web 平台规范；当前实现为主阅读正文 `17px / 约 32px`、最大 40 个全角字宽，嵌套回复 `16px / 1.85`。完整阅读态保留普通段落内的 Markdown 软换行，与 Flutter 展示一致；列表摘要另行折叠为空格。正文、粗体、斜体与富文本标题统一使用系统字体 body，粗体请求 700 字重；display 500 只用于详情内容标题和内容页面/区块结构标题。Milkdown 编辑区使用同一套字号、行距和强调映射。

## 7. 发布楼层流程

创建楼层和楼中楼请求携带 UUID `clientRequestId`。Composer 以子贴、完整正文（含内联骰子节点）和回复目标生成请求指纹：相同指纹在网络失败后的人工重试复用同一 UUID；任一内容变化时生成新 UUID。后端按用户和请求 ID 唯一，确保 Web/Flutter 的超时重试不会生成重复楼层或重复骰子结果。

### 骰子

- 骰子入口在 PC 宽栏和标准内容栏直接展示，仅在继续变窄为核心栏时进入“更多”；点击后打开结构化插入器，分别填写骰子数、面数与正负修正。d4/d6/d8/d10/d12/d20/d100 快捷项只替换面数，实时预览规范化的 `{notation} = ?`，确认后在打开菜单前的光标处插入。
- 骰子在正文中是不可编辑但可移动/删除的无图标原子节点，与普通文字基线对齐且内部不换行。未结算显示 `{notation} = ?` 并使用浅黄警告底；正式结果显示 `{notation} = {total}` 并使用柔粉品牌底，正文内不额外显示箭头、图标或“点击展开”文案。
- 阅读态的正式结果可点击或用 Enter/Space 打开详情。Web 使用锚定浮层，在最多 `22rem × 28rem` 且受视口约束的内部滚动区中，以数字格按服务端顺序展示全部逐骰结果；计算区显示骰面小计、仅在非零时显示的修正，以及服务端总计。触发器的无障碍名称只包含表达式与总计，每个数字格单独提供“第 N 枚，V 点”语义，关闭后焦点回到原骰子。
- 编辑态的骰子保持选择型原子，不在编辑器里打开结果详情；结构化输入的即时范围检查镜像后端约束，发布时仍以后端校验和结算为准。
- content 使用 `[[dice:v1:<UUIDv4 nodeId>:<notation>]]` 存储节点。前端不生成点数，正式结果仅按后端 `diceRolls[].nodeId` 映射显示。
- 普通楼层/楼中楼可只发骰子；子贴 BODY 在发布状态下仍必须有可见正文。
- 已发布帖子编辑时，移动节点保留结果，删除节点同步删除结果，同一 nodeId 不可改表达式；每帖最多 20 个节点。
- 草稿主题帖和云草稿都把节点作为 content 的一部分原子保存；主题帖发布时由后端对全帖节点统一结算，任一失败时保持未发布。
- Web 与 Flutter 共用同一 content/nodeId 协议；移动端只需实现对应的内联原子节点和小弹窗，不在客户端掷骰。

> **一楼渲染规则：** 每个子贴的正文（`subthread.bodyPost`，kind=BODY）为该子贴的「正文」，由 `SubthreadBody` 与子贴标题放在同一卡片容器中渲染（Markdown），**不进入楼层列表**，`floorNumber = null` **不占楼层号**。`FloorList` 展示的为楼层（kind=FLOOR），楼层号从 #1 开始显示。楼层接口已只返回楼层（不含正文），前端无需再按 `bodyPostId` 过滤。`bodyPost` 对任意子贴均可用：每个子贴（含非默认子贴）的正文通过 `PUT /subthreads/:id/body` upsert。

> **子贴正文 vs 回复串：** 子贴正文（kind=BODY）与楼层/回复串（kind=FLOOR）定位不同——正文由子贴生命周期管理（管理面板 upsert，删除帖子接口对 BODY 返回 403 拦截），**楼层列表中的楼层（含 #1）作者均可删除/编辑**，不存在「首楼禁删」。

**页面布局：** 主题帖排头卡为不带分类色块的两段式信息面板（`ThreadDetailHeader`：上层为标题、纯文本标签与低频工具，不显示分类、招募状态、作者或发布时间；下层为常规宽度单行的子贴目录和图标互动工具带，目录标题弹性截断，左右游标首尾循环）→ 排头卡离开视口后出现阅读书签条（不重复主题标题，只保留目录、最新发言、搜索、回顶）→ 当前子贴标题与正文（不重复显示定位说明）→ 楼层列表（不额外显示“讨论 n 楼”标题）→ 语义上位于列表底部、视觉上浮在视口底部的轻量发布入口。

阅读内容列不超过 22rem 时，排头标题与标签靠左，标题为右上角低频工具留出空间；排头、正文与讨论行水平内边距收至 12px。排头目录独占一行，发言者与排序控件随内容列收紧，长昵称截断，激活后可单独清除。空间不足时允许成组换行。滚动阅读条优先保留子贴标题和编号的空间，最新、搜索、回顶按钮成组换行。320/390px 窄窗保留原有侧轨、字号和控件命中区。

```
用户点击 FloorForm 的「发表回复」入口
  → 按需挂载全页唯一 MilkdownEditor（支持 Markdown + 图片上传）
  → 未登录：跳转 /login
  → 已登录：调用 POST /subthreads/:id/posts { content }（骰子节点已内联；发帖自动成为参与人=候选池）
    → 成功：关闭编辑会话 + invalidation 刷新楼层列表
    → 失败：按错误码提示（40302 协作者 / 40303 玩家，或后端 message）
```

> **唯一编辑会话**
> `create-floor`、`reply`、`edit` 共用一份编辑状态。切换目标、点击普通链接和浏览器前进后退都先同步最后输入。新楼层和回复保留本地草稿。放弃对已发布内容的修改须确认，取消后停留原位。提交、上传或等待确认发表结果时不能切换。保存成功后关闭会话。浏览态和未登录态均不挂载 Milkdown。

> **楼层与楼中楼时间**：主楼层、前三条内嵌回复、独立楼中楼页的原楼层与回复均使用服务端 `editedAt ?? createdAt`。仅 `editedAt` 存在时显示“编辑于”加原时间格式，并隐藏发布时间；悬停、读屏与 `<time dateTime>` 同时指向编辑日期。缺失或 `null` 保留发布时间，不从 `updatedAt` 或版本号推算历史编辑。沿用 Foundation 的本地时区、相对时间窗口和共享时钟；主题信息、子贴正文、动态及个人主页最新回复摘要不受影响。编辑成功继续由 `useUpdatePost` 失效楼层、回复和单帖详情查询；无改动保存、失败和取消不在客户端合成编辑时间。

> **楼层编辑**：作者从 FloorCard 右上角操作菜单选择“编辑”后，唯一编辑器在正文位置回填 `floor.content`，保存调用 `useUpdatePost`（乐观锁 version）。原正文仅在该楼层为当前编辑目标时隐藏。

> **楼中楼回复与独立阅读**：详情页固定完整预览前三条楼中楼，不在主题流继续展开整串；只要存在回复就提供「展开楼中楼（N 条）」进入独立阅读页。登录用户仍可在预览内直接回复任一可见回复。通知、搜索与精确链接可直接进入独立页。独立页顶部保留主题帖/子贴/原楼层上下文，原楼层作者可从同页操作菜单直接打开唯一编辑器并保存正文，无需返回子贴楼层页；回复按普通楼层密度连续排列，每条回复也有显式原位回复按钮。存储语义不变，创建仍传 `parentPostId=主楼层 id`、`replyToPostId=目标 id`；编辑、删除复用原有 mutation，阅读使用双向有界窗口。

> **讨论阅读筛选**：主楼层与独立楼中楼共用一行工具。左侧显示当前条数并可按编号跳转，右侧只放发言者和时间顺序。没有筛选或返回点时，零条和单条不显示工具行。筛选后即使只有一条或没有结果，仍可一键清除。时间顺序仅在有多条结果时可切换，窄栏用“正序 / 倒序”，读屏保留当前顺序和下一步操作。打开发言者选单或恢复既有筛选时才请求当前子贴或原楼层的候选发言者，失败可重试。主楼层筛选不裁剪楼中楼预览。精确链接按目标 ID 读取附近窗口，重新指定发言者会清除精确坐标并保留子贴。按编号跳转的目标若被筛选排除，自动清除条件并提示。

> **长回复串浮动入口**：主题帖楼层串与独立楼中楼页共用 `FloatingComposerDock`。入口在 DOM 与阅读语义上仍位于列表底部，但视觉上固定浮在当前内容列的视口底部，用户无需滚到最后即可打开统一编辑器。浮层依实际高度为列表尾部留白，避免遮住最后一条；从某条回复的操作菜单选择“回复”或“编辑”时，通用浮层暂时隐藏，编辑器仍在目标卡片内挂载。

> **编辑器图片上传状态**：楼层/楼中楼按需编辑器上传图片时锁定提交和外部点击收起，编辑器本身保持可编辑，避免 Crepe 在只读切换中重建并丢失顶栏。编辑器右上反馈区持续显示准备、真实已传/总字节、百分比和处理状态，并可取消当前上传。E2E 分别覆盖创建页和独立楼中楼编辑器上传完成后的工具栏可见性。

## 8. 错误处理

| 错误码 | 场景 | UI 行为 |
|--------|------|---------|
| 404 | 主题帖不存在 / 未发布 / PRIVATE 帖非成员 | 显示 "主题帖不存在或已被删除" |
| 40403 | 最新发言在请求期间被删除，或主题暂无有效楼层/回复 | toast "当前主题还没有楼层或回复" |
| 403 / 404 | 已打开的主题、楼层或回复失效 | 强制关闭编辑器、清除正文缓存并显示不可访问态 |
| 40100 | 未登录发帖/点赞 | 自动跳转 /login（apiClient 拦截器） |
| 40302 | 该子贴仅限协作者发帖 | toast "该子贴仅限协作者发帖" |
| 40303 | 该子贴仅限玩家发帖 | toast "该子贴仅限玩家发帖" |
| 40301 | 非 OWNER 删除主题帖 | toast 后端 message |
| 40000 | 字段校验失败 | toast 后端 message |
| 42900 | 限流 | toast "操作太频繁，请稍后再试" |
| 网络错误 | fetch 失败 | 显示错误提示 + 重试按钮 |
| 40912 | clientRequestId 被不同载荷复用 | toast 后端冲突提示，不清空编辑器 |
| 40003 | 骰子节点格式/表达式非法、nodeId 重复或同 ID 改表达式 | toast 后端 message，保留编辑器内容 |
| 40004 | 单帖骰子节点超过 20 个 | toast 后端 message，保留编辑器内容 |

## 9. 权限与访问控制

| 场景 | 处理 |
|------|------|
| 公开帖 | 所有用户可查看 |
| 私密帖 + 非成员 | 后端返回 404（设计决策：避免枚举私密帖） |
| 帖内搜索 | 公开帖允许匿名；PRIVATE 帖仅成员；未发布草稿仅 OWNER；无权访问返回 404 |
| 未登录发帖 | apiClient 拦截器自动跳转 /login |
| 发帖 | 登录且通过主题帖访问校验即可发帖，发帖自动入候选池；OWNER/COLLABORATOR 绕过子贴策略 |
| 已发布帖 OWNER/COLLABORATOR | 管理类操作集中在独立图标组；协作者可进入三个管理页签，但保存主题帖时不包含 visibility/published |
| 未发布草稿 OWNER | 从草稿列表进入 `/threads/[id]/edit` 后显示 ThreadCreateForm，可保存草稿或最终发布 |
| OWNER 删除 | 显示 "删除" 按钮；确认后调用 `DELETE /threads/:id`，成功返回首页 |
| OWNER/COLLABORATOR 订阅 | 不显示任何订阅控件；自动接收帖子动态 |
| 普通用户订阅 | 一个常驻图标打开统一面板；THREAD 管理官方更新，USER 可同时管理多名 `PARTICIPANT + playerMarked=true` 普通玩家；无玩家时仍显示入口与空态 |
| PRIVATE OWNER | 详情头部不显示普通分享；管理台「帖子设置」单按钮每次通过 PUT 取得同一当前 token，无则原子创建；没有重置入口 |
| PRIVATE 其他成员 | 不显示普通复制链接或邀请链接 |
| PUBLIC 非成员 | 不显示手动加入；首次发言自动建立参与人记录 |
| 已标记玩家 | 显示“退出玩家身份”；OWNER 不可退出 |

## 10. 验收标准

- 详情标题下只展示主题标签，不展示分类、招募状态、作者或发布时间
- 详情标签保持原元信息字号，使用无胶囊的 `#标签名` 链接；无标签时不保留空信息行
- 排头卡内可打开子贴目录并切换，当前子贴在按钮和菜单内均明确标记
- 排头卡与冻结阅读条都可跳到跨全部子贴按创建时间最新的主楼层或楼中楼；编辑旧内容不改变目标，当前目标重复点击仍重新居中
- 冻结阅读条不重复主题标题，只保留当前子贴导航、最新发言、搜索与回顶；最新发言请求中两个入口同步禁用
- 子贴标题与正文（kind=BODY）同容器渲染（SubthreadBody），正文不进入楼层列表
- 主题帖标题区独立置顶（ThreadDetailHeader），子贴标题取代原卡片内标题位置
- OWNER 可删除主题帖：已发布帖软删除，草稿硬删除，成功后返回首页
- 楼层列表默认按 floorNumber 正序，可切换倒序并在 URL、分页与子贴切换中保留（楼层编号不变）
- 置顶主楼层显示在当前子贴普通楼层之前，置顶区最多 10 条且不改变原楼层号；切换最早/最新顺序不重排置顶区
- 置顶主楼层仍预览所属楼中楼前 3 条并提供展开入口，楼中楼回复不显示置顶操作
- 动态评论、主题帖楼层和独立楼中楼都通过同样的单击时间顺序按钮切换，不出现排序下拉框
- 主楼层和独立楼中楼均可只看某人；候选分别严格限定为当前子贴主楼层作者和当前主楼层回复作者，切换子贴会清空主楼层作者筛选
- 主楼层、内联回复与独立回复串中的作者头像可进入对应用户主页
- 有编辑记录的楼层、内嵌回复和独立讨论页只显示“编辑于…”；未编辑、历史及旧响应保持发布时间，编辑成功刷新后与重新进入页面一致
- 楼层卡片正确渲染 Markdown 内容
- 任意子贴正文、主楼层与楼中楼回复均保留首部、中间和尾部的连续空段；历史原始空行按兼容规则恢复，长内容始终完整显示且不提供高度折叠
- 未登录用户可浏览公开帖，不能发帖
- 登录且通过访问校验即可发帖；公开帖发言即参与，已有玩家可退出玩家身份
- 已发布私密帖楼主可通过单按钮复制当前邀请链接，受邀用户可预览并加入；已加入用户重复打开邀请直接进入帖子
- 公开帖不提供手动加入，玩家可退出玩家身份
- 发布新楼层
- 浏览态不挂载 Milkdown，点击发表/回复/编辑后才出现编辑器
- 详情页任意时刻最多存在一个 MilkdownEditor
- 楼层与楼中楼的创建、回复、编辑统一使用 MilkdownEditor
- 独立楼中楼页的原楼层作者可直接在该页编辑主楼层正文
- 切换目标时保护未提交内容，提交期间禁止切换
- 点赞/取消点赞实时更新 likeCount
- 不同用户分别按 `isLiked` 正确展示和切换点赞状态
- 点赞按钮保持“点赞”的稳定可访问名称，以说明关联当前计数，并通过 `aria-pressed` 暴露选中状态
- thread 不存在时显示 404
- 所有错误状态有 toast 或内联提示
- 帖主看到「管理」按钮（非帖主不显示）
- 详情头部不再显示独立「编辑」、邀请或删除按钮；管理入口进入 `/threads/[id]/edit` workspace 并默认打开「帖子设置」页签
- 管理台顶栏显示当前身份、计数、持续保存状态和当前页保存按钮；帖子/子贴支持 `Ctrl/Cmd+S`
- 帖子设置的发布侧栏在可见性下方提供“主贴发言权限”，复用子贴策略选项与共享 Select，楼主和协作者均可修改；权限和标题、正文等由同一次 aggregate 保存，取消选择、未保存离开和失败冲突沿用现有表单行为。仅默认子贴楼层及楼中楼受影响，其他子贴不变；新建和未发布草稿不提供该入口。
- 保存只在权限变更时传 `defaultSubthreadPostingPolicy`；编辑版本取自表单基线，后台刷新不替换基线，成功或确认载入最新版本后才更新。保存响应中的发言能力仅写当前访问者详情缓存，其他身份详情失效后自行刷新。
- 帖子设置保存后停留在管理台；协作者看到只读可见性和能力边界，楼主在同页管理私密邀请与删除
- 切页签、切子贴、返回帖子、工作区链接、浏览器后退或刷新前保护未保存内容；写入与上传期间锁定离开
- 管理 URL 可刷新恢复：`?view=subthreads&subthread={id}` 与 `?view=members`；非法子贴安全回落并规范化
- 主帖正文仅在「帖子设置」编辑，子贴内容页不重复挂载主帖编辑器
- 子贴内容：左侧章节目录 + 右侧单例编辑器；已有子贴的标题和发帖权限在正文画布上方内联编辑
- 子贴内容：创建后自动选中聚焦，删除后选择相邻项；元数据与正文由顶栏联合保存并保留部分成功状态
- 子贴内容：鼠标和键盘拖拽排序（@dnd-kit + useReorderSubthreads），失败时回滚并显示状态
- 成员权限：表格搜索筛选、独立的协作权限/玩家标记、协作者任免确认、逐行 pending 与乐观失败回滚
- 帖子或子贴版本冲突保留本地输入，并提供复制本地正文与确认后载入最新版本
- 子贴目录不展示默认主贴；排序请求自动保留默认子贴首位
- 排头卡内的子贴目录菜单支持几十个子贴：当前项明确、显示各子贴楼层数、纵向滚动且不占用正文上方横向空间；菜单两侧游标循环切换上一个/下一个子贴
- 消息、传送门、搜索与复制链接等入口共用目标窗口定位：复核期间不泄露缓存正文，直接读取真实目标附近内容，稳定后一次揭开
- 从排头和吸顶阅读条均可搜索全部子贴与楼中楼，支持游标加载更多。中途关闭后恢复阅读位置和入口焦点。
- 搜索结果可打开所属子贴并定位真实楼层；楼中楼直达独立讨论页并在目标窗口中定位真实回复
- 帖内搜索与全站搜索复用结果列表和导航协议，同时继承私密帖/草稿权限
- 登录发帖自动进入参与人候选池；玩家身份通过邀请链接加入，并可主动退出
- 元数据人数显示 `_count.players`（被授予玩家身份者），非候选池总数
- 创建楼层/楼中楼提交稳定 clientRequestId
- 创建结果不明时冻结原正文、身份和 UUID 重试；明确拒绝后继续编辑并用新 UUID

## 固定编号与长讨论阅读

主楼保留 `floorNumber`，独立楼中楼展示后端 `replyNumber`，排序、作者筛选和删除不重排编号。统计入口打开简洁的“跳转到楼层/回复”面板，表单只在打开后挂载。面板显示当前位置、编号上界、数字输入和前往，支持 Enter、内联错误及窄窗口底部抽屉。键盘打开时直达数字输入，取消后回到入口，成功后焦点交给目标发言。主楼复用原阅读栏的紧凑编号入口，即使滚动时一次越过整行回复统计，离开统计行后也会显示编号入口，跳回上方时收起；返回刚才的位置仅保存本次跳转前的 ID、条目内偏移及筛选，不持久化阅读进度。

读取改用窗口接口：首屏及数字/ID 目标各只读取目标附近一页，前后边缘按后端方向游标续读，缓存最多五页、每页二十条。DOM 使用动态高度窗口化列表，按真实可见 ID 与偏移恢复前插和裁剪位置；保留编辑与正文选区所在页，释放后继续裁剪。不根据估算高度推算全串楼号，不预取完整讨论。

首屏单独展示最多十条置顶，并在自然编号列表按 ID 抑制重复；正常续读保留该集合，精准定位清空置顶区。编号上界不受作者筛选影响，目标被作者排除的专用业务错误会自动清除作者筛选并提示；已删除或不可见目标显示错误并保留当前窗，不跳到相邻编号。从吸顶栏点“回到刚才”失败时，提示出现在底部，楼层和回复的编号入口仍可直接操作。旧通知、搜索及来源 ID 链接复用直接定位窗口，兼容旧列表接口继续保留。

删除定位目标后，缓存先移除该 ID，再以仍可见邻居重取当前窗口。编辑、回复与置顶仍使用原 mutation 失效前缀。普通会话首屏被裁剪后，重取只额外读取一次同范围默认窗口刷新置顶正文、状态与回复预览，并将该集合用于本次全部页；自然窗口与位置保持不变，精准定位不补首屏。置顶集合移除时保持原本可见的自然条目屏幕位置，普通编辑器高度变化不触发吸附，显式跳转和返回由目标定位接管。窗口缓存维度另包含查看者、筛选和入口目标，避免跨账号复用游标。

长串浏览器专项使用后端已提交隔离入口 `f8085871340db426b3cfe89edf2a4f82e6dd17b3`：`pnpm test:e2e e2e/discussion-navigation.spec.ts` 自动请求同轮 `--discussion-fixtures`；完整候选可显式设置 `WENYOUSITE_E2E_DISCUSSION_FIXTURES=true`。文件只提供三组规模与测试内容 ID，读取时验证 0600、所属目录、runId 和字段白名单，不交付数据库凭据；该入口与真人真实快照预览完全分开，runner 最终负责清理。

图片渲染器在虚拟列表测量和父组件更新时保持组件身份，静态图中图失败后仅回退原图一次，仍失败则停在「重试图片」。等值展示 DTO 的新引用不会自动重试；实际图片来源或展示 URL 变化才重置失败状态。图片灯箱与骰子详情保持当前打开状态并更新最新内容，避免高度反复变化阻止定位遮罩释放。

## 帖内身份与逐次发表

契约来源为 Backend `6d1228cd8c128f24860ef99747aa923c461a595a`；每个账号在每个主题中可保留最多10个有效名额的 RP 身份，各自昵称、头像可选，覆盖全部子贴。楼主在「帖子设置」开启；楼主本人、协作者、已标记玩家可从编辑器身份栏设置。两项分别留空时继承站内资料。发言、管理、拉黑与订阅资格继续按账号判断。

新空草稿始终使用 ACCOUNT；所有 RP 平级，不从集合首个、兼容锚点或上次发言推断默认角色；恢复稿不套用新默认，旧 RP 草稿缺少 ID 时只解析 `compatibilityIdentityId`，不会任意选中另一个角色；身份栏可为这一条选择「帖内身份」或「站内身份」，切换不改正文。浮动回复编辑器的身份行、行间距与正文编辑器共用不透明背景，随明暗主题切换，不透出下方楼层正文。选择随同一主题的临时回复稿保留；成功发表后新稿回到账号。主帖与子贴首次 BODY 同样发送 `identityMode`/`identityId`/`identityToken`；编辑既有 BODY、楼层与回复不提供更换作者身份。Web 默认将新楼层与楼中楼回复的最后有效 Markdown 保存到本地，按账号与主题隔离，关闭云正文草稿自动保存也生效；离开页面、刷新或重新打开后，在该主题任一回复入口可继续原文。发表成功或明确清空会清理本地稿，登出或切号仅清内存并隔离旧实例，本地稿按账号保留，下次同账号可继续，编辑已发表内容不写入此回复草稿。页面隐藏与离开前同步最后输入，组词或同步失效时保留上一有效稿并提示完成输入；存储不可用或其他标签页已更新时保留当前输入并提示复制，并发输入以同步不可变副本保留双方正文，只有发生冲突时显示“恢复另一份本地稿”，确认后可切换，两份输入均保留；正常连续输入回收被覆盖的旧副本。恢复不自动发表，也不能改写结果不明请求的原目标。结果不明的创建请求保留原 UUID、正文与回复目标，不能切换目标或自动重发；RP 确认 token 不落盘，仅保存 SHA-256 摘要，刷新后手动重试需当前 token 与摘要一致，否则继续保留待确认状态，不生成新 UUID。此本地恢复独立于云端五槽正文草稿；音频文件仍沿用独立 IndexedDB 恢复入口。

主题顶部更多菜单不重复提供帖内身份设置；主题管理的开关复用个人设置的分组列表，只显示状态和操作。编辑器身份区域仅在服务端集合返回 `enabled && eligible` 时显示；关闭功能或无资格时隐藏整个区域，不保留账号摘要、设置入口或专用占位。资格沿用楼主、协作者及已标记玩家；有资格但未配置角色时仍可设置。编辑器左上角使用身份入口替代普通发表标题，保留回复对象与编辑正文上下文；名称为主，站内身份一行、每个 RP 各一行。已配置 RP 的编辑笔位于同一身份选项右侧，点笔只打开资料、不切换本次身份；未达10个且有资格时显示加号新增项；已创建但两项都清空的身份仍显示「未设置」配置行，计入名额且不能选作发表身份。设置入口不另占编辑栏按钮或独立编辑菜单行。已开启且有资格但没有有效 RP 时顶部只显示站内头像与用户名，不附加类型或变化说明；当前选择 RP 且有有效资料时展示当前 RP 头像与名称。原先选择 RP 的草稿即使失效仍保留提交选择，在发表时确认，不静默换成账号。自己的资料表单不重复显示站内账号辅助行；其他人的身份卡与选人候选仍保留账号辨识。新增至少设置昵称或头像之一，成功后明确选中新角色；编辑既有角色不更改当前发表选择。已有资料的昵称与楼层链接点击「保存资料」后生效；整枚头像作为修改入口，右下角显示笔形标记，头像仍在头像面板确认时单独保存；两者使用同一帖内身份摘要布局。身份卡只保留该条头像昵称、当前绑定原正文和账号主页行，不另加当前角色对照。

楼层、楼中楼、正文作者、置顶与回复来源显示该条发言的历史投影；旧正文编辑不刷新作者。RP 发言点作者头像/昵称先打开身份卡，主区展示本条头像、名称与可确定的系统标记，按该条快照的同一 `identityId` 读取，资料按同一角色当前绑定读取；站内账号头像、名称与右箭头组成唯一主页入口。站内身份发言直接进入账号主页，不打开卡片。卡片不再提供提及、筛选或独立主页文字按钮；编辑器提及及列表作者筛选保持原入口。作者筛选和玩家订阅按稳定账号去重，题头、成员、筛选、订阅与权限管理均使用站内用户名和头像，不以某个角色代表账号。失去资格不改变历史发言。

改名、换头像与清除只影响后续发表；关闭时由服务端投影回站内资料，重新开启恢复原快照。正文普通文字不替换。修改身份或开关会刷新身份卡、楼层/回复/置顶、作者目录、候选、搜索及通知缓存；刷新详情发现其他客户端改变开关时主动丢弃旧投影。旧后端未返回 `rpIdentityEnabled` 时不启用新控件、不发送新字段。

RP token 改变或资格/开关失效时，正文保留并确认最新身份后发表；`409/40011` 同样要求下次提交前确认，`409/40012` 要求重新选择提及。明确拒绝后重新生成创建 UUID。身份选择与待确认请求保存在编辑会话层；列表投影刷新卸载/重挂载编辑器时从会话恢复正文和选择。网络断开/5xx 等结果不明时，原正文、身份 mode/identityId/token 与 UUID 一起冻结，只允许「重试确认发表」重放，禁止切换身份、正文或退出当前编辑器，避免同一请求被静默换成另一身份。ACCOUNT 不因 RP 设置变化而自动切成 RP。首次主帖/子贴 BODY 同样冻结完整请求，结果不明时只能重试原 mode/identityId/token/content/version；版本冲突保留本地稿并交由显式载入最新版本，不自动覆盖。身份卡读到关闭会立即回账号，读到403/404会关闭并清除主题身份缓存；拉黑取消并清空所有身份读取。

档案导出沿用服务端 ZIP/Blob，作者、提及和回复来源采用服务器当时授权的展示投影；Web 不重新拼装档案。真实快照、隔离合成样本与人工视觉验收证据分开记录。

角色创建 POST 不具备幂等保证；结果不明时保留本地输入与已上传媒体引用，不自动重建、不按同名匹配角色。先成功刷新集合供用户查看，返回新建表单后再次明确确认才允许新 POST；读取失败不能跳过核对。角色 PUT/DELETE 的 `40002` 保留输入及原版本，不自动覆盖。`40013` 只在表单提示名额不足。清空资料保留角色和名额；删除才归档并释放名额，历史发言不变。兼容锚点删除后不会提升其他角色；此锚点不参与新端默认、候选排序或账号目录。提及通知仍按账号去重，角色源码使用独立 v6 扩展。


### 身份资料引用

能力 `rpIdentityProfileSupported` 缺失时隐藏资料楼层链接；支持时在昵称下填写当前主题任意子贴、正文或楼中楼的复制链接。客户端只解析白名单站内链接并按稳定 postId 读取授权详情，不访问输入 URL。提交使用 `profilePostId`，省略保留，清空发送 `clearProfilePost: true`。编辑基线来自本人 `identity.profilePostId`，不能把安全投影 `UNAVAILABLE` 当作解绑；验证失败保留字段。纯绑定变更不影响发表 token，旧发言身份仍是历史快照。

每次打开同 identityId 卡先重新授权角色，再以 no-store 读取当前原帖正文。身份、访问者、帖子及能力纳入缓存键；切换、刷新、失败和角色读取未结束时不显示旧正文。未绑定不留空块；删除、隐藏或无权统一「资料暂不可用」，网络错误只重试资料区。正文复用原 Markdown 的图片查看、引用、列表、骰子、提及与链接，不含作者、日期或楼层操作。单一容器滚动，末尾坐标进入原楼层或回复；顶部无可见总标题和 X，保留无障碍关闭、外部点击和 Escape；底部账号行进入真实主页。

提及候选与作者选择复用头像名称摘要，RP 次行标注真实账号；去除重复 @ 图标和右侧关系说明，同名同头像使用稳定候选键与短序号消歧。弹层以根元素可用宽度（含 stable scrollbar gutter）约束，窄屏与大字号保留完整边框、单行昵称省略和固定序号。

管理离页保护复用设置页的 `useNavigationGuard`；正文 flush、保存锁与文档版本复核仍由管理控制器负责。各浏览器统一按已记录的真实历史距离恢复、确认后重放，在 React 消费导航前拦截并保留 Next state，不添加哨兵页。楼层、楼中楼与动态用户内容共用 `useConfirmedDelete`，取消不删除，确认及请求中防重复触发，失败保留内容与错误反馈；权限及缓存仍在各业务 mutation 内处理。
