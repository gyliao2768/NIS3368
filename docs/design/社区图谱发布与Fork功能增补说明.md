# 历史方案归档说明

> 本文的社区直接公开方案已经停用，不再作为现行实施依据。当前采用[公共广场方案变更说明](../requirements/公共广场方案变更说明.md)及[投稿审核接口](../api/submissions.md)。下文保留用于历史回溯。

# NEXUS 社区图谱发布与 Fork 功能增补说明

文档版本：v1.0  
编写日期：2026-12-07  
状态：核心功能已实现，实施与验证记录见[社区功能运行说明](../operations/community.md)。本文保留设计依据和验收要求。

## 1. 背景、依据与设计结论

本次增补支持以下闭环：用户在私有仓库创建或编辑图谱，将选定保存版本发布到公共广场；其他用户浏览后 fork 到自己的私有仓库，独立编辑，并可再次发布自己的成果。

依据为仓库中的以下现有文档和实现：

- [需求规格说明书](../requirements/需求规格说明书.md)：UC-02、UC-03、UC-05、UC-08、UC-09，以及对象级权限约束。
- [设计说明书](设计说明书.md)：公共快照、私有图谱、身份会话、事务、内容校验与审计设计。
- [接口契约](../api/contract.md)：29 个既有接口、GraphResponse、版本控制、错误格式和幂等规则。
- [项目计划](../project-plan.md)：原始产品目标与公共、私有空间划分。
- [威胁建模报告](../threat/威胁建模报告.md)：认证、CSRF、对象越权、内容污染和审计边界。

代码基线是 Django 5.2、Django ORM、Pydantic 2、SQLite 和 React/TypeScript。后端使用现有 Django 视图、统一 HTTP 封装及服务层；本功能不要求引入 FastAPI、DRF、新数据库或新的任务队列。`docs/project-plan.md` 仍有 FastAPI、节点分表等早期描述，本次以当前设计说明书和代码实际结构为重构基础。

### 1.1 本版采用的产品方案

以下属于本增补提出的默认设计决策，后续若调整，需要同步修改本说明及接口契约。

1. 公共广场新增「社区图谱」，展示用户主动发布的内容；保留「管理员精选」，继续展示当前已发布快照。首页默认进入社区图谱，两个分区分别请求、筛选和分页。
2. 普通用户通过身份、归属和内容校验后可以直接发布社区图谱，不强制经过管理员快照审批。管理员仍可下架社区内容。管理员精选保持原审核发布流程。
3. 发布意味着从私有图谱的一个已保存版本创建独立的公开内容副本。原私有图谱继续保持私有，公开请求不会读取它的实时内容。
4. fork 意味着把某个明确的公共版本复制成新的私有 `Graph`，其版本号从 1 开始，后续编辑互不影响。
5. 公开内容更新必须由作者主动执行「发布新版本」。私有编辑、AI 展开和删除原私有图谱都不自动更新或删除公开内容。
6. 作者可以撤回自己的公开作品；管理员可以下架、恢复社区作品。已经成功保存的 fork 保留，撤回或下架后不再允许新 fork。

### 1.2 首版范围

首版包括发布、社区列表、公开阅读、fork、主动更新公开版本、作者撤回、管理员下架与恢复、来源标记、审计及必要测试。已有管理员精选复制功能继续可用。

评论、点赞、关注、热度榜、消息通知、合并请求、上游同步、多人协同编辑、自助注册和完整版本树可视化不属于本次范围。「Fork」在这里表达内容复制与来源追踪，不具备 Git 分支合并语义。

## 2. 术语与关键业务规则

| 名称 | 定义 |
| --- | --- |
| 私有图谱 Graph | 仓库所有者可以读写的图谱，保存当前内容和私有版本号。 |
| 社区作品 Publication | 公共广场中的稳定作品入口，具有作者、可见状态和当前公开版本。 |
| 公开版本 PublicationRevision | 某次主动发布时复制保存的元信息、完整图谱和来源标记，创建后内容不可修改。 |
| Fork 来源 | 私有副本记录的直接公共来源，可以是管理员快照主题或社区作品的某个公开版本。 |
| 撤回 withdrawn | 作者主动停止公开作品。可以通过发布新版本重新公开。 |
| 下架 hidden | 管理员屏蔽整个作品及其历史版本。作者不能自行绕过该状态重新发布同一作品。 |

### 2.1 三种版本号不能混用

| 字段 | 所属对象 | 用途 |
| --- | --- | --- |
| `Graph.version` | 私有图谱 | 编辑、展开、删除，以及确认发布哪个已保存版本。 |
| `PublicationRevision.version` | 公开作品 | 首次为 1，主动发布新版本时加 1；供公开阅读和 fork 精确定位。 |
| `Publication.state_version` | 公开作品 | 首次为 1，每次作品更新、撤回、下架或恢复均加 1；防止并发状态操作覆盖。 |

私有图谱从版本 5 发布后，得到的公开版本仍为 1。其他用户 fork 这个公开版本，得到的新私有图谱版本也为 1。

### 2.2 发布与复制边界

