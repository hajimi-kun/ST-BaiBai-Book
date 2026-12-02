// 假副 API:不联网。按请求内容认出是哪一类任务、哪一楼,返回剧本里预先写好的结果。
// 同时服务两条路径:「跟随主 API」由宿主的 generateRaw 直接调 respond();
// 副 API 渠道走 fetchResponse(),返回一个和酒馆代理端点同构的 Response(含流式 SSE)。
import { CONTINUATION, INITIAL_PENDING_CANNED } from '../seed/demo-story.mjs';

export const MODES = [
  { id: 'normal', label: '正常', delayMs: 250, hint: '约 0.25 秒后返回' },
  { id: 'slow', label: '慢速', delayMs: 4000, hint: '约 4 秒后返回,用来看处理中的界面' },
  { id: 'hang', label: '卡住', delayMs: 0, hint: '一直不回,直到点「放行」或插件自己放弃' },
  { id: 'badjson', label: '坏 JSON', delayMs: 250, hint: '返回一段道歉文字,不带 JSON' },
  { id: 'error', label: '报错', delayMs: 250, hint: 'HTTP 500' },
  { id: 'empty', label: '空回', delayMs: 250, hint: '返回空内容' },
];

/** 请求记录上限:够回看一轮完整流程,又不让面板无限变重。 */
const LOG_LIMIT = 60;
/** 流式返回时每片正文的字符数与间隔,肉眼能看出在逐片到达。 */
const SSE_CHUNK_SIZE = 16;
const SSE_CHUNK_GAP_MS = 12;

const CHECK = {
  summary: '【输出前核查】',
  batch: '【输出前思考(逐楼核查)】',
  resummary: '【压缩任务的事实整理与核查】',
};

const state = {
  mode: 'normal',
  seq: 0,
  log: [],
  /** 卡住中的请求的释放函数;点「放行」时全部放行。 */
  hanging: new Set(),
};

/* ============ 剧本对照表 ============ */

/** 压掉空白与换行,用来把请求里被逐行加标记的正文和剧本原文对上。 */
function squash(text) {
  return String(text ?? '').replace(/\s+/g, '');
}

/** 取正文第一句(到第一个句号为止),没有句号就整段。 */
function firstSentence(text) {
  const s = String(text ?? '').trim();
  const i = s.indexOf('。');
  return i >= 0 ? `${s.slice(0, i)}。` : s;
}

/** 从带时间标签的楼层正文里取第一行实文,作为对照用的探针。 */
function probeOf(text) {
  const body = String(text ?? '').replace(/<\/?bbs_[a-z]+\b[^>]*>/g, '');
  const line = body.split(/\r?\n/).map(l => l.trim()).find(Boolean) ?? '';
  return squash(line).slice(0, 24);
}

/** 剧本对照表:楼层正文探针 → 假模型该给的摘要与状态变化。 */
const CANNED = CONTINUATION.filter(f => f.who === 'ai' && f.leaf).map(floor => ({
  probe: probeOf(floor.text),
  summary: floor.leaf.text,
  delta: floor.leaf.delta,
}));

/** 初始剧本最后那条待摘要楼:它的正文不在 CONTINUATION 里,靠特征句对上。 */
const INITIAL_PROBE = probeOf('小六儿比划了半天,说老头走路不快');

/** 在请求正文里找出对应的剧本条目;对不上返回 null(走通用兜底)。 */
function matchCanned(text) {
  const hay = squash(text);
  if (hay.includes(INITIAL_PROBE)) {
    return { summary: INITIAL_PENDING_CANNED.text, delta: INITIAL_PENDING_CANNED.delta };
  }
  return CANNED.find(c => c.probe && hay.includes(c.probe)) ?? null;
}

/* ============ 识别请求 ============ */

/**
 * 认出请求类型。优先看检查清单的固定标题(插件内置协议),再看正文结构,
 * 这样用户在设置页改过自定义模板时仍然认得出来。
 */
export function classify(messages) {
  const all = messages.filter(m => m?.role !== 'assistant').map(m => String(m?.content ?? '')).join('\n');
  const user = messages.filter(m => m?.role === 'user').map(m => String(m?.content ?? '')).join('\n');
  if (user.includes('回复"ok"两个字符即可')) return { kind: 'ping' };
  if (all.includes(CHECK.batch) || /━━ 第 \d+ 楼 ━━/.test(user)) return { kind: 'batch' };
  if (all.includes(CHECK.resummary)) return { kind: 'resummary' };
  if (all.includes(CHECK.summary)) return { kind: 'summary' };
  // 自定义模板把内置清单换掉时的结构兜底:总结的材料是「[1] …」分段
  if (/^\[1\] /m.test(user) && !/^\[M\d+-P\d+\]/m.test(user)) return { kind: 'resummary' };
  return { kind: 'chat' };
}

