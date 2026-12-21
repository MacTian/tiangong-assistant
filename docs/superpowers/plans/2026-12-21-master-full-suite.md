# 天工助手 master 全功能整合实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 执行方式：Native（用户已明确要求直接在 master 上落地并修复审核报告全部问题）。

**Goal:** 让 `master` 同时拥有 OneNote RAG、WIP UI、每日一言/收藏/License 管理、基金追踪，并修复 2026-12-21 审核报告中的已确认问题。

**Architecture:** 以 RAG 小程序的 `miniprogram/` 目录为唯一小程序根，将旧分支页面按原相对结构迁入 `miniprogram/pages/` 和 `miniprogram/utils/`，入口放到首页的“生活与工具”卡片和设置页，不增加超过微信上限的 Tab。聊天、同步、认证、导入与基金模块把纯逻辑抽到可测试模块（`lib.js`、`fund-model` 等），页面与云函数只做编排；云函数统一用 `SINGLE_USER_OPENID` allowlist 与 owner 字段隔离。外部模型配置统一环境化：Chat 默认 `deepseek-flash`，Embedding 默认 OpenAI `text-embedding-3-small`（1536 维）。

**Tech Stack:** 原生微信小程序（JS/WXML/WXSS）、微信云函数（Node.js、wx-server-sdk）、Supabase Postgres + pgvector、Microsoft Graph、DeepSeek Chat、OpenAI-compatible Embedding、Node 内置 `node:test`（无额外单测依赖）。

**Spec:** 本仓 `docs/superpowers/specs/2026-05-04-tiangong-assistant-design.md`（作为目标能力背景）与 `C:/Users/mtian/Documents/deepseek-harness/default-workspace/tiangong-assistant_全面深入审核报告_2026-12-21.md`（缺陷清单，修复验收的权威清单）。

## Global Constraints

- 不合并 `dev` / `dev-finance` 的旧根级源码树；只把需要的功能按新结构重写/迁入 `miniprogram/`，不引入第二套根级小程序。
- 云函数必须带 `package.json`（`wx-server-sdk`），对外部输入做检查；全部云函数默认拒绝未在 `SINGLE_USER_OPENID` 中的调用者。
- 任何 key/token 不入库；`.env.example` 只放占位；`project.private.config.json` 不提交。
- 默认 `urlCheck: true`；不允许用关闭域名校验作为部署方案。
- 不保留已确认缺陷：DeepSeek embedding 404、`deepseek-chat`、HTML `res.json()`、未轮询授权、无 `OPENID` 隔离、RLS `USING(true)` 对 PUBLIC、RPC 任意回退、笔记 DTO 错位、`notebookIds` 无效、批处理删前批、未分页/未增量/未删陈旧、清空不检查、无 stats 云函数、聊天并发/反馈/宽度/滚动问题、旧分支隐私与基金数值问题。
- 用户可见数据源必须与实际一致；README/设计文档中的“自动同步/定时触发器”等若未实现则不宣称。

## Review Focus

1. 冷启动新用户：无授权 → 设备码 → 轮询 → connected → 选笔记本 → 同步；空/占位配置时必须 fail closed 而非假成功。
2. 高风险输入：OneNote HTML 夹带脚本/实体/长中文无空格、下一页 `@odata.nextLink`、>100 个微信数据库行、>50 个 chunk 的单页。
3. 数据一致性：删除/插入部分失败、清空时 Supabase 失败、RPC 失败、未同步完成的旧页清理。
4. 安全：非 allowlist OPENID、数据库 anon key 仍保留默认 GRANT、token 落到 storage、旧分支管理后台暴露、隐私声明漏数据流。
5. 旧功能迁移：所有 `/pages/...` 路由可达、require 相对路径正确、4 个原有 Tab 不超微信上限、旧 Tab 图标/样式不冲突。

---

### Task 1: 合并基线 + 测试脚手架

**Files:**
- Create: `package.json`, `tests/README.md`, `tests/helpers/*`
- Modify: `.gitignore`
- Keep backup: `.../_tiangong_review/backup/tiangong-assistant-all-refs-before-unification.bundle`

**Interfaces:** `npm test` runs Node built-in test runner over `tests/`; tests can require `miniprogram/utils/*` and `cloudfunctions/*/lib.js` without installing `wx-server-sdk`.

- [ ] 已完成：备份全部 6 个 refs、`master` fast-forward 到 WIP `3b63dfa`、创建 `feat/master-full-suite` 分支。
- [ ] 写一个最小测试（可先指向将要建立的 helper）并验证当前失败；搭好 `package.json` 的 `test` 脚本与测试 helper。
- [ ] `npm test` 跑通脚手架测试，提交 `chore: bootstrap unified master test harness`。