- 只能发布本人仓库中已保存的图谱；首次发布至少有一个节点，沿用现有 80 节点、640 边和 100 来源的容量限制。
- 一张私有图谱对应至多一个社区作品，后续更新追加公开版本，不反复创建同源作品卡片。
- 发布只复制标题、摘要、标签、已校验图谱内容，以及本次填写的分类和封面。来源图谱 ID、来源仓库 ID、会话、任务、提示词、内部配置和预算均不进入公共响应。
- 分类沿用服务端 `CATEGORIES`；封面可空，非空时沿用现有 HTTPS URL 校验。标题、摘要、标签、节点、边及来源的长度和引用规则沿用现有契约。
- 公开作品可展示作者的公开用户 ID 和用户名；发布确认界面明确说明这些身份字段也会公开，不展示邮箱、账号管理标志或其他资料。
- fork 复制完整图谱 JSON，生成新的图谱 ID。节点、边、来源 ID 可以保留，因为它们只要求在各自图谱内唯一；不能共享可变内容对象或回写公共版本。
- fork 到的目标仓库必须属于当前用户。作者也可以 fork 自己已公开的作品到自己的仓库。
- fork 后独立编辑并允许再次发布，新的作品归再次发布者所有，同时保留直接来源与来源作者标记。前端发布确认中说明允许他人复制、编辑和再次发布，并保留来源标记。

### 2.3 删除、撤回与下架

- 删除原私有图谱后，独立的公开内容继续存在。删除确认框提示该事实，提供先撤回作品的入口；需要同时执行时，应先确认撤回成功，再删除私有图谱。
- 原图谱删除后，作品作者仍可以通过「我的发布」撤回；因缺少源图谱，不能再为它发布新版本。
- 作品处于 `withdrawn` 或 `hidden` 时，公共列表排除该作品，公共详情、图谱和 fork 全部返回 404，历史版本也遵守作品级可见性。
- 作者撤回或管理员下架不删除已经保存的私有 fork。已获取的下载文件、已展示到浏览器的数据也无法通过服务端撤回追回。
- 管理员可查看已公开版本进行管理；这不授予管理员访问源私有图谱、目标私有仓库或其他用户 fork 内容的权限。
- 下架不自动级联删除其他作者的衍生作品，衍生内容的管理需要独立执行。首版不承诺自动识别所有变体和重新上传行为。

## 3. 用户流程与权限

### 3.1 发布私有图谱

1. 用户打开本人私有图谱，选择「发布到公共广场」。
2. 有未保存修改时，要求先保存，或由用户明确选择发布最近保存版本；前端不把未保存画布直接提交为公开内容。
3. 确认页展示待公开内容、作者身份、来源、分类、封面和允许 fork 的说明。
4. 前端提交源图谱 ID、期望私有版本号、分类、封面和发布确认标志；后端从数据库取得实际内容。
5. 后端检查权限、版本、字段、图谱结构和公开边界，在一个事务中创建作品、公开版本及审计记录。
6. 成功后进入作品公开详情；社区列表通过重新读取显示新卡片。

### 3.2 浏览与 Fork

1. 访客可浏览社区列表、公开详情和来源；未登录访客点击 fork 时转到登录页，登录后回到原作品。
2. 已登录用户选择「Fork 到我的仓库」，指定本人仓库；没有仓库时复用已有创建仓库流程。
3. 弹窗展示正在复制的作品版本。后端只复制用户明确看到的那个版本。
4. 成功后打开新的私有图谱，提供编辑、AI 展开、删除和导出能力，并展示「Fork 自某作者的某作品 · vN」。
5. 原作者随后发布新版本，不改变已存在的 fork；目标用户也不能通过编辑 fork 修改公共来源。

### 3.3 发布新版本与治理

作者在源私有图谱中保存修改后，选择「发布新版本」。后端保存一个新公开版本并切换作品当前版本。历史公开版本保持原内容。

作者撤回后可以通过发布新版本重新公开；仅重新打开私有图谱或保存编辑不会重新公开。管理员恢复下架作品时恢复到下架前的 `active` 或 `withdrawn` 状态，避免把作者已撤回的内容意外公开。

| 操作 | 访客 | 普通用户 | 作品作者 | 管理员 |
| --- | --- | --- | --- | --- |
| 读取 active 作品及其历史版本 | 允许 | 允许 | 允许 | 允许 |
| Fork active 作品到本人仓库 | 需登录 | 允许 | 允许 | 仅可到本人仓库 |
| 从私有图谱发布 | 不允许 | 仅本人资源 | 仅本人资源 | 仍按私有资源所有者校验 |
| 更新、撤回社区作品 | 不允许 | 不允许操作他人作品 | 允许，受状态限制 | 不能冒充作者更新 |
| 下架、恢复社区作品 | 不允许 | 不允许 | 无额外权限 | 允许，需原因和审计 |
| 读取他人私有源图谱或 fork | 不允许 | 不允许 | 不因作者身份获得权限 | 默认不允许 |

## 4. 对现有架构的增量调整

```text
本人 Graph 的已保存版本
          │ 主动发布：校验并复制
          ▼
Publication ── 当前版本 ── PublicationRevision（独立公开内容）
          │                           │
          │ 社区列表、状态管理         │ 阅读 / 指定版本 fork
          │                           ▼
          └────────────────── 新的私有 Graph（version=1）

既有 Snapshot + Topic ── 现有复制接口 ── 私有 Graph
```

社区作品与管理员精选共用图谱内容校验、画布和来源展示，但使用不同的发布对象和读取接口。社区作品不插入 `Topic`，不创建全站公共快照，不修改 `active_snapshot()` 的含义。管理员切换或回滚快照不会覆盖社区作品。

当前 `Graph.content` 和 `Topic.content` 都是图谱 JSON，继续沿用；不需要为了新增功能拆成节点、边、来源关系表。发布和 fork 仅访问本地数据，不调用搜索或模型，也不消耗模型额度。