/* ============ 生成各类型的回复正文 ============ */

function think(title, lines) {
  return `<thinking>\n${title}\n${lines.map(l => `- ${l}`).join('\n')}\n</thinking>\n`;
}

/** 去掉逐行标记 [M楼-P段],再剔掉时间括注与发言方标题,只留实文行。 */
function bodyLines(text) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map(l => l.replace(/^\[M\d+-P\d+\]\s*/, '').trim())
    .filter(Boolean);
  const pick = prefix => lines.find(l => l.startsWith(prefix))?.slice(prefix.length, -1);
  return {
    timeStart: pick('(起始时间:'),
    timeEnd: pick('(结束时间:'),
    body: lines.filter(l => !/^\((起始|结束)时间:/.test(l) && !l.startsWith('【') && !l.startsWith('━━')),
  };
}

function replySummary(messages) {
  const user = messages.filter(m => m.role === 'user').map(m => String(m.content ?? '')).join('\n');
  const canned = matchCanned(user);
  if (canned) {
    const json = JSON.stringify({ summary: canned.summary, ...canned.delta });
    return think(CHECK.summary, ['本楼有剧本对照,按剧本落叶', '时间标签在正文里,不另给 timeStart/timeEnd']) + json;
  }
  // 对不上剧本(用户改过楼层、翻到另一页 swipe 等):只给摘要正文,不带状态变化
  const { timeStart, timeEnd, body } = bodyLines(user);
  const json = JSON.stringify({
    summary: firstSentence(body.join('')),
    ...(timeStart ? { timeStart } : {}),
    ...(timeEnd ? { timeEnd } : {}),
  });
  return think(CHECK.summary, ['本楼对不上剧本,只给摘要正文']) + json;
}

function replyBatch(messages) {
  const user = messages.filter(m => m.role === 'user').map(m => String(m.content ?? '')).join('\n');
  const start = user.indexOf('━━ 第 1 楼 ━━');
  const segments = (start >= 0 ? user.slice(start) : user).split(/(?=━━ 第 \d+ 楼 ━━)/).filter(s => s.includes('━━ 第'));
  const floors = segments.map((seg, i) => {
    const canned = matchCanned(seg);
    const { timeStart, timeEnd, body } = bodyLines(seg);
    return {
      n: i + 1,
      summary: canned?.summary ?? firstSentence(body.join('')),
      ...(timeStart ? { timeStart } : {}),
      ...(timeEnd ? { timeEnd } : {}),
    };
  });
  return think(CHECK.batch, [`共 ${floors.length} 楼,按楼序各给摘要与起止时间`]) + JSON.stringify({ floors });
}

function replyResummary(messages) {
  const user = messages.filter(m => m.role === 'user').map(m => String(m.content ?? '')).join('\n');
  const blocks = user.split(/\n\s*\n/).filter(b => /^\[\d+\]/.test(b.trim()));
  const parts = blocks.map(b => firstSentence(b.replace(/^\[\d+\]\s*/, '').replace(/^\([^)]*\)\s*/, '').trim()));
  return think(CHECK.resummary, [`融合 ${blocks.length} 段,各取首句示意`]) + JSON.stringify({ summary: parts.join('') });
}

/** 按「正常模式」应该返回的完整正文。 */
export function answerFor(messages) {
  switch (classify(messages).kind) {
    case 'ping':
      return 'ok';
    case 'batch':
      return replyBatch(messages);
    case 'resummary':
      return replyResummary(messages);
    case 'summary':
      return replySummary(messages);
    default:
      return '【测试台】收到了一类未识别的请求,没有准备好的回复。';
  }
}

/* ============ 请求执行 ============ */

class FakeApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function abortError() {
  return new DOMException('Aborted', 'AbortError');
}

