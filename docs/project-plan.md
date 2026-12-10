# NEXUS · AI 知识图谱与信息发现平台

> 实施注：按本版“用户投稿、管理员审核并通过快照发布”流程重构，保留现有 Django + Pydantic + SQLite。文中架构示意及数据库逻辑表不要求替换当前工程框架或拆分现有 JSON 图谱；落地接口见[投稿审核接口](api/submissions.md)，运行见[投稿运行说明](operations/submissions.md)。

## 1. 项目预期

NEXUS 将主题资讯收集与交互式知识图谱融合。用户从精选资讯发现主题，也可输入任意主题；系统将资料转换为带有来源的知识节点和关系，允许进一步探索，并依据本次探索路径推荐新主题。核心区别不是聊天，而是让信息变成可浏览、可追溯的知识网络。

**展示目标：**

公共广场和每个用户的私有仓库都分为以下两个页面

    **首页**：科技杂志封面效果，展示主题
    **探索页**：知识图谱，展示概念节点间关系
    **详情/侧栏**：探索页侧栏展示主题缩略图（首页中的主题信息，方便不同主题间跳转）、节点详细信息（搜索得到的URL、模型总结等）、推荐主题等

### 1.1 用户旅程

公共广场与私有仓库均允许读操作：
1. 首页显示 6–12 个主题卡片、数据更新时间、类别筛选和主题搜索框。
2. 点击主题（如“可控核聚变”），打开已生成的知识图谱（例如核聚变 → 磁约束 → 托卡马克 → 超导磁体）。
3. 点击节点，侧栏显示概念释义、相关资讯、原文链接及关系依据；

私有仓库只允许仓库Owner进行写操作：
1. 节点扩展：调用模型与搜索 API，返回新节点和关系。
4. 图谱生成：输入主题，现场生成初始图谱；展示搜索、分析、校验三个真实处理状态。
5. 将公共图谱复制到个人私有仓库，在其中继续展开、修改、删除和导出；
6. 主题推荐：推荐新的主题，
7. 图谱导出：导出图谱 JSON。

公共广场采用“用户投稿、管理员审核发布”的写入流程：
1. 所有人都可以阅读当前已发布快照中的知识图谱。
2. 已登录用户可以把本人私有仓库中的知识图谱提交到公共广场；提交时系统保存图谱版本与内容摘要，形成独立的发布申请，不直接修改公共内容，也不改变原私有图谱。
3. 每一次提交都必须由管理员单独审核。管理员可以批准、拒绝或要求用户修改；只有批准的提交才可被纳入候选快照。
4. 管理员负责候选快照的编辑、校验、发布和回滚。未发布的申请与候选快照对普通访客不可见。


### 1.2 页面与视觉规范

| 页面           | 内容与交互               | 视觉重点                       |
| ------------ | ------------------- | -------------------------- |
| Discover 首页  | 精选主题、分类、搜索、刷新时间     | 深色编辑式布局、非均匀 Bento 卡片、克制的渐变 |
| Explore 探索页  | 图谱、节点详情、来源、展开、路径导航  | 深蓝黑背景、领域色彩、平滑缩放及节点渐进出现     |
| Topic 详情     | 摘要、关联资讯、知识入口、推荐     | 清晰标题层级、来源与发布时间、简洁时间线       |
| 我的私有仓库（登录用户） | 私有图谱、复制公共图谱、编辑、删除与导出 | 明确标识私有范围和保存状态，避免与公共内容混淆   |
| 投稿记录（登录用户） | 提交本人私有图谱、查看审核状态与意见 | 明确区分私有原图、发布申请和已发布版本 |
| 管理/状态页（仅管理员） | 审核用户投稿、编辑与发布快照、任务状态、API 健康、缓存 | 简单可靠，突出审核来源与版本状态 |

权限边界如下。所有权限判断均由后端执行，前端隐藏按钮不作为安全控制。管理员默认无权读取用户私有仓库。

| 角色 | 公共广场 | 私有仓库 | 管理功能 |
| --- | --- | --- | --- |
| 未登录访客 | 只读 | 不可访问 | 不可访问 |
| 普通用户 | 只读；可提交本人私有图谱，不能直接写入公共内容 | 只能读写本人仓库 | 可查看本人提交及审核状态 |
| 管理员 | 只读已发布内容；通过管理流程维护公共内容 | 默认不可访问用户私有仓库 | 审核投稿，编辑、发布和回滚快照，查看审计记录 |

## 2. 工程架构

现有华为云服务器：1 vCPU / 2 GiB / t6.medium.2 / Ubuntu 22.04。

模型计算在外部 API 完成，图谱布局和动画在浏览器完成，云主机只承担轻量 I/O 与静态资源。预计适合小范围展示。