## 5. 数据模型

### 5.1 新增 Publication

| 字段 | 建议类型与约束 | 含义 |
| --- | --- | --- |
| `id` | CharField(32)，主键，沿用 `new_id` | 公开作品稳定标识。 |
| `author` | FK User，PROTECT | 发布者，来自当前会话。账号物理删除策略需另行处理。 |
| `source_graph` | FK Graph，可空，SET_NULL | 私有源图谱，仅服务端及所有者授权接口使用。非空时唯一。 |
| `status` | `active / withdrawn / hidden` | 作品级公开状态。 |
| `latest_version` | 正整数 | 指向本作品的当前公开版本号。 |
| `state_version` | 正整数，初始 1 | 作品元状态并发控制。 |
| `state_before_hide` | 可空，`active / withdrawn` | 管理员恢复时的目标状态。 |
| `created_at / updated_at` | 带时区时间 | 创建及最后一次作品变更时间。 |
| `withdrawn_at / hidden_at` | 可空时间 | 最近一次相应状态操作时间，供本人及管理接口使用。 |

`source_graph` 设置非空唯一约束；事务中另外校验它属于 `author`。图谱删除时设为 null，不级联删除作品。当前版本与作品关联由服务校验；增加版本与更新指针必须原子提交。

### 5.2 新增 PublicationRevision

| 字段 | 建议类型与约束 | 含义 |
| --- | --- | --- |
| `id` | CharField(32)，主键 | 不变的公开版本记录 ID。 |
| `publication` | FK Publication，PROTECT | 所属作品。 |
| `version` | 正整数 | 同一作品内从 1 单调增加。 |
| `source_graph_version` | 正整数，内部字段 | 发布时对应的私有版本号，不进入公共接口。 |
| `title / summary / tags` | 沿用 Graph 的约束 | 本次发布的元信息快照。 |
| `category / cover_url` | 沿用公共主题约束，封面可空 | 本次发布填写的展示信息。 |
| `content` | JSONField | 完整的 nodes、edges、sources 深复制。 |
| `attribution` | 可空 JSONField | 直接公共来源的公开标识与署名快照，不含私有来源。 |
| `content_digest` | CharField(64) | 内容摘要，用于核验版本未被改写。 |
| `generated_at` | 带时区时间 | 源图谱生成时间的快照。 |
| `published_at` | 带时区时间 | 此公开版本的发布时间。 |

唯一约束为 `(publication, version)`。摘要对标题、摘要、标签、分类、封面、图谱和 attribution 组成的对象按固定键序、固定 JSON 分隔符、UTF-8 编码计算 SHA-256；保留数组顺序，不包括状态、内部源 ID 和操作时间。既有版本不提供 PATCH 或 DELETE 业务接口，作者修改内容必须追加新版本。

公开列表按当前版本的 `published_at` 降序、作品 `id` 升序排列；不通过管理员恢复操作把旧作品顶到最前。增加适合 `status`、`author` 及版本查询的索引，避免列表逐条查询当前版本。

### 5.3 扩展 Graph：fork_origin

新增可空 `fork_origin` JSONField，描述当前私有图谱的直接来源：

```ts
type ForkOrigin =
  | { kind: "official"; topic_id: string; snapshot_id: string }
  | {
      kind: "community"
      publication_id: string
      publication_version: number
      title: string
      author: { id: string; username: string }
    }
```

无公共来源的自建图谱为 null。社区 fork 的既有 `topic_id`、`snapshot_id` 均为 null，避免把作品 ID 冒充快照主题 ID。官方复制继续保留原有两个字段，并同步填写 `fork_origin`。旧数据根据现有来源字段回填 official，其他旧图谱保持 null。

`fork_origin` 由后端复制时写入，不允许普通编辑操作改写。再次发布时将其作为 attribution 保存，因此读者能分辨原作和衍生作品。引用源不再可用时保留已经获得的署名快照，链接显示「来源当前不可访问」。首版记录直接来源，不新增可无限递归的全量祖先 JSON。

### 5.4 兼容现有响应

在私有 `GraphCard`、私有 `GraphResponse` 中增加 `fork_origin`；原有字段和 `mode: "live"` 不变。旧前端可以忽略新增字段。

社区公开图谱使用单独的 `CommunityGraphResponse`，不复用会暴露私有标识的 `out.graph(Graph)`。前端给既有画布提供相同的 GraphContent，同时显式识别 `mode: "community"`，不能把「非 snapshot」一律当作可编辑私有图谱。

## 6. 状态、事务和幂等

### 6.1 状态迁移

| 当前状态 | 操作 | 结果 |
| --- | --- | --- |
| 尚无作品 | 首次发布 | 创建 active 作品、公开版本 1、state_version=1。 |
| active | 作者发布新版本 | 追加版本 N+1，保持 active，state_version+1。 |
| active | 作者撤回 | withdrawn，内容版本不变，state_version+1。 |
| withdrawn | 作者发布新版本 | 追加版本 N+1，变为 active，state_version+1。 |
| active 或 withdrawn | 管理员下架 | hidden，保存下架前状态，state_version+1。 |
| hidden | 管理员恢复 | 恢复 state_before_hide，state_version+1。 |
| hidden | 作者发布新版本或撤回 | 409 INVALID_PUBLICATION_STATE，不改变内容或状态。 |

已经撤回的作品再次撤回使用新键时返回 409；使用原成功请求的幂等键可重放原结果。作者更新、撤回与管理员管理均检查 `expected_state_version`，冲突返回当前 state_version。状态迁移不改写历史公开内容。