function cloneMessages(messages) {
  try {
    return JSON.parse(JSON.stringify(messages ?? []));
  } catch {
    return [{ role: 'user', content: String(messages) }];
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** 卡住模式:等到放行或被中止。 */
function hangUntilReleased(signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      state.hanging.delete(release);
      reject(abortError());
    };
    const release = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    if (signal?.aborted) return onAbort();
    state.hanging.add(release);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 执行一次请求并返回文本。不会向真实网络发任何东西。
 * @param {Array<{role:string,content:string}>} messages 请求消息
 * @param {{ signal?: AbortSignal, via?: string, model?: string }} [options] via:'main'(generateRaw)或 'channel'(副 API 渠道)
 * @returns {Promise<string>}
 */
export async function respond(messages, options = {}) {
  const list = cloneMessages(messages);
  const { kind } = classify(list);
  const mode = state.mode;
  const record = {
    id: ++state.seq,
    at: Date.now(),
    via: options.via ?? 'channel',
    model: options.model ?? '',
    kind,
    mode,
    released: false,
    messages: list,
    status: 'pending',
    durationMs: 0,
    response: '',
    error: '',
  };
  state.log.unshift(record);
  if (state.log.length > LOG_LIMIT) state.log.length = LOG_LIMIT;

  const started = performance.now();
  const finish = patch => Object.assign(record, patch, { durationMs: Math.round(performance.now() - started) });

  try {
    if (mode === 'hang') {
      await hangUntilReleased(options.signal);
      record.released = true;
    } else {
      await sleep(MODES.find(m => m.id === mode)?.delayMs ?? 250, options.signal);
    }

    if (mode === 'error') {
      const err = new FakeApiError('副 API 请求失败 (500): 测试台模拟的服务端错误', 500);
      finish({ status: 'error', error: err.message });
      throw err;
    }

    let content = answerFor(list);
    if (mode === 'empty') content = '';
    if (mode === 'badjson') content = '抱歉,我不能协助处理这段内容。';
    finish({ status: 'ok', response: content });
    return content;
  } catch (e) {
    if (record.status === 'pending') {
      finish({ status: e?.name === 'AbortError' ? 'aborted' : 'error', error: e?.message ?? String(e) });
    }
    throw e;
  }
}

function sseChunks(content, size = SSE_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < content.length; i += size) chunks.push(content.slice(i, i + size));
  return chunks;
}

/**
 * 副 API 渠道路径:等价于酒馆的 /api/backends/chat-completions/generate。
 * 非流式返回 OpenAI 风格 JSON;流式返回 text/event-stream,按小块推送 delta.content。
 * @param {RequestInit & { body?: string }} init 插件发给 fetch 的原始参数
 * @returns {Promise<Response>}
 */
export async function fetchResponse(init = {}) {
  let body = {};
  try {
    body = typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? {});
  } catch {
    /* 请求体不是 JSON:按空请求处理 */
  }
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const signal = init.signal ?? undefined;

  let content;
  try {
    content = await respond(messages, { signal, via: 'channel', model: String(body.model ?? '') });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    // 酒馆代理把上游失败包成 { error: { message } } 返回,状态码取通用的 500
    return new Response(JSON.stringify({ error: { message: e?.message ?? String(e), code: 500 } }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (body.stream !== true) {
    const payload = { choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] };
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  const encoder = new TextEncoder();
  const streamBody = new ReadableStream({
    async start(controller) {
      for (const piece of sseChunks(content)) {
        if (signal?.aborted) break;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`));
        await new Promise(resolve => setTimeout(resolve, SSE_CHUNK_GAP_MS));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(streamBody, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

/* ============ 给控制面板用的接口 ============ */

const KIND_LABEL = { summary: '单楼摘要', batch: '批量补摘', resummary: '总结', ping: '连通测试', chat: '未识别' };

export const fake = {
  get mode() {
    return state.mode;
  },
  setMode(mode) {
    if (!MODES.some(m => m.id === mode)) throw new Error(`未知的假模型模式:${mode}`);
    state.mode = mode;
  },
  /** 放行所有卡住的请求。返回放行数量。 */
  release() {
    const count = state.hanging.size;
    for (const release of [...state.hanging]) release();
    state.hanging.clear();
    return count;
  },
  get hangingCount() {
    return state.hanging.size;
  },
  requests() {
    return state.log.map(record => ({ ...record }));
  },
  clearRequests() {
    state.log.length = 0;
  },
  /** 事件日志里的一条短摘要,例如「单楼摘要 · 副 API 渠道 · 正常」。 */
  describe(record) {
    const kind = KIND_LABEL[record.kind] ?? record.kind;
    const via = record.via === 'main' ? '主 API' : '副 API 渠道';
    return `${kind} · ${via} · ${record.mode}`;
  },
};
