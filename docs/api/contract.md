# NEXUS 前后端接口文档

当前公共广场方案：用户投稿、管理员逐项审核、纳入候选快照、审批发布。原 29 个接口继续复用，新增 5 条投稿路由，并在 `/api/admin/snapshots` 增加创建空白草稿的 POST。完整请求、响应、状态与迁移规则见[投稿审核接口](submissions.md)。上一版 11 个社区直接发布接口已停用，不能绕过审核。

## 1. 接口索引

| 编号 | 方法与路径 | 功能 | 权限 |
| --- | --- | --- | --- |
| 01 | `GET /api/health` | 检查服务状态 | 公开 |
| 02 | `GET /api/topics` | 查询公共主题列表 | 公开 |
| 03 | `GET /api/topics/{topic_id}` | 读取公共主题详情 | 公开 |
| 04 | `GET /api/topics/{topic_id}/graph` | 读取公共图谱 | 公开 |
| 05 | `POST /api/graphs/generate` | 提交私有图谱生成任务 | 仓库所有者 |
| 06 | `POST /api/graphs/expand` | 扩展私有图谱节点 | 图谱所有者 |
| 07 | `GET /api/recommendations` | 推荐相关公共主题 | 公开或图谱所有者 |
| 08 | `POST /api/auth/login` | 登录并建立会话 | 公开 |
| 09 | `POST /api/auth/logout` | 退出并撤销会话 | 已登录 |
| 10 | `GET /api/auth/me` | 读取当前会话 | 已登录 |
| 11 | `GET /api/me/repositories` | 查询本人仓库 | 已登录 |
| 12 | `POST /api/me/repositories` | 创建私有仓库 | 已登录 |
| 13 | `POST /api/me/repositories/{repository_id}/graphs` | 复制公共图谱 | 仓库所有者 |
| 14 | `PATCH /api/me/graphs/{graph_id}` | 编辑私有图谱 | 图谱所有者 |
| 15 | `DELETE /api/me/graphs/{graph_id}` | 删除私有图谱 | 图谱所有者 |
| 16 | `POST /api/admin/refresh` | 创建公共快照草稿 | 管理员 |
| 17 | `POST /api/admin/snapshots/{snapshot_id}/approve` | 审批快照 | 管理员 |
| 18 | `POST /api/admin/snapshots/{snapshot_id}/publish` | 发布已批准快照 | 管理员 |
| 19 | `GET /api/admin/audit-logs` | 查询审计记录 | 管理员 |
| 20 | `GET /api/me/repositories/{repository_id}/graphs` | 查询仓库内的图谱 | 仓库所有者 |
| 21 | `GET /api/me/graphs/{graph_id}` | 读取私有图谱 | 图谱所有者 |
| 22 | `GET /api/jobs/{job_id}` | 查询异步任务进度 | 任务发起人 |
| 23 | `GET /api/admin/snapshots` | 查询快照列表 | 管理员 |
| 24 | `GET /api/admin/snapshots/{snapshot_id}` | 预览快照 | 管理员 |
| 25 | `POST /api/admin/snapshots/{snapshot_id}/rollback` | 回滚公共快照 | 管理员 |
| 26 | `POST /api/admin/snapshots/{snapshot_id}/topics` | 创建草稿主题 | 管理员 |
| 27 | `PATCH /api/admin/snapshots/{snapshot_id}/topics/{topic_id}` | 更新草稿主题 | 管理员 |
| 28 | `DELETE /api/admin/snapshots/{snapshot_id}/topics/{topic_id}` | 删除草稿主题 | 管理员 |
| 29 | `GET /api/admin/status` | 读取管理状态 | 管理员 |

## 2. 接口说明

### 01. `GET /api/health`

**功能与权限**

供首页或运维读取服务状态和当前公共快照时间。公开访问。

**输入**

无接口专用参数。通用请求头见第 3 部分。

**成功输出**

`200`，JSON `{status, snapshot_id, snapshot_updated_at}`。`status` 为 `ok` 或 `degraded`，`snapshot_id` 为 `string|null`，`snapshot_updated_at` 为 `datetime|null`。

**失败**

- `503 SERVICE_UNAVAILABLE`，SQLite 等关键依赖不可用。

**规则**

已有公开快照且服务能正常读取时返回 `ok`。尚未发布快照时返回 `degraded`，两个快照字段均为 `null`。健康检查使用本地状态。

### 02. `GET /api/topics`

**功能与权限**

为公共首页提供主题卡片、分类和数据更新时间。公开访问。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Query | `category` | `string` | 否 | 1–40 字，分类 ID。无匹配时返回空列表 |
| Query | `q` | `string` | 否 | 1–100 字，匹配标题、摘要或标签 |
| Query | `limit` | `integer` | 否 | 默认 12，范围 1–50 |
| Query | `cursor` | `string` | 否 | 上一页的 `next_cursor` |

**成功输出**

`200`，JSON `{items: TopicCard[], categories: Category[], snapshot_id: string|null, updated_at: datetime|null, next_cursor: string|null}`。

**失败**

- `422 INVALID_INPUT`，筛选参数无效。
- `422 INVALID_CURSOR`，游标无效或其对应的公开快照已切换。

**规则**