### 6.2 原子性与并发

- 发布事务中重新查找本人源图谱并检查私有版本，读取并深复制其元信息和内容，校验后创建公开版本、更新作品和写审计；任一步失败全部回滚。
- fork 事务中复核当前用户、目标仓库归属、作品仍为 active 及指定版本存在，再创建私有图谱并写审计。管理员精选继续走现有快照检查。
- 当前 SQLite 配置使用 `IMMEDIATE` 写事务。写入串行及版本条件保证发布、私有编辑、fork 与下架的边界；不要假定 SQLite 的 `select_for_update()` 能提供 PostgreSQL 式行锁。
- 下架先提交时，后续 fork 返回 404；fork 先提交时副本保留。不能出现复制一半的数据。
- 发布与 fork 没有上游网络调用，首版同步返回 201。事务内不做网页采集、模型推理和远程封面下载。

### 6.3 幂等和重放顺序

所有新增写接口要求 UUID `Idempotency-Key`，继续按账户、方法、路径和键保存 24 小时。沿用同键不同请求 409 IDEMPOTENCY_CONFLICT、处理中 409 REQUEST_IN_PROGRESS 的规则。

会话及资源归属校验先于重放；fork 还要复核来源当前公开可用，防止原键绕过撤回或下架。版本期望值只在首次执行业务变更时比较，成功重放不因版本已经递增而误报冲突。新 fork 重放前还要确认已创建的目标图谱仍存在且归当前用户，否则返回 404，不重新创建已被用户删除的副本。

幂等重放返回的是原操作结果，不表示作品此刻仍处于该状态，前端可重新读取状态。接入现有 `idempotent()` 前应补充这些前置检查；不能在重放前无条件用旧期望版本做冲突判断。

## 7. 接口增补

### 7.1 通用约定

路径无尾斜杠。登录、`nexus_session`、`X-CSRF-Token`、`X-Request-ID`、JSON、1 MiB 请求体限制及 ErrorResponse 格式沿用现有契约。以下「写请求」均需登录、CSRF 和幂等键；不接受客户端传 author_id、owner_id、repository 的他人归属或完整待发布图谱覆盖数据库内容。

新增公共读取先采用 `Cache-Control: no-store`，避免撤回后由应用缓存继续提供内容；本人和管理接口也沿用 no-store。前端遇到 404 应清除相应页面内容，不把离线演示数据当作这个社区作品的替代品。

### 7.2 接口总表

| 编号 | 方法与路径 | 功能 | 权限 |
| --- | --- | --- | --- |
| C-01 | POST `/api/me/graphs/{graph_id}/publications` | 首次发布私有图谱 | 源图谱所有者 |
| C-02 | GET `/api/publications` | 社区作品列表、筛选与搜索 | 公开 |
| C-03 | GET `/api/publications/{publication_id}` | 公开作品详情 | 公开，仅 active |
| C-04 | GET `/api/publications/{publication_id}/graph` | 当前或指定公开版本图谱 | 公开，仅 active |
| C-05 | POST `/api/me/repositories/{repository_id}/forks` | Fork 社区作品 | 目标仓库所有者 |
| C-06 | GET `/api/me/publications` | 查询本人发布及状态 | 已登录，仅本人 |
| C-07 | POST `/api/me/publications/{publication_id}/versions` | 追加版本或重新公开 | 作者且仍拥有源图谱 |
| C-08 | POST `/api/me/publications/{publication_id}/withdraw` | 撤回作品 | 作者 |
| C-09 | GET `/api/admin/publications` | 查询社区作品及状态 | 管理员 |
| C-10 | POST `/api/admin/publications/{publication_id}/hide` | 下架整个作品 | 管理员 |
| C-11 | POST `/api/admin/publications/{publication_id}/restore` | 恢复下架前状态 | 管理员 |

本人列表不承担读取图谱内容职责；管理员列表可在 hidden/withdrawn 条目中包含当前公开版本预览，以便管理复核。公共 C-03/C-04 不为管理员绕过可见性限制。

### 7.3 数据结构

```ts
type PublicAuthor = { id: string; username: string }

type PublicationCard = {
  id: string
  author: PublicAuthor
  title: string
  summary: string
  tags: string[]
  category: string
  cover_url: string | null
  version: number                  // 公开版本
  node_count: number
  published_at: datetime           // 当前公开版本的发布时间
  attribution: ForkOrigin | null
}

type PublicationDetail = {
  publication: PublicationCard
  available_versions: number[]     // 升序，作品 active 时允许查看历史版本
}

type CommunityGraphResponse = GraphContent & {
  mode: "community"
  publication_id: string
  publication_version: number
  author: PublicAuthor
  title: string
  summary: string
  tags: string[]
  category: string
  cover_url: string | null
  attribution: ForkOrigin | null
  generated_at: datetime
  published_at: datetime
  content_digest: string
}

type OwnPublication = {
  publication: PublicationCard
  status: "active" | "withdrawn" | "hidden"
  state_version: number
  source_graph_id: string | null   // 只在作者本人接口出现
  source_graph_version: number     // 当前公开版本对应的源版本
  updated_at: datetime
}

type AdminPublication = {
  publication: PublicationCard
  status: "active" | "withdrawn" | "hidden"
  state_version: number
  state_before_hide: "active" | "withdrawn" | null
  graph: CommunityGraphResponse    // 仅已发布的内容快照，不含私有源信息
  updated_at: datetime
}
```

