# 用户投稿与管理员快照发布接口

本说明落实 2026-12 用户提供的项目计划和[公共广场方案变更说明](../requirements/公共广场方案变更说明.md)，替代上一版社区直接发布方案。公共广场统一读取当前已发布 Snapshot，继续使用原 `/api/topics`、详情、图谱和推荐接口。

## 1. 最小增量

保留 Django、Pydantic、SQLite、Graph.content、Topic、Snapshot、Approval、会话、审计和原图谱复制流程。新增 PublicationSubmission 与 Topic.submission 来源关联，新增 5 条投稿路由；在已有快照列表路径增加 POST，以便无需外部 AI 就能创建空白候选快照。

所有新增写接口均要求登录、同源、`X-CSRF-Token` 和 UUID `Idempotency-Key`。用户及管理员不能通过请求体指定投稿所有者。失败沿用 ErrorResponse。幂等记录保留 24 小时，相同键不同请求返回 409；重放之前仍校验身份和资源归属，成功重放不因状态已推进而误报冲突。

## 2. 数据与状态

```ts
type SubmissionStatus = "pending" | "changes_requested" | "approved" | "rejected" | "included"
type PublicAuthor = { id: string; username: string }
type Submission = {
  id: string
  submitter: PublicAuthor
  source_graph_id?: string | null // 只在本人接口返回；源图删除后为 null
  source_version: number
  payload: {
    title: string; summary: string; tags: string[]
    category: string; cover_url: string | null
    graph: GraphContent
    attribution: ForkOrigin | null
    author: PublicAuthor
    generated_at: datetime
  }
  digest: string
  status: SubmissionStatus
  review_comment: string
  reviewed_by: PublicAuthor | null
  submitted_at: datetime
  reviewed_at: datetime | null
  included_snapshot_id: string | null
  included_topic_id: string | null
  included_snapshot_status: "draft" | "approved" | "published" | "archived" | null
  imported_from_legacy: boolean
}
```

提交时在事务中从本人已保存 Graph 深复制 payload，计算 `SHA-256(canonical({source_version, payload}))`，状态为 pending。payload 和 source_version 没有业务修改接口。后续私有编辑、展开、删除不改写候选副本。管理员只能预览这份副本，无权读取源私有图谱。

pending 可以被单次审核为 approved、rejected、changes_requested。已审核的申请不能二次改变决定；修改后重新提交会创建另一条 pending 记录，不能继承旧批准。approved 只能纳入一次候选草稿，之后变为 included。included 表示曾纳入候选快照，不等于当前全站已经公开；用户应查看对应快照状态。管理员从草稿删除该主题不会删除审核历史，再次投稿仍是新申请。

已批准、已纳入的申请均不会直接出现在公共读取接口。只有候选快照完成现有审批和发布后，访客才能访问；回滚使用现有机制。被复制的私有副本始终独立。

## 3. 接口

### S-01 POST /api/me/graphs/{graph_id}/submissions

仅本人图谱可调用，请求：

```json
{
  "expected_version": 2,
  "category": "technology",
  "cover_url": null,
  "confirm_submission": true
}
```

expected_version 为必填正整数；分类必须在服务端 CATEGORIES 内；封面可省略，默认为 null，非空为 HTTPS URL；confirm_submission 必须显式为 JSON true。标题、摘要、标签和图谱由后端读取，客户端不得覆盖固定副本。校验原有结构、来源和长度约束，图谱至少 1 个、最多 50 个节点。

成功 `201 Submission`，Location 为 `/api/me/submissions`。同一图谱可以多次投稿，每次新操作使用新键并独立审核。原 Graph.version 不变，也不产生 Topic 或修改公共快照。

### S-02 GET /api/me/submissions

仅当前用户，支持 status、source_graph_id、limit（默认 20，1–50）、cursor。按 submitted_at 降序、id 升序分页，返回 `{items: Submission[], categories: Category[], next_cursor}`。categories 为全部允许投稿分类，即使尚无投稿也返回。source_graph_id 只能筛选本人记录，不能查询他人投稿。响应 no-store。

### S-03 GET /api/admin/submissions

仅管理员，支持 status、limit、cursor，返回同一列表结构；Submission 中不返回 source_graph_id。管理员可以预览候选图谱、来源、提交版本、摘要和审核记录，不调用私有资源读取接口。待审核与历史记录均可筛选。

### S-04 POST /api/admin/submissions/{submission_id}/review

仅管理员，请求：