只读取当前公开快照。按 `updated_at` 降序、`id` 升序排列。`categories` 返回当前快照的全部可用分类，`updated_at` 为该快照最近一次上线时间。首次发布前返回空数组，三个可空字段均为 `null`。

### 03. `GET /api/topics/{topic_id}`

**功能与权限**

返回主题信息、相关资讯来源和关联主题。公开访问。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `topic_id` | `string` | 是 | 公共主题 ID |
| Query | `snapshot_id` | `string` | 否 | 前一请求取得的公共快照 ID |

**成功输出**

`200`，JSON `{topic: TopicCard, snapshot_id: string, sources: Source[], related_topics: TopicCard[]}`。

**失败**

- `404 RESOURCE_NOT_FOUND`，主题不存在。
- `409 SNAPSHOT_CHANGED`，指定快照已切换。

**规则**

来源按发布时间降序排列，未知发布时间在最后。关联主题最多 6 条。

### 04. `GET /api/topics/{topic_id}/graph`

**功能与权限**

返回探索页所需的完整图谱、关系和来源。公开访问。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `topic_id` | `string` | 是 | 公共主题 ID |
| Query | `snapshot_id` | `string` | 否 | 前一请求取得的公共快照 ID |

**成功输出**

`200`，JSON `GraphResponse`，其中 `mode` 为 `snapshot`。

**失败**

- `404 RESOURCE_NOT_FOUND`，主题或图谱不存在。
- `409 SNAPSHOT_CHANGED`，指定快照已切换。

**规则**

同一响应包含节点、边及它们引用的来源。前端用 `source_ids` 查找详情与原文链接。

### 05. `POST /api/graphs/generate`

**功能与权限**

按主题采集资料、生成图谱并保存到指定私有仓库。仅仓库所有者可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Header | `Idempotency-Key` | `UUID` | 是 | 本次生成操作的唯一键 |
| Body | `repository_id` | `string` | 是 | 本人的私有仓库 ID |
| Body | `topic` | `string` | 是 | 主题关键词，1–100 字 |
| Body | `source_urls` | `string[]` | 否 | 默认 `[]`，最多 3 条互异的 HTTPS URL，每条不超过 2,048 字符 |

**成功输出**

`202`，JSON `JobAccepted`。响应头 `Location` 等于 `status_url`。

**失败**

- `404 RESOURCE_NOT_FOUND`，仓库不可访问。
- `409 JOB_ALREADY_RUNNING`，当前用户有未完成的生成任务，`details.job_id` 返回该任务 ID。
- `422 SOURCE_URL_REJECTED`，URL 不符合采集策略。
- 入队前发现超额或预算不足时返回 `429 QUOTA_EXHAUSTED` 或 `503 BUDGET_EXHAUSTED`。

**规则**

同一用户同时最多有一项排队或运行中的生成任务。后端校验来源白名单和采集目标，每次重定向重新校验。任务成功后保存图谱，初始 `version` 为 1，根据 `22` 的结果读取图谱。入队后的业务失败通过任务查询返回。

### 06. `POST /api/graphs/expand`

**功能与权限**

以当前节点为入口补充关系、节点和来源。仅图谱所有者可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Header | `Idempotency-Key` | `UUID` | 是 | 本次展开操作的唯一键 |
| Body | `graph_id` | `string` | 是 | 要修改的私有图谱 ID |
| Body | `node_id` | `string` | 是 | 当前图谱内的节点 ID |
| Body | `expected_version` | `integer` | 是 | 前端持有的图谱版本，最小为 1 |

**成功输出**

`200`，JSON `GraphDelta`，包含新增的节点、边和来源。

**失败**

- `404 RESOURCE_NOT_FOUND`，图谱或节点不可访问。
- `409 VERSION_CONFLICT`，版本已变化。
- `409 GRAPH_NODE_LIMIT`，已达到节点上限。
- 外部调用失败时使用第 3 部分的上游和额度错误码。

**规则**

优先使用缓存，未命中时调用搜索和模型。通常新增 3–6 个节点，接近 80 个上限时可少于 3 个。数据校验通过后在事务内写入。若候选内容均已存在，返回空增量并保留原版本和更新时间。

### 07. `GET /api/recommendations`

**功能与权限**

依据当前探索的主题标签推荐公共广场中的相关主题。公共主题推荐开放访问。使用私有图谱时须为图谱所有者。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Query | `topic_ids` | `string[]` | 条件必填 | 1–10 个不同的公共主题 ID，重复参数名，如 `topic_ids=topic_a&topic_ids=topic_b` |
| Query | `graph_id` | `string` | 条件必填 | 本人私有图谱 ID，与 `topic_ids` 至少传一个 |
| Query | `limit` | `integer` | 否 | 默认 6，范围 1–12 |

**成功输出**

`200`，JSON `{items: Recommendation[], snapshot_id: string|null}`。`Recommendation` 为 `{topic: TopicCard, matched_tags: string[]}`。

**失败**

- `401 UNAUTHENTICATED`，带私有图谱参数但会话无效。
- `404 RESOURCE_NOT_FOUND`，指定主题或图谱不可访问。
- `422 INVALID_INPUT`，两类上下文均未传或超出数量限制。

**规则**