`datetime`、`GraphContent` 继续使用既有契约定义。社区公共响应不返回 graph_id、repository_id、source_graph_version 或私有源图谱字段。PublicAuthor 来自现有用户公开字段，不新增个人资料接口。

### 7.4 C-01 首次发布

请求头包含 Cookie、CSRF Token 和 Idempotency-Key，请求体为：

```json
{
  "expected_graph_version": 3,
  "category": "technology",
  "cover_url": null,
  "confirm_public": true
}
```

`expected_graph_version` 必填且为正整数；category 必填，cover_url 可省略，默认 null；confirm_public 必须显式为 true，否则返回 422 INVALID_INPUT。此标志只记录发布确认，不代替服务端授权。

成功为 `201 OwnPublication`，`Location: /api/publications/{id}`。私有 Graph.version 不变。相同源图谱已有作品时，新的请求返回 `409 PUBLICATION_EXISTS`，并在已授权的 details 中提供 publication_id；应转到新版本发布流程。

### 7.5 C-02 至 C-04 公共读取

C-02 参数：`q` 可选，1–100 字，匹配标题、摘要和标签；`category` 可选，1–40 字；`author_id` 可选；`limit` 默认 12、范围 1–50；`cursor` 可选。仅返回 active 作品的当前版本。

响应：`{items: PublicationCard[], categories: Category[], next_cursor: string|null}`。categories 为所有 active 作品使用的分类，不随当前筛选缩小；空广场返回空数组和 null 游标，不依赖是否存在管理员快照。

社区列表使用按发布时间和作品 ID 的签名键集游标，绑定路径、筛选条件、limit 及有效期，并保存首次请求的发布时间上界和上一条排序键。每页重新过滤可见状态。新增作品不挤动后续页；撤回内容不再返回；更新后的作品在本轮分页中可能不出现，刷新列表后可见。前端仍按作品 ID 去重。不要直接套用现有基于 offset 的 `paginate()` 而声称具备稳定键集分页。

C-03 成功返回 PublicationDetail。C-04 可传 `version` 正整数：省略读取当前公开版本，指定时读取该作品对应历史版本。成功返回 CommunityGraphResponse。版本不属于该作品、作品不存在或不可公开时返回 404。

公共读取结果不因用户是否为作者而夹带管理状态。社区版本精确读取不使用 snapshot_id，也不受精选快照切换影响。

### 7.6 C-05 Fork 社区作品

请求体：

```json
{
  "publication_id": "公开作品ID",
  "publication_version": 2
}
```

publication_version 必填，必须来自用户已经读取的公共图谱响应。来源后来更新到 v3 时，仍复制用户选择的 v2；版本不存在时返回 404，不能静默改成最新版。

成功为 `201 GraphResponse`，保持 `mode: "live"`，新增 `fork_origin`，新私有 version 为 1，`Location: /api/me/graphs/{graph_id}`。归属来自目标仓库和会话，用户不能指定作者或新图谱 ID。

同一幂等键只创建一个副本；明确的新操作使用新键，可以再次 fork 同一版本。首版不设置「一个仓库只能 fork 一次」限制，也不维护容易失真的 fork_count。

### 7.7 C-06 本人发布列表

支持 status、source_graph_id、limit（默认 20，1–50）、cursor；按作品 updated_at 降序、id 升序分页，返回 `{items: OwnPublication[], categories: Category[], next_cursor}`。categories 返回服务端全部允许发布的分类，空列表时仍返回；source_graph_id 只筛选本人作品。包括 active、withdrawn 和 hidden，不能通过 author_id 查询他人管理状态。可复用现有本人列表分页规则，动态变化后由刷新重新获取。

### 7.8 C-07 发布新版本

请求体：

```json
{
  "expected_graph_version": 5,
  "expected_publication_version": 2,
  "expected_state_version": 4,
  "category": "technology",
  "cover_url": null,
  "confirm_public": true
}
```

新版本请求完整提交 category、confirm_public，cover_url 可省略且默认 null，不从上一版隐式继承。标题、摘要、标签和图谱由源私有 Graph 读取。成功为 `201 OwnPublication`，Location 为 `/api/publications/{id}/graph?version={new_version}`。

检查作品作者、源图谱仍存在且归当前用户、私有版本、公开版本和状态版本。hidden 返回状态冲突；active 或 withdrawn 追加版本，更新 latest_version，设置 active 并递增 state_version。即使内容相同，用户明确再次发布也产生一个新版本，首版不引入摘要去重规则。

### 7.9 C-08、C-09 至 C-11 状态管理

C-08 请求 `{expected_state_version: 正整数}`，成功返回 `200 OwnPublication`。

C-09 支持 status、author_id、q、limit（默认 20，1–50）、cursor，返回 `{items: AdminPublication[], next_cursor}`，仅筛选公开作品记录及其内容副本。

C-10、C-11 请求 `{expected_state_version: 正整数, reason: string}`，reason 为 1–500 字，成功返回 `200 AdminPublication`。下架只接受 active/withdrawn，恢复只接受 hidden。管理原因写入审计，不通过公共详情泄露内部说明。

### 7.10 业务错误

