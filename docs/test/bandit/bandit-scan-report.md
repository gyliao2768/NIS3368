# NEXUS 后端 Bandit 静态扫描报告（12.15 初扫与 12.17 版本复查）

**复查结论**　低风险告警由 6 条增至 28 条，新增的 22 条全部来自注册测试中的固定口令。两个版本均无中、高风险告警。逐条复核后，建议修复开发环境固定密钥 1 项，保留测试数据 26 条，另有 1 条空 CSRF 令牌告警判定为误报。

## 一、测试目标与范围

依据《测试计划》第 4.3 节，本次检查覆盖 `backend` 下的 Django 配置、业务模块、数据库迁移和测试代码。扫描保留全部风险等级，并记录每条告警的位置、触发原因和处置意见，作为后续复扫的比较依据。

| 项目 | 本次记录 |
|---|---|
| 代码版本 | `main` 分支，初扫 `c2aedd0`，版本复查 `0f19f41` |
| 执行环境 | Windows 64 位、PowerShell、Python 3.12.4 |
| 扫描工具 | Bandit 1.9.4 |
| JSON 生成时间 | 初扫 12 月 15 日，复查 12 月 17 日 |

![图 1　PowerShell 中的 Bandit、Python 版本与 Git 提交记录](assets/fig-1.png)

*图 1a　初扫时的工具版本和提交 c2aedd0。*

![图 1b　版本复查环境](assets/fig-1b.png)

*图 1b　复查时本地 main 与 origin/main 均指向 0f19f41，提交内容为新增用户注册和管理员审核。*

## 二、扫描方法与证据

Bandit 解析 Python 源代码的抽象语法树，按规则标记可能存在风险的写法。复核时结合代码所在模块、执行条件和测试断言，判断告警是否需要修改。扫描过程无需启动 Web 服务。

以下命令在仓库根目录 `NIS3368` 下执行。项目虚拟环境位于 `.venv`，本机的 Bandit 及其依赖安装在 `tmp\bandit-tools`。

```powershell
$env:PYTHONPATH = (Resolve-Path .\tmp\bandit-tools).Path
$env:PYTHONUTF8 = "1"
.\.venv\Scripts\python.exe -m bandit --version
git log -1 --oneline
.\.venv\Scripts\python.exe -m bandit -r backend
$commit = git rev-parse --short HEAD
.\.venv\Scripts\python.exe -m bandit -r backend -f html -o ".\tmp\bandit-$commit.html"
.\.venv\Scripts\python.exe -m bandit -r backend -f json -o ".\tmp\bandit-$commit.json"
```

归档时保留初扫文件名 `bandit-before`。从报告所在目录运行以下命令，按文件、规则、行号和严重程度比较两份 JSON，同一行的多条告警分别计数。再根据列偏移和 HTML 上下文核对具体字段。

```powershell
$old = Get-Content -Raw -Encoding UTF8 .\assets\bandit-before.json | ConvertFrom-Json
$new = Get-Content -Raw -Encoding UTF8 .\assets\bandit-0f19f41.json | ConvertFrom-Json
$diff = Compare-Object -ReferenceObject @($old.results) -DifferenceObject @($new.results) -Property filename,test_id,line_number,issue_severity
$diff | Group-Object filename,test_id,issue_severity,SideIndicator | Format-Table Count,Name -AutoSize
```

| 扫描阶段 | 原始数据 | 告警上下文 | 人工复核 |
|---|---|---|---|
| 初扫 `c2aedd0` | [JSON](assets/bandit-before.json) | [HTML](assets/bandit-before.html) | [6 条明细](assets/bandit-review-c2aedd0.csv) |
| 复查 `0f19f41` | [JSON](assets/bandit-0f19f41.json) | [HTML](assets/bandit-0f19f41.html) | [28 条明细](assets/bandit-review-0f19f41.csv) |

## 三、初扫与版本复查结果

| 指标 | 初扫 c2aedd0 | 复查 0f19f41 | 变化 |
|---|---:|---:|---:|
| Python 文件数 | 49 | 50 | +1 |
| 代码行数 | 3,235 | 3,572 | +337 |
| 高风险 | 0 | 0 | 0 |
| 中风险 | 0 | 0 | 0 |
| 低风险 | 6 | 28 | +22 |
| B105 疑似硬编码口令字符串 | 2 | 24 | +22 |
| B106 函数实参中的疑似硬编码口令 | 4 | 4 | 0 |
| 扫描错误 | 0 | 0 | 0 |

两次扫描均无因 `#nosec` 跳过的代码行。所有告警的置信度均为中等。表中的规则统计和风险统计描述同一批告警。

![图 2a　初扫终端统计](assets/fig-2.png)

*图 2a　初扫覆盖 3,235 行代码，检出 6 条低风险告警。*

![图 2b　版本复查终端统计](assets/fig-2b.png)

*图 2b　复查覆盖 3,572 行代码，检出 28 条低风险告警，跳过文件数为 0。*

初扫的 6 条告警在复查中均可逐条对应。下表沿用初扫编号，新增记录按文件中的出现顺序编号为 7～28，路径相对于 `backend/`。