排除作为输入的主题及私有副本的来源主题。按匹配标签数、更新时间降序，同分按 ID 升序。无匹配或暂无公开候选时返回空数组。

### 08. `POST /api/auth/login`

**功能与权限**

校验账号密码，创建服务端会话并返回当前用户信息。公开访问。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Body | `username` | `string` | 是 | 1–64 字 |
| Body | `password` | `string` | 是 | 1–256 字，保持输入原样 |

**成功输出**

`200`，JSON `SessionResponse`。响应头 `Set-Cookie` 设置 `nexus_session`。

**失败**

- `401 INVALID_CREDENTIALS`，账号、密码或账户状态不符。
- `403 FORBIDDEN`，来源不符合登录同源规则。
- `429 RATE_LIMITED`，登录过于频繁。

**规则**

每次成功登录签发新会话。课程演示账号由部署初始化或账户管理员分配。

### 09. `POST /api/auth/logout`

**功能与权限**

撤销当前服务端会话并清除浏览器的会话 Cookie。需登录。

**输入**

无接口专用参数。通用请求头见第 3 部分。

**成功输出**

`204`，响应体为空。通过同名、同路径的 `Set-Cookie` 发送 `Max-Age=0`。

**失败**

- `401 UNAUTHENTICATED`，会话已失效。
- `403 CSRF_INVALID`，CSRF 校验失败。

**规则**

前端收到成功响应或会话失效响应后清除本地用户状态。

### 10. `GET /api/auth/me`

**功能与权限**

在页面初始化或刷新时恢复当前用户、角色和 CSRF Token。需登录。

**输入**

无接口专用参数。通用请求头见第 3 部分。

**成功输出**

`200`，JSON `SessionResponse`。

**失败**

- `401 UNAUTHENTICATED`，会话缺失、过期或已撤销。

**规则**

返回当前会话的 CSRF Token 和到期时间，同一有效会话可重复读取。

### 11. `GET /api/me/repositories`

**功能与权限**

列出当前账户拥有的私有仓库。需登录。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Query | `limit` | `integer` | 否 | 默认 20，范围 1–50 |
| Query | `cursor` | `string` | 否 | 上一页的 `next_cursor` |

**成功输出**

`200`，JSON `{items: Repository[], next_cursor: string|null}`。

**失败**

- `422 INVALID_CURSOR`，游标无效或过期。

**规则**

按 `created_at` 降序、`id` 升序排列。新账号尚无仓库时返回空列表。

### 12. `POST /api/me/repositories`

**功能与权限**

给当前账户创建一个私有仓库。需登录。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Body | `name` | `string` | 是 | 仓库名称，1–60 字 |

**成功输出**

`201`，JSON `Repository`。

**失败**

- `409 DUPLICATE_NAME`，当前用户已有同名仓库。
- `422 INVALID_INPUT`，名称不满足约束。

**规则**

`owner_id` 从当前会话取得，`visibility` 固定为 `private`。同一所有者下仓库名称忽略大小写后唯一。

### 13. `POST /api/me/repositories/{repository_id}/graphs`

**功能与权限**

将选定公共图谱复制到本人指定仓库。仅仓库所有者可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `repository_id` | `string` | 是 | 目标仓库 ID |
| Header | `Idempotency-Key` | `UUID` | 是 | 本次复制操作的唯一键 |
| Body | `public_topic_id` | `string` | 是 | 要复制的公共主题 ID |
| Body | `snapshot_id` | `string` | 是 | 用户当前打开的公共图谱快照 ID |

**成功输出**

`201`，JSON `GraphResponse`，含新 `graph_id` 和初始 `version: 1`。响应头 `Location` 为 `/api/me/graphs/{graph_id}`。

**失败**

- `404 RESOURCE_NOT_FOUND`，目标仓库或公共主题不可访问。
- `409 SNAPSHOT_CHANGED`，用户看到的快照已切换。

**规则**

复制保留来源主题和快照 ID，后续修改只作用于新副本。生成新主题图谱使用 `05`。

### 14. `PATCH /api/me/graphs/{graph_id}`

**功能与权限**

修改图谱元信息、节点或边。仅图谱所有者可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `graph_id` | `string` | 是 | 私有图谱 ID |
| Body | `expected_version` | `integer` | 是 | 当前版本，最小为 1 |
| Body | `operations` | `GraphOperation[]` | 是 | 1–100 项，操作格式见第 3 部分 |

**成功输出**

`200`，JSON `GraphResponse`，返回保存后的完整图谱。

**失败**

- `404 RESOURCE_NOT_FOUND`，图谱不可访问。
- `409 VERSION_CONFLICT`，版本已变化。
- `409 GRAPH_NODE_LIMIT`，节点数超过上限。
- `422 INVALID_GRAPH`，节点、关系、来源引用或操作对象不合法。

**规则**

按数组顺序应用操作，校验最终状态后在同一事务提交。删除节点时一并删除关联边，删除对象在操作执行时须存在。成功保存后版本加 1。

### 15. `DELETE /api/me/graphs/{graph_id}`

**功能与权限**

删除指定图谱并写入审计日志。仅图谱所有者可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `graph_id` | `string` | 是 | 私有图谱 ID |
| Query | `expected_version` | `integer` | 是 | 当前版本，最小为 1。请求体为空 |

