# NEXUS Django 后端

基于项目方案与接口文档实现 AI 知识图谱平台后端。原始接口契约保存在 [docs/api/contract.md](docs/api/contract.md)，29 个 HTTP 接口均有实现，路径不带尾部斜线。技术栈为 Django 5.2、Pydantic 2、SQLite WAL；任务通过独立 Django worker 执行，无需 Redis 或 Celery。

当前仓库只包含后端服务、测试和部署配置。服务入口为 `/api`，健康检查使用 `/api/health`；根路径 `/` 和静态资源路径不提供网页。

## 本地启动

建议使用 Python 3.12 或更新版本。在项目根目录执行：

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cp deploy/.env.example backend/.env
```

编辑 `backend/.env`，本地保留 `DJANGO_DEBUG=true`。`AI_PROVIDER=demo` 明确启用离线结构演示，生成内容全部标为“证据不足”，不伪造新闻、引用或模型调用。默认未配置服务时拒绝真实生成，不会自动降级为演示。环境文件由 shell 或 systemd 加载，应用不会隐式读取 `.env`。

```bash
set -a
source backend/.env
set +a
python backend/manage.py migrate
python backend/manage.py createaccount alice
python backend/manage.py createaccount administrator --admin
python backend/manage.py seed_demo
python backend/manage.py runserver 127.0.0.1:8000
```

在另一个终端载入相同环境后启动 worker：

```bash
source .venv/bin/activate
set -a
source backend/.env
set +a
python backend/manage.py runworker
```

`createaccount` 安全提示输入密码，也可通过 `NEXUS_ACCOUNT_PASSWORD` 临时环境变量提供。没有硬编码默认账户或密码。`seed_demo` 只创建草稿；公共广场在管理员审批、发布前为空，健康检查返回 `degraded`，这是预期状态。

## API 接入

请求体与响应使用 JSON，完整接口定义见 [docs/api/contract.md](docs/api/contract.md)。浏览器客户端应通过自己的开发代理或部署网关，将 `/api` 同源转发到后端；代理保留原始 Host，并将实际访问域名加入 `DJANGO_ALLOWED_HOSTS`。后端不提供静态页面，也未开放跨域 Cookie 访问。

登录要求 `Origin` 或 `Referer` 与后端看到的协议、Host 完全同源。命令行客户端测试时显式传入 `Origin: http://127.0.0.1:8000`。登录返回 HttpOnly 会话 Cookie；所有已登录写操作要求 `X-CSRF-Token`。刷新页面调用 `/api/auth/me` 恢复 Token。注销会立即撤销服务端会话。

生成图谱、展开、复制、刷新快照必须发送 UUID `Idempotency-Key`。图谱编辑、展开、删除要求 `expected_version`。生成和刷新返回 `202` 与 `status_url`，客户端轮询任务；结束后读取 `result.graph_id` 或 `result.snapshot_id`。任务阶段来自实际处理步骤，离线演示和缓存命中可能很快完成。

首次公共内容上线的流程是：管理员读取 `/api/admin/snapshots`，预览草稿，携带 `expected_digest` 调用审批，再携带摘要及 `expected_active_snapshot_id: null` 调用发布。之后可复制公开图谱到私有仓库。更新公共内容时先 clone 或 collect 创建新草稿，编辑并审批后发布；已审批内容只读，历史公开版本可以回滚。

## 真实搜索与模型

在 API 与 worker 的共同环境中设置 `AI_PROVIDER=live`、`SEARCH_API_KEY`（Tavily）、`LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`。模型端点需兼容 OpenAI Chat Completions 的 JSON Schema 输出。密钥只留在服务端环境中。真实外部服务需要有效凭据与网络连通；测试全部使用离线数据或 mock。

搜索分两次取最多 40 条候选资料，按规范化 URL 和标题去重。显式来源最多 3 条，只接受 `SOURCE_ALLOWED_HOSTS` 中的精确域名、HTTPS 默认端口和公网 IP。每次跳转重新验证，连接固定到已校验 IP 并使用原域名做 TLS/SNI 校验，避免 DNS 重绑定。外部网页内容有大小、重定向次数和超时限制；不会读取二进制附件。

系统指令与外部资料分别传递，来源文本截断；明显嵌入指令被隔离。模型输出必须满足严格图谱结构，不能新增或篡改已提供的来源。引用校验保证结构和来源身份，不能证明模型每句话在语义上真实成立；公共内容仍需要人工预览审批。

`AI_DAILY_CALLS` 限制每账户每日未命中缓存的 AI 流程次数，`AI_MAX_CONCURRENT` 限制全局同时执行量。`AI_CALL_RESERVATION` 为每次流程的保守费用预留（搜索与模型合计），`AI_GLOBAL_DAILY_BUDGET` 为每日预留总额上限；失败也保留费用预留，避免超时导致重复收费风险。应按所用供应商价格、最大输入和输出调整预留额，实际账单仍以供应商为准，并在供应商端设置硬预算。计数以 UTC 日切分。`UsageQuota` 同时记录上游报告的 token 消耗。

