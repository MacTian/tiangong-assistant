# 导入 Markdown 笔记

如果暂时不想配置 OneNote OAuth，可以用根目录的 `upload-notes.js` 把已经导出的 Markdown 导入 Supabase 向量库。

## 1. 整理目录

目录层级为 **笔记本/分区/页面.md**，例如：

```
我的笔记/
├── 工作笔记/
│   └── 授权系统/
│       └── 安全设计.md
└── 学习笔记/
    └── 前端开发/
        └── React.md
```

标题来自文件名，分区来自上一级目录，笔记本来自上两级目录。

## 2. 配置环境

在仓库根目录：

```bash
npm install
cp .env.example .env.local
```

编辑 `.env.local`，至少填写：

```dotenv
SUPABASE_URL=https://你的项目.supabase.co
SUPABASE_SERVICE_KEY=你的service_role_key
SINGLE_USER_OPENID=你的微信openid
OPENAI_API_KEY=sk-...
# 没有配置 OPENAI_API_KEY 时也可以设置 EMBEDDING_API_KEY
EMBEDDING_API_URL=https://api.openai.com/v1/embeddings
EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIMENSIONS=1536
```

注意：

- 变量名是 `SUPABASE_SERVICE_KEY`，不是旧文档里的 `SUPABASE_SERVICE_ROLE_KEY`；
- service_role key 只用于本地导入脚本/云函数服务端环境，绝不能写进小程序代码或提交到仓库；
- Embedding 默认使用 OpenAI。也支持兼容 OpenAI 协议的 Embedding 服务，但必须同时把 `EMBEDDING_DIMENSIONS` 和数据库向量列维度对齐（默认 1536）。
- 先按部署指南执行 Supabase 三个 migration，并配置好云函数环境变量。

## 3. 运行导入

需要 Node.js 18+（脚本使用全局 `fetch`）：

```bash
node upload-notes.js /path/to/你的笔记文件夹
```

正常会显示每个文件的写入片段数；失败文件数非零时进程退出码为 1。

## 4. 导入脚本做了什么

- 按标题/长度切分（约 500 字、50 字重叠，短段落不丢）；
- 每个 chunk 调 Embedding 服务生成向量；
- 每个文件通过 `replace_note_chunks` 事务 RPC 一次替换该页的全部向量；不会在 >50 chunks 时“后一批删前一批”；
- 每页都带 `owner_openid = SINGLE_USER_OPENID`，其他微信用户看不到；
- 写入失败抛错并计入失败文件，不再打印“完成”冒充成功。

## 5. 验证

1. 确认 Supabase 的 `note_chunks` 中该 owner 有行；
2. 小程序首页“知识片段”大于 0；
3. 提一个示例问题，确认回答附带的来源只包含实际引用的笔记；
4. 若返回“向量检索失败”，检查 `002_rpc.sql` 是否已执行、函数签名是否包含 `p_owner`、Embedding 维度是否为 1536。

> 仅用于演示的 `upload-notes-demo.js` 不会联网、不会写入数据库。它只打印示例流程，不代表真实 RAG 已导入成功。