**成功输出**

`204`，响应体为空。

**失败**

- `404 RESOURCE_NOT_FOUND`，图谱不存在或不属于当前账户。
- `409 VERSION_CONFLICT`，版本已变化。

**规则**

按图谱 ID、所有者和版本执行删除。删除后该 ID 的详情返回 404，列表移除对应图谱。

### 16. `POST /api/admin/refresh`

**功能与权限**

启动采集或复制历史版本，得到待编辑或审核的草稿快照。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Header | `Idempotency-Key` | `UUID` | 是 | 本次任务的唯一键 |
| Body | `mode` | `string` | 否 | `collect` 或 `clone`，默认 `collect` |
| Body | `base_snapshot_id` | `string` | 条件必填 | `clone` 时必填，接受已发布或已归档快照 ID。`collect` 时省略 |

**成功输出**

`202`，JSON `JobAccepted`。响应头 `Location` 等于 `status_url`。

**失败**

- `404 RESOURCE_NOT_FOUND`，来源快照不存在。
- `409 INVALID_SNAPSHOT_STATE`，来源状态不符。
- `409 JOB_ALREADY_RUNNING`，已有进行中的全局刷新任务。
- `422 INVALID_INPUT`，参数组合无效。

**规则**

`collect` 运行采集管线，`clone` 复制已有快照。请求体可传 `{}` 启用默认采集。成功后通过 `22` 得到新 `snapshot_id`，其状态为 `draft`，公共版本保持当前指针。

### 17. `POST /api/admin/snapshots/{snapshot_id}/approve`

**功能与权限**

校验草稿中的主题、图谱、证据和元数据，保存审批凭据。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `snapshot_id` | `string` | 是 | 待审批草稿 ID |
| Body | `expected_digest` | `string` | 是 | 从预览取得的内容摘要 |
| Body | `reason` | `string` | 否 | 审批说明，1–500 字 |

**成功输出**

`200`，JSON `{snapshot: Snapshot}`，`snapshot.status` 为 `approved`。

**失败**

- `404 RESOURCE_NOT_FOUND`，快照缺失。
- `409 INVALID_SNAPSHOT_STATE`，目标不是草稿。
- `409 DIGEST_MISMATCH`，内容已变化。
- `422 INVALID_GRAPH`，快照为空、缺图或图谱校验未通过。

**规则**

记录审批人、时间、摘要和签名。审批后锁定内容。

### 18. `POST /api/admin/snapshots/{snapshot_id}/publish`

**功能与权限**

把已审批版本切换为公共广场当前版本。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `snapshot_id` | `string` | 是 | 待发布快照 ID |
| Body | `expected_digest` | `string` | 是 | 该已批准快照的内容摘要 |
| Body | `expected_active_snapshot_id` | `string 或 null` | 是 | 管理页最后读取的公开快照 ID，首次发布用 `null` |

**成功输出**

`200`，JSON `{snapshot: Snapshot, active_snapshot_id: string, previous_snapshot_id: string|null}`。目标状态为 `published`。

**失败**

- `404 RESOURCE_NOT_FOUND`，快照缺失。
- `409 INVALID_SNAPSHOT_STATE`，快照或审批凭据无效。
- `409 DIGEST_MISMATCH`，内容摘要不符。
- `409 SNAPSHOT_CHANGED`，公开版本与预期不符。

**规则**

后端校验审批凭据和摘要，在同一事务内发布目标并归档旧版本，记录审计。

### 19. `GET /api/admin/audit-logs`

**功能与权限**

按操作者、资源、请求或时间查询业务操作证据。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Query | `actor_id` | `string` | 否 | 操作者 ID |
| Query | `action` | `string` | 否 | 操作名，例如 `snapshot.publish` |
| Query | `resource_type` | `string` | 否 | 资源类型，例如 `snapshot`、`graph`、`job` 或 `topic` |
| Query | `resource_id` | `string` | 否 | 资源 ID |
| Query | `request_id` | `string` | 否 | 精确匹配 `X-Request-ID` |
| Query | `result` | `string` | 否 | `success`、`denied` 或 `failure` |
| Query | `from` | `datetime` | 否 | 查询起始时间，包含此时间 |
| Query | `to` | `datetime` | 否 | 查询结束时间，不包含此时间。两项同时填写时 `from < to` |
| Query | `limit` | `integer` | 否 | 默认 20，范围 1–100 |
| Query | `cursor` | `string` | 否 | 上一页的 `next_cursor` |

**成功输出**

`200`，JSON `{items: AuditLog[], next_cursor: string|null}`。

**失败**

- `422 INVALID_INPUT`，筛选参数或时间段无效。
- `422 INVALID_CURSOR`，游标无效或过期。

**规则**

按 `created_at` 降序、`id` 升序排列。涉及私有仓库时只返回操作、资源 ID、结果等必要的审计信息。

### 20. `GET /api/me/repositories/{repository_id}/graphs`

**功能与权限**