| HTTP / code | 触发条件 |
| --- | --- |
| 401 UNAUTHENTICATED | 受保护接口没有有效会话。 |
| 403 CSRF_INVALID / FORBIDDEN | CSRF 或管理员角色不符合要求。 |
| 404 RESOURCE_NOT_FOUND | 他人的私有资源、他人的作品管理入口、不可见作品或不存在的公开版本。 |
| 409 VERSION_CONFLICT | 私有图谱、公开版本或 state_version 不符合期望；details 分别提供 current_graph_version、current_publication_version 或 current_state_version，且只向已授权操作者提供。 |
| 409 PUBLICATION_EXISTS | 同一源图谱已经有作品。 |
| 409 INVALID_PUBLICATION_STATE | 操作与作品当前状态不兼容。 |
| 409 GRAPH_NODE_LIMIT | 节点数超过既有上限。 |
| 409 IDEMPOTENCY_CONFLICT / REQUEST_IN_PROGRESS | 沿用既有幂等语义。 |
| 422 INVALID_INPUT / INVALID_GRAPH / INVALID_CURSOR | 请求字段、图谱或游标不合法。 |
| 429 RATE_LIMITED | 发布、更新、fork 或全局 API 请求超过限额。 |

## 8. 前端改动

### 8.1 公共广场

- `DiscoverPage` 增加「社区图谱 / 管理员精选」分区，通过 URL 查询参数记录选择，默认 community，切换后重置当前分区的游标。
- 社区卡片展示标题、摘要、分类、作者、公开版本、节点数和发布时间；不展示私有仓库信息，也不把社区作品伪装成某个 snapshot 中的 Topic。
- 管理员精选保留现有 `/api/topics`、离线快照和 `/topics/:topicId` 路由。
- 新增 `/publications/:publicationId` 公开详情和 `/publications/:publicationId/explore` 公开探索页。可选 `?version=N` 用于复现历史公开版本。
- 社区详情与画布共用同一个明确版本，避免先显示 v1 的标题、后绘制 v2 的节点。版本切换时重新获取完整版本数据。

### 8.2 私有仓库与 Fork 弹窗

- 私有图谱增加发布入口、当前已发布版本链接、更新公开版本入口；「我的发布」读取 C-06，可撤回已删除源图谱对应的作品。
- 发布按钮打开确认弹窗；成功或失败都保留当前私有编辑内容。版本冲突要求重新读取与确认，不自动替用户发布更新后的私有内容。
- `CopyGraphDialog` 泛化成接收「official / community」判别来源的弹窗：官方仍调用旧复制接口，社区调用 C-05；仓库选择、建仓和幂等键逻辑复用。
- 私有详情展示 fork_origin。已有官方复制文案可统一为「Fork 到我的仓库」，但请求契约不混用。
- 公共画布始终只读；只有进入返回的本人私有 Graph 页面才能编辑、AI 展开或删除。

### 8.3 状态、离线与管理页

- 登录失效提示重新登录，保留目标作品路径及选择版本；重新取得会话和 CSRF Token 后再发起写操作。
- 社区接口失败显示网络错误、重试或不可访问状态；现有官方离线演示快照不用于社区作品 ID 的兜底，也不能离线完成发布或 fork。
- 接收到撤回/下架后的 404 时移除可见旧详情与 fork 按钮，保留返回广场入口。服务器每次仍重新授权。
- 管理页增加社区作品列表、公开内容预览、下架/恢复和原因输入；无需打开用户私有仓库。
- demo 模式需要显式实现这些新增动作的本地模拟；未实现时关闭相应按钮并标明能力不可用，不能伪报后端已保存成功。

## 9. 安全、公开确认与资源控制

| 变化或风险 | 设计要求 | 验收证据 |
| --- | --- | --- |
| 私有到公开的主动披露 | 发布确认列出将公开的文本、来源摘录、链接和作者身份；不复制非白名单内部字段。结构校验不等于识别全部个人信息，不能宣称自动消除隐私风险。 | 公开 JSON 字段断言，确认弹窗用例。 |
| 越权发布或 fork | 源图谱按本人仓库查找，目标仓库按当前用户查找，author 从会话取得；管理员也不绕过私有归属。 | 用户 A、B 和管理员交叉访问测试。 |
| 来源冒用 | fork_origin 与作者信息由后端生成；普通图谱编辑不允许覆盖；再次发布保留来源。 | 篡改请求被拒绝及来源一致性测试。 |
| 公开内容污染或 XSS | 复用 GraphContent 引用校验、SafeMarkdown 和链接协议检查；公开状态不表示模型内容已经事实核实。 | 恶意文本、悬空边、伪造来源、supported 无来源测试。 |
| 撤回与下架绕过 | 历史版本、直链、fork、幂等重放都复核作品可见性；公开读取不使用长缓存。 | 状态变化前后读取与重放测试。 |
| CSRF 与重放 | 延续现有 endpoint、会话 CSRF 和幂等机制；新写接口全部纳入。 | 缺少/错误 CSRF 和重复键测试。 |
| 存储和频率消耗 | 发布、更新、fork 复用 Counter 增加分动作限速；建议首版每用户每分钟发布/更新合计 5 次、fork 10 次，另设每用户总公开版本最多 200 条、私有 Graph 最多 200 张的可配置上限。 | 超额返回 429，事务内原子检查总量，不影响读取和撤回。 |

总量上限由本版新增配置控制。上线时所有创建 Graph 的入口（生成任务完成、官方复制、社区 fork）必须统一检查私有总量，不能只限制新接口；已有存量超过上限时保留读取和管理能力，禁止继续新增。公开版本计数包含撤回和下架作品，避免反复撤回绕过存储限制。首版不新增无限制的远程封面下载或公开附件上传。

