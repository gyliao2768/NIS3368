# 投稿审核方案运行说明

当前方案为：私有图谱保存 → 提交固定副本 → 管理员单独审核 → 纳入候选快照 → 管理员编辑、审批和发布 → 访客浏览和复制。详见[接口说明](../api/submissions.md)。

## 页面入口

- 私有图谱「提交到公共广场」：提交时确认所选保存版本及披露内容，不会直接公开。
- 导航「投稿记录」：查看 pending、changes_requested、approved、rejected、included、审核意见和对应快照状态；每次重新提交都是新申请。
- 管理后台「投稿审核」：预览固定副本，批准、拒绝或要求修改；已批准项可纳入已有草稿，也可新建空白草稿。
- 管理后台「快照管理」：纳入后继续编辑主题，完成审批和发布。approved 或 included 本身不代表内容已经上线。
- 公共广场恢复原单一快照首页，复制到私有仓库仍是独立副本；无社区直发分区。

## 启动

激活项目 Python 环境后，在 backend 目录加载已有环境文件，再执行迁移；使用现有 DATABASE_PATH，避免误切到另一份空数据库：

```bash
cd backend
set -a
. ./.env
set +a
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

其他终端分别启动前端和需要的 AI worker：

```bash
cd frontend
npm run dev
```

```bash
cd backend
# 使用与 API 相同的环境和 DATABASE_PATH
python manage.py runworker
```

投稿、审核、新建空白草稿、纳入和发布均不需要真实模型调用。AI 生成仍使用原有 worker。浏览器 demo 模式继续展示原演示快照，投稿能力明确禁用。

当前本地启动实例使用 `/tmp/nis3368-local.sqlite3`、后端 8001、前端 5173；若手动重启这一实例，加载环境后再显式设置 DATABASE_PATH=/tmp/nis3368-local.sqlite3，并令前端 NEXUS_API_TARGET=http://127.0.0.1:8001。8000 可能运行的是备份项目，不要混用。

## 迁移

先做 SQLite 在线一致性备份，停止本项目旧版 Web/worker，再运行 migrate 和重启。0004 新增申请表和主题来源，0005 将旧 active 作品当前版本转为 pending。保留原账号、仓库、私有图谱、快照及旧社区历史；不自动批准旧作品。已撤回或下架作品不会重新进入待审队列。不要删除或改写 0001 至 0003 既有迁移。

新写入上限为 50 个节点，既有数据不裁剪。SUBMISSION_RATE_LIMIT 默认 5，MAX_SUBMISSIONS 默认 200。新变量可追加到既有环境文件，未配置时自动使用默认值。

## 验证

```bash
cd backend
DJANGO_DEBUG=true DJANGO_SETTINGS_MODULE=config.test_settings python manage.py test tests security_tests
DJANGO_DEBUG=true python manage.py makemigrations --check --dry-run
```

```bash
cd frontend
npm run build
npm test
npm run test:e2e
```

真实投稿 E2E 使用独立新数据库，初始化脚本会拒绝覆盖旧文件。以下命令从项目根目录执行，选择空闲端口：

```bash
export COMMUNITY_E2E_DATABASE="$(mktemp -d)/submissions.sqlite3"
python frontend/tests/e2e/seed_community.py
DJANGO_DEBUG=true AI_PROVIDER=demo DATABASE_PATH="$COMMUNITY_E2E_DATABASE" \
  python backend/manage.py runserver 127.0.0.1:18867 --noreload
```

另开终端启动测试前端，然后运行测试：

```bash
cd frontend
NEXUS_API_TARGET=http://127.0.0.1:18867 npm run dev -- --host 127.0.0.1 --port 5182 --strictPort
```

```bash
cd frontend
COMMUNITY_E2E_URL=http://127.0.0.1:5182 PLAYWRIGHT_CHANNEL=chrome npm run test:e2e -- --workers=1
```

未设置 COMMUNITY_E2E_URL 时，真实数据库用例明确跳过；变量名沿用前次测试配置以减少改动。COMMUNITY_E2E_PASSWORD 可覆盖仅用于隔离库的测试密码。默认系统 Node 如有动态库问题，需使用可正常执行的 Node 环境。本次使用本机已有独立 Node 22 进行验证。

## 本次实施验证（2026-12-07）

- 58 项后端功能与安全测试通过，其中包含 12 项新增投稿集成测试；覆盖完整发布回滚、重复投稿独立审核、摘要和状态冲突、归属与 CSRF、旧入口封闭、迁移与审计回滚。
- 前端类型检查、生产构建和 7 项单测通过；8 条浏览器用例通过，其中投稿闭环使用真实 Django 会话和隔离 SQLite，没有 Mock 新业务。
- 数据迁移一致性、生产配置检查和 Markdown 链接检查通过。
- 当前运行库 `/tmp/nis3368-local.sqlite3` 已在一致性备份后升级；账号、仓库、私有图谱、公共快照与旧社区历史数量保持一致，私有图谱全部内容的指纹未变化。一条旧 active 作品转为 pending，不再通过旧入口公开。
- 已重启本项目 API、worker 和前端；5173 首页、健康检查及公开主题接口均为 200，旧社区接口为 404，未登录投稿/审核接口为 401。

运行库历史审计链存在升级前已经发生的签名校验异常，在升级前备份中可复现同一记录。已保留原日志和备份，没有重签或改写历史证据；本次功能测试在干净测试库验证审计签名及事务回滚。历史审计链异常需单独调查，不应把本次测试通过解释为该运行库历史链已修复。