分页返回指定仓库的私有图谱卡片。仅仓库所有者可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `repository_id` | `string` | 是 | 私有仓库 ID |
| Query | `q` | `string` | 否 | 1–100 字，匹配标题、摘要或标签 |
| Query | `limit` | `integer` | 否 | 默认 20，范围 1–50 |
| Query | `cursor` | `string` | 否 | 上一页的 `next_cursor` |

**成功输出**

`200`，JSON `{repository_id: string, items: GraphCard[], next_cursor: string|null}`。

**失败**

- `404 RESOURCE_NOT_FOUND`，仓库不可访问。
- `422 INVALID_CURSOR`，游标无效或过期。

**规则**

按 `updated_at` 降序、`id` 升序排列。空仓库返回空数组。

### 21. `GET /api/me/graphs/{graph_id}`

**功能与权限**

返回私有图谱的完整保存状态，供打开、刷新和导出。仅图谱所有者可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `graph_id` | `string` | 是 | 私有图谱 ID |

**成功输出**

`200`，JSON `GraphResponse`，`mode` 为 `live`。

**失败**

- `404 RESOURCE_NOT_FOUND`，图谱不可访问或已删除。

**规则**

导出由前端将此接口返回的完整 JSON 保存为文件。私有响应关闭缓存。

### 22. `GET /api/jobs/{job_id}`

**功能与权限**

查询生成图谱或创建快照任务的实际阶段及最终结果。管理任务还要求管理员身份。仅任务发起人可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `job_id` | `string` | 是 | `05` 或 `16` 返回的任务 ID |

**成功输出**

`200`，JSON `Job`。任务执行失败时本接口仍返回 200，原因在 `error`。

**失败**

- `404 RESOURCE_NOT_FOUND`，任务不存在、不属于当前用户或已过保留期。
- `403 FORBIDDEN`，当前角色无法访问管理任务。

**规则**

前端按 `poll_after_ms` 轮询，默认 1,500 毫秒。任务结束后该字段为 `null`，停止轮询。任务记录自结束起至少保留 24 小时。阶段和结果格式见第 3 部分。

### 23. `GET /api/admin/snapshots`

**功能与权限**

分页列出草稿和历史快照，同时返回当前公开版本。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Query | `status` | `string` | 否 | `draft`、`approved`、`published` 或 `archived` |
| Query | `limit` | `integer` | 否 | 默认 20，范围 1–50 |
| Query | `cursor` | `string` | 否 | 上一页的 `next_cursor` |

**成功输出**

`200`，JSON `{items: Snapshot[], active_snapshot_id: string|null, next_cursor: string|null}`。

**失败**

- `422 INVALID_INPUT`，状态或其他查询参数无效。
- `422 INVALID_CURSOR`，游标无效或过期。

**规则**

按 `generated_at` 降序、`id` 升序排列。状态筛选只影响 `items`，`active_snapshot_id` 始终指向当前公开版本。

### 24. `GET /api/admin/snapshots/{snapshot_id}`

**功能与权限**

查看指定快照的主题目录，或预览其中一张带证据的图谱。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `snapshot_id` | `string` | 是 | 快照 ID |
| Query | `topic_id` | `string` | 否 | 该快照内的主题 ID |

**成功输出**

`200`，JSON `{snapshot: Snapshot, topics: TopicCard[], topic: TopicCard|null, graph: GraphResponse|null, active_snapshot_id: string|null}`。

**失败**

- `404 RESOURCE_NOT_FOUND`，快照或选定主题不存在。

**规则**

未指定主题时 `topic` 和 `graph` 均为 `null`。指定主题时返回该主题和它的完整图谱，图谱 `mode` 为 `snapshot`。

### 25. `POST /api/admin/snapshots/{snapshot_id}/rollback`

**功能与权限**

恢复已归档的历史公开快照。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `snapshot_id` | `string` | 是 | 要恢复的归档快照 ID |
| Body | `expected_active_snapshot_id` | `string` | 是 | 管理页读取到的当前公开快照 ID |
| Body | `reason` | `string` | 是 | 回滚原因，1–500 字 |

**成功输出**

`200`，JSON `{snapshot: Snapshot, active_snapshot_id: string, previous_snapshot_id: string}`。目标状态为 `published`。

**失败**

- `404 RESOURCE_NOT_FOUND`，目标快照缺失。
- `409 INVALID_SNAPSHOT_STATE`，目标未归档或其审批凭据无效。
- `409 SNAPSHOT_CHANGED`，公开版本与预期不符。

**规则**

在同一事务内将目标切换为公开版本、归档原公开版本并记录审计。

### 26. `POST /api/admin/snapshots/{snapshot_id}/topics`

**功能与权限**

在指定草稿中创建主题及其初始图谱。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `snapshot_id` | `string` | 是 | 草稿快照 ID |
| Body | `expected_digest` | `string` | 是 | 最近读取的快照内容摘要 |
| Body | `topic` | `DraftTopicInput` | 是 | 完整主题和图谱，字段见第 3 部分 |

**成功输出**

`201`，JSON `{snapshot: Snapshot, topic: TopicCard}`。

**失败**

- `404 RESOURCE_NOT_FOUND`，快照缺失。
- `409 INVALID_SNAPSHOT_STATE`，目标不是草稿。
- `409 DIGEST_MISMATCH`，内容已变化。
- `409 DUPLICATE_SLUG`，同快照内 slug 重复。
- `422 INVALID_INPUT` 或 `422 INVALID_GRAPH`，字段或图谱无效。