```json
{
  "expected_digest": "投稿当前64位摘要",
  "decision": "approved",
  "comment": "已逐项检查来源与图谱"
}
```

decision 为 approved、rejected 或 changes_requested。comment 最多 500 字；拒绝和要求修改时必填非空意见，批准时可省略。后端验证提交的摘要、实际 payload 摘要和 pending 状态，批准时再次校验图谱。成功 `200 Submission`，记录审核人、时间和意见。审核不会创建草稿主题或发布公共内容。

### S-05 POST /api/admin/snapshots/{snapshot_id}/submissions

仅管理员，请求：

```json
{
  "submission_id": "已批准投稿ID",
  "expected_digest": "目标草稿当前64位摘要",
  "expected_submission_digest": "投稿当前64位摘要"
}
```

同时核对两个摘要；目标必须为 draft，投稿必须为 approved 且实际内容未被改写。创建新 Topic、绑定来源、更新快照摘要、设置 included 和写审计在同一事务提交。成功 `201 {submission: Submission, snapshot: Snapshot, topic: TopicCard}`。重复成功请求使用原键重放，不重复创建 Topic。

自动 slug 为 `submission-{submission_id}`，不覆盖任何现有主题。管理员之后继续使用既有草稿编辑接口；这些编辑只作用于 Topic，不回写原私有图谱或投稿副本。克隆快照保留投稿来源关联。

### S-06 POST /api/admin/snapshots

复用已有 GET 路径，新增管理员 POST，请求体 `{}`。创建 mode=manual 的空白 draft、初始内容摘要及审计，返回 `201 {snapshot}`。同样要求 CSRF 和幂等键；没有任何模型调用。原 collect/clone 任务保留，Snapshot.mode 新增 manual；只允许审批非空且通过校验的草稿。

## 4. 错误、容量和审计

| HTTP / code | 条件 |
| --- | --- |
| 401 UNAUTHENTICATED | 没有有效会话。 |
| 403 FORBIDDEN / CSRF_INVALID | 非管理员调用管理接口，或写请求缺少正确 CSRF。 |
| 404 RESOURCE_NOT_FOUND | 源私有图谱非本人、投稿或快照不存在。 |
| 409 VERSION_CONFLICT | 提交时私有图谱版本冲突。 |
| 409 DIGEST_MISMATCH | 投稿摘要、实际候选内容或目标草稿摘要不符。 |
| 409 INVALID_SUBMISSION_STATE | 非 pending 的重复审核，或非 approved 的纳入操作。 |
| 409 INVALID_SNAPSHOT_STATE | 尝试把投稿写入非草稿快照。 |
| 409 GRAPH_NODE_LIMIT | 新写入图谱超过 50 个节点。 |
| 409 IDEMPOTENCY_CONFLICT / REQUEST_IN_PROGRESS | 沿用原幂等规则。 |
| 422 INVALID_INPUT / INVALID_GRAPH / INVALID_CURSOR | 字段、图谱或游标校验失败。 |
| 429 RATE_LIMITED | 投稿频率或数量超限。 |

配置 SUBMISSION_RATE_LIMIT 默认每用户每分钟 5 次，MAX_SUBMISSIONS 默认每用户总计 200 条，历史审核记录也计入总量。保留原私有图谱容量控制，投稿与审核不消耗模型额度。旧有超过 50 节点的保存数据不自动裁剪，可以读取；新提交、编辑保存、复制和展开需符合新上限。

审计动作为 submission.create、submission.review、submission.include、submission.migrate、snapshot.create，复用已有 snapshot.approve、snapshot.publish、snapshot.rollback 和签名链。业务成功与对应审计原子提交，失败不残留半成品。

## 5. 旧方案兼容与迁移

旧 `/api/publications`、私有图谱 `/publications`、社区 forks、直接更新/撤回、下架/恢复路由全部停用，返回 404，防止旧客户端绕过审核。公共广场只读取当前已发布快照；复制继续使用原 `/api/me/repositories/{id}/graphs`。

保留旧 Publication、PublicationRevision 和所有私有 Graph，新增 0004、0005 迁移。旧 active 作品的当前版本导入一条 pending 申请并记录迁移审计；更早修订、withdrawn 和 hidden 原记录保留归档，不自动重新提交或批准。不删除、不截断旧内容。历史社区 Fork 的来源文字保留，旧公开链接停止访问。

原 `/my-publications` 页面重定向到 `/my-submissions`。现有精选卡片和探索页继续复用；发布的投稿主题通过可选 submission_origin 返回作者与申请 ID，不返回源私有图谱或仓库 ID。