审计新增动作：`publication.create`、`publication.revise`、`publication.withdraw`、`publication.hide`、`publication.restore`、`publication.fork`、`publication.access_denied`。沿用签名链，记录操作者、作品 ID、公开版本、状态变化、请求 ID 和结果；fork 的目标图谱 ID 仅在受保护审计中记录。公开接口不返回审计、私有源 ID 或目标用户副本列表。

## 10. 实施位置与任务拆分

### 10.1 后端

| 文件或模块 | 计划变更 |
| --- | --- |
| `backend/nexus/models.py` | 新增 Publication、PublicationRevision，扩展 Graph.fork_origin 及约束。 |
| `backend/nexus/migrations/` | 在已有 0001 之后新增迁移及来源回填，不改写初始迁移。 |
| `backend/nexus/schemas.py` | 新增发布、更新、fork、撤回、管理状态请求模型，沿用 Strict 与未知字段拒绝。 |
| `backend/nexus/services/publications.py`（新增） | 发布、版本追加、可见性、撤回、下架、恢复、fork 与总量控制。 |
| `backend/nexus/services/graphs.py` | 复用 validate、归属、版本和来源规则；所有创建入口接入总量控制。 |
| `backend/nexus/serialization.py` | 新增独立公共、本人、管理员序列化函数；私有图谱增加 fork_origin。 |
| `backend/nexus/views.py`、`backend/config/urls.py` | 增加 C-01 至 C-11，沿用 endpoint、parse、APIError 和会话 CSRF。 |
| `backend/nexus/http.py` | 保留既有分页兼容性，另加社区键集分页及必要的幂等重放前置检查。 |
| `backend/nexus/services/jobs.py` | 私有生成成功提交前统一检查容量，不改变已有生成任务接口。 |

不在同一个改动中把全项目重写成 DRF 或大规模拆分视图；可在后续独立整理模块，保证先能验证新增业务闭环。

### 10.2 前端

| 文件或模块 | 计划变更 |
| --- | --- |
| `frontend/src/types/api.ts` | 增加社区、来源和管理类型；修改公共/私有画布判别逻辑。 |
| `frontend/src/services/api/publications.ts`（新增） | 新接口客户端，复用 request、CSRF、operationId。 |
| `frontend/src/services/api/repositories.ts` | 保留官方 copy，新增社区 fork 调用或转交 publications 客户端。 |
| `frontend/src/pages/discover/DiscoverPage.tsx` | 两个分区和独立列表状态。 |
| `frontend/src/pages/publication/`（新增） | 作品详情、版本读取及公开探索入口。 |
| `frontend/src/features/graph/CopyGraphDialog.tsx` | 按来源类型分发复制请求。 |
| `frontend/src/features/graph/PublishGraphDialog.tsx`（新增） | 首次发布与新版本发布确认。 |
| `frontend/src/pages/repository/RepositoryPage.tsx`、`pages/explore/ExplorePage.tsx` | 发布入口、我的发布、来源提示和冲突处理。 |
| `frontend/src/pages/admin/`、`app/router.tsx`、`app/paths.ts` | 社区管理、路由与链接。 |
| `frontend/src/services/demo/server.ts` | 新功能模拟或明确禁用，避免与真实持久化混淆。 |

### 10.3 建议交付顺序

1. **数据与兼容性**：迁移、约束、既有来源回填、序列化和默认配置；验证旧图谱与快照仍可读。
2. **后端主闭环**：C-01 至 C-05、公共版本独立保存、fork、归属与幂等；使用固定图谱，不依赖真实模型 API。
3. **前端主闭环**：社区列表、公开详情、发布确认、fork 后进入编辑页；保留管理员精选入口。
4. **作品生命周期**：C-06 至 C-11、我的发布、更新版本、撤回、下架和恢复。
5. **边界与验收**：并发、来源继承、隐私字段、容量、CSRF、分页和旧功能回归；同步正式文档与演示步骤。

## 11. 数据迁移与兼容交付

1. 在数据库一致性备份上验证迁移和恢复。新增表和可空 fork_origin 字段，不直接改写旧 Graph.content 或 Topic.content。
2. 将旧 Graph 中 topic_id、snapshot_id 均有值的记录回填为 official 来源；缺少任一字段时暂不推断，保留 null，另作数据检查。
3. 旧私有图谱不会自动公开；已有管理员快照不会自动转换成社区作品，首次部署社区分区为空。
4. 优先部署兼容旧前端的后端变更，再部署新前端。旧官方读取、复制、编辑、任务、审批发布和回滚接口保持原请求格式。
5. 出现问题时可通过前端功能开关停止社区新写入，保留既有数据；后端回退前确认旧版本是否能安全忽略新增表，不以删除新表作为默认回滚操作。
6. `/api/health`、`/api/admin/status` 的 snapshot 字段继续只表示管理员精选；精选未发布时仍可能 degraded，不代表社区作品无法浏览，首页不能以此状态阻止社区读取。
7. 原 `/api/recommendations` 首版继续只推荐管理员精选，不把 publication_id 作为 topic_id 传入。跨社区推荐属于后续扩展，社区浏览无需伪造旧探索历史参数。

## 12. 验收与测试清单

以下是待实施验收要求，不是已运行通过的测试报告。建议新增 `backend/tests/test_publications.py`，安全用例加入 `security_tests/`，前端按现有单测及端到端测试结构补充。