**规则**

服务端生成主题 ID 并更新快照摘要、更新时间和主题数量。操作写入审计日志。

### 27. `PATCH /api/admin/snapshots/{snapshot_id}/topics/{topic_id}`

**功能与权限**

修改草稿主题的元信息或替换其图谱。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `snapshot_id` | `string` | 是 | 草稿快照 ID |
| Path | `topic_id` | `string` | 是 | 该快照内的主题 ID |
| Body | `expected_digest` | `string` | 是 | 最近读取的快照内容摘要 |
| Body | `changes` | `DraftTopicPatch` | 是 | 至少一个主题字段，结构见第 3 部分 |

**成功输出**

`200`，JSON `{snapshot: Snapshot, topic: TopicCard}`。

**失败**

- `404 RESOURCE_NOT_FOUND`，快照或主题缺失。
- `409 INVALID_SNAPSHOT_STATE`、`409 DIGEST_MISMATCH` 或 `409 DUPLICATE_SLUG`，状态、摘要或 slug 冲突。
- `422 INVALID_INPUT` 或 `422 INVALID_GRAPH`，字段或图谱无效。

**规则**

省略字段保留原值。`cover_url: null` 清除封面。提供 `graph` 时整体替换图谱。主题 ID 保持原值，更新摘要并记录审计。

### 28. `DELETE /api/admin/snapshots/{snapshot_id}/topics/{topic_id}`

**功能与权限**

从指定草稿删除主题及该主题图谱。仅管理员可调用。

**输入**

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Path | `snapshot_id` | `string` | 是 | 草稿快照 ID |
| Path | `topic_id` | `string` | 是 | 该快照内的主题 ID |
| Query | `expected_digest` | `string` | 是 | 最近读取的快照内容摘要。请求体为空 |

**成功输出**

`200`，JSON `{snapshot: Snapshot, deleted_topic_id: string}`。

**失败**

- `404 RESOURCE_NOT_FOUND`，快照或主题缺失。
- `409 INVALID_SNAPSHOT_STATE`，目标不是草稿。
- `409 DIGEST_MISMATCH`，内容已变化。

**规则**

返回更新后的快照摘要与主题数量，记录审计。

### 29. `GET /api/admin/status`

**功能与权限**

返回依赖健康状态、缓存和任务的汇总，以及草稿可用分类。仅管理员可调用。

**输入**

无接口专用参数。通用请求头见第 3 部分。

**成功输出**

`200`，JSON `AdminStatus`。

**失败**

- `503 SERVICE_UNAVAILABLE`，关键数据源不可用。

**规则**

SQLite 状态来自轻量检查。搜索和模型状态来自最近一次已完成调用，尚无记录时为 `unknown`。该接口只读已有状态，轮询时无需调用外部服务。

## 3. 其他约定与数据结构

### 3.1 请求、会话和权限

- 接口同源访问。请求体与响应使用 UTF-8 JSON，有请求体时发送 `Content-Type: application/json`。`204` 响应体为空。成功时直接返回定义的数据，失败时返回 `ErrorResponse`。
- `Path`、`Query`、`Header`、`Body` 分别指路径参数、查询参数、请求头和 JSON 请求体字段。查询参数按 URL 编码，多值参数重复参数名。可选字段可以省略，只有声明可空的字段可以传 `null`。文本按去除首尾空白后的字符数计，密码原样校验。JSON 请求体包含未知字段时返回 `422 INVALID_INPUT`。
- `datetime` 表示 UTC ISO 8601 字符串，例如 `2026-11-30T08:00:00Z`。ID 为区分大小写的非空字符串。用户、仓库、主题、私有图谱、任务和快照的 ID 由后端生成。编辑时可由前端为新增节点、边和草稿来源分配图谱内唯一的 ID。
- 登录要求同源，并由后端设置 `nexus_session`。生产 Cookie 使用 `HttpOnly`、`Secure`、`SameSite=Lax`、`Path=/`，默认有效期 8 小时。已登录的 `POST`、`PATCH`、`DELETE` 发送 Cookie 和 `X-CSRF-Token`。Token 来自登录或 `GET /api/auth/me`，首次登录使用同源校验。带会话的读取请求发送 Cookie。
- 后端统一检查身份、角色和资源归属。管理员可以管理公共内容，私有仓库仍按所有者授权。读取或修改他人的仓库、图谱、任务统一返回 `404 RESOURCE_NOT_FOUND`。会话、私有资源、任务和管理响应使用 `Cache-Control: no-store`。响应头用 `X-Request-ID` 返回请求 ID。

### 3.2 分页、版本和幂等

