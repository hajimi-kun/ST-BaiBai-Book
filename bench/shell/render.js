// 聊天区渲染:把宿主运行时里的消息画成一条条 .mes,做法照酒馆的 addOneMessage。
// 显示文本的处理顺序也照酒馆 messageFormatting:先过显示用的正则脚本,再转 Markdown,最后包引号。
import { avatarDataUrl, CHARACTER } from '../seed/demo-story.mjs';

/** 酒馆 regex_placement 的取值:0 = 仅影响显示(MD_DISPLAY),1 = 用户输入,2 = AI 输出。 */
export const PLACEMENT = Object.freeze({ MD_DISPLAY: 0, USER_INPUT: 1, AI_OUTPUT: 2 });
/** 与酒馆 summary.txt 无关的内置开关:显示楼层号(酒馆默认关;测试台里挑楼层要用,故默认开)。 */
const SHOW_MESSAGE_ID = true;

/* ============ 显示用正则(照酒馆 regex/engine.js 的 getRegexedString) ============ */

const regexCache = new Map();

/** 酒馆把正则存成 "/…/flags" 字符串;编译失败或格式不对时返回 null(该脚本不生效)。 */
function compileFindRegex(findRegex) {
  if (regexCache.has(findRegex)) return regexCache.get(findRegex);
  const m = String(findRegex ?? '').match(/^\/(.*)\/([a-z]*)$/s);
  let regex = null;
  try {
    regex = m ? new RegExp(m[1], m[2]) : null;
  } catch {
    regex = null;
  }
  regexCache.set(findRegex, regex);
  return regex;
}

/** 酒馆的替换串写法:{{match}} 与 $0 指整段命中,$1… 与 $<名> 指捕获组。 */
function runRegexScript(script, text) {
  if (!script || script.disabled || !script.findRegex || !text) return text;
  const regex = compileFindRegex(script.findRegex);
  if (!regex) return text;
  const template = String(script.replaceString ?? '');
  return text.replace(regex, (...args) => {
    const named = typeof args[args.length - 1] === 'object' ? args[args.length - 1] : {};
    const numbered = args.slice(1, typeof args[args.length - 1] === 'object' ? -3 : -2);
    return template
      .replace(/\{\{match\}\}/gi, () => args[0])
      .replace(/\$0\b/g, () => args[0])
      .replace(/\$(\d+)/g, (_, n) => numbered[Number(n) - 1] ?? '')
      .replace(/\$<([^>]+)>/g, (_, name) => named[name] ?? '');
  });
}

/**
 * 对文本应用全部「仅显示」的正则脚本。depth 是该楼距聊天末尾的可见楼层距离,酒馆用它做深浅范围过滤。
 * @param {string} text 原文
 * @param {number} placement PLACEMENT 里的值
 * @param {{ depth?: number }} [options]
 */
export function applyDisplayRegex(text, placement, options = {}) {
  let finalString = text;
  if (typeof text !== 'string' || !text) return finalString;
  const scripts = window.bench?.regexScripts?.() ?? [];
  const { depth } = options;
  for (const script of scripts) {
    if (!script || script.disabled || script.markdownOnly !== true) continue;
    if (!Array.isArray(script.placement) || !script.placement.includes(placement)) continue;
    if (typeof depth === 'number') {
      if (typeof script.minDepth === 'number' && script.minDepth >= -1 && depth < script.minDepth) continue;
      if (typeof script.maxDepth === 'number' && script.maxDepth >= 0 && depth > script.maxDepth) continue;
    }
    finalString = runRegexScript(script, finalString);
  }
  return finalString;
}

/* ============ Markdown(酒馆用 showdown,测试台用一个够用的小转换器) ============ */

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inline(text) {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(（])\*([^*\s][^*]*)\*(?=[\s)）,.;:!?。,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');
}

/** 酒馆的 showdown 扩展会把成对引号包成 <q>(吃主题的引号色)。这里处理英文、弯引号、书名号、直角引号与全角引号。 */
function wrapQuotes(html) {
  return html.replace(
    /"([^"\n]*)"|“([^”\n]*)”|«([^»\n]*)»|「([^」\n]*)」|『([^』\n]*)』|＂([^＂\n]*)＂/g,
    (match, ...groups) => `<q>${groups.find(g => g !== undefined) ?? ''}</q>`,
  );
}

