# 天工助手（tiangong-assistant）

基于 RAG 的 OneNote 个人知识库微信小程序，并在同一 master 上整合了每日一言/收藏、基金追踪、License 管理后台。所有功能都按 `miniprogram/` 单一小程序根组织；不引入旧分支的第二套根级 `app.js`。

> 版本：v2.0.0（2026-12-21 整合）  
> 定位：个人单用户部署。云函数使用 `SINGLE_USER_OPENID` 白名单隔离；若要公开给多个微信用户，需要完整的 owner 多租户改造与独立安全评审。

## 功能

### OneNote RAG 知识库
- Microsoft Graph 设备码授权 → 前端轮询 → 自动保存连接状态（需在设置页完成授权）
- OneNote 笔记本 / 分区 / 页面浏览，按页面增量同步（比对 `lastModifiedDateTime`），跟随 `@odata.nextLink` 分页
- HTML 清洗、约 500 字分块 + 50 字重叠，OpenAI 兼容 Embedding（默认 `text-embedding-3-small`，1536 维）→ Supabase pgvector
- DeepSeek Chat（默认 `deepseek-flash`）仅依据召回笔记回答；模型输出 `cited_ids`，来源只展示实际引用的片段
- 支持多轮上下文（最近 8 条 user/assistant 消息）、点赞/点踩、失败重试
- 逐笔记本同步开关：只同步勾选的笔记本，选择保存在本机
- 首页显示知识片段数、上次同步时间、OneNote 连接状态和最近提问

### 每日一言与收藏
- 每日一言来自 `v1.hitokoto.cn`（首页 → 每日一言）
- 本机收藏金句、复制、删除和清空；首页 → 我的收藏

### 基金追踪
- 自选基金搜索、添加、删除、持仓编辑、净值走势（7天到全部区间）
- 同一估值口径（`hasReplace` 时用当日官方净值 `dwjz`，否则用估值 `gsz`）计算市值、持仓收益和今日收益；行情失败显式标记缺失，不把失败当 0
- 净值/搜索请求序列保护，旧响应不覆盖新页面；节假日缓存按年失效，请求不阻塞首屏
- 数据来自公开行情接口，仅供参考，不构成投资建议

### License 管理后台
- 管理员登录、待审批请求、授权码列表、激活日志、审批历史、离线授权
- 管理入口只在“设置 → License 管理”出现，不占用 Tab；管理员 token **仅保存在本机内存**，不写 storage，退出/重启/401 后重新登录
- 删除/吊销对 HTTP 2xx 中的 `{success:false}` 也会显示失败
- 离线授权文件在手机端复制 JSON 文本保存，不依赖仅在 PC 可用的 `saveFileToDisk`

### 隐私与安全
- 首次启动进入隐私政策（同意 / 不同意退出）；隐私文本列出实际第三方：Microsoft Graph、微信云开发、Supabase、OpenAI 或自定义 Embedding、DeepSeek、一言、东方财富/天天基金、`x2rr.github.io`、`mylicense.up.railway.app`
- 所有 10 个云函数都先验证 `SINGLE_USER_OPENID`；留空时 fail closed（所有人拒绝）
- Supabase RLS 收紧：`PUBLIC`/`anon`/`authenticated` 全部撤销 `note_chunks` 权限，不再建 `USING(true)` 的 PUBLIC policy；RPC 只授予 `service_role`
- 不提交真实密钥；`.env.example` 全为占位

## 目录

```
tiangong-assistant/
├── miniprogram/                 # 唯一小程序根
│   ├── pages/{index,chat,notes,note-detail,sync,settings}
│   ├── pages/{quote,favorites,privacy}
│   ├── pages/finance/{index,add,detail,edit}
│   ├── pages/admin/{index,login,requests,licenses,logs,history,offline}
│   ├── components/quote-card
│   └── utils/{api,storage,format,config,request,license-api,base64,fund-api,fund-model,trade-date,canvas-chart}.js
├── cloudfunctions/              # 10 个云函数；每个目录都有 auth.js 与 package.json
│   ├── askQuestion/ syncNotes/ getKnowledgeBaseStats/
│   ├── authDeviceCode/ authPollToken/ clearKnowledgeBase/
│   └── getNotebooks/ getPages/ getPageDetail/ getSyncLogs/
├── supabase/migrations/{001_init,002_rpc,003_security_and_chunks}.sql
├── tests/                       # Node 内置 node:test 单测/契约/页面 mock 测试
├── project.config.json          # 根项目：miniprogramRoot/cloudfunctionRoot
├── upload-notes.js              # Markdown 手动导入
├── upload-notes-demo.js         # 仅演示流程，不联网
└── docs/setup-guide.md
```

## 部署（最小步骤）

完整步骤见 [部署指南](docs/setup-guide.md)。

