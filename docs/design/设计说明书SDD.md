# NEXUS 设计说明书

## 1 引言

### 1.1 设计目标与范围

NEXUS 将主题、概念关系及来源组织成可浏览的知识图谱。公共广场统一读取当前已发布快照。普通用户只可提交本人私有图谱的固定候选副本；管理员逐项批准、拒绝或要求修改，批准项才能纳入候选快照，再通过既有编辑、审批、发布和回滚流程生效。


## 2 总体架构

### 2.1 组件与依赖

**图 2-1 NEXUS 系统组件**给出浏览器、Django、worker、SQLite 和外部服务之间的依赖。浏览器通过同源 `/api` 读取和写入。Django 视图负责验证会话、权限及字段，按业务委托服务和 ORM。worker 与 Web 进程共用 Django 服务代码和数据库，因此网页请求可以快速受理耗时任务，并通过任务记录提供进度和结果。

![图 2-1 NEXUS 系统组件](img/component-system.png)

*图 2-1 NEXUS 系统组件*

| 层或组件 | 技术与职责 | 主要代码 |
| --- | --- | --- |
| 浏览器 | React、TypeScript、React Router 和 Vite。页面负责交互、局部状态和图谱展示，所有后端请求经统一客户端发送。 | `frontend/src/app/router.tsx`、`frontend/src/services/api/client.ts` |
| 图谱画布 | 自定义 React 画布以 HTML 节点和 SVG 连线绘制图谱，浏览器计算可见邻域和布局。Dagre 布局工具仍在仓库中，供独立布局与测试使用。 | `frontend/src/features/graph/GraphCanvas.tsx`、`frontend/src/features/graph/graphModel.ts`、`frontend/src/features/graph/layout.ts` |
| HTTP 与业务 | Python 3.12、Django 5.2、Pydantic 2。路由、认证、请求校验、业务视图、服务及序列化分层。 | `backend/requirements.txt`、`backend/config/urls.py`、`backend/nexus/views.py`、`backend/nexus/submission_views.py`、`backend/nexus/article_views.py`、`backend/nexus/schemas.py` |
| 后台任务 | SQLite 持久队列和独立 Django 管理命令。使用同一业务服务处理私有生成和公共快照任务。 | `backend/nexus/services/jobs.py`、`backend/nexus/management/commands/runworker.py` |
| 数据与上游 | Django ORM 和 SQLite 保存持久数据、会话、任务、缓存及预算。HTTPX 访问搜索和兼容模型接口，节点科普与按需检索由独立服务编排，指定网页由来源策略模块受控采集。 | `backend/nexus/models.py`、`backend/nexus/services/ai.py`、`backend/nexus/services/node_articles.py`、`backend/nexus/services/submissions.py`、`backend/nexus/services/url_policy.py` |

### 2.2 运行模式

| 模式 | 数据与功能边界 |
| --- | --- |
| 前端 `npm run dev` | Vite 通过 `NEXUS_API_TARGET` 指定的目标代理 `/api`，默认 `http://127.0.0.1:8000`。保留 Host，使 Django 能核对请求来源。 |
| 前端 `npm run demo` | 使用浏览器内的模拟接口和示例主题。测试账号与修改由当前浏览器管理。 |
| Django `AI_PROVIDER=demo` | 登录、任务、事务与持久化照常运行，图谱内容由本地样例提供。 |
| Django `AI_PROVIDER=model` | 调用兼容模型接口生成图谱与展开节点，生成结果使用待核实状态（`insufficient`）且来源为空。 |
| Django `AI_PROVIDER=live` | 图谱生成与展开同样基于兼容模型接口（来源为空、状态为 `insufficient`）；搜索服务在按节点触发的 `node-research` 中按需调用，指定网页采集受来源策略模块约束。 |
| Django `AI_PROVIDER=disabled` | 已保存图谱和已发布快照可以读取。依赖模型的新任务或展开请求获得服务不可用提示。 |

前端在公共 API 不可用时可回退到随应用提供的公开演示快照，并标记离线状态。此快照与私有数据隔离。私有操作和管理员写入依赖可用的 Django 服务。SQLite 共用文件减少了独立数据库和消息中间件的部署成本。文件库启用 WAL，事务使用 `IMMEDIATE`，部署采用独立 worker 并以短事务更新队列和图谱。耗时 AI 调用放在图谱提交事务之外。

