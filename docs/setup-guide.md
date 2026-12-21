# 天工助手 v2.0 部署指南

> 这是一套个人单用户部署。云函数所有入口都要求 `SINGLE_USER_OPENID` 白名单；未配置时默认拒绝。

## 前置条件

- Windows/macOS/Linux + Node.js 18 以上（仓库脚本与云函数使用全局 `fetch`）
- 微信开发者工具（最新版）与已验证的小程序账号
- Supabase 项目（保存笔记向量）
- DeepSeek 开放平台 API Key（Chat）
- OpenAI 或任意 OpenAI 兼容 Embedding 服务的 API Key（默认 OpenAI `text-embedding-3-small`，1536 维）
- Microsoft Azure 应用注册（OneNote 授权）
- 可选：`mylicense.up.railway.app` 管理员账号（License 管理后台依赖外部服务）

## 1. Supabase

1. 新建 Supabase 项目，记下 Project URL 与 **service_role** key（只在服务端环境变量中使用，不放进小程序代码）。
2. 全新的 Supabase 项目在 SQL Editor **按顺序**执行：
   - `supabase/migrations/001_init.sql`
   - `supabase/migrations/002_rpc.sql`
   - `supabase/migrations/003_security_and_chunks.sql`
3. 已有旧版项目的升级：先执行 `003_security_and_chunks.sql`（补列、清理无 owner 的旧向量并收紧权限），再重新执行更新后的 `002_rpc.sql`（新的 owner 参数与事务替换函数）。003 会：
   - 增加 `owner_openid`、`chunk_index`、`notebook_id`、`section_id`；
   - 撤销 `PUBLIC`、`anon`、`authenticated` 对 `note_chunks` 的全部表权限，删除旧 `USING(true)` policy；
   - 删除 `owner_openid = ''` 的旧 chunks（它们没有可信 owner，升级后必须重新同步）。
   - 重编号剩余 chunks 并建立 `(owner_openid,page_id,chunk_index)` 唯一索引。
   同时请到微信云开发控制台清空旧版本写入的无 owner 文档：`auth_state`、`ms_graph_token`、`note_metadata`、`sync_logs`（**只清空旧的无 owner 文档或整个集合**；升级后这些集合会由新流程重新写入）。否则旧笔记正文/旧令牌可能仍留在云数据库。
4. 验证 RLS：匿名 key 直接查询 `note_chunks` 应被拒绝；service_role 才能经 PostgREST/RPC 访问。

## 2. 微信开发者工具与云函数

1. 用微信开发者工具打开**仓库根目录**，根 `project.config.json` 已配置：
   - `miniprogramRoot: "miniprogram/"`
   - `cloudfunctionRoot: "cloudfunctions/"`
   不要仅打开 `miniprogram/` 子目录（那样看不到云函数）；也不要沿用旧分支的根级 `app.js`。
2. 把 `miniprogram/utils/config.js` 的 `cloudEnv` 改成你的云环境 ID（占位 `your-cloud-env-id` 会导致云调用失败）；`appid` 已写入项目配置，可按需改成自己的。
3. 在云开发控制台 → 数据库，**先手动创建四个集合**：`auth_state`、`ms_graph_token`、`note_metadata`、`sync_logs`（新云环境不会自动创建集合，缺集会报 `-502005` 使授权/同步失败）。把集合权限设为“仅管理端可读写/仅云函数可访问”，不要让小程序客户端直接读写。
4. 在云开发控制台为**每个云函数目录**安装依赖并上传部署。每个函数目录含 `package.json`（`wx-server-sdk`）和 `auth.js`；在开发者工具右键函数选择“上传并部署：云端安装依赖”，或在该目录 `npm install`。代码需要 **Node.js 18+** 运行时（请在云开发函数配置中选择/确认）。
5. 在云开发控制台 → 云函数 → 环境变量（所有需要访问外部服务的函数都配置同一组值）：

| 变量 | 示例/说明 |
|---|---|
| `SINGLE_USER_OPENID` | 你自己的微信 OPENID；多个用英文逗号分隔。**不填则全部 403** |
| `SUPABASE_URL` | `https://xxxx.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Supabase service_role key |
| `OPENAI_API_KEY` | OpenAI key（或使用 `EMBEDDING_API_KEY`） |
| `EMBEDDING_API_URL` | 默认 `https://api.openai.com/v1/embeddings` |
| `EMBEDDING_MODEL` | 默认 `text-embedding-3-small`；变更模型必须相应变更 SQL 向量维度 |
| `EMBEDDING_DIMENSIONS` | 默认 `1536` |
| `DEEPSEEK_API_KEY` | DeepSeek key |
| `DEEPSEEK_CHAT_MODEL` | 默认 `deepseek-flash`（可用 `deepseek-v4-pro`） |
| `DEEPSEEK_CHAT_URL` | 默认 `https://api.deepseek.com/chat/completions` |
| `AZURE_CLIENT_ID` | Azure 应用客户端 ID |
| `AZURE_TENANT_ID` | 默认 `common` |
| `AZURE_CLIENT_SECRET` | 公共客户端留空；机密客户端按 Azure 注册填写 |

