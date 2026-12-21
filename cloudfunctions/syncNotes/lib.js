'use strict';

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const DEFAULT_EMBEDDING_URL = 'https://api.openai.com/v1/embeddings';
const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';
const DEFAULT_CHAT_URL = 'https://api.deepseek.com/chat/completions';
const DEFAULT_CHAT_MODEL = 'deepseek-flash';

function getEmbeddingConfig(env) {
  const source = env || process.env;
  const dimensions = Number(source.EMBEDDING_DIMENSIONS || 1536);
  return {
    url: source.EMBEDDING_API_URL || DEFAULT_EMBEDDING_URL,
    model: source.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL,
    apiKey: source.EMBEDDING_API_KEY || source.OPENAI_API_KEY || '',
    dimensions: Number.isFinite(dimensions) && dimensions > 0 ? Math.floor(dimensions) : 1536
  };
}

function getChatConfig(env) {
  const source = env || process.env;
  return {
    url: source.DEEPSEEK_CHAT_URL || DEFAULT_CHAT_URL,
    model: source.DEEPSEEK_CHAT_MODEL || DEFAULT_CHAT_MODEL,
    apiKey: source.DEEPSEEK_API_KEY || ''
  };
}

function decodeHtmlEntities(value) {
  const named = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '
  };
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const isHex = entity[1].toLowerCase() === 'x';
      const codePoint = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return match;
      try { return String.fromCodePoint(codePoint); } catch (err) { return match; }
    }
    const replacement = named[entity.toLowerCase()];
    return replacement === undefined ? match : replacement;
  });
}

function htmlToText(html) {
  if (!html) return '';
  let text = String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, '')
    .replace(/<h([1-6])\b[^>]*>/gi, (match, level) => '\n' + '#'.repeat(Math.min(3, Number(level))) + ' ')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|table|ul|ol|section|article)>/gi, '\n')
    .replace(/<(?:td|th)\b[^>]*>/gi, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (match, quote, href, label) => {
      const cleanLabel = decodeHtmlEntities(label.replace(/<[^>]+>/g, '')).trim();
      const cleanHref = decodeHtmlEntities(href).trim();
      return cleanLabel ? `${cleanLabel}: ${cleanHref}` : cleanHref;
    })
    .replace(/<[^>]+>/g, '');
  text = decodeHtmlEntities(text);
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\t ]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitIntoChunks(text, chunkSize, overlap) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const size = Number(chunkSize) > 0 ? Math.floor(Number(chunkSize)) : 500;
  const requestedOverlap = Number(overlap) >= 0 ? Math.floor(Number(overlap)) : 50;
  const overlapSize = Math.min(requestedOverlap, size - 1);

  const sections = [];
  let current = [];
  for (const line of normalized.split('\n')) {
    if (/^#{1,3}\s+/.test(line) && current.join('\n').trim()) {
      sections.push(current.join('\n').trim());
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.join('\n').trim()) sections.push(current.join('\n').trim());

  const chunks = [];
  for (const section of sections) {
    if (section.length <= size) {
      if (section) chunks.push(section);
      continue;
    }
    const step = Math.max(1, size - overlapSize);
    for (let start = 0; start < section.length; start += step) {
      const end = Math.min(start + size, section.length);
      const piece = section.slice(start, end).trim();
      if (piece) chunks.push(piece);
      if (end >= section.length) break;
    }
  }
  return chunks;
}

function resolveGraphUrl(value) {
  return value.startsWith('http') ? value : GRAPH_BASE + value;
}

async function graphGetJson(pathOrUrl, token, fetchImpl) {
  const fetcher = fetchImpl || fetch;
  const url = resolveGraphUrl(pathOrUrl);
  const res = await fetcher(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  });
  if (!res.ok) throw new Error(`Graph API ${res.status}`);
  return res.json();
}

async function graphGetAll(pathOrUrl, token, fetchImpl) {
  const items = [];
  const seen = new Set();
  let url = resolveGraphUrl(pathOrUrl);
  while (url) {
    if (seen.has(url)) throw new Error('Graph pagination loop detected');
    seen.add(url);
    const data = await graphGetJson(url, token, fetchImpl);
    if (Array.isArray(data.value)) items.push(...data.value);
    const next = data['@odata.nextLink'] || '';
    if (next && !next.startsWith(GRAPH_BASE)) throw new Error('Unexpected Graph nextLink host');
    url = next;
  }
  return items;
}

async function graphGetPageHtml(pageId, token, fetchImpl) {
  const fetcher = fetchImpl || fetch;
  const url = `${GRAPH_BASE}/me/onenote/pages/${encodeURIComponent(pageId)}/content`;
  const res = await fetcher(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'text/html' }
  });
  if (!res.ok) throw new Error(`Graph API ${res.status}`);
  return res.text();
}

async function createEmbedding(text, config, fetchImpl) {
  if (!config || !config.apiKey) throw new Error('未配置 Embedding API Key（OPENAI_API_KEY / EMBEDDING_API_KEY）');
  const fetcher = fetchImpl || fetch;
  const res = await fetcher(config.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({ model: config.model, input: text })
  });
  if (!res.ok) throw new Error(`Embedding request failed: ${res.status}`);
  const data = await res.json();
  const embedding = data && data.data && data.data[0] && data.data[0].embedding;
  if (!Array.isArray(embedding) || embedding.length === 0) {
    throw new Error('Embedding response has no vector');
  }
  const expected = Number(config.dimensions || 1536);
  if (expected > 0 && embedding.length !== expected) {
    throw new Error(`Embedding dimension mismatch: got ${embedding.length}, expected ${expected}`);
  }
  return embedding;
}

function buildChunkRows(input) {
  if (!input || !Array.isArray(input.chunks) || !Array.isArray(input.embeddings)) {
    throw new Error('buildChunkRows requires chunks and embeddings');
  }
  if (input.chunks.length !== input.embeddings.length) {
    throw new Error('chunks and embeddings must have the same length');
  }
  return input.chunks.map((content, index) => ({
    owner_openid: input.owner,
    page_id: input.pageId,
    chunk_index: index,
    content,
    embedding: input.embeddings[index],
    notebook: input.notebook,
    notebook_id: input.notebookId || '',
    section: input.section,
    section_id: input.sectionId || '',
    page_title: input.pageTitle,
    page_url: input.pageUrl || '',
    modified_at: input.modifiedAt || null
  }));
}

function parseCountFromContentRange(header) {
  if (!header) return 0;
  const match = String(header).match(/\/(\d+)\s*$/);
  return match && Number.isFinite(Number(match[1])) ? Number(match[1]) : 0;
}

module.exports = {
  GRAPH_BASE,
  DEFAULT_EMBEDDING_URL,
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_CHAT_MODEL,
  getEmbeddingConfig,
  getChatConfig,
  decodeHtmlEntities,
  htmlToText,
  splitIntoChunks,
  graphGetJson,
  graphGetAll,
  graphGetPageHtml,
  createEmbedding,
  buildChunkRows,
  parseCountFromContentRange
};