/**
 * 够用的小转换器:空行分段,段内换行变 <br>,支持标题、引用块、无序列表、代码围栏与行内强调。
 * 输入是测试台的剧本或用户手输的文本,属于可信内容;HTML 标签按酒馆默认(不转义)原样保留。
 */
export function markdownToHtml(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let paragraph = [];
  let list = [];
  let code = null;
  let quote = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    out.push(`<p>${wrapQuotes(inline(paragraph.join('<br>')))}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    out.push(`<ul>${list.map(item => `<li>${wrapQuotes(inline(item))}</li>`).join('')}</ul>`);
    list = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    out.push(`<blockquote>${quote.map(line => `<p>${wrapQuotes(inline(line))}</p>`).join('')}</blockquote>`);
    quote = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (const raw of lines) {
    if (code) {
      if (/^```/.test(raw)) {
        out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
        code = null;
      } else code.push(raw);
      continue;
    }
    if (/^```/.test(raw)) {
      flushAll();
      code = [];
      continue;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      flushAll();
      continue;
    }
    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      out.push(`<h${level}>${wrapQuotes(inline(heading[2]))}</h${level}>`);
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      flushParagraph();
      flushQuote();
      list.push(trimmed.replace(/^[-*]\s+/, ''));
      continue;
    }
    if (/^>\s?/.test(trimmed)) {
      flushParagraph();
      flushList();
      quote.push(trimmed.replace(/^>\s?/, ''));
      continue;
    }
    paragraph.push(trimmed);
  }
  if (code) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
  flushAll();
  return out.join('');
}

/* ============ 组装一条消息 ============ */

function names() {
  return window.bench.names();
}

/** 头像用首字的圆形色块:省得为假酒馆准备图片文件。 */
function avatarFor(message, isUser, name1, name2) {
  const name = message.name || (isUser ? name1 : name2);
  const palette = isUser ? ['#6b7f5e', '#f3efe4'] : message.name === CHARACTER.name ? ['#4f6d8f', '#ffffff'] : ['#8a6d5c', '#ffffff'];
  return avatarDataUrl([...name][0] ?? '?', palette[0]);
}

function displayText(message, messageId, depth) {
  const placement = message.is_user ? PLACEMENT.USER_INPUT : PLACEMENT.AI_OUTPUT;
  const shown = applyDisplayRegex(message.mes ?? '', placement, { depth });
  return markdownToHtml(shown);
}

/** 距聊天末尾的可见楼层距离(隐藏楼不计),与酒馆 messageFormatting 里的算法一致。 */
function depthOf(messages, messageId) {
  let index = -1;
  let count = 0;
  messages.forEach((m, i) => {
    if (m.is_system) return;
    if (i === messageId) index = count;
    count += 1;
  });
  return index === -1 ? undefined : count - 1 - index;
}

/** 画出一楼(或用最新数据重画)。 */
function buildMes(message, messageId, messages) {
  const { name1, name2 } = names();
  const isUser = message.is_user === true;
  const isSystem = message.is_system === true;
  const characterName = message.name || (isUser ? name1 : name2);
  const mes = document.getElementById('message_template').content.firstElementChild.cloneNode(true);

  mes.setAttribute('mesid', String(messageId));
  mes.setAttribute('ch_name', characterName);
  mes.setAttribute('is_user', String(isUser));
  mes.setAttribute('is_system', String(isSystem));
  mes.setAttribute('bookmark_link', message.extra?.bookmark_link ?? '');
  mes.setAttribute('timestamp', message.send_date ?? '');
  mes.setAttribute('type', message.extra?.type ?? 'normal');
  mes.querySelector('.avatar img').src = avatarFor(message, isUser, name1, name2);
  mes.querySelector('.name_text').textContent = characterName;
  mes.querySelector('.mesIDDisplay').textContent = SHOW_MESSAGE_ID ? String(messageId) : '';
  mes.querySelector('.mes_text').innerHTML = displayText(message, messageId, depthOf(messages, messageId));

  // 翻页:与酒馆同款类名。swipes_visible 才显示左箭头;停在最后一页时右箭头高亮
  const swipes = Array.isArray(message.swipes) ? message.swipes : [];
  const page = message.swipe_id ?? 0;
  if (!isUser && swipes.length) {
    mes.classList.toggle('swipes_visible', swipes.length > 1 || messageId === 0);
    mes.classList.toggle('last_swipe', page >= swipes.length - 1);
    mes.querySelector('.swipes-counter').textContent = `${page + 1} / ${swipes.length}`;
  }
  mes.querySelector('.swipe_left').title = '上一页';
  mes.querySelector('.swipe_right').title = '下一页';
  return mes;
}

function chatElement() {
  return document.getElementById('chat');
}

/** 重画或新建第 mesid 楼。 */
export function renderFloor(mesid) {
  const chatEl = chatElement();
  const message = window.bench.floor(mesid);
  if (!chatEl || !message) return;
  const messages = window.bench.messageList();
  const fresh = buildMes(messages[mesid], mesid, messages);
  const existing = chatEl.querySelector(`.mes[mesid="${mesid}"]`);
  if (existing) existing.replaceWith(fresh);
  else chatEl.appendChild(fresh);
  markLast();
}

/** 新的末楼出现后,把 .last_mes 挪到它头上(酒馆的翻页箭头显示与否取决于这个类)。 */
function markLast() {
  const chatEl = chatElement();
  if (!chatEl) return;
  const all = chatEl.querySelectorAll('.mes');
  all.forEach(el => el.classList.remove('last_mes'));
  all[all.length - 1]?.classList.add('last_mes');
}

/** 整段聊天重画。 */
export function renderAll() {
  const chatEl = chatElement();
  if (!chatEl) return;
  const messages = window.bench.messageList();
  const fragment = document.createDocumentFragment();
  messages.forEach((message, id) => fragment.appendChild(buildMes(message, id, messages)));
  chatEl.replaceChildren(fragment);
  markLast();
}

/** 滚到底部(照酒馆 scrollChatToBottom 的无动画版本)。 */
export function scrollChatToBottom() {
  const chatEl = chatElement();
  if (!chatEl) return;
  chatEl.scrollTop = chatEl.scrollHeight;
}

/* ============ 页面上的交互 ============ */

/**
 * 向外层控制面板打招呼:楼层号被点(在面板里选中这一楼)、编辑按钮被点(在面板里打开这一楼的编辑)。
 * 单独打开 /tavern 时没有外层,事件发出去没有人听,不影响任何功能。
 */
function notifyFrame(type, mesid) {
  window.dispatchEvent(new CustomEvent(type, { detail: { mesid } }));
}

/** 翻页箭头、发送按钮:都只做最小必要的行为。 */
export function bindChatUi() {
  const chatEl = chatElement();
  chatEl.addEventListener('click', event => {
    const mes = event.target.closest('.mes');
    if (!mes) return;
    const mesid = Number(mes.getAttribute('mesid'));
    if (!Number.isInteger(mesid)) return;
    if (event.target.closest('.mesIDDisplay')) {
      notifyFrame('bench:pick-floor', mesid);
      return;
    }
    if (event.target.closest('.mes_edit')) {
      notifyFrame('bench:edit-floor', mesid);
      return;
    }
    const arrow = event.target.closest('.swipe_left, .swipe_right');
    if (!arrow) return;
    void window.bench
      .swipe(mesid, arrow.classList.contains('swipe_left') ? 'left' : 'right')
      .then(result => {
        if (!result.ok) window.toastr?.info?.(result.reason, '测试台');
      });
  });

  const textarea = document.getElementById('send_textarea');
  const send = async () => {
    const text = textarea.value.trim();
    if (!text) return;
    textarea.value = '';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await window.bench.generateNext({ userText: text });
    scrollChatToBottom();
  };
  document.getElementById('send_but').addEventListener('click', () => void send());
  // 与酒馆默认一致:回车发送,Shift+回车换行
  textarea.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void send();
    }
  });
  textarea.addEventListener('input', () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  });
}