### 2.3 部署说明

**图 2-2** 主要展示回环端口、生产 HTTPS 和数据库位置。

本地部署时，分别启动 Vite、Django 和 worker，两个后端进程使用相同的 `DATABASE_PATH`。

在云服务器（生产目标）部署时，由 Nginx 在 443 端口接收 HTTPS，`/api` 转发至 Gunicorn/Django，worker 通过同一持久化 SQLite 文件读取任务。Compose 中的 API 与 worker 使用同一个数据卷，API 端口绑定到宿主机回环地址。systemd 示例使用专用账户和受限写路径。 

![图 2-2 NEXUS 本地与生产部署草图](img/deployment-draft.png)

*图 2-2 NEXUS 本地与生产部署草图*


## 3 数据设计

### 3.1 类图与关系约束

图 3-1 通过类结构显示用户、仓库、图谱、主题、快照、审批、任务和审计记录。一个仓库属于一个用户，一个图谱属于一个仓库。一个公共快照容纳多个主题版本和至多一个审批对象。私有图谱的 `topic_id`、`snapshot_id` 是可空来源标识，私有内容独立存于自身记录。主题 API 使用稳定的 `topic_id`，表内记录主键仍为 `id`。克隆快照保留原主题的 `topic_id`。

![图 3-1 领域与权限模型类图](img/classes-domain.png)

*图 3-1 领域与权限模型类图*

数据库约束保证同一所有者的仓库名大小写不敏感地唯一，快照内的 `slug` 与 `topic_id` 分别唯一，公开状态全局最多一条。同一用户最多有一个处于排队或执行中的私有生成任务，公共刷新任务全局最多一个。应用服务进一步负责状态迁移、权限检查及事务范围。

### 3.2 数据字典

下表以 Django 模型名为准。除另行标注，业务标识使用 32 字符十六进制 UUID 字符串，时间存为带时区的日期时间，对外序列化为 UTC ISO 8601。

| 模型 | 关键字段 | 约束与用途 |
| --- | --- | --- |
| `User` | `id`、`username`、`password`、`is_active`、`is_staff`、`is_superuser` | 继承 `AbstractUser`。账号唯一，密码保存 Django 哈希，`role` 根据两个管理标志派生。 |
| `SessionRecord` | `digest`、`data`、`expires_at` | 会话键 SHA-256 摘要为主键。会话数据由 Django 编码，到期字段有索引。 |
| `Repository` | `id`、`owner_id`、`name`、`created_at` | 所有者外键，仓库名至多 60 字。API 将可见性序列化为 `private`。 |
| `Snapshot` | `id`、`status`、`mode`、`schema_version`、`content_digest`、`base_snapshot_id`、时间字段 | 状态为 `draft`、`approved`、`published` 或 `archived`。模式为 `collect`、`clone` 或 `manual`（手动空白草稿），基础快照外键可空。 |
| `Topic` | `id`、`topic_id`、`snapshot_id`、`slug`、`title`、`summary`、`category`、`tags`、`cover_url`、`content`、`submission_id`、`updated_at` | 每条记录对应一个快照中的主题版本。标签及图谱内容使用 JSON，封面地址与投稿来源外键可空。 |
| `Graph` | `id`、`repository_id`、来源 ID、`title`、`summary`、`tags`、`content`、`fork_origin`、`version`、生成与更新时间 | 内容是图谱 JSON，`fork_origin` 记录复制来源元数据。初始版本为 1，业务写入校验期望版本，编辑成功或产生有效展开增量后增加版本。 |
| `PublicationSubmission` | 提交人、私有源图谱、源版本、payload、digest、审核状态与意见、审核人和时间、纳入快照和主题 | payload 为固定候选副本；每次提交独立审核；Topic.submission 记录公开主题的投稿来源。 |
| `Approval` | `snapshot_id`、`approver_id`、`digest`、`signature`、`approved_at` | 快照一对一主键及审批人外键。审批摘要与签名用于发布和回滚前的完整性检查。 |
| `Job` | `id`、`owner_id`、`type`、`status`、`stage`、`payload`、`result`、`error`、`request_id`、时间字段 | 保存任务输入、执行进度和结果。`stage`、`result`、`error` 可空。 |
| `AuditLog` | `id`、`actor_id`、`action`、`resource_type`、`resource_id`、`result`、`request_id`、`created_at`、`details`、签名字段 | 操作人和资源采用文本标识。保留前序及当前签名，用于校验审计链。 |
| `IdempotencyRecord` | `scope`、`fingerprint`、`response`、`status_code`、`location`、`expires_at` | 按账户、方法、路径和幂等键确定作用域。保存请求指纹及可重放响应，有效期一天。 |
| `RequestCache` | `key`、`payload`、`expires_at` | 保存通过校验的图谱生成结果，有效期六小时。 |
| `Counter` | `key`、`count`、`expires_at` | 保存登录及 API 固定窗口计数。 |
| `UsageQuota` | `key`、`calls`、`tokens`、`reserved_cost` | 保存日期作用域下的调用、Token 和费用预留。 |
| `AILease` | `id`、`user_id`、`expires_at` | 跟踪尚未结束的 AI 调用并限制全局并发。 |
| `Dependency` | `name`、`status`、`checked_at` | 记录最近一次搜索或模型依赖状态，管理页按存量状态查询。 |