### Task 2: 云函数身份校验、package.json、部署配置

**Files:**
- Create: `cloudfunctions/*/auth.js`（9 个函数同内容副本，另加新 `getKnowledgeBaseStats/auth.js`）、`cloudfunctions/*/package.json`、`tests/unit/auth.test.cjs`、`tests/static/cloudfunctions.test.cjs`
- Modify: 9 个现有云函数入口，加 `requireAllowed(cloud)` 调用和 403 返回
- Create: 根 `project.config.json`（`miniprogramRoot:"miniprogram/"`, `cloudfunctionRoot:"cloudfunctions/"`），`miniprogram/utils/config.js` 占位说明更新

**Interfaces:** `requireAllowed(cloud, env?) -> {ok:true, openid}|{ok:false, reason}`；`SINGLE_USER_OPENID` 逗号分隔，空值拒绝全部。所有云函数入口在业务逻辑前调用，返回 `{code:403,message:'当前微信用户无权访问'}`。

- [ ] 先写测试：allowlist 匹配 / 空 allowlist / 多 openid / 请求伪造不能绕过。
- [ ] 加 10 份 `auth.js` 与 package.json；把 guard 加到每个云函数入口；静态测试断言 no function missing guard/package。
- [ ] 测试绿后提交 `feat(cloud): enforce single-owner allowlist and declare function dependencies`。

### Task 3: 同步核心（lib.js、migration、RPC）

**Files:**
- Create: `cloudfunctions/syncNotes/lib.js`, `tests/unit/sync-lib.test.cjs`, `supabase/migrations/003_security_and_chunks.sql`
- Modify: `cloudfunctions/syncNotes/index.js`, `supabase/migrations/001_init.sql`, `002_rpc.sql`

**Interfaces:** lib 导出 `getAIConfig`, `createEmbedding`, `graphGetAll`, `graphGetPageHtml`, `htmlToText`, `splitIntoChunks`, `buildChunkRows`, `parseChunkCount`, `graphFetch`（可注入 fetch）；`splitIntoChunks(text, size=500, overlap=50)` 不再用要求空格的句子切分，任何非空段落不因 <50 被丢。

- [ ] 写失败测试：HTML 样例解码/标题/链接；长中文无空格 chunk≈500 且 overlap=50；nextLink 多页；错误响应抛错；>50 chunks 一次提交；embedding 配置默认 OpenAI + `text-embedding-3-small`，Chat 模型不出现于 embedding。
- [ ] 实现 lib 与 RLS/RPC 迁移：owner 列、`chunk_index`、唯一约束、撤销 PUBLIC/anon/authenticated 权限、`replace_note_chunks` 事务 RPC、`search_note_chunks(..., p_owner text)`、只 grant service_role。
- [ ] 重写 syncNotes：过滤 `event.notebookIds`、notebook/section/page nextLink、`/content` 用 `res.text()`、`$select` 含 links、按 owner/page 增量、update/added 准确、删陈旧页、失败带出 errors、记录 totalChunks；所有 Supabase 写失败抛错，不再吞。
- [ ] `npm test` 绿后提交 `fix(sync): harden OneNote ingest and atomic owner-scoped retrieval data`。

### Task 4: askQuestion / clearKnowledgeBase / getKnowledgeBaseStats

**Files:**
- Create: `cloudfunctions/askQuestion/lib.js`, `tests/unit/ask-lib.test.cjs`, `cloudfunctions/getKnowledgeBaseStats/{index.js,auth.js,package.json}`
- Modify: `cloudfunctions/askQuestion/index.js`, `clearKnowledgeBase/index.js`, `getNotebooks/index.js`, `getPages/index.js`, `getPageDetail/index.js`, `getSyncLogs/index.js`

**Interfaces:** `askQuestion` 接受 `{question, conversationId, history}`，返回 `{code:0,data:{answer,sources,chunksUsed}}`；`sources` 仅含模型返回 `cited_ids` 映射到的允许 chunk；`searchRelevantChunks` 失败 throw，无任意 SQL fallback；`getKnowledgeBaseStats` 返回 `{totalChunks}` 按 owner 计数；`getNotebooks` 返回带 id/sections；`getPages({notebookId,sectionId})`、`getPageDetail({pageId})`、`getSyncLogs({limit})` 统一 DTO、owner 过滤、分页。

- [ ] 写失败测试：RPC 400 时 askQuestion 返回错误不返回任意行；JSON 输出解析只保留 cited IDs；history 只允许 user/assistant 并截断；统计 count 解析；所有查询带 owner。
- [ ] 实现 `lib.js`（embedding/chat 配置、grounded parse、history sanitize、count parse）与 4 个数据查询函数修复、清空响应检查/分页。
- [ ] 绿后提交 `fix(rag): ground answers to retrieved chunks and scope every data function to owner`。