```mermaid
flowchart LR
  subgraph Prep["公共内容形成流程"]
    direction LR
    A["RSS 与搜索 API"] --> B["清洗、去重与筛选"]
    B --> C["LLM 主题聚合与关系抽取"]
    C --> D["来源、结构与内容校验"]
    R["用户私有仓库图谱"] --> Q["用户提交发布申请"]
    Q --> D
    D --> P["管理员逐项审核"]
    P --> H["管理员编辑候选快照"]
    H --> E["发布版本化 SQLite 快照与 JSON"]
  end
  subgraph Runtime["展示时：云主机或本地备用"]
    direction LR
    U["浏览器中的 React Flow"] --> N["Nginx"]
    N --> F["FastAPI 路由与身份认证"]
    F --> Z["业务服务、资源授权与审计"]
    Z --> S["SQLite 与缓存"]
    Z --> G["模型输入输出校验"]
    G --> L["外部 LLM API"]
    G --> W["外部搜索 API"]
  end
  E --> S
  E --> U
```

图中的主要信任边界为：浏览器与 Nginx、Nginx 与 FastAPI、应用与 SQLite、应用与外部 LLM/搜索服务，以及离线采集结果与正式公共快照。认证、授权、审计、输入输出校验、限流和预算控制分别落在对应的数据流和业务模块内，不设置脱离业务逻辑的通用“安全功能目录”。

### 2.1 身份、会话与授权约束

采用服务端会话。
包括会话标识、Cookie、密码哈希

**公共图谱**：
所有人只读已发布快照。已登录用户只能提交本人私有图谱的发布申请，不能直接创建、修改或删除公共图谱；服务端在提交时校验图谱所有权并固定提交版本及摘要。每次提交均需管理员审核，只有批准项可进入候选快照。候选快照的编辑、发布和回滚只允许管理员执行。

每名管理员使用独立账户；投稿、审核、拒绝、候选快照编辑、发布和回滚均写入不可由普通管理接口修改的审计日志。管理员审核投稿时读取的是提交时生成的候选副本，而不是绕过所有权边界直接访问用户当前私有仓库。

**私有仓库**：
查询与写入必须同时验证资源 ID 和当前用户 ID。
访问其他用户的私有资源统一返回 404。


### 2.2 数据流


**数据采集**：
 - 一般情况下，用户提交主题关键词，后台按 RSS/搜索API收集 30–60 条候选资料（规划值），保存 URL、标题、发布时间、采集时间和简短摘要，并按规范化 URL 与标题去重
 - 用户如指定URL来查阅，采集客户端应检查协议、域名、解析后的 IP、端口及每次重定向后的目标，避免环回、私网、链路本地和云元数据地址等

**知识图谱构建**：
- 节点、URL、文档与展开
  - 实时展开：优先读取缓存；未命中时按节点和父主题搜索，再调用模型生成 3–6 个节点；校验后事务写入。每次图谱最多 50 个可见节点（初始上限），避免图形卡顿
- 公共广场：
  - 所有人可以读取当前已发布快照；首批仍规划 6–12 个主题，每个主题包含 8–15 个初始节点。
  - 已登录用户可从本人私有仓库选择图谱提交。系统校验所有权、结构和来源，保存提交时的不可变候选副本、源图谱版本和内容摘要，状态初始为 `pending`。
  - 管理员逐项审核投稿，可将其标记为 `approved`、`rejected` 或 `changes_requested`；审核意见和状态变化写入审计。
  - 只有 `approved` 投稿可由管理员纳入并编辑候选快照。管理员校验候选快照后发布，旧版本保留用于回滚；用户无权直接修改候选或已发布快照。
- 私有仓库：
  - 根据用户会话历史展示主题

**模型交互**：
- 外部内容始终按不可信数据处理：系统指令、用户输入和外部资讯使用不同字段传递
- 模型只读取必要的截断文本，并按 JSON schema 返回主题、摘要、节点、关系和 source_ids；
- 模型输出在返回前执行敏感信息检查
- API Key 只保存在服务端环境变量中
- 设置模型并发数、超时、输入长度、最大输出 Token、单会话额度和全局预算等，防止拒绝共计


### 2.3 数据库设计

| 表                           | 主要字段                                                                          |
| --------------------------- | ----------------------------------------------------------------------------- |
| sources                     | id, canonical_url UNIQUE, title, publisher, published_at, fetched_at, excerpt |
| topics                      | id, slug UNIQUE, title, summary, tags_json, snapshot_id, updated_at           |
| nodes                       | id, topic_id, label, category, description, evidence_status                   |
| edges                       | id, topic_id, source_node_id, target_node_id, relation, evidence_status       |
| node_sources / edge_sources | node_id 或 edge_id, source_id，复合主键                                             |
| topic_sources               | topic_id, source_id，复合主键                                                      |
| request_cache               | cache_key UNIQUE, payload_json, created_at, expires_at                        |
| snapshots                   | id, generated_at, schema_version, status                                      |
| users                       | id, username UNIQUE, password_hash, role, status, created_at                  |
| sessions                    | id_hash, user_id, expires_at, revoked_at                                      |
| repositories                | id, owner_id, name, visibility, created_at                                    |
| graphs                      | id, repository_id, topic_id, version, updated_at                              |
| publication_submissions    | id, submitter_id, source_graph_id, source_version, payload_json, digest, status, review_comment, submitted_at, reviewed_by, reviewed_at |
| audit_logs                  | id, actor_id, action, resource_type, resource_id, result, request_id, created_at |
| snapshot_approvals          | snapshot_id, approver_id, digest, signature, approved_at                      |
| usage_quotas                | user_id, period, calls, tokens, reserved_cost                                 |


