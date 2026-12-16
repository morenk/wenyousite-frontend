# Web 设计基础接入

状态：`active`

跨端审美、共享 Token、字体角色和编辑器能力的唯一事实源是公开仓库
[`morenk/wenyousite-foundation`](https://github.com/morenk/wenyousite-foundation)。本仓库由
[`foundation.lock.json`](../foundation.lock.json) 固定到 `v7.6.1`，实现前必须读取同版本的：

- [`docs/foundation.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/foundation.md)
- [`docs/platforms/web.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/platforms/web.md)
- [`docs/brand.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/brand.md)
- [`docs/elements.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/elements.md)
- [`docs/audio.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/audio.md)
- [`docs/images.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/images.md)
- [`docs/icons.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/icons.md)
- [`docs/notifications.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/notifications.md)
- [`docs/interaction.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/interaction.md)
- [`docs/text-color.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/text-color.md)
- [`docs/presentation.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/presentation.md)
- [`docs/navigation-language.md`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/docs/navigation-language.md)
- [`contracts/foundation.v1.json`](https://github.com/morenk/wenyousite-foundation/blob/v7.6.1/contracts/foundation.v1.json)

本地只保留实现映射，不复制规范：

- `src/app/layout.tsx` 引入中央 Token CSS，通过 `src/lib/typography.ts` 将 `TYPOGRAPHY_FAMILIES` 注入根节点，`--font-sans/display/rounded/utility` 映射各角色且均解析为未加引号的 `system-ui, sans-serif`，`globals.css` 只做 Tailwind 映射和 Web 组件样式。
- Tailwind Preflight 的编译时默认家族固定为契约校验过的通用系统字体；Sonner 2.0.7 通过受锁文件约束的 pnpm 补丁将 ESM、CJS 和独立 CSS 的内置家族映射到同一 body 变量。Sonner 补丁仅调整字体栈；Next.js 16.4.5 的补丁只移除框架度量表中的 212 个禁用字体家族，避免旧字体标识进入 standalone 依赖。升级对应依赖时须复核补丁并重新运行产物门禁。字体扫描按字体标识识别，Zod 乌兹别克语的 `Noto‘g‘ri` 普通文案不属于字体。
- 根布局在 hydration 前运行由中央偏好与调色板生成的静态脚本；默认跟随系统，`ThemeProvider` 负责运行时解析、跨标签页同步、`color-scheme`、浏览器主题色与 Sonner 主题。显式偏好只以 `wenyousite-theme` 保存在当前浏览器，不进入账号资料。
- `ThemeMenu` 在社区/工作区全局导航和认证/站务壳右上角提供“跟随系统、亮色、黑夜”原生单选组；键盘选择即时生效，不发送请求或成功 Toast。
- 根布局直接消费 Foundation 的正式品牌名称与文案；侧栏首页入口使用装饰性标题标识、可访问名称与共享 Tooltip。favicon、Apple touch icon、PWA 图标、标题标识和 Web Manifest 由 `pnpm brand:sync` 从锁定包同步，并由 `pnpm design:check` 逐项校验哈希。
- 标题标识在亮色保留原资源，在黑夜通过同一透明轮廓蒙版映射 `brandStrong`；正文图片、头像、封面和外部资源不做反色或全局亮度滤镜。
- `src/lib/editor-capabilities.ts` 是中央编辑器契约的薄转发层。
- `src/components/ui/wenyou-icon.tsx` 根据产品语义渲染 Foundation 同源 Lucide 节点；Crepe 顶栏消费相同来源生成的 SVG 字符串，并在 Web 接入边界覆盖其默认实心 `fill`，保持 Lucide 无填充描边。
- 编辑器使用 Foundation 的 50rem 框架承载工具栏，但正文块固定为 680px 测量宽度；正文 24px 首列偏移与工具栏 12px 外层加首控件 12px 内缩共用基线。
- `src/components/ui/` 与 `src/components/layout/` 承担 Web 原语和页面骨架。
- 发现、动态与搜索使用 `PageHeader compact` 和 `purpose="functional"`：页标题统一为 page-title 尺度，工具栏独立置于无外边框的 card 面板；排头不再包裹描边，不用副标题重复解释页面名称。`compact` 保留调用兼容，不另设缩小标题或封闭排头样式。
- 列表容器与列表项按 Foundation `experiences.collections` 占满分配列；消息气泡、标签、徽标与紧凑操作是内容宽度例外。
- Foundation `radiusUsage` 规定紧凑独立表面为 `--radius-compact`（6px）、按钮与输入/选择控件为 `--radius-control`（8px）、浏览内容卡片/列表外框/账户独立区块为 `--radius-card`（10px）、Dialog/Popover/Sheet/Menu 外框为 `--radius-panel`（12px）。贴边封面与骨架继承宿主圆角；头像与图标状态层保留正圆，语义徽章保留胶囊，行内元素按其字号自身缩放。连续 `StackList` 保留分隔线和零行距；独立内容卡片使用 `--collection-card-gap`（8px），动态瀑布流的估算、定位、虚拟列表和骨架由 `COLLECTION_WEB_PROFILE.cardGap` 对齐。卡片内部留白、页面边距和触控区域不随卡片间距改变。业务组件不再使用泛化的 `rounded`、`rounded-2xl` 或 `rounded-3xl`。
- 列表负责扫描和进入，标题使用 body 600；详情负责连续阅读，内容标题使用 display 500。display 角色只用于品牌、内容页面/区块结构标题、详情内容标题和文字封面，不用于弹层、状态、导航、控件、用户名、计数或富文本标题。
- `WenyouTime` 默认为 `mode="content"`，普通帖子、回复、动态、通知、私信、草稿共用 Foundation 规则：不足 72 小时显示“刚刚 / N 分钟前 / N 小时前 / N 天前”，满 72 小时后同年显示 `MM-dd`、跨年显示 `yyyy-MM-dd`；未来时间也按同年/跨年规则只显示日期。`title` 和读屏通过 `formatWenyouDate` 显示用户本地完整年月日，不含时分。账务、安全、审计、处置、预约及到期信息显式使用 `mode="exact"`，正文、悬停和读屏均显示本地 `yyyy-MM-dd HH:mm`，不订阅相对时间刷新；两种模式均保留 `<time dateTime>` 原始时间戳。既有独立秒级记录不降低精度，预约/有效期输入保留时分。`WenyouCount` 从一万起使用“万/亿”紧凑值，并向辅助技术保留精确数字。
- 核心导航、操作、编辑器能力和常见状态使用 Foundation 语义图标；图标型操作统一通过共享 `Tooltip` 补足悬停/聚焦说明；全局 Provider 使用短延迟并保留可访问名称，不能以 `title` 属性或仅悬停内容替代按钮的 `aria-label`。
- 二态互动统一通过 `InteractionToggle` 消费 Foundation `iconControls`：未选中使用 `mutedForeground` 描边；选中态始终保持容器透明，只让点赞的实心心形变为鲜粉 `like`、收藏的实心书签变为金色 `bookmark`、官方更新订阅的实心铃铛变为品牌深紫 `brandStrong`。计数和文字保持中性 `foreground`。hover、focus 与 pressed 只在图标命中区显示同色圆形瞬时状态层，不能重新给整个按钮添加柔和底色；危险操作继续使用 destructive 语义。请求中保留提交前视觉和焦点能力，以 loading 图标、`aria-busy` 与 `aria-disabled` 阻止重复提交；按钮名称稳定为动作词，状态和数量置于可访问说明并用 `aria-pressed` 表示。
- 收藏、订阅、关注、拉黑、归档等轻量状态操作由 pending 与更新后的控件/列表状态反馈成功，不再重复弹出成功 Toast；失败仍使用错误 Toast。金额或奖励结果、复制、发布删除、消息决策、安全与站务操作等需要补充结果信息的反馈继续保留。
- 正文与元数据元素统一消费 Foundation `experiences.elements`：传送门使用同源门图标和可换行轻量胶囊；普通链接保留下划线，提及保留 `@`，行内代码、骰子、引用和分隔线使用 `--element-*`。引用在编辑态和发布态都映射为占满可用正文宽度的“书签纸条”：`muted` 底色、2px `brandStrong` 起始边标记、只圆结束侧、正文排版继承，裁掉首尾子节点外间距且不生成引号、图标或阴影。正文分隔线在两态都映射为正文可用宽度 50% 的居中 `border` 短线与 5px `brandStrong` 圆点，上下保持 1.75em 节奏，不复用楼层或卡片的满宽边界；编辑态必须覆盖 Crepe 原子选中样式，保证圆点不随下一段是否存在而漂移。骰子以无图标原子节点显示 `{notation} = {total}`，多骰明细保留在完整可访问说明中；待掷显示 `{notation} = ?`。Badge 只有默认/紧凑两档，等级固定 `Lv.N`，按当前主题的五档等级变量由灰白向浅粉柔和过渡，经验条使用同档 `foreground` 填充和 `muted` 轨道，未读数隐藏零并封顶 `99+`；可点击主题标签只保留 `#`、Foundation 粉色品牌文字和 32px 透明命中区，不使用底色、描边或胶囊包裹，hover 下划线与键盘焦点环负责交互反馈。
- 头像缺失或图片失败时显示首个可读字符，匿名或不可用身份显示中性用户图标；邮箱验证状态不进入列表、详情或公开资料，只保留账号安全入口与受限操作引导。
- 分类只使用文字与 neutral Badge 表达，不渲染分类色块或线路；分类 API 不定义颜色字段。
- 设置与管理界面的各级标题使用系统字体 body 600；`PageHeader purpose="functional"` 在普通/紧凑模式均使用 page-title 字号和行高，默认 `content` 保留 display 500。覆盖资料与账号设置、已发布帖管理、发布/导出设置及完整站务入口和工作区；管理中的帖子名称也使用 body 600。发现、动态、搜索、通知、钱包、收藏、创建/草稿续写等功能页的公共页标题同样显式使用 `purpose="functional"`；帖子、用户名、标签等真实内容标题保留 content/display 角色。普通认证、用户举报申诉与富文本默认内容保持既有系统字体角色；显式用户正文字体按下文资源边界独立处理。
- 页面标题、区块标题、正文、标签和说明消费 Foundation 语义排版 Token；加载、空结果、失败和 Mutation pending 遵循 `interaction` 契约。
- 主要行动按钮消费 `actionPrimary`，柔和容器和选中面消费 `primary`，导航线路、未读点、进度和焦点定位消费 `brandStrong`。Milkdown Crepe、图片查看器、原生表单与 Toast 都映射当前主题语义，避免黑夜模式出现亮白孤岛。
- 可见辅助文案只保留操作后果、输入限制、权限边界、错误恢复和空态引导；不向用户解释格式白名单、服务端结算、编码压缩、存储协议或内部编号，也不重复字段、计数器和按钮已经表达的信息。必要的无障碍名称与隐藏说明继续保留。
- Sticky、应用框架、悬浮操作、菜单、模态、Tooltip、模态内浮层和全局进度消费 Foundation layer Token，业务组件不写任意全局 z-index。
- 导航标签、目的地图标及稳定动作词直接消费 `navigation` 与 `language` 导出，路由地址仍由 Web 拥有。
- 社区与工作区共用持续三栏：左轨 72px、栏间 8px、外边 12px；外框保留既有 chrome-workspace 上限（78rem），切换普通页面不改变右栏位置。右栏在 1024–1279px 为 224px、1280px 起为 272px；640–1023px 保留 64px 右图标轨；小于 640px 两侧轨道各 48px、外边 8px、栏间 4px，不隐藏账户操作。通知、私聊和收藏仅置于右侧账户导航，保留未读数、当前态、共享 Tooltip、可访问名称及键盘焦点。认证、站务和匿名工具嵌入页继续使用独立外壳。
- 首页、动态、搜索、通知和钱包保留 feed（42rem），工具与设置保留 content（48rem），密码/邮箱表单保留 narrow（30rem）；PageShell 保留原有水平内边距，长文阅读继续保持 feed 行宽。收藏、创建与私聊使用三栏剩余中列，其实际工作区因右栏常驻比原双栏布局收窄。设置组与工具工作面通过较小内边距、紧凑行距及自然换行利用空间；私聊和收藏内部导航以 24% 比例、80–176px 范围收缩，列表与内容始终同时保留，不以自动切换列表/详情替代空间优化。此为 PC Web 外壳与密度映射，不增加移动端或 Foundation 契约。
- 社区与工作区的 `AppChrome` 统一承载单层 `muted/40` 底色，`PageShell` 默认纵向留白为 32px。设置及普通工具页复用外壳底色，匿名嵌入工具自行承载同等底色。主题帖连续列表使用无外边框 card 和 20px 内缩分隔线；正文纸面、动态瀑布流及其图片/富文本语义保留。
- 功能性过渡由全局 Motion Provider 遵循 `prefers-reduced-motion`；原生滚动行为也必须单独读取同一偏好，不能只依赖动画组件降级。
- CSS 与 JS 共用锁定 Foundation Token，进度使用 transform，隐藏页暂停持续状态动画；覆盖与验证边界见[性能与动效接入](modules/performance-motion.md)。
- 分类名称和排序等业务数据仍由 `GET /thread-categories` 提供，不进入设计基础仓库。
- `pnpm design:check` 同时校验版本锁、中央产物消费和业务 UI 静态约束；`fonts:check` 扫描生产源码与公共资产，构建末尾的 `fonts:check:build` 扫描 `.next/static`、`.next/server` 与 standalone 应用产物，拒绝旧字体名称、失效字体 CSS 入口和自有字体扩展文件。数学与图标字体功能资源、系统等宽栈继续保留。
- 浏览器字体守卫覆盖首页、阅读、编辑、私聊、设置、站务和动态文字封面，检查请求与加载的字体；长中文标题、中英数字 Emoji 混排按 100% 与 200% 等效 CSS 缩放检查换行和溢出。utility 使用 `tabular-nums`。系统字体字形与字面宽度由设备决定，跨平台和真实浏览器缩放仍需负责人验收，不能由 Linux 截图代替。

需要新增共享语义时，先在基础仓库修改契约、生成产物并发布新标签，再升级本仓库锁文件；只影响 Web 的实现细节记录在对应 `docs/modules/` 文档。

### Web 菜单复用

业务菜单使用 `src/components/ui/menu.tsx`，共享弹层、键盘交互、禁用项、危险项和图标入口提示。普通动作行最小 40px；身份摘要行 44px，关注关系行保持 48px。业务模块继续决定菜单项目、权限、动作、选中状态与焦点归还；发表身份保留单选组和独立编辑动作，编辑器格式 Popover 不作为动作菜单改造。

### 正文字体资源边界

字体 v1 仅作用于显式 `data-wenyou-font-v1` 正文范围，字体选择名称和所有应用 UI 继续使用正式 v7.6.1 的系统字体角色。Web 内容加载器按已提交 Backend 目录、许可、hash 与 unicodeRanges 注册固定分片，不新增全局 `@font-face`、字体包依赖或任意 CSS 家族入口。静态门禁只识别完整一致的正文目录 JSON 内的协议 ID，片段、额外 UI 字体声明、字体文件和旧入口仍拒绝；详情见[正文协议](modules/markdown-content-protocol.md#文本字体-v1)。