## 数据与一致性

用户、仓库、图谱、快照、版本化主题、审批、任务、会话摘要、缓存、幂等记录、配额与审计分别建表。每张最多 80 节点的图谱作为经 Pydantic 验证的 JSON 聚合存储，保留图谱内来源 ID；所有编辑校验最终引用关系后原子保存。没有照搬原 FastAPI 目录和逐节点表，这是针对小型 SQLite 项目的实现选择。

SQLite 使用 WAL、20 秒锁等待和 `IMMEDIATE` 写事务。版本检查与保存、审批和发布指针切换、任务结果资源与任务成功状态均原子提交。搜索和模型 I/O 在写事务之外执行。数据库约束保证每用户最多一个未完成生成任务、全局最多一个未完成刷新任务、最多一个公开快照。建议只启动一个 worker。

私有查询总是同时验证资源 ID 和所有者；管理员也无法越过所有权限制。跨用户访问返回 404，图谱拒绝事件写入审计。分页游标经签名、24 小时过期，并绑定账户、接口、过滤条件与公共快照。幂等成功响应保存 24 小时，重放前重新认证并验证资源权限。

快照内容使用稳定 JSON 的 SHA-256 摘要，审批使用独立 HMAC 签名。审计记录具有 HMAC 链，API 无修改或删除接口。数据库管理员仍能删除整个数据库或末尾日志；需要更强审计保全时，将已验证的链尾或数据库备份保存到独立只读系统。

## 验证

已通过 Django 系统检查、迁移一致性检查及全部 38 个后端业务和安全测试。数据库迁移成功。可用以下命令重新验证。

```bash
DJANGO_DEBUG=true DJANGO_SETTINGS_MODULE=config.test_settings \
  python backend/manage.py test tests security_tests --verbosity 2
DJANGO_DEBUG=true python backend/manage.py makemigrations --check --dry-run
DJANGO_DEBUG=true python backend/manage.py check
python -m compileall -q backend security_tests
```

测试覆盖完整业务流程及 STRIDE 对抗场景，包括登录/注销、CSRF、私有权限、版本冲突、图谱原子回滚、幂等重放、真实队列处理、快照审批/发布/回滚、来源与边校验、提示词注入、SSRF、限流、配额和审计篡改。CI 安装依赖后执行检查及全部测试。`security_tests` 不对外部服务发送恶意载荷。

## 部署与运维

Ubuntu 小型服务器部署模板见 [deploy/systemd](deploy/systemd) 和 [deploy/nginx/nexus.conf](deploy/nginx/nexus.conf)。将代码放入 `/srv/nexus`，创建独立 `nexus` 系统用户及虚拟环境，安装依赖、迁移数据库、分配账户。私密 `/etc/nexus.env` 同时提供给 API 与 worker；配置强随机 `DJANGO_SECRET_KEY`、独立 `AUDIT_SIGNING_KEY`、`DJANGO_DEBUG=false`、正确域名及 `TRUST_PROXY=true`。空的数据库路径会使用默认文件，生产可显式设置 `/srv/nexus/backend/db.sqlite3`。替换 Nginx 域名和有效 TLS 证书后启用两个 systemd 服务。

```bash
python backend/manage.py check --deploy --fail-level WARNING
python backend/manage.py verify_audit
python backend/manage.py cleanup
```

生产 Cookie 默认 Secure，启用 HTTPS 重定向和 HSTS。只有可信反向代理应启用 `TRUST_PROXY`；代理必须覆盖转发协议头，Django 只监听环回地址。Nginx 和应用分别限流，健康检查不受业务限流影响。日志不要额外记录登录 body、Cookie、CSRF Token 或 API 密钥。

也可使用根目录 `compose.yaml`，先准备 `backend/.env`。初次运行先执行 `docker compose run --rm api python manage.py migrate` 和账户初始化，再 `docker compose up -d`。生产依然需要同源 TLS 反向代理；本地 Docker 演示应使用 `DJANGO_DEBUG=true`。

worker 异常退出后，重启会将超过 `JOB_TIMEOUT_SECONDS` 未更新的 running 任务标为失败，保留审计，再继续处理 queued 任务。任务保留七天（不少于约定的 24 小时）；周期性手动或系统定时运行 `cleanup`。进程在幂等预留后被强杀时，其未完成幂等键保留至过期，返回 `REQUEST_IN_PROGRESS`，避免不确定结果被重复执行；排查任务状态后，新业务操作应使用新键。

备份 SQLite 时使用 SQLite 在线备份 API，避免直接复制正在写入的单一数据库文件遗漏 WAL。公共快照回滚通过 API 执行，数据库整体恢复前停止 API 与 worker，并同时保留审计签名密钥。修改签名密钥会使旧审批和旧审计无法验证，需另行设计密钥轮换后再执行。