### Task 5: 小程序 RAG 前端契约与聊天状态

**Files:**
- Modify: `miniprogram/utils/api.js`, `storage.js`, `pages/notes/*`, `note-detail/*`, `sync/*`, `index/*`, `settings/*`, `chat/*`
- Create: `tests/helpers/page-harness.cjs`, `tests/ui/rag-pages.test.cjs`

**Interfaces:** `api.getPages(notebookId, sectionId)` 发 `{notebookId,sectionId}`；`api.askQuestion(question, conversationId, history)`；`api.authPollToken()`；`api.getKnowledgeBaseStats()`；notes 直接使用 getNotebooks 的 sections（不请求 sections）；sync 使用本地保存的选中 id，成功后不重置；chat 用 `_inFlight` 单飞、稳定 message id 更新 placeholder，失败消息 `retry` 重试，feedback Number。

- [ ] 写失败测试（page harness）：notes 展开有 section；note-detail 输出正确 id/date；sync 开关选择保持、errors>0 不报成功/不写 lastSync；authPollToken 状态流转可调；chat 并发第二问被拒/不丢 A1；feedback 数值化。
- [ ] 实现上述前端修改；`app.json` 后续迁移的页面路由在 Task 6 加。
- [ ] 绿后提交 `fix(miniapp): align RAG page contracts and make chat state single-flight`。

### Task 6: 迁移旧分支功能到 miniprogram

**Files:**
- Copy/rename: `dev-finance` 的 `pages/finance/*`, `pages/admin/*`, `pages/favorites/*`, `pages/privacy/*` → `miniprogram/pages/...`；`pages/index/index.*` → `miniprogram/pages/quote/quote.*`；`components/quote-card/*`, `utils/{request,license-api,fund-api,trade-date,canvas-chart}.js`, 相关 `images/*`
- Modify: `miniprogram/app.json`（全部新路由；保持 4 个 RAG Tab）、`app.js`（favorites API + privacy gate）、`app.wxss`（safe-area 兼容）、`pages/index/index.{js,wxml,wxss}`（“生活与工具”快捷入口）、`pages/settings/*`（隐私政策/管理入口）、`pages/quote/quote.js` 分享 path、`pages/favorites/favorites.js` 返回 quote。

**Interfaces:** 所有旧页面路由在新根下可达；首页入口方法 `goQuote/goFavorites/goFinance/goAdmin/goPrivacy`；旧页面引用 `/pages/finance/*`, `/pages/admin/*` 等仍有效；旧 `quote-card` usingComponents 路径 `/components/quote-card/index` 有效。

- [ ] 先用脚本验证 app.json 的每个页面 4 件套存在、所有绝对 `/pages/...` navigate/switchTab 目标与 require 相对路径有效（先红）。
- [ ] 拷贝并按上述改名、改 app.js/入口；不引入旧根级 `app.js`/`project.config.json`。
- [ ] 写静态测试：app.json 页面存在；Tab ≤5；所有 legacy 页面文件存在且 require 解析；quote share path 更新；首页有 4 个入口。
- [ ] 绿后提交 `feat(miniapp): add quote, favorites, finance, and license admin modules`。

### Task 7: 修旧分支功能缺陷（License / 隐私 / 离线授权）

**Files:**
- Modify: `miniprogram/utils/license-api.js`, `pages/admin/offline/offline.{js,wxml}`, `pages/privacy/privacy.{wxml,js}`, `miniprogram/app.js`
- Create: `miniprogram/utils/base64.js`, `tests/unit/license-api.test.cjs`, `tests/unit/base64.test.cjs`, `tests/static/privacy.test.cjs`

**Interfaces:** license token 仅模块内存（启动清掉遗留 `admin_token` storage）；`request` 对 HTTP 2xx 且 `{success:false}` reject；`login` 成功后页面 setToken；`downloadLicenseFile` 改为复制 JSON 文本（跨端），先验证 base64 可解码非空；隐私页列出 RAG（OneNote/微软、DeepSeek Chat、OpenAI Embedding、Supabase、微信云）、一言、基金（东方财富、x2rr.github.io）、License 管理（mylicense.up.railway.app、账号密码、设备指纹）实际数据流。

- [ ] 失败测试：license 2xx success:false reject；token 不读写 storage；base64 中文 JSON 解码；offline 空 base64 不显示成功；隐私文案包含所有第三方。
- [ ] 实现并保持离线导出在移动端可用（复制 JSON + 弹窗说明）。
- [ ] 绿后提交 `fix(legacy): keep admin tokens in memory and make privacy and offline export truthful`。

