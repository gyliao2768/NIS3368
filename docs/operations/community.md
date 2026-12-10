# 历史运行说明（已被替代）

> 当前请使用[投稿审核方案运行说明](submissions.md)。以下内容记录上一版社区方案，不应再按旧接口验收。

# 社区图谱功能运行与验收

## 1. 使用入口

- 公共广场 `/` 默认展示社区作品；「管理员精选」保留原主题、快照与离线浏览。
- 私有图谱详情中的「发布到公共广场」会展示公开确认；已经发布过的图谱自动进入发布新版本流程。
- 社区详情展示作者、公开版本、节点、关系及来源。选择「Fork 到我的仓库」后进入独立私有图谱，可编辑、展开、删除和导出。
- 导航「我的发布」或 `/my-publications` 可更新、撤回作品；源私有图谱删除后仍可撤回。
- 管理后台的「社区作品」可预览公开内容、下架或恢复，须填写原因。

公开版本、源私有图谱和 Fork 是三份独立内容。作者编辑私有图谱不会自动公开；公开作品更新不会修改既有 Fork；撤回或下架阻止新的读取与 Fork，已保存的副本保留。

## 2. 本地启动与迁移

在仓库根目录激活已有 Python 环境，再按实际情况加载 `backend/.env`。真实环境文件包含密钥，不应提交或打印。

```bash
cd backend
set -a
. ./.env
set +a
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

另开终端启动前端：

```bash
cd frontend
npm run dev
```

用普通账号登录，通过现有的官方复制或私有生成得到一个图谱，再使用发布入口。新数据库没有账号时，使用既有 `python manage.py createaccount 用户名` 初始化；管理员添加 `--admin`。

本功能不需要后台 worker 即可发布和 Fork 已保存内容；AI 生成仍需要单独运行 `python manage.py runworker`。`npm run demo` 是浏览器本地演示模式，社区功能会明确显示不可用，需用 `npm run dev` 连接真实后端。

上线数据库先做一致性备份，再执行 0002、0003 迁移。0002 新增作品、公开版本和 Graph.fork_origin；0003 回填既有官方来源。旧私有图谱不会自动公开，旧快照不转换为社区作品。源图谱删除只清空作品内部来源外键，不删除公开内容。

## 3. 新增配置

| 环境变量 | 默认值 | 含义 |
| --- | --- | --- |
| PUBLICATION_RATE_LIMIT | 5 | 每用户每分钟首次发布与更新合计次数。 |
| FORK_RATE_LIMIT | 10 | 每用户每分钟社区 Fork 次数。 |
| MAX_PUBLICATION_REVISIONS | 200 | 每用户总公开版本数，包含已撤回和下架。 |
| MAX_PRIVATE_GRAPHS | 200 | 每用户私有图谱总量，官方复制、生成完成和社区 Fork 共用。 |

达到上限返回 429；读取、撤回和删除不受这些新增总量限制。所有新写接口还需现有会话、CSRF 和 Idempotency-Key。

## 4. 自动验证

后端功能、安全测试及迁移一致性：

```bash
cd backend
DJANGO_DEBUG=true DJANGO_SETTINGS_MODULE=config.test_settings python manage.py test tests security_tests
DJANGO_DEBUG=true python manage.py makemigrations --check --dry-run
```

前端：

```bash
cd frontend
npm run build
npm test
npm run test:e2e
```

默认 E2E 运行旧演示/代理用例，真实社区测试需要另外准备隔离后端；没有设置 COMMUNITY_E2E_URL 时，该条用例会明确跳过。

## 5. 真实 Django 浏览器闭环

所有以下命令从仓库根目录执行。选择空闲端口，测试数据必须使用一个不存在的新数据库文件；初始化脚本会拒绝覆盖已有数据库。

```bash
export COMMUNITY_E2E_DATABASE="$(mktemp -d)/community.sqlite3"
python frontend/tests/e2e/seed_community.py
DATABASE_PATH="$COMMUNITY_E2E_DATABASE" DJANGO_DEBUG=true AI_PROVIDER=demo \
  python backend/manage.py runserver 127.0.0.1:18867 --noreload
```

保持后端运行，在另一个终端从仓库根目录执行：

```bash
cd frontend
NEXUS_API_TARGET=http://127.0.0.1:18867 npm run dev -- --host 127.0.0.1 --port 5182 --strictPort
```

再开一个终端：

```bash
cd frontend
COMMUNITY_E2E_URL=http://127.0.0.1:5182 npm run test:e2e -- --workers=1
```

本机已安装 Chrome 时可以加 `PLAYWRIGHT_CHANNEL=chrome`，否则按 Playwright 安装 Chromium。可通过 COMMUNITY_E2E_PASSWORD 同时为初始化脚本和测试提供密码；默认账号只写入独立测试数据库，分别为 e2e-alice、e2e-bob 和 e2e-admin。

真实浏览器用例覆盖：A 发布 v1 → 访客发现 → B 登录 Fork → B 编辑并发布衍生作品 → A 原图不变 → A 主动发布 v2 → 查看历史 v1 → 作者撤回 → B 副本仍可编辑 → 管理员下架/恢复衍生作品 → 小屏布局。全部通过真实 Django 会话、CSRF 和 SQLite 执行，不以接口 Mock 代替本条闭环。

配套接口见[接口契约](../api/contract.md)及[功能增补说明](../design/社区图谱发布与Fork功能增补说明.md)。既有 UML 图片描述管理员精选基线，尚未重绘为完整社区流程。

## 6. 本次验证记录（2026-12-07）

- Django 功能与安全测试：54 项通过，其中新增 8 项社区集成测试，包含发布副本隔离、来源继承、授权、CSRF、幂等、可见性、配额、事务回滚和分页检查。
- 前端类型检查及生产构建通过；7 项单元测试通过。
- Playwright：8 条用例通过，包括 1 条真实 Django/SQLite 社区闭环、7 条既有回归用例；390 像素宽度无横向溢出。
- 数据库迁移一致性检查和 Django 生产配置检查通过；默认本地 `backend/db.sqlite3` 已在在线备份后应用迁移，原有资源数量保持一致，没有自动公开私有数据。其他 DATABASE_PATH 指向的数据库仍需在其运行环境执行 migrate。
- 本机 Homebrew Node 存在 simdjson 动态库缺失；本次构建和浏览器验证使用隔离的临时 Node 22 环境。运行前应确认 `node --version`、`npm --version` 可正常执行；项目未修改系统 Node。

这些是本地功能验证结果，不表示已部署到云服务器，也不替代多进程并发负载测试。