> 如何获取 OPENID：在云开发控制台查看云函数调用日志里的 `OPENID`，或开发阶段先临时通过微信云开发 `getWXContext()` 打印一次（不要把日志/真实 OPENID 提交到仓库）。把 `SINGLE_USER_OPENID` 配好前，所有云函数返回 403 属于预期保护。

6. 小程序端 `miniprogram/utils/config.js` 的 `cloudEnv` 要与云环境一致；`wx.cloud.init` 在 `app.js` 启动时调用。

## 3. Microsoft Azure（OneNote）

1. Azure Portal → 应用注册 → 新注册；受支持账户类型选择适合你的组织/个人账号。
2. 记下 Application (client) ID，填入 `AZURE_CLIENT_ID`；租户 ID 可填 `AZURE_TENANT_ID`（默认 `common`）。
3. API 权限 → Microsoft Graph → 委托的权限 → 添加 `Notes.Read`（以及 `offline_access` 作为 OAuth scope 的一部分由代码请求）；必要时管理员同意。
4. 设备码流：如果使用机密客户端/Web 注册，请配置 `AZURE_CLIENT_SECRET` 并保证允许相应授权；若使用公共客户端，启用“允许公共客户端流”并让 secret 留空。代码会在有 secret 时发送它。
5. 在小程序 **设置 → OneNote 授权** 点击后，浏览器打开验证地址并输入设备码；返回小程序后前端会自动轮询，直到显示已连接。若授权失败，检查云函数日志与 Azure 配置再重试。

## 4. 小程序服务器域名与隐私

在微信公众平台 → 开发管理 → 开发设置 → 服务器域名（request 合法域名）加入：

- `https://v1.hitokoto.cn`
- `https://mylicense.up.railway.app`
- `https://fundsuggest.eastmoney.com`
- `https://fundgz.1234567.com.cn`
- `https://fund.eastmoney.com`
- `https://x2rr.github.io`（交易日节假日表；可改为自有 HTTPS JSON 并更新 `utils/config.js` 的 `holidayUrl`）

保持 `project.config.json` / `miniprogram/project.config.json` 的 `urlCheck: true`，不要靠关闭域名校验部署。首次启动会进入隐私页；请按你实际使用/部署的模式核对隐私文本与第三方数据流。

云函数调用外部服务（DeepSeek、OpenAI、Microsoft、Supabase）在云端发请求，不是小程序 request 域名；若你的云环境有额外出网白名单，请把对应域名加入。

## 5. 手动导入 Markdown（可选）

```bash
npm install
cp .env.example .env.local  # 填真实值；不要提交
node upload-notes.js /path/to/markdown-folder
```

必须设置 `SUPABASE_URL`、`SUPABASE_SERVICE_KEY`、`SINGLE_USER_OPENID`、`OPENAI_API_KEY`（或 `EMBEDDING_API_KEY`）。导入脚本使用同一个事务 RPC `replace_note_chunks`，超过 50 个分块的文件不会分批误删。导入完成后在小程序首页查看统计/提问验证。

## 6. 验证清单（部署后必须做）

1. `npm test` 与 `npm run validate` 全部通过。
2. 新用户冷启动：隐私同意 → OneNote 授权轮询 → 已连接 → 选择 1 个笔记本同步 → 查看日志 success / totalChunks>0 → 笔记列表可展开/详情可打开 → 提问返回答案且来源只列实际引用片段。
3. 同步一个 >20 页的分区（不应只在第 20 页截断），再修改一页并同步（应显示更新 1 页，未改页不重复计费）。
4. 取消勾选一个笔记本，确认同步只请求选中的 notebook；取消后刷新页面选择仍在。
5. 断网/失败：基金页显示“行情暂不可用/汇总暂不可用”，不显示 0；同步部分错误显示“同步部分完成”且不写最后成功时间；清空时 Supabase 失败会报错。
6. 非 allowlist 的微信用户调用云函数应得到 403；anon key 直接访问 note_chunks 应失败。
7. License 管理：登录成功后可查看审批/授权；重启小程序后需重新登录；手机端“复制许可证文件”可粘贴为 JSON。

## 7. 已知边界

- 后台定时同步未实现（没有 triggers 配置）；不要写成每天 03:00 自动运行。
- 预览/体验版也要配置域名与云函数环境变量；不要关闭 `urlCheck`。
- `mylicense.up.railway.app` 是外部服务，仓库不含其服务端实现，接口鉴权与令牌有效期无法在此验证。