### Task 8: 基金模块正确性（calculation、failure、race、holiday）

**Files:**
- Modify: `miniprogram/utils/fund-api.js`, `trade-date.js`, `pages/finance/{index,detail,add}/*`, `utils/config.js`
- Create: `miniprogram/utils/fund-model.js`, `tests/unit/fund-model.test.cjs`, `tests/unit/fund-api.test.cjs`, `tests/unit/trade-date.test.cjs`, `tests/ui/finance-pages.test.cjs`

**Interfaces:** `getFundData(codes) -> {items, failures}`；`mergeFundData` 用同一 currentNav 计算 `amount/costGains/gains`，`hasReplace` 时用 dwjz；`calcSummary(list,{incomplete})` 有缺失行情时不再显示假的 0；`loadHoliday({...deps})` 不阻塞首屏、timeout、按年缓存；finance detail 用请求序列号丢弃旧 `loadChart`/`loadFund`/搜索响应。

- [ ] 先写数值测试（交易时段 dwjz=1, gsz=1.05, 100份 -> amount=105, gains=5, todayRate=5%；hasReplace；gsz='--'；所有失败显示 -- 而非 0）。
- [ ] 写失败测试：fetch 失败返回 failures 不归零；过期响应被丢弃；holiday 超时/跨年缓存失效。
- [ ] 实现 fund-model/fund-api/trade-date 与页面修正；WXML 对 `hasQuote` 做显示保护。
- [ ] 绿后提交 `fix(finance): unify NAV calculations, preserve error state, and guard stale requests`。

### Task 9: 配置、文档、部署清单、完整验证

**Files:**
- Modify: `.env.example`, `README.md`, `docs/setup-guide.md`, `README-导入笔记.md`, `IMPLEMENTATION_SUMMARY.md`, `.gitignore`, `miniprogram/utils/config.js`, `upload-notes.js`, `upload-notes-demo.js`
- Create: `tests/unit/upload-lib.test.cjs` 或 `tests/unit/upload-notes.test.cjs`, `tests/static/docs.test.cjs`, `scripts/validate-project.cjs`
- Delete: 若与最终配置冲突的过期内容/死脚本（谨慎，不删历史）

**Interfaces:** `.env.example` 的 `SUPABASE_SERVICE_KEY` 与代码一致，新增 `SINGLE_USER_OPENID`、`OPENAI_API_KEY`/`EMBEDDING_*`；README 不再声称未实现自动同步，写明支持域名（v1.hitokoto.cn、mylicense.up.railway.app、fundsuggest.eastmoney.com、fundgz.1234567.com.cn、fund.eastmoney.com、x2rr.github.io）；setup guide 写明：根项目导入、OPENID allowlist、云函数 env、embedding provider、Cloud SQL 003、公开客户端/机密客户端处理；`upload-notes.js` 使用同一 embedding 配置/owner/每页只删一次/失败非零退出/长中文 chunk 修复。

- [ ] 写失败测试覆盖 upload 分批数据丢失、中文长 chunk、env 名一致、docs 不再含 `SUPABASE_SERVICE_ROLE_KEY`/`deepseek-chat`/`text-embedding-3-small` + `api.deepseek.com/v1/embeddings` 搭配。
- [ ] 实现文档/导入脚本/配置，运行全量 `npm test` 与 `node scripts/validate-project.cjs`。
- [ ] 检查所有测试通过、git diff 审查、提交 `docs: make deployment docs match the hardened master`。

### Task 10: 全分支 review、master 合并、验证推送

- [ ] 从 `feat/master-full-suite` 生成 review package，派 fresh-context reviewer 复核全部改动与审核报告逐项闭环；
- [ ] 修复 Critical/Important；全量测试绿；
- [ ] `git switch master && git merge --ff-only feat/master-full-suite`（master 最终含 WIP + 新功能 + 修复）；
- [ ] 验证 master 工作区干净、`git log`、`npm test`、`node scripts/validate-project.cjs`；
- [ ] 如 SSH 凭据可用且符合用户之前“同步推送”的授权，`git push origin master`；否则报告阻止原因，不伪造推送成功。
- [ ] 更新计划 ledger/最终给出 commits、测试证据、仍存不确定项。

---

## 执行台账（ledger）

- 2026-12-21：备份 bundle 6 refs 已验证；`master` fast-forward 到 `3b63dfa`；创建分支 `feat/master-full-suite`（基线）。
- 后续每个 task 的完成记录与测试命令写入 `.../_tiangong_review/implementation_ledger.md`，以免上下文压缩丢失。
