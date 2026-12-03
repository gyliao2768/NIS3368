# NEXUS 前端

基于 React、TypeScript、Vite、React Flow 和 Dagre。包括公共主题浏览、知识图谱、私有仓库和管理员后台。

## 本地连接 Django

使用 Python 3.12，以及 Node.js 20.19+ 或 22.12+。以下三个 PowerShell 终端均从 `NIS3368` 根目录开始。

第一个终端启动 Django。首次使用测试数据库时运行迁移和两条建账号命令，并按提示设置密码。

```powershell
Set-Location .\backend
python -m pip install -r requirements.txt
$env:DJANGO_SETTINGS_MODULE = 'config.settings'
$env:DJANGO_DEBUG = 'true'
$env:AI_PROVIDER = 'demo'
$env:DATABASE_PATH = Join-Path $env:TEMP 'nexus-local-test.sqlite3'
python manage.py migrate
python manage.py createaccount localuser
python manage.py createaccount localadmin --admin
python manage.py runserver 127.0.0.1:8000
```

第二个终端启动后台 worker。它与 Django 使用同一个 SQLite 数据库，负责图谱生成和快照任务。

```powershell
Set-Location .\backend
$env:DJANGO_SETTINGS_MODULE = 'config.settings'
$env:DJANGO_DEBUG = 'true'
$env:AI_PROVIDER = 'demo'
$env:DATABASE_PATH = Join-Path $env:TEMP 'nexus-local-test.sqlite3'
python manage.py runworker
```

第三个终端启动 Vite。首次安装或依赖锁定文件变更时运行 `npm.cmd ci`。

```powershell
Set-Location .\frontend
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

打开 `http://127.0.0.1:5173`。浏览器请求同源 `/api`，由 Vite 代理至 `http://127.0.0.1:8000`。如果 Django 使用其他端口，在启动 Vite 前通过 `NEXUS_API_TARGET` 指定目标。Vite 保留原始 Host，供 Django 校验登录和写请求的 Origin。

1. 用 `localadmin` 登录，在管理后台启动采集，等待任务生成草稿，审批后发布。首次发布前公共首页为空，`/api/health` 返回 `degraded`。发布成功后首页出现主题。
2. 退出后用 `localuser` 登录，打开公共主题，将图谱复制到本人仓库。展开节点并编辑标题，刷新核对保存结果，再导出 JSON。
3. 在仓库提交一个生成任务。任务完成后打开图谱。一直显示等待处理时，检查 worker 与 Django 的 `DATABASE_PATH`。

`DJANGO_DEBUG=true` 用于本机。Django 的 `AI_PROVIDER=demo` 使用本地样例图谱，适合在无需模型密钥的情况下验证 API、会话和任务队列。

## 构建与部署

`npm.cmd run build` 生成 `dist/`。部署前端时，Web 服务器需要提供该目录的静态文件，将前端路由回退到 `dist/index.html`，并将 `/api` 转发给 Django。当前仓库中的 Nginx 示例只配置了 API 代理。

## 浏览器内演示

```powershell
npm.cmd run demo
```

普通账号 `demo`，管理员账号 `admin`，两者密码为 `nexus-demo`。这个模式在浏览器内模拟 API，演示账号和数据由当前浏览器管理。`npm.cmd run dev` 使用 Django 中创建的账号。正式模式下，公共 API 暂不可用时会显示离线公共快照。

## 验证

```powershell
npm.cmd test
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

也可通过 `PLAYWRIGHT_CHANNEL=msedge` 使用已安装的 Edge。端到端测试覆盖本地演示流程和正式请求层的离线降级。