| 编号 | 场景 | 预期结果 |
| --- | --- | --- |
| PUB-01 | 用户 A 发布本人私有图谱 v3 | 201；社区出现公开 v1，私有图谱仍为 v3 且仍私有。 |
| PUB-02 | 访客读取作品及完整图谱 | 200；无私有源图谱 ID、仓库 ID、内部版本和敏感账户字段。 |
| PUB-03 | A 编辑私有图谱到 v4，但不重新发布 | 社区公开 v1 内容完全不变。 |
| PUB-04 | B fork A 的公开 v1 到本人仓库 | 201；新 graph_id、私有 version=1、完整来源和 fork_origin 正确。 |
| PUB-05 | B 编辑、展开或删除 fork | A 私有图谱和全部公开版本不变。 |
| PUB-06 | A 主动发布公开 v2 | 列表显示 v2；读取公开 v1 仍得到原内容；B 已有 fork 不变。 |
| PUB-07 | 阅读 v1 后，A 发布 v2，B 仍选择 fork v1 | 精确复制 v1，不偷偷替换为 v2。 |
| PUB-08 | B 编辑 fork 并发布 | 新作品作者为 B，attribution 保留 A 作品和 v1；不披露 B 的仓库。 |
| PUB-09 | A 发布 B 的私有 ID、B fork 到 A 的仓库、管理员读他人私有源 | 全部 404；没有新增作品或副本。 |
| PUB-10 | 未登录调用新增写接口；登录但缺 CSRF | 分别为 401、403；数据库不写入。 |
| PUB-11 | 相同键重复发布或 fork；同键改请求体 | 前者仅创建一次并重放结果，后者 409。 |
| PUB-12 | 源私有版本、公开版本或状态版本冲突 | 409 VERSION_CONFLICT，已保存内容和指针不变。 |
| PUB-13 | 同一源图谱并发首次发布 | 唯一约束与事务保证只有一个作品，另一新操作 409 PUBLICATION_EXISTS。 |
| PUB-14 | 作者撤回 | 列表消失；公共详情、历史版本、图谱和新 fork 全部 404；已有副本仍可编辑。 |
| PUB-15 | 管理员下架并尝试重放旧 fork 键 | 404；作者不能自行追加公开版本绕过下架。 |
| PUB-16 | 下架与 fork 并发 | 按事务提交顺序决定成功或拒绝，无半成品。 |
| PUB-17 | 删除源私有图谱 | 已公开作品和已有 fork 保留；作者能撤回，不能发布新版本。 |
| PUB-18 | 管理员恢复之前已撤回的作品 | 恢复到 withdrawn，不意外重新公开。 |
| PUB-19 | 无节点、悬空边、伪造来源引用、超限图谱 | 422 或既定 409；没有公开不完整内容。 |
| PUB-20 | 翻页期间新增、更新、撤回作品 | 无重复卡片，不返回已不可见条目；无效签名或筛选不匹配返回 422。 |
| PUB-21 | 社区接口断网、404、离线或 demo 未实现 | 明确错误或禁用，不使用官方演示内容冒充作品，不伪报保存成功。 |
| PUB-22 | 切换和回滚管理员精选快照 | 社区作品及其版本、已有 fork 均保持独立。 |
| PUB-23 | 达到存储/频率上限，或审计写入失败 | 超限 429；业务写入与审计原子提交，失败不留下半成品。 |
| PUB-24 | 回归旧 29 个接口和既有副本 | 快照读取、官方复制、私有编辑、任务和管理流程保持原契约。 |

演示闭环：A 创建或生成私有图谱 → 发布 v1 → 访客从社区打开 → B fork 到本人仓库 → B 修改并保存 → A 原图与公开 v1 不变 → B 发布衍生作品并展示来源 → A 发布 v2 → B 原 fork 不变 → A 撤回或管理员下架 → 新访问与新 fork 被拒绝，既有私有副本仍可打开。

## 13. 与原开发文档的变更关系

| 原说明位置 | 原约束 | 本次增补后的约束 |
| --- | --- | --- |
| SRS 1.2、1.3、2.1、2.2，项目计划权限表 | 公共广场内容全部来自管理员发布快照，普通用户公共区只读。 | 精选区仍来自管理员快照；社区区允许用户主动发布、更新和撤回本人作品。 |
| SRS UC-05、SEC-REQ-AC-03 | 复制来源必须为已发布快照。 | 官方复制仍校验当前快照；社区 fork 允许 active 作品的指定公开版本，保持目标仓库所有者校验。 |
| 设计说明书 3.2、3.3、4.3、4.5 | 仅有 Topic 与 Graph 两类图谱保存位置。 | 增加作品与不可变公开版本；私有/社区/精选三个内容域独立。 |
| 接口契约接口 13 与 GraphResponse | 官方复制入口及两种 mode。 | 旧接口保持不变；新增社区 fork，新增独立 CommunityGraphResponse 与私有 fork_origin。 |
| 威胁建模报告的 P3、P4、DS2、DS3 | 公共快照读取与私有编辑隔离。 | 增加私有内容主动公开、社区可见性、公开版本复制回私有的数据流和相应威胁。 |
| 前端 DiscoverPage、CopyGraphDialog | 单一精选主题列表及官方复制。 | 新增社区分区、作者/版本展示、发布确认和按来源分发的 fork。 |

本文是新增功能实施依据，仅在本功能范围内补充和替代上表所列旧约束；其余契约继续适用。实施合入时需同步 SRS 用例与权限、设计数据字典、接口契约索引和类型、威胁建模数据流及测试追踪。原流程图、用例图和图片尚未因本文自动更新，不应据此声称全部配套文档已经同步。
