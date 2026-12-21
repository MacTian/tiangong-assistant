'use strict';
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const {
  getEmbeddingConfig,
  getChatConfig,
  createEmbedding,
  searchChunks,
  sanitizeHistory,
  createSystemPrompt,
  parseGroundedResponse,
  callDeepSeek
} = require('./lib');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const TOP_K = 5;
const SIMILARITY_THRESHOLD = 0.7;

exports.main = async (event = {}) => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  const rawQuestion = typeof event.question === 'string' ? event.question.trim() : '';
  if (!rawQuestion) return { code: 400, message: '问题不能为空' };
  if (rawQuestion.length > 4000) return { code: 400, message: '问题过长，请精简到 4000 字以内' };

  try {
    const embedConfig = getEmbeddingConfig(process.env);
    const chatConfig = getChatConfig(process.env);
    if (!embedConfig.apiKey) return { code: 500, message: '未配置 Embedding API Key（OPENAI_API_KEY / EMBEDDING_API_KEY）' };
    if (!chatConfig.apiKey) return { code: 500, message: '未配置 DEEPSEEK_API_KEY' };
    if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return { code: 500, message: 'Supabase 服务端配置缺失' };

    const queryVector = await createEmbedding(rawQuestion, embedConfig);
    const chunks = await searchChunks(queryVector, owner, {
      supabaseUrl: SUPABASE_URL,
      serviceKey: SUPABASE_SERVICE_KEY,
      threshold: SIMILARITY_THRESHOLD,
      topK: TOP_K
    });

    if (!chunks || chunks.length === 0) {
      return {
        code: 0,
        data: {
          answer: '抱歉，我在你的笔记中没有找到与这个问题相关的内容。请尝试换一种问法，或确认相关笔记已同步。',
          sources: [],
          chunksUsed: 0
        }
      };
    }

    const history = sanitizeHistory(event.history);
    const messages = [
      { role: 'system', content: createSystemPrompt(chunks) },
      ...history,
      { role: 'user', content: rawQuestion }
    ];
    const answerRaw = await callDeepSeek(messages, chatConfig);
    const grounded = parseGroundedResponse(answerRaw, chunks);

    return {
      code: 0,
      data: {
        answer: grounded.answer,
        sources: grounded.sources,
        chunksUsed: chunks.length
      }
    };
  } catch (err) {
    console.error('askQuestion error:', err);
    return { code: 502, message: '问答服务暂时不可用，请稍后重试' };
  }
};