- 分页响应使用 `items` 和 `next_cursor`。到达末页时游标为 `null`。下一页沿用原筛选条件并传入游标。无效或过期的游标返回 `422 INVALID_CURSOR`。
- 私有图谱版本从 1 开始。编辑、展开、删除校验 `expected_version`，有写入的编辑或展开在同一事务内将版本加 1。冲突返回 `409 VERSION_CONFLICT`，`details.current_version` 提供当前版本。前端重新读取完整图谱再处理冲突。
- 展开响应中的 `base_version` 等于前端持有的版本时，按 ID 将新增节点、边和来源合并，再更新至 `version`。收到已应用的版本可直接保留本地数据，若缺少中间版本则重新读取完整图谱。增量可以引用现有的节点和来源。
- `05`、`06`、`13`、`16` 的 `Idempotency-Key` 按账户、方法、路径和键保存 24 小时。先核验会话和资源权限。同键同请求重放原成功响应或任务 ID。同键不同请求返回 `409 IDEMPOTENCY_CONFLICT`。同步请求仍在处理时返回 `409 REQUEST_IN_PROGRESS`，可使用原键重试。一次新的业务操作使用新键。

### 3.3 统一错误响应

```ts
type ErrorResponse = {
  code: string
  message: string
  retryable: boolean
  request_id: string
  details?: Record<string, unknown>
}
```

客户端按 `code` 分支，`message` 用于展示，`request_id` 与响应头的 `X-Request-ID` 一致。参数校验错误可附 `details.fields`，每项为 `{field: string, message: string}`。各接口另列业务错误，下表适用于所有接口。

| HTTP | code | 含义 |
| --- | --- | --- |
| 400 | `INVALID_JSON` | JSON 语法错误 |
| 401 | `UNAUTHENTICATED` | 需要有效会话 |
| 403 | `FORBIDDEN`、`CSRF_INVALID` | 角色或同源校验失败，或写请求的 CSRF Token 无效 |
| 413 | `PAYLOAD_TOO_LARGE` | 请求体超过 1 MiB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 需要 JSON 的接口收到其他格式 |
| 422 | `INVALID_INPUT`、`INVALID_CURSOR` | 参数或游标校验失败 |
| 429 | `RATE_LIMITED`、`QUOTA_EXHAUSTED` | 频率或用户额度超限 |
| 502 | `UPSTREAM_ERROR` | 外部服务响应异常 |
| 503 | `SERVICE_UNAVAILABLE`、`BUDGET_EXHAUSTED` | 服务不可用或全局预算已耗尽 |
| 504 | `UPSTREAM_TIMEOUT` | 外部服务超时 |
| 500 | `INTERNAL_ERROR` | 服务内部异常 |

`429` 且后端已知等待时间时，返回 `Retry-After`，单位为秒。外部服务错误的 `message` 使用面向用户的说明。

### 3.4 用户、仓库和主题数据

以下为 JSON 字段定义。响应中的字段按类型完整返回，可空字段无值时为 `null`，空数组用 `[]`。

```ts
type datetime = string
type Category = { id: string; label: string }

type SessionResponse = {
  user: { id: string; username: string; role: "user" | "admin" }
  csrf_token: string
  expires_at: datetime
}

type Repository = {
  id: string
  owner_id: string
  name: string
  visibility: "private"
  created_at: datetime
}

type TopicCard = {
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  cover_url: string | null
  updated_at: datetime
}

type GraphCard = {
  id: string
  repository_id: string
  topic_id: string | null
  title: string
  summary: string
  tags: string[]
  version: number
  node_count: number
  updated_at: datetime
}
```

`TopicCard.category` 对应 `Category.id`。同一公共主题在不同快照中保留同一 ID，`slug` 在单份快照内唯一。`GraphCard.id` 是私有图谱 ID，`topic_id` 是来源公共主题 ID，没有来源时为 `null`。版本、数量和计数类的 `number` 按整数处理。

### 3.5 图谱、来源和编辑操作

```ts
type Source = {
  id: string
  url: string
  title: string
  publisher: string | null
  published_at: datetime | null
  fetched_at: datetime | null
  excerpt: string
}

type EvidenceStatus = "supported" | "insufficient"

type Node = {
  id: string
  label: string
  category: string
  description: string
  source_ids: string[]
  evidence_status: EvidenceStatus
}

type Edge = {
  id: string
  source_node_id: string
  target_node_id: string
  relation: string
  description: string
  source_ids: string[]
  evidence_status: EvidenceStatus
}

type GraphContent = { nodes: Node[]; edges: Edge[]; sources: Source[] }

type GraphResponse = GraphContent & {
  mode: "snapshot" | "live"
  topic_id: string | null
  snapshot_id: string | null
  graph_id: string | null
  repository_id: string | null
  version: number | null
  title: string
  summary: string
  tags: string[]
  generated_at: datetime
  updated_at: datetime
}

type GraphDelta = GraphContent & {
  graph_id: string
  base_version: number
  version: number
  updated_at: datetime
}

type GraphOperation =
  | { op: "set_metadata"; title?: string; summary?: string; tags?: string[] }
  | { op: "upsert_node"; node: Node }
  | { op: "remove_node"; node_id: string }
  | { op: "upsert_edge"; edge: Edge }
  | { op: "remove_edge"; edge_id: string }
```