### 3.3 图谱结构与完整性

图 3-2 展示了图谱相关的结构信息，对应 Pydantic 的 `GraphContent`、`Node`、`Edge` 和 `Source`，这些对象嵌套在 `Topic.content` 和 `Graph.content` 中。

![图 3-2 图谱 JSON 数据类图](img/classes-graph-content.png)

*图 3-2 图谱 JSON 数据类图*

| JSON 对象 | 字段与规则 |
| --- | --- |
| `nodes[]` | `id`、`label`、`category`、`description`、`source_ids`、`evidence_status`。新写入单图最多 50 个节点。 |
| `edges[]` | `id`、`source_node_id`、`target_node_id`、`relation`、`description`、`source_ids`、`evidence_status`。单图最多 640 条边，两端都需属于当前图谱。 |
| `sources[]` | `id`、`url`、`title`、`publisher`、`published_at`、`fetched_at`、`excerpt`。单图最多 100 个来源。来源 ID 和 URL 在图内各自唯一。 |

三类对象的 ID 分别在所属集合中唯一，证据引用必须指向同图已有来源。生成图谱和公共草稿的图谱至少有一个节点。编辑时删除节点会一并清理关联边。持久化前校验完整图谱，前端导出以已保存的私有图谱数据为准。

### 3.4 敏感字段保护

主要保护措施如下：
- 用户名用于登录和账号归属，密码以 Django 哈希形式持久化
- 浏览器 Cookie 携带会话键
- SQLite 以摘要作为查找键
- 前端在内存维护登录后的 CSRF Token，并可通过 `/api/auth/me` 恢复
- 会话和私有接口响应使用 `Cache-Control: no-store`
- 模型与搜索密钥、Django 密钥和审计密钥由服务端环境配置注入。
- SQLite 文件位于应用数据目录，生产备份和恢复须单独验证文件权限、访问边界和一致性。

## 4 模块设计

### 4.1 模块接口与需求映射

Django 路由包含 35 条 URL 模式，按 HTTP 方法对应 42 个接口。除核心视图 `views.py` 外，投稿审核入口位于 `backend/nexus/submission_views.py` 与 `services/submissions.py`，节点科普与按需检索入口位于 `backend/nexus/article_views.py` 与 `services/node_articles.py`，统一复用现有快照服务与 HTTP 封装。