1. 安装 Node.js 18+。在仓库根执行 `npm install`。
2. 在 Supabase 新项目 SQL Editor 依次执行 `supabase/migrations/001_init.sql`、`002_rpc.sql`、`003_security_and_chunks.sql`。已部署过的旧项目升级时先执行 `003_security_and_chunks.sql`，再重新执行更新后的 `002_rpc.sql`；003 会删除没有 owner 的旧 chunks，旧云数据库集合中的无 owner 文档请按部署指南清空并重新授权/同步。
3. 微信开发者工具打开仓库根目录（不是仅 `miniprogram/`），确认读取根 `project.config.json`，填入你的 AppID（当前为项目 AppID）和 `miniprogram/utils/config.js` 的 `cloudEnv`。
4. 在微信云开发控制台 → 数据库**创建四个集合**：`auth_state`、`ms_graph_token`、`note_metadata`、`sync_logs`，权限设为仅云函数/管理端可读写（全新云环境缺集会报 `-502005`）。然后为每个云函数配置环境变量（见下表），上传并部署全部云函数；每个函数需要安装依赖（目录内 `package.json` 已声明 `wx-server-sdk`，可用开发者工具“云端安装依赖”或目录内 `npm install`）。确保云函数运行时为 Node.js 18+（代码使用全局 `fetch`）。
5. 配置 Azure 应用：设备码授权需要启用“允许公共客户端流”（或按机密客户端填写 `AZURE_CLIENT_SECRET`）；API 权限添加委托的 `Notes.Read`。小程序端先完成设置 → OneNote 授权。
6. 在微信公众平台 → 开发管理 → 开发设置 → 服务器域名，添加 request 合法域名：`https://v1.hitokoto.cn`、`https://mylicense.up.railway.app`、`https://fundsuggest.eastmoney.com`、`https://fundgz.1234567.com.cn`、`https://fund.eastmoney.com`、`https://x2rr.github.io`。不要关闭 `urlCheck`。
7. 运行 `npm test` 与 `npm run validate`；真机做一次冷启动：同意隐私 → 授权 OneNote → 选择笔记本同步 → 笔记浏览 → 问答 → 每日一言收藏 → 基金添加 → License 管理入口。

### 云函数环境变量

| 变量 | 用途 |
|---|---|
| `SINGLE_USER_OPENID` | **必填**；允许调用云函数的微信 OPENID（逗号分隔多个）。不填则所有云函数拒绝访问 |
| `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` | Supabase 项目地址与 service_role key（仅服务端环境） |
| `OPENAI_API_KEY` 或 `EMBEDDING_API_KEY` | Embedding 服务 key；默认 OpenAI |
| `EMBEDDING_API_URL` / `EMBEDDING_MODEL` / `EMBEDDING_DIMENSIONS` | 默认 `https://api.openai.com/v1/embeddings` / `text-embedding-3-small` / `1536`；修改模型必须同步迁移向量列维度 |
| `DEEPSEEK_API_KEY` / `DEEPSEEK_CHAT_MODEL` / `DEEPSEEK_CHAT_URL` | DeepSeek Chat；默认模型 `deepseek-flash`，默认 URL `https://api.deepseek.com/chat/completions` |
| `AZURE_CLIENT_ID` / `AZURE_TENANT_ID` / `AZURE_CLIENT_SECRET` | Azure 应用；tenant 默认 `common`，公共客户端可不填 secret |

### 手动导入

```bash
npm install
cp .env.example .env.local   # 填入真实值，不要把 .env.local 提交
node upload-notes.js /path/to/markdown-notes
```

导入使用与同步相同的 Embedding 配置、owner 字段和事务 RPC；一个文件超过 50 个分块也会一次完整替换，不会被分批删除。详见 [导入说明](README-导入笔记.md)。

## 测试

```bash
npm test          # Node 内置测试：云函数纯逻辑、内存模拟、页面状态机、静态契约
npm run validate  # 页面四件套 / require / JSON / 关键安全断言
```

没有真实密钥时不会访问外部服务；联网 smoke 需部署后另行执行。测试覆盖与设计取舍见 `tests/README.md` 和 `docs/superpowers/plans/2026-12-21-master-full-suite.md`。

## 已知边界

- 没有实现后台定时同步；首次全量同步和手动同步仍需用户打开“同步”Tab 触发。手动导入是一次性脚本。
- 未接入图片/OCR、语音、多模态；OneNote 只同步文本（链接和标题保留）。
- 基金行情来自非官方公开接口，可用性与字段可能随第三方变化；不构成投资建议。
- License 管理依赖外部 `mylicense.up.railway.app`，其鉴权、TTL、限流由外部服务决定；仓库无法验证。
- 单用户 allowlist 是当前安全模型；要支持多个微信用户请按 owner 重构所有存储与 RPC，而不是放开空 allowlist。

## License

MIT. See [LICENSE](LICENSE).
