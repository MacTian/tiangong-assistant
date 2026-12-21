/**
 * 天工助手 — RAG 问答演示
 * 展示核心的检索增强生成逻辑
 */

// 模拟的笔记片段（实际中来自 Supabase 向量检索）
const knowledgeBase = [
  {
    id: 1,
    content: "设备指纹绑定是指基于 CPU ID、主板序列号、硬盘序列号、MAC 地址生成唯一设备标识，换电脑必须重新激活。",
    notebook: "工作笔记",
    section: "授权系统",
    page_title: "安全设计",
    similarity: 0.95
  },
  {
    id: 2,
    content: "授权码格式为：XXXX-XXXX-XXXX（4位-4位-4位），字符集：大写字母+数字，排除易混淆字符：0、O、I、L。示例：A3X9-K7RQ-F2W8",
    notebook: "工作笔记",
    section: "授权系统",
    page_title: "安全设计",
    similarity: 0.82
  },
  {
    id: 3,
    content: "临时授权支持 1天/7天/30天/90天 档位，过期自动锁定。永久授权激活后完全离线可用，无需联网验证。",
    notebook: "工作笔记",
    section: "授权系统",
    page_title: "安全设计",
    similarity: 0.78
  },
  {
    id: 4,
    content: "React.useState 用于管理组件状态，React.useEffect 用于处理副作用，依赖数组控制执行时机。",
    notebook: "学习笔记",
    section: "前端开发",
    page_title: "React.md",
    similarity: 0.88
  }
];

// DeepSeek 模拟回答（基于相关片段生成答案）
function generateAnswer(question, relevantChunks) {
  if (relevantChunks.length === 0) {
    return "抱歉，我在笔记中没有找到与这个问题相关的内容。请尝试换一种问法，或确认相关笔记已同步。";
  }

  // 模拟 LLM 根据相关片段生成答案
  const contexts = relevantChunks.map(c => c.content).join("\n");

  // 简单的规则匹配演示（实际中使用 LLM）
  const lowerQ = question.toLowerCase();

  if (lowerQ.includes("设备指纹")) {
    return `设备指纹绑定是指基于 CPU ID、主板序列号、硬盘序列号、MAC 地址生成唯一设备标识，换电脑必须重新激活。`;
  }

  if (lowerQ.includes("授权码") || lowerQ.includes("格式")) {
    return `授权码格式为：XXXX-XXXX-XXXX（每组4位），字符集：大写字母+数字，排除易混淆字符：0、O、I、L。例如：A3X9-K7RQ-F2W8`;
  }

  if (lowerQ.includes("授权类型") || lowerQ.includes("临时") || lowerQ.includes("永久")) {
    return `授权分为两种类型：
- **临时授权**：支持 1天/7天/30天/90天，过期自动锁定，断网有宽限期
- **永久授权**：激活后完全离线可用，无需联网验证，绑定设备不可转移`;
  }

  // 返回综合摘要
  return `根据笔记内容：
${contexts.substring(0, 300)}...`;
}

// 主流程：问答
function askQuestion(question) {
  console.log("\n" + "=".repeat(60));
  console.log("❓ 用户问题：");
  console.log(question);
  console.log("");

  // 1. 模拟向量化问题（真实系统调用配置的 Embedding 服务，默认 OpenAI）
  console.log("🔍 步骤1：将问题向量化...");
  const questionVector = `[模拟] ${question} 的 1536维向量`;
  console.log("   ✓ 向量化完成");

  // 2. 模拟向量检索（真实系统用 Supabase `<=>` 操作符）
  console.log("\n📡 步骤2：在知识库中检索相关片段...");
  const relevantChunks = knowledgeBase
    .filter(chunk => chunk.similarity > 0.7)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 5);

  console.log(`   ✓ 找到 ${relevantChunks.length} 个相关片段`);
  relevantChunks.forEach((chunk, i) => {
    console.log(`   ${i + 1}. [相似度: ${chunk.similarity}] ${chunk.content.substring(0, 80)}...`);
  });

  // 3. 生成答案
  console.log("\n🤖 步骤3：生成回答...");
  const answer = generateAnswer(question, relevantChunks);
  console.log("   ✓ 回答生成完毕");

  // 4. 显示结果
  console.log("\n" + "═".repeat(60));
  console.log("💡 回答：");
  console.log(answer);
  console.log("═".repeat(60));

  // 5. 显示来源
  console.log("\n📄 信息来源：");
  relevantChunks.forEach(chunk => {
    console.log(`   📄 《${chunk.notebook}》/ ${chunk.section} / ${chunk.page_title}`);
  });

  return answer;
}

// =============== 演示测试 ===============

console.log("\n" + "🌟".repeat(20));
console.log("  天工助手 — RAG 问答演示");
console.log("🌟".repeat(20));

// 测试 1
askQuestion("什么是设备指纹绑定？");

// 测试 2
askQuestion("授权码的格式是什么？");

// 测试 3
askQuestion("有哪些授权类型？");

// 测试 4：无关问题
askQuestion("今天天气怎么样？");

console.log("\n✅ 演示完成！");
  console.log("\n这是一个离线演示脚本，不连接网络，也不代表真实 RAG 已导入成功。");
  console.log("\n在真实系统中：");
  console.log("  • 问题 → 配置的 Embedding 服务（默认 OpenAI）→ 1536维向量");
console.log("  • 向量 → Supabase pgvector 检索 → Top 5 相关片段");
  console.log("  • 片段 + 问题 → 当前 DeepSeek Chat 模型 → 自然流畅的回答");
console.log("");