- 快照图谱的 `mode` 为 `snapshot`，`topic_id` 和 `snapshot_id` 有值。`graph_id`、`repository_id`、`version` 为 `null`。私有图谱的 `mode` 为 `live`，这三个字段有值。复制得到的私有图谱保留来源主题和快照 ID，新生成图谱的 `topic_id` 和 `snapshot_id` 为 `null`。
- 节点、边和来源的 ID 分别在各自图谱内唯一。边的端点必须存在，`source_ids` 去重并引用本图谱中的来源。`supported` 至少引用一个来源，`insufficient` 可没有来源。完整图谱返回所有被引用的来源。单张图谱最多 50 个节点。标题、摘要、关系说明和来源文本按文本或经净化的 Markdown 渲染，原文链接使用 HTTP(S)。
- `set_metadata` 至少传一个字段。图谱或主题标题为 1–100 字，摘要为 0–2,000 字，标签最多 12 个，每项 1–30 字并去重。节点名称为 1–100 字，节点分类为 1–40 字，节点描述和边说明为 0–2,000 字，关系名为 1–80 字。编辑时新增或替换边和节点需提交完整的 `Node` 或 `Edge`。

### 3.6 任务、快照和审计数据

```ts
type JobAccepted = {
  job_id: string
  status: "queued"
  status_url: string
  poll_after_ms: number
}

type JobStage =
  | "searching" | "analyzing" | "validating"
  | "collecting" | "processing" | "cloning"

type JobResult =
  | { repository_id: string; graph_id: string }
  | { snapshot_id: string }

type Job = {
  id: string
  type: "generate_graph" | "refresh_snapshot"
  status: "queued" | "running" | "succeeded" | "failed"
  stage: JobStage | null
  created_at: datetime
  updated_at: datetime
  finished_at: datetime | null
  result: JobResult | null
  error: ErrorResponse | null
  poll_after_ms: number | null
}

type Snapshot = {
  id: string
  status: "draft" | "approved" | "published" | "archived"
  mode: "collect" | "clone" | "manual"
  schema_version: number
  content_digest: string
  topic_count: number
  base_snapshot_id: string | null
  generated_at: datetime
  updated_at: datetime
  approved_at: datetime | null
  published_at: datetime | null
}

type AuditLog = {
  id: string
  actor_id: string
  action: string
  resource_type: string
  resource_id: string
  result: "success" | "denied" | "failure"
  request_id: string
  created_at: datetime
  details: Record<string, unknown>
}
```

**任务状态**

| status | stage | result | error |
| --- | --- | --- | --- |
| `queued` | `null` | `null` | `null` |
| `running` | 当前实际阶段 | `null` | `null` |
| `succeeded` | `null` | `JobResult` | `null` |
| `failed` | 失败时的阶段，尚未开始时为 `null` | `null` | `ErrorResponse` |

- 生成图谱按 `searching → analyzing → validating` 执行，成功返回 `{repository_id, graph_id}`。采集快照按 `collecting → processing → validating` 执行，复制快照按 `cloning → validating` 执行，两者成功均返回 `{snapshot_id}`。
- `finished_at` 仅在成功或失败状态有值。排队与运行状态返回数字 `poll_after_ms`。`status_url` 为 `/api/jobs/{job_id}`。

**快照和审计**

- 快照按 `draft → approved → published` 推进。审批后内容只读。发布新快照时原公开版本进入 `archived`。回滚将历史归档版本重新设为 `published`，同时归档原公开版本。`published_at` 表示最近一次上线时间。
- `content_digest` 为对快照内容计算的 SHA-256 小写十六进制字符串，共 64 位。草稿内容变更时重新计算，审批状态或发布指针变化时保持原值。管理前端提交最近读到的摘要和公开快照 ID，后端在写事务中核验。
- 审计操作名使用 `snapshot.refresh`、`snapshot.approve`、`snapshot.publish`、`snapshot.rollback`、`snapshot.topic.create`、`snapshot.topic.update`、`snapshot.topic.delete`、`graph.delete`、`graph.access_denied`。`details` 可返回快照摘要等脱敏信息。

### 3.7 草稿主题与管理状态数据

```ts
type DraftTopicInput = {
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  cover_url?: string | null
  graph: GraphContent
}

type DraftTopicPatch = Partial<DraftTopicInput>

type DependencyStatus = {
  status: "ok" | "degraded" | "unknown"
  checked_at: datetime | null
}

type AdminStatus = {
  status: "ok" | "degraded"
  active_snapshot_id: string | null
  snapshot_updated_at: datetime | null
  dependencies: {
    sqlite: DependencyStatus
    search: DependencyStatus
    llm: DependencyStatus
  }
  cache: { entries: number; expired_entries: number }
  jobs: { queued: number; running: number }
  categories: Category[]
  checked_at: datetime
}
```

- `slug` 长度 1–80，允许小写字母、数字和用于连接的短横线。`category` 取自管理状态的 `categories[].id`。封面默认 `null`，提供时为至多 2,048 字符的 HTTPS URL。
- 提供草稿 `graph` 时必须含 `nodes`、`edges`、`sources`，节点 1–50 个，图谱校验同 `3.5`。草稿来源标题为 1–300 字，发布方可空或 1–160 字，摘要为 0–2,000 字，URL 为至多 2,048 字符的 HTTP(S) 链接。
- 管理状态在缺少公开快照或任一依赖状态为 `degraded` 时返回 `degraded`。尚无检查记录的依赖返回 `unknown`，其 `checked_at` 为 `null`。`cache.entries` 包含过期条目，`jobs` 为全局聚合数量。