| 模块与用例 | 页面和职责 | 主要接口及代码边界 |
| --- | --- | --- |
| 认证、注册审批与会话，UC-01、UC-15 | `/login`、`/admin`（账号审批）。登录、自助注册申请、管理员审批激活/拒绝、刷新恢复会话和退出。 | `POST /api/auth/login`、`POST /api/auth/register`、`POST /api/auth/logout`、`GET /api/auth/me`、`GET /api/admin/registrations`、`POST /api/admin/registrations/{user_id}/review`。前端由 AuthProvider 与 RegistrationPanel 协作。 |
| 公共浏览、节点科普与推荐，UC-02、UC-03、UC-11 | `/`、`/topics/:topicId`、`/topics/:topicId/explore`。筛选、搜索、展示图谱和来源，提供关联主题；登录用户可对节点请求科普文章与按需联网检索。 | `GET /api/topics`、`GET /api/topics/{topic_id}`、`GET /api/topics/{topic_id}/graph`、`GET /api/recommendations`、`POST /api/graphs/node-article`、`POST /api/graphs/node-research`。 |
| 仓库和私有图谱，UC-04、UC-05、UC-07 至 UC-10 | `/repositories` 和 `/repositories/:repositoryId/graphs/:graphId`。本人仓库管理（含删除空仓库）、公共图谱复制、私有探索、编辑与导出。 | `GET/POST /api/me/repositories`、`DELETE /api/me/repositories/{repository_id}`、`GET/POST /api/me/repositories/{repository_id}/graphs`、`GET/PATCH/DELETE /api/me/graphs/{graph_id}`、`POST /api/graphs/expand`。导出由浏览器基于已保存数据下载 JSON。 |
| 异步生成，UC-06 | 仓库生成表单提交主题，显示任务阶段，完成后打开新图谱。 | `POST /api/graphs/generate` 和 `GET /api/jobs/{job_id}`。前端 GenerateGraphForm 调用任务服务的 HTTP 入口。 |
| 投稿与逐项审核，UC-12、UC-16 至 UC-19 | `/my-submissions`、`/admin`（投稿审核）。用户提交本人图谱固定副本并查看审核意见，管理员逐项审核并将批准项纳入草稿。 | `POST /api/me/graphs/{graph_id}/submissions`、`GET /api/me/submissions`、`GET /api/admin/submissions`、`POST /api/admin/submissions/{submission_id}/review`、`POST /api/admin/snapshots/{snapshot_id}/submissions`。 |
| 公共快照，UC-13、UC-14 | `/admin`（快照管理）。创建空白草稿、采集或克隆、管理草稿主题、删除未发布快照、审批、发布和回滚。 | `POST /api/admin/refresh`、`GET/POST /api/admin/snapshots`。在 `/api/admin/snapshots/{snapshot_id}` 下提供 `GET` 预览、`DELETE` 删除草稿/已审批快照、`POST /approve`、`POST /publish`、`POST /rollback`、`POST /topics` 及 `PATCH/DELETE /topics/{topic_id}`。 |
| 管理状态与审计，UC-15 | `/admin`。显示依赖、缓存和任务队列，按条件筛选并分页查询审计记录。 | `GET /api/health`、`GET /api/admin/status`、`GET /api/admin/audit-logs`。 |

### 4.2 认证与会话时序

图 4-1 为认证相关的时序图。

认证模块会区分首次登录和已登录写请求。首次登录验证同源、请求配额和凭据，认证成功后撤销旧会话，建立新会话并轮换 CSRF。浏览器收到 `nexus_session` Cookie 和响应体中的 `csrf_token`。刷新页面后通过 `GET /api/auth/me` 恢复显示状态，后续写请求使用 `X-CSRF-Token`。退出通过 `POST /api/auth/logout` 撤销会话。

演示账号经 `manage.py createaccount` 创建，修改口令可使用 Django 的 `changepassword`。

![图 4-1 登录、会话恢复与写操作保护](img/sequence-login.png)

*图 4-1 登录、会话恢复与写操作保护*

### 4.3 公共浏览和私有编辑

公共查询按 `published` 状态选择快照。检索支持分类、关键词和游标，游标与筛选条件及快照绑定。主题详情或图谱可携带 `snapshot_id`，公开版本变更时返回 `SNAPSHOT_CHANGED`，由浏览器重取当前版本。图谱侧栏从边或节点的 `source_ids` 查找来源。图谱画布在浏览器管理坐标和可见邻域，画布视图变化属于前端交互状态。公共推荐按近期已浏览主题的标签匹配，私有推荐使用经过所有者验证的图谱。