### 2.4 接口定义

| 方法与路径                      | 输入                 | 输出                          |
| -------------------------- | ------------------ | --------------------------- |
| GET /api/health            | 无                  | 服务状态、快照时间（不暴露密钥）            |
| GET /api/topics            | category, q, limit | 主题卡片、更新时间                   |
| GET /api/topics/{id}       | id                 | 主题、来源、关联主题                  |
| GET /api/topics/{id}/graph | id                 | GraphResponse               |
| POST /api/graphs/generate  | topic              | GraphResponse               |
| POST /api/graphs/expand    | topic_id, node_id  | GraphResponse（新增部分，按 ID 合并） |
| GET /api/recommendations   | topic_ids（限制数量）    | 标签匹配推荐                      |
| POST /api/auth/login       | 用户名、密码             | 建立会话并返回 CSRF Token          |
| POST /api/auth/logout      | 当前会话               | 撤销会话                         |
| GET /api/auth/me           | 当前会话               | 当前用户和角色                     |
| GET /api/me/repositories   | 当前用户               | 本人的私有仓库                     |
| POST /api/me/repositories  | 名称                  | 创建私有仓库                       |
| POST /api/me/repositories/{id}/graphs | 公共图谱 ID 或主题 | 在本人仓库创建图谱                  |
| PATCH /api/me/graphs/{id}  | 图谱变更               | 修改本人图谱                       |
| DELETE /api/me/graphs/{id} | 图谱 ID               | 删除本人图谱并记录审计事件             |
| POST /api/me/graphs/{id}/submissions | 本人图谱 ID、当前版本 | 创建不可直接公开的发布申请，并返回申请状态 |
| GET /api/me/submissions    | 当前用户、筛选条件       | 查看本人的投稿、审核状态和审核意见        |
| GET /api/admin/submissions | 管理员会话、状态筛选     | 查看待审核及历史投稿                    |
| POST /api/admin/submissions/{id}/review | 管理员会话、审核决定与意见 | 批准、拒绝或要求修改单次投稿          |
| POST /api/admin/snapshots/{id}/submissions | 管理员会话、已批准投稿 ID、快照摘要 | 将批准投稿纳入候选快照 |
| POST /api/admin/refresh    | 管理员会话、CSRF Token   | 创建一次性采集任务                   |
| PATCH /api/admin/snapshots/{id}/topics/{topic_id} | 管理员会话、快照摘要、主题变更 | 编辑候选快照中的公共主题 |
| POST /api/admin/snapshots/{id}/approve | 管理员会话、快照摘要 | 审批待发布快照                     |
| POST /api/admin/snapshots/{id}/publish | 管理员会话、快照 ID | 发布已批准快照                     |
| GET /api/admin/audit-logs  | 管理员会话、筛选条件       | 审计记录                         |

```json
{
  "topic_id": "fusion",
  "snapshot_id": "demo-v1",
  "mode": "live",
  "nodes": [{"id":"n1","label":"托卡马克","category":"device","description":"磁约束聚变装置","source_ids":["s1"],"evidence_status":"supported"}],
  "edges": [],
  "sources": [{"id":"s1","title":"来源标题（结构示例）","url":"https://example.org/","published_at":null}],
  "generated_at": "2026-11-29T00:00:00Z"
}
```


## 4. 技术来源与参考项目

| 参考来源                                                                              | 用途             |
| --------------------------------------------------------------------------------- | -------------- |
| [React Flow 官方示例](https://reactflow.dev/examples)                                 | 自定义节点、交互、状态保存  |
| [React Flow 官方站](https://reactflow.dev/)                                          | 图谱组件及 API      |
| [Vite 指南](https://vite.dev/guide/)                                                | 前端构建           |
| [Dagre 项目](https://github.com/dagrejs/dagre)                                      | 有向图布局          |
| [shadcn/ui](https://ui.shadcn.com/)                                               | 组件与视觉规范        |
| [FastAPI 异步指南](https://fastapi.tiangolo.com/async/)                               | 外部 API 并发处理    |
| [FastAPI SQL 数据库指南](https://fastapi.tiangolo.com/tutorial/sql-databases/)         | SQLite 数据层     |
| [Pydantic](https://docs.pydantic.dev/)                                            | JSON schema 验证 |
| [HTTPX](https://www.python-httpx.org/async/)                                      | 异步客户端          |
| [SQLite WAL](https://sqlite.org/wal.html)                                         | 并发读写限制         |
| [SQLite Online Backup](https://sqlite.org/backup.html)                            | 一致性快照          |
| [Tavily 搜索 API 说明](https://help.tavily.com/articles/4840311948-tavily-search-api) | 实时资料搜索         |
| [feedparser](https://feedparser.readthedocs.io/)                                  | RSS 解析         |
