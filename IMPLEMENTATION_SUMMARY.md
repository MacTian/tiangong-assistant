# 天工助手 v2.0 实施状态

> 最后更新：2026-12-21。以本文件与 README 为准；`docs/superpowers/specs/2026-05-04-tiangong-assistant-design.md` 是早期目标设计稿，其中“自动定时同步、每天 03:00、DeepSeek embedding、768 维”等表述已过时，不代表当前实现。

## 已落地

- [x] `master` 通过 fast-forward 纳入 WIP UI 提交 `3b63dfa`；旧 `dev`/`dev-finance` 功能按 `miniprogram/` 结构重写迁入（每日一言、收藏、隐私门禁、基金、License 管理）。
- [x] 10 个云函数：新增 `getKnowledgeBaseStats`；全部加 `SINGLE_USER_OPENID` allowlist、`auth.js`、`package.json`。
- [x] 同步：Graph `/content` 按 HTML 文本读取、`@odata.nextLink` 翻页、保存 OneNote page URL、增量跳过未变页、逐页事务 RPC 替换、删陈旧页、记录真实计数。
- [x] 问答：默认 Chat `deepseek-flash`；Embedding 默认 OpenAI `text-embedding-3-small` / 1536 维（可环境覆盖）；检索失败 fail-closed；回答只返回模型实际引用的来源；支持有界多轮历史。
- [x] 数据库：owner/scope、唯一 chunk 索引、事务 `replace_note_chunks`、owner RPC 搜索、撤销 PUBLIC/anon/authenticated 权限。
- [x] 小程序 RAG：API 契约统一，笔记浏览/详情恢复，同步范围真实传递并持久化，授权设备码轮询闭环，聊天 single-flight/重试，反馈数值化，首页统计与入口。
- [x] 基金：估值口径统一、失败显式 unavailable、旧响应丢弃、节假日缓存按年/超时降级。
- [x] License：token 仅内存、HTTP 200 业务失败正确 reject、离线授权文件跨端复制、隐私文本与数据流一致。
- [x] `npm test`（Node 内置测试）+ `npm run validate`；上传脚本改用统一事务 RPC，env 名与文档一致。

## 尚未实现 / 明确边界

- 未配置后台定时触发器：同步由用户手动触发（这是文档/UI 不再宣称的能力）。
- 未实现多微信用户多租户：当前是 `SINGLE_USER_OPENID` 单用户模型。
- 未接入 OCR、图片、语音、自动摘要；基金数据依赖第三方公开接口。
- License 管理服务在外部 `mylicense.up.railway.app`，其服务端行为不在仓库内。

详细部署步骤见 `docs/setup-guide.md`；原始审核与修复依据见工作区 `_tiangong_review` 与 `docs/superpowers/plans/2026-12-21-master-full-suite.md`。