| 编号 | 规则 | 文件及行号 | 触发位置 | 复核意见 |
|---|---|---|---|---|
| 1 | B105 | `config/settings.py:12` | 开发环境的默认 `SECRET_KEY` | 建议修复 |
| 2 | B106 | `tests/common.py:15` | 创建普通测试用户 alice | 保留测试数据 |
| 3 | B106 | `tests/common.py:16` | 创建另一名测试用户 bob | 保留测试数据 |
| 4 | B106 | `tests/common.py:17` | 创建测试管理员 admin | 保留测试数据 |
| 5 | B105 | `tests/common.py:32` | 模拟登录时提交测试口令 | 保留测试数据 |
| 6 | B106 | `tests/test_submissions.py:174` | 审核请求显式传入空 CSRF 令牌 | 误报，保留用例 |
| 7～28 | B105 | `tests/test_registration.py`，共 12 行 | 注册、确认口令及登录输入 | 保留测试数据 |

## 四、人工复核与处置建议

### 4.1 开发环境使用固定密钥（编号 1）

`settings.py` 第 7～12 行优先读取环境变量 `DJANGO_SECRET_KEY`。初扫时，为确认固定值在什么条件下生效，分别切换调试模式和密钥配置，单独加载 Django 配置文件，得到以下结果。

| `DJANGO_DEBUG` | 提供非空 `DJANGO_SECRET_KEY` | 实际加载结果 |
|---|---|---|
| 关闭 | 否 | 抛出 `ImproperlyConfigured`，拒绝加载 |
| 关闭 | 是 | 使用环境变量提供的密钥 |
| 开启 | 否 | **使用源码中预设的固定密钥** |
| 开启 | 是 | 使用环境变量提供的密钥 |

仅在开启调试且缺少密钥时，多个开发实例才会使用同一个公开在源码中的默认值。第 73 行还允许 `AUDIT_SIGNING_KEY` 在缺失时复用 `SECRET_KEY`，因此该配置也可能影响审计签名。关闭调试时，配置会拒绝在缺少密钥的情况下加载。

**建议修复。** 删除源码中的固定默认值，由本地初始化脚本为每个环境生成并保存独立密钥，启动时通过环境变量传入。缺少密钥时给出明确的配置提示。修复后重新验证上述四种组合，重点确认开启调试且未提供密钥时的行为。

![图 3　HTML 报告中的开发密钥和两条普通用户口令告警](assets/fig-3.png)

*图 3　编号 1～3。配置文件中的固定值和创建测试用户时传入的口令需要分别判断。*

### 4.2 测试账号使用固定口令（编号 2～5）

`tests/common.py` 第 15～17 行创建两个普通用户和一个管理员，第 32 行的 `sign_in` 使用对应口令模拟登录。四条告警来自同一组测试数据，分别覆盖账号初始化和登录两个环节。

**建议保留。** 固定口令用于让自动化测试重复建立相同的登录条件。复核时将这四条记录为测试数据，复扫仍保留测试目录，便于比较前后结果。

### 4.3 空 CSRF 令牌触发误报（编号 6）

`tests/test_submissions.py` 第 174 行显式传入空的 `HTTP_X_CSRF_TOKEN`，并断言审核请求应返回 HTTP 403。空字符串是该用例为验证缺少令牌时的拒绝行为而构造的输入。这里的 403 是测试代码中的预期值，本次静态扫描未执行该请求。

**判定为误报，保留用例。** 删除空值会改变测试条件，影响对缺少 CSRF 令牌场景的覆盖。

![图 4　HTML 报告中的管理员口令、模拟登录及空 CSRF 令牌告警](assets/fig-4.png)

*图 4　编号 4～6。最后一条告警的代码上下文同时显示了空令牌和 403 断言。*

### 4.4 注册测试中的固定口令（编号 7～28）

新增的 `tests/test_registration.py` 使用固定输入验证注册信息校验、管理员审批前后的登录行为及注册频率限制。Bandit 对同一行的不同口令字段分别记录告警，因此 12 行测试代码共触发 22 条 B105。

| 用途 | 行号 | 计数依据 | 告警数 |
|---|---|---|---:|
| 注册请求 | 15、20、23、26、29、34、55、82、94、96 | 每行各有一个 `password` 和一个 `password_confirm` | 20 |
| 登录请求 | 47、74 | 每行一个 `password` | 2 |

![图 5　注册测试第 15 行的两条 B105 告警](assets/fig-5.png)

*图 5　第 15 行的两条告警分别对应密码与确认密码。JSON 中的列偏移为 39 和 75，可用于区分两条记录。*

![图 6　按文件、规则、严重程度和变化方向汇总的差异](assets/fig-6.png)

*图 6　对比结果只有一组新增记录（`=>`），全部为注册测试文件中的低风险 B105。初扫告警没有消失。*

**建议保留这 22 条测试输入。** 测试用例需要控制口令强度、两次输入是否一致及审批前后的登录条件。复查中，配置和业务模块均未新增告警。

### 4.5 阶段结论

两次扫描均达到《测试计划》中高风险告警为零的要求。复查的 28 条告警中，26 条属于测试数据，1 条为空 CSRF 令牌误报，**仍需处理 1 项开发环境固定密钥配置**。12 月 17 日的扫描用于检查功能更新带来的变化。待密钥修复合入后，再验证第 4.1 节所列四种配置组合，按相同范围复扫，并将实测结果填入《测试报告》第 4.2 节。