复制操作使用已发布的主题记录创建新私有图谱，后续读取、编辑与删除都从本人仓库范围内定位资源。保存提交 `expected_version` 和结构化编辑操作，校验后原子更新图谱内容。删除同样检查版本，提交后返回 204。导出则使用浏览器中的完整图谱 JSON。

### 4.4 私有图谱生成与展开

图 4-2 是图谱生成相关逻辑，描述异步生成。请求受理时校验登录、仓库所有权、参数和幂等键，成功返回 202 和任务 ID。worker 原子领取任务，执行前复核账户及仓库归属，按配置调用本地样例或兼容模型接口（图谱生成阶段不调用外部搜索）。应用把已校验的图谱和成功任务结果在同一事务提交。失败任务写入结构化错误。前端按 `poll_after_ms` 轮询，默认 1500 毫秒，刷新标签页后可从会话存储恢复跟踪。阶段取自任务记录（`analyzing`、`validating`）。worker 可将超时的运行任务回收并标记失败。

![图 4-2 私有图谱生成与任务轮询](img/sequence-generation.png)

*图 4-2 私有图谱生成与任务轮询*

图 4-3 展示了图谱节点同步展开的处理流程。API 先验证图谱归属、节点、版本与剩余容量。候选在写事务之外生成，应用提交时在事务内再次校验版本。合并以已有节点名称和来源 URL 去重，同时重映射端点、来源与冲突 ID。完全重复的候选返回空增量，保留现有版本。新增内容应通过最终图谱校验。前端识别重复增量，连续版本可直接合并，出现版本缺口则重读完整图谱。生成和展开都使用通过校验的缓存结果，缓存命中可以省去外部调用。

![图 4-3 节点展开的版本校验与增量提交](img/sequence-expansion.png)

*图 4-3 节点展开的版本校验与增量提交*

### 4.5 公共快照与状态

图 4-4 展示了公共快照的审批与发布流程，包括摘要、审批凭据及当前公开版本的校验。采集和克隆任务产生草稿，草稿主题变更后重新计算内容摘要。审批要求草稿状态、期望摘要匹配且主题和图谱有效。发布或回滚校验目标状态、审批签名及前端提交的当前公开快照 ID，并在一次事务内归档旧版本、切换新版本和追加审计记录。回滚目标须是已经归档的历史发布版本，私有副本继续按各自的保存内容读取。

![图 4-4 公共快照审批、发布与回滚](img/sequence-publication.png)

*图 4-4 公共快照审批、发布与回滚*

快照按草稿、审批、发布、归档推进，归档版本可通过回滚再次发布。任务从排队到执行，再进入成功或失败终态。只有草稿可以修改主题。前端按钮和状态提示由服务端状态驱动，服务器在每个更新入口再次校验。

## 5 安全设计

### 5.1 威胁对策映射

《威胁建模报告》识别的 15 项威胁及其对应的防护措施如下。

| 威胁编号 | 当前设计对策 |
| --- | --- |
| S-01、S-02 | Django 密码哈希和口令校验，登录按账号及源地址计数并统一反馈失败。重新登录重建会话，会话键摘要存储且带到期时间。 |
| S-03 | 首次登录验证同源，登录后轮换 CSRF。其他写请求结合 Django CsrfViewMiddleware、会话 Token 与请求头校验。Vite 保留 Host。 |
| T-01、T-02、T-03 | 固定系统指令与不可信主题、资料数据分字段传递。外部摘要过滤并限长，结构使用 JSON Schema 和 Pydantic 校验，模型返回的来源须与本次提供的数据一致。图谱写入前校验边端点和来源引用。 |
| T-04 | 用户输入通过请求模型与参数函数校验，业务数据库访问通过 ORM，生产错误使用有限的响应字段。 |
| R-01 | 审批、发布和回滚写审计。快照保存 SHA-256 内容摘要并校验审批凭据，审计条目带有前序签名，提供命令校验。 |
| I-01、I-02 | 模型上下文限制为必要主题、模式和来源，检查敏感输出。页面按 React 文本或限制 HTML 的 Markdown 渲染，外链仅使用有效 HTTP(S)。 |
| D-01、D-02 | Nginx 请求入口和 Django 固定窗口分层限速。配置请求体上限、缓存、AI 并发租约和日预算预留。 |
| E-01、E-03 | 认证后检查资源所有权和管理员角色。私有资源统一按所有者查找，图谱访问拒绝写审计。worker 执行时复核发起者权限。 |
| E-02 | 指定网页仅由服务端按来源策略采集。每个目标和重定向重新校验，连接固定到已检验的公开地址，并受证书、内容类型、大小和读取超时约束。 |


### 5.2 配置与密钥管理

`SECRET_KEY`、模型与搜索服务密钥、审计签名密钥及数据库路径均由服务端环境变量或受保护配置注入，不写入前端、源代码或版本库；示例配置只保留变量名和非敏感默认值。应用启动时检查必要配置，缺失时终止启动或禁用对应的外部能力。

生产环境设置 `DEBUG=False`，限制 `ALLOWED_HOSTS`、CSRF 可信来源和跨域来源。Nginx 负责 HTTPS 入口并覆盖转发协议和主机信息，Django 只信任已配置的代理。开发、演示和生产环境使用独立配置与密钥，生产数据库、备份和环境文件仅允许运行账户或运维账户访问；密钥轮换后应重启相关进程并验证旧凭据失效。

## 6 错误处理与日志设计

### 6.1 API 错误处理

成功响应直接返回业务数据，删除和退出成功使用无响应体的 204。错误由 `APIError` 和 `EnvelopeMiddleware` 归一为 JSON，包含 `code`、`message`、`retryable`、`request_id` 及可选的 `details`。`X-Request-ID` 与请求上下文对应。前端根据错误码决定重新登录、重新读取、提示重试或显示失败状态。

| 状态码 | 代表性场景 | 页面或客户端处理 |
| --- | --- | --- |
| 400、413、415、422 | JSON 格式、请求体过大、媒体类型错误、参数或图谱校验失败 | 提示修正输入，保持已保存数据。 |
| 401 | 凭据无效或会话失效 | 登录页显示统一提示，受保护页面在会话失效后恢复到登录入口。 |
| 403、404 | 权限、同源或 CSRF 校验不通过，或资源不可访问 | 按错误类型提示。其他用户的私有资源统一为 404。 |
| 409 | 图谱版本、快照、状态或幂等冲突，任务已经存在 | 重新读取有关数据或提示当前任务状态。 |
| 429 | 请求频率或用户调用额度超限 | 显示限制提示，服务端给出时使用 `Retry-After`。 |
| 502、503、504 | 上游响应异常、服务或预算不可用、上游超时 | 公开读取在适用错误下使用带标识的离线样例。图谱写失败时保留旧数据。 |
| 500 | 未预期的服务异常 | 显示通用提示，可使用请求 ID 关联服务端日志。 |

### 6.2 运行日志与审计

系统分别使用运行日志和审计日志解决故障定位与责任追踪问题。运行日志说明请求的执行过程；审计日志说明角色对重要资源执行的操作。

- **运行日志用于定位故障。** 每个请求带有唯一的请求 ID；发生未预期异常时，服务端记录该请求 ID 和异常类型。用户看到通用错误提示后，管理员可以使用请求 ID 查找对应日志，而不必向前端暴露堆栈、内部路径或敏感配置。
- **审计日志记录会改变权限、私有数据或公共内容的操作。** 主要包括账号侧记录注册审批与拒审；私有资源侧记录仓库删除、图谱编辑删除、越权访问拒绝和任务失败；公共发布侧记录投稿创建与审核、纳入候选快照，以及快照的创建、编辑、审批、发布、回滚和删除。这样可以还原一项内容从用户提交到最终公开的处理过程。
- **每条审计记录保留必要的追踪信息。** 记录内容包括操作者、动作、资源类型与标识、执行结果、请求 ID 和时间，并只在需要时保存经过限制的附加信息。会话内部字段、密钥和其他认证凭据不写入可查询的审计内容。
- **管理员通过审计记录发现异常并核验完整性。** 管理员可以按操作者、动作、资源、结果、请求 ID 和时间筛选记录，排查连续越权失败、异常审核或非预期发布等情况。审计记录使用签名连接成链，用于发现记录被删除、插入或修改的情况。