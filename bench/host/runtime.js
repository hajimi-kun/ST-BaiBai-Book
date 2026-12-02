// 假酒馆的宿主运行时:扮演真实酒馆里被插件依赖的那一部分。
// 职责:状态与持久化、事件总线(照酒馆 eventSource 的语义)、getContext、斜杠命令、剧本动作。
// 它基本不碰界面:重画哪几楼通过 view 回调交给 shell,加载插件在 boot.js 里做。
import { fake, MODES, respond } from '../fake/model.js';
import {
  CHARACTER as SEED_CHARACTER,
  CONTINUATION,
  FALLBACK_VARS_TEMPLATE,
  PERSONA,
  USER_NAME,
  buildBlankChat,
  buildRichChat,
} from '../seed/demo-story.mjs';
import { registrations, resetRegistrations } from './registrations.js';
/**
 * 命令与参数类必须按「插件动态 import 时的那个地址」引入(也就是酒馆里的真实路径,由测试台服务端映射到桩文件),
 * 否则浏览器会把同一份文件当成两个模块,插件注册的命令在这里的 SlashCommandParser.commands 里就看不到。
 */
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';
import {
  ARGUMENT_TYPE,
  SlashCommandArgument,
  SlashCommandEnumValue,
  SlashCommandNamedArgument,
} from '/scripts/slash-commands/SlashCommandArgument.js';
import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { getWorldInfoNames, getWorldInfoPrompt } from './worldinfo.js';

export const STORAGE_KEY = 'bbs-bench/v1';
export const STATE_VERSION = 1;
export const RICH_CHAT_ID = 'bench-rich';
export const BLANK_CHAT_ID = 'bench-blank';
/** 主上下文上限:照酒馆 getContext.maxContext 的口径给一个定值。 */
const MAX_CONTEXT = 65536;
/** 事件日志上限:够回看一轮完整流程。 */
const EVENT_LOG_LIMIT = 300;
/** 副 API 渠道的示例:地址指向测试台自己,请求实际到不了网络(fetch 在 boot.js 里被接管)。 */
const BENCH_CHANNEL = {
  id: 'bench-channel',
  name: '示例渠道(测试台)',
  url: 'http://127.0.0.1:18790/v1',
  key: 'bench-key',
  model: 'bench-mini',
  temperature: 1,
  maxTokens: 65535,
  timeoutSec: 180,
  stream: false,
  excludeParams: [],
  reasoningEffort: '',
};
/** 酒馆自带的背景图放在 default/content/backgrounds/,经 /st-assets/backgrounds/ 只读引用。 */
const BACKGROUND_URL_PREFIX = '/st-assets/backgrounds/';
const DEFAULT_BACKGROUND = 'cityscape medieval night.jpg';
const DEFAULT_PREFS = Object.freeze({
  theme: 'st-default',
  dimHidden: true,
  openOnLoad: true,
  swipeAll: false,
  background: DEFAULT_BACKGROUND,
});
/** 插件会在界面里开关的四项宿主侧入口。 */
const PLUGIN_UI_KEYS = ['showTopBar', 'showQuickReply', 'showFloorPanel', 'showOrb'];

/** 插件六个页面的顺序,与 src/pages/registry.ts 一致;面板按这个顺序找到导航按钮。 */
export const PAGE_IDS = ['summary', 'items', 'scenes', 'npcs', 'vars', 'settings'];

/** 酒馆 1.17 的事件名(逐项照抄 scripts/events.js)。 */
export const event_types = Object.freeze({
  APP_INITIALIZED: 'app_initialized',
  APP_READY: 'app_ready',
  EXTRAS_CONNECTED: 'extras_connected',
  MESSAGE_SWIPED: 'message_swiped',
  MESSAGE_SENT: 'message_sent',
  MESSAGE_RECEIVED: 'message_received',
  MESSAGE_EDITED: 'message_edited',
  MESSAGE_DELETED: 'message_deleted',
  MESSAGE_UPDATED: 'message_updated',
  MESSAGE_FILE_EMBEDDED: 'message_file_embedded',
  MESSAGE_REASONING_EDITED: 'message_reasoning_edited',
  MESSAGE_REASONING_DELETED: 'message_reasoning_deleted',
  MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
  MORE_MESSAGES_LOADED: 'more_messages_loaded',
  IMPERSONATE_READY: 'impersonate_ready',
  CHAT_CHANGED: 'chat_id_changed',
  CHAT_LOADED: 'chatLoaded',
  GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
  GENERATION_STARTED: 'generation_started',
  GENERATION_STOPPED: 'generation_stopped',
  GENERATION_ENDED: 'generation_ended',
  SD_PROMPT_PROCESSING: 'sd_prompt_processing',
  EXTENSIONS_FIRST_LOAD: 'extensions_first_load',
  EXTENSION_SETTINGS_LOADED: 'extension_settings_loaded',
  SETTINGS_LOADED: 'settings_loaded',
  SETTINGS_UPDATED: 'settings_updated',
  GROUP_UPDATED: 'group_updated',
  MOVABLE_PANELS_RESET: 'movable_panels_reset',
  SETTINGS_LOADED_BEFORE: 'settings_loaded_before',
  SETTINGS_LOADED_AFTER: 'settings_loaded_after',
  CHATCOMPLETION_SOURCE_CHANGED: 'chatcompletion_source_changed',
  CHATCOMPLETION_MODEL_CHANGED: 'chatcompletion_model_changed',
  OAI_PRESET_CHANGED_BEFORE: 'oai_preset_changed_before',
  OAI_PRESET_CHANGED_AFTER: 'oai_preset_changed_after',
  OAI_PRESET_EXPORT_READY: 'oai_preset_export_ready',
  OAI_PRESET_IMPORT_READY: 'oai_preset_import_ready',
  WORLDINFO_SETTINGS_UPDATED: 'worldinfo_settings_updated',
  WORLDINFO_UPDATED: 'worldinfo_updated',
  CHARACTER_EDITOR_OPENED: 'character_editor_opened',
  CHARACTER_EDITED: 'character_edited',
  CHARACTER_PAGE_LOADED: 'character_page_loaded',
  CHARACTER_GROUP_OVERLAY_STATE_CHANGE_BEFORE: 'character_group_overlay_state_change_before',
  CHARACTER_GROUP_OVERLAY_STATE_CHANGE_AFTER: 'character_group_overlay_state_change_after',
  USER_MESSAGE_RENDERED: 'user_message_rendered',
  CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
  FORCE_SET_BACKGROUND: 'force_set_background',
  CHAT_DELETED: 'chat_deleted',
  CHAT_CREATED: 'chat_created',
  GROUP_CHAT_DELETED: 'group_chat_deleted',
  GROUP_CHAT_CREATED: 'group_chat_created',
  GENERATE_BEFORE_COMBINE_PROMPTS: 'generate_before_combine_prompts',
  GENERATE_AFTER_COMBINE_PROMPTS: 'generate_after_combine_prompts',
  GENERATE_AFTER_DATA: 'generate_after_data',
  GROUP_MEMBER_DRAFTED: 'group_member_drafted',
  GROUP_WRAPPER_STARTED: 'group_wrapper_started',
  GROUP_WRAPPER_FINISHED: 'group_wrapper_finished',
  WORLD_INFO_ACTIVATED: 'world_info_activated',
  TEXT_COMPLETION_SETTINGS_READY: 'text_completion_settings_ready',
  CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready',
  CHAT_COMPLETION_PROMPT_READY: 'chat_completion_prompt_ready',
  CHARACTER_FIRST_MESSAGE_SELECTED: 'character_first_message_selected',
  CHARACTER_DELETED: 'characterDelete',
  CHARACTER_DUPLICATED: 'character_duplicated',
  CHARACTER_RENAMED: 'character_renamed',
  CHARACTER_RENAMED_IN_PAST_CHAT: 'character_renamed_in_past_chat',
  SMOOTH_STREAM_TOKEN_RECEIVED: 'stream_token_received',
  STREAM_TOKEN_RECEIVED: 'stream_token_received',
  STREAM_REASONING_DONE: 'stream_reasoning_done',
  FILE_ATTACHMENT_DELETED: 'file_attachment_deleted',
  WORLDINFO_FORCE_ACTIVATE: 'worldinfo_force_activate',
  OPEN_CHARACTER_LIBRARY: 'open_character_library',
  ONLINE_STATUS_CHANGED: 'online_status_changed',
  IMAGE_SWIPED: 'image_swiped',
  CONNECTION_PROFILE_LOADED: 'connection_profile_loaded',
  CONNECTION_PROFILE_CREATED: 'connection_profile_created',
  CONNECTION_PROFILE_DELETED: 'connection_profile_deleted',
  CONNECTION_PROFILE_UPDATED: 'connection_profile_updated',
  TOOL_CALLS_PERFORMED: 'tool_calls_performed',
  TOOL_CALLS_RENDERED: 'tool_calls_rendered',
  CHARACTER_MANAGEMENT_DROPDOWN: 'charManagementDropdown',
  SECRET_WRITTEN: 'secret_written',
  SECRET_DELETED: 'secret_deleted',
  SECRET_ROTATED: 'secret_rotated',
  SECRET_EDITED: 'secret_edited',
  PRESET_CHANGED: 'preset_changed',
  PRESET_DELETED: 'preset_deleted',
  PRESET_RENAMED: 'preset_renamed',
  PRESET_RENAMED_BEFORE: 'preset_renamed_before',
  MAIN_API_CHANGED: 'main_api_changed',
  WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
  WORLDINFO_SCAN_DONE: 'worldinfo_scan_done',
  MEDIA_ATTACHMENT_DELETED: 'media_attachment_deleted',
  PERSONA_CHANGED: 'persona_changed',
  TTS_JOB_STARTED: 'tts_job_started',
  TTS_AUDIO_READY: 'tts_audio_ready',
  TTS_JOB_COMPLETE: 'tts_job_complete',
});

/**
 * 酒馆的 power_user 里插件唯一会读的字段。酒馆 1.17 默认开新版宏引擎,
 * 插件据此走 macros.register;persona 是 {{persona}} 宏的数据源。
 */
export const power_user = {
  experimental_macro_engine: true,
  persona_description: PERSONA,
};

/* ============ 由 boot.js 注入的界面回调 ============ */

/** 运行时只改数据;重画哪几楼交给 shell。 */
export const view = {
  renderAll: () => {},
  renderFloor: () => {},
};

/* ============ 事件总线 ============ */

/** 把事件参数压成一行短文本进日志:对象只留形状,长文本截断。 */
function brief(value, depth = 0) {
  if (value === null || value === undefined) return String(value);
  if (typeof value === 'string') return value.length > 60 ? `${value.slice(0, 60)}…` : value;
  if (typeof value !== 'object') return String(value);
  if (depth > 1) return '…';
  if (Array.isArray(value)) {
    const head = value.slice(0, 4).map(v => brief(v, depth + 1)).join(', ');
    return `[${head}${value.length > 4 ? ', …' : ''}]`;
  }
  const keys = Object.keys(value);
  return `{${keys.slice(0, 6).map(k => `${k}: ${brief(value[k], depth + 1)}`).join(', ')}${keys.length > 6 ? ', …' : ''}}`;
}

const eventLog = [];
let eventSeq = 0;

/** 记一条事件。除酒馆事件外,测试台自己的关键动作也以 bench: 前缀记进来,方便对照时序。 */
export function logEvent(name, args = []) {
  eventLog.unshift({ seq: ++eventSeq, at: Date.now(), event: name, args: args.map(a => brief(a)) });
  if (eventLog.length > EVENT_LOG_LIMIT) eventLog.length = EVENT_LOG_LIMIT;
}

const BUCKET_ORDER = ['first', 'normal', 'last'];

/**
 * 照酒馆 EventEmitter 的语义:emit 是异步的,逐个等待处理函数返回的 Promise;
 * 单个处理函数抛错只打日志,不影响其它处理函数,emit 自身不拒绝。
 */
class EventBus {
  #handlers = new Map();
  #nextId = 1;

  #add(event, handler, bucket) {
    if (typeof event !== 'string' || typeof handler !== 'function') return null;
    const id = this.#nextId++;
    const list = this.#handlers.get(event) ?? [];
    list.push({ id, fn: handler, bucket });
    list.sort((a, b) => BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket));
    this.#handlers.set(event, list);
    return id;
  }

  on(event, handler) {
    return this.#add(event, handler, 'normal');
  }

  once(event, handler) {
    const id = this.on(event, (...args) => {
      this.off(event, id);
      return handler(...args);
    });
    return id;
  }

  makeFirst(event, handler) {
    return this.#add(event, handler, 'first');
  }

  makeLast(event, handler) {
    return this.#add(event, handler, 'last');
  }

  off(event, idOrHandler) {
    const list = this.#handlers.get(event);
    if (!list) return;
    const next = list.filter(h => h.id !== idOrHandler && h.fn !== idOrHandler);
    if (next.length) this.#handlers.set(event, next);
    else this.#handlers.delete(event);
  }

  async emit(event, ...args) {
    logEvent(event, args);
    const list = this.#handlers.get(event);
    if (!list?.length) return;
    for (const entry of [...list]) {
      try {
        await entry.fn(...args);
      } catch (e) {
        console.error(`[测试台] 事件处理出错: ${event}`, e);
      }
    }
  }

  listenerCount(event) {
    return this.#handlers.get(event)?.length ?? 0;
  }
}

export const eventSource = new EventBus();

/* ============ 状态与持久化 ============ */

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function freshState(varsTemplate) {
  return {
    version: STATE_VERSION,
    chats: {},
    currentChatId: null,
    // 相当于酒馆的 extension_settings:插件的一切设置都写在这里
    extensionSettings: { regex: [] },
    // 测试台自己的偏好(不进插件设置)
    prefs: { ...DEFAULT_PREFS },
    characters: [{ ...SEED_CHARACTER }],
    varsTemplate: varsTemplate ?? FALLBACK_VARS_TEMPLATE,
    savedAt: 0,
  };
}

/** 导出的变量模板可能就是 { json, meaning, rule },也可能只导出了 json 本体。 */
function normalizeVarsTemplate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.json && typeof raw.json === 'object') return raw;
  return { json: raw, meaning: '', rule: '' };
}

/** 读工作区里用户自己导出的变量模板;没有就返回 null,由调用方用内置兜底。 */
async function loadVarsTemplate() {
  try {
    const res = await fetch('/__bench/vars-template');
    if (!res.ok) return null;
    return normalizeVarsTemplate(await res.json());
  } catch {
    return null;
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.version !== STATE_VERSION || !parsed.chats || typeof parsed.chats !== 'object') return null;
    return parsed;
  } catch (e) {
    console.warn('[测试台] 已保存的状态读不出来,按全新启动', e);
    return null;
  }
}

let state = null;
let persistTimer = null;
/**
 * 状态已被丢弃(全部重置、导入覆盖)且页面马上要重载:此后不再落盘,
 * 否则卸载时的保存会把刚清掉或刚覆盖的旧状态又写回去。
 */
let discarded = false;

function schedulePersist() {
  if (discarded) return;
  if (persistTimer) clearTimeout(persistTimer);
  // 设置对象会被插件高频改写(每次摘要都落叶子),防抖落盘免得拖慢界面
  persistTimer = setTimeout(() => void flushPersist(), 300);
}

/** 立即落盘。酒馆的 saveChat / saveMetadata 是同步到磁盘的,这里保持「调用返回即已写入」。 */
async function flushPersist() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (discarded) return;
  state.savedAt = Date.now();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    // 存储写满等情况只提示,不打断操作
    console.warn('[测试台] 状态落盘失败', e);
  }
}

/** 第一次启动时铺一份带完整记忆的示例聊天,并给插件一份能直接用的副 API 渠道。 */
function seedState() {
  const { chat, seedSettings } = buildChat('rich', RICH_CHAT_ID);
  state.chats[RICH_CHAT_ID] = chat;
  state.currentChatId = RICH_CHAT_ID;
  const settings = deepClone(seedSettings.baibai_book ?? {});
  // 摘要/总结指派给示例渠道:走副 API 的 fetch 路径,请求查看器里能看到完整请求
  settings.channels = [BENCH_CHANNEL];
  settings.assignments = { summary: BENCH_CHANNEL.id, resummary: BENCH_CHANNEL.id };
  state.extensionSettings.baibai_book = settings;
}

/** 启动:恢复已保存的状态,没有就播种。必须在加载插件之前完成。 */
export async function init() {
  const varsTemplate = (await loadVarsTemplate()) ?? FALLBACK_VARS_TEMPLATE;
  const saved = loadState();
  if (saved) {
    state = saved;
    state.prefs = { ...DEFAULT_PREFS, ...(saved.prefs ?? {}) };
    state.extensionSettings ??= {};
    if (!Array.isArray(state.extensionSettings.regex)) state.extensionSettings.regex = [];
    state.varsTemplate ??= varsTemplate;
    if (!state.chats[state.currentChatId]) state.currentChatId = Object.keys(state.chats)[0] ?? null;
  } else {
    state = freshState(varsTemplate);
  }
  if (!state.currentChatId) seedState();
  if (!Array.isArray(state.characters) || !state.characters.length) state.characters = [{ ...SEED_CHARACTER }];
  state.characters[0].first_mes ??= state.chats[RICH_CHAT_ID]?.firstMes ?? '';
  resetRegistrations();
  logEvent('bench:init', [state.currentChatId]);
  return state;
}

/* ============ 聊天与消息 ============ */

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

let genSeq = 0;

/** 造一条酒馆格式的消息。AI 楼带 swipes(单页也是数组),用户楼不带。 */
function makeMessage({ isUser, name, text, extra }) {
  const message = {
    name,
    is_user: isUser,
    is_system: false,
    send_date: stamp(),
    mes: text,
    extra: { ...(extra ?? {}) },
  };
  if (!isUser) {
    message.swipes = [text];
    message.swipe_id = 0;
  }
  return message;
}

function currentChat() {
  return state.chats[state.currentChatId] ?? null;
}

function currentMessages() {
  return currentChat()?.messages ?? [];
}

function lastIsUser() {
  const chat = currentMessages();
  return chat.length > 0 && chat[chat.length - 1].is_user === true;
}

/** 用剧本新建一份聊天数据。kind:'rich'(带摘要的完整示例)或 'blank'(只有开场白)。 */
function buildChat(kind, id) {
  const built = kind === 'blank' ? buildBlankChat(id) : buildRichChat(state.varsTemplate, id);
  return {
    chat: {
      id,
      name1: built.chat.name1,
      name2: built.chat.name2,
      characterId: built.chat.characterId,
      messages: built.chat.messages,
      metadata: built.chat.metadata,
      firstMes: built.chat.firstMes,
      // bench:剧本回放进度,不属于酒馆的数据
      bench: { seed: kind, cursor: 0 },
    },
    seedSettings: built.extensionSettingsSeed,
  };
}

function seedKindOf(id) {
  return id === BLANK_CHAT_ID ? 'blank' : 'rich';
}

/** 切到某一份聊天(种子聊天不存在就按剧本新建),并照酒馆广播切聊天事件。 */
async function switchChat(kindOrId) {
  const id = kindOrId === 'blank' || kindOrId === 'rich' ? (kindOrId === 'blank' ? BLANK_CHAT_ID : RICH_CHAT_ID) : String(kindOrId);
  const isSeed = id === RICH_CHAT_ID || id === BLANK_CHAT_ID;
  if (!state.chats[id]) {
    if (!isSeed) throw new Error(`测试台里没有这份聊天:${id}`);
    state.chats[id] = buildChat(seedKindOf(id), id).chat;
  }
  if (state.currentChatId === id) {
    view.renderAll();
    return id;
  }
  state.currentChatId = id;
  view.renderAll();
  logEvent('bench:switchChat', [id]);
  await eventSource.emit(event_types.CHAT_CHANGED, id);
  schedulePersist();
  return id;
}

/** 把种子聊天恢复成剧本原样。插件设置不动。 */
async function resetChat(kindOrId = 'rich') {
  const id = kindOrId === 'blank' ? BLANK_CHAT_ID : RICH_CHAT_ID;
  delete state.chats[id];
  // 当前就停在这份聊天上时先解除关联,保证下面的切换会广播事件
  if (state.currentChatId === id) state.currentChatId = null;
  await switchChat(kindOrId);
  await flushPersist();
  return id;
}

/**
 * 酒馆 doNewChat 的替身(插件「带数据创建新对话」会取它):在当前角色下新建一个只有开场白的聊天并切入。
 */
async function doNewChat() {
  const id = `bench-chat-${Date.now().toString(36)}`;
  const template = state.chats[RICH_CHAT_ID];
  const name1 = template?.name1 ?? USER_NAME;
  const name2 = template?.name2 ?? SEED_CHARACTER.name;
  const first = state.characters[0].first_mes ?? '';
  state.chats[id] = {
    id,
    name1,
    name2,
    characterId: 0,
    messages: [makeMessage({ isUser: false, name: name2, text: first })],
    metadata: {},
    firstMes: first,
    bench: { seed: 'new', cursor: 0 },
  };
  state.currentChatId = id;
  view.renderAll();
  logEvent('bench:newChat', [id]);
  await eventSource.emit(event_types.CHAT_CHANGED, id);
  await flushPersist();
  return id;
}

/** 酒馆 reloadCurrentChat 的替身:整段聊天重画一遍,不广播逐楼事件。 */
async function reloadCurrentChat() {
  view.renderAll();
  await flushPersist();
}

/** 把一条已推入 chat 的 AI 楼画出来并广播「收到回复」两事件(普通生成与 /sendas 共用)。 */
async function announceAiFloor(id, type) {
  await eventSource.emit(event_types.MESSAGE_RECEIVED, id, type);
  view.renderFloor(id);
  await eventSource.emit(event_types.CHARACTER_MESSAGE_RENDERED, id, type);
}

/* ============ 生成流程(顺序照酒馆 Generate) ============ */

/** 推入一条用户发言:照酒馆 SendMessage 的顺序,先广播「已发送」,再画出来,最后广播「用户楼已渲染」。 */
async function sendUserFloor(text) {
  const chat = currentMessages();
  chat.push(makeMessage({ isUser: true, name: currentChat().name1, text }));
  const id = chat.length - 1;
  await eventSource.emit(event_types.MESSAGE_SENT, id);
  view.renderFloor(id);
  await eventSource.emit(event_types.USER_MESSAGE_RENDERED, id);
  schedulePersist();
  return id;
}

/** 插件的 manifest(boot.js 加载扩展时登记),拦截器函数名从这里取。 */
let extensionManifest = null;

/** 照酒馆 runGenerationInterceptors:逐个等待扩展的 generate_interceptor,看它有没有调用 abort。 */
async function runGenerationInterceptors(type) {
  const name = extensionManifest?.generate_interceptor;
  const interceptor = name ? globalThis[name] : null;
  let intercepted = false;
  if (typeof interceptor !== 'function') return intercepted;
  const abort = immediate => {
    intercepted = true;
    logEvent('bench:abort', [immediate]);
  };
  await interceptor(currentMessages(), MAX_CONTEXT, abort, type);
  return intercepted;
}

/**
 * 推入 AI 回复并收尾。被拦截时照酒馆直接返回:没有回复,也不广播「生成结束」。
 * 回复正文用回调给:剧本里的那一楼要在确认没被拦截之后才取,否则被拦截的那一轮会白白消耗掉它。
 */
async function finishTurn(pickText) {
  const chat = currentMessages();
  if (await runGenerationInterceptors('normal')) return { ok: true, intercepted: true, id: -1 };
  chat.push(
    makeMessage({ isUser: false, name: currentChat().name2, text: pickText(), extra: { api: 'bench-main', model: 'bench-main', gen_id: ++genSeq } }),
  );
  const id = chat.length - 1;
  await announceAiFloor(id, 'normal');
  await eventSource.emit(event_types.GENERATION_ENDED, chat.length);
  schedulePersist();
  return { ok: true, intercepted: false, id };
}

function scriptOfChat() {
  const chat = currentChat();
  chat.bench ??= { seed: 'blank', cursor: 0 };
  return chat.bench;
}

/** 剧本回放进度。 */
function scriptState() {
  const script = scriptOfChat();
  const cursor = Number.isInteger(script.cursor) ? script.cursor : 0;
  const next = CONTINUATION[cursor] ?? null;
  return { cursor, total: CONTINUATION.length, nextKind: next?.who ?? null, exhausted: !next };
}

/** 取剧本里的下一楼;下一楼不是要的类型(或已走完)时返回 null,游标不动。 */
function takeFloor(kind) {
  const script = scriptOfChat();
  const next = CONTINUATION[script.cursor];
  if (!next || next.who !== kind) return null;
  script.cursor += 1;
  return next;
}

/** 剧本走完后的兜底回复:带完整时间标签,插件照样能给它做摘要。 */
const FALLBACK_AI =
  '<bbs_start>元和三年三月十六·辰时</bbs_start>\n(剧本已走完)沈砚在望江楼等到中午,街上人来人往,始终没有人来敲门。\n<bbs_end>元和三年三月十六·午时</bbs_end>';

/** 「制造积压」用的占位楼:对不上剧本,假模型只会给出摘要正文。 */
function syntheticAi(n) {
  return `<bbs_start>元和三年三月十三·申时</bbs_start>\n(待补摘要的楼层 ${n})沈砚在望江楼楼下向伙计打听青云观的路,问了一圈谁也说不清。\n<bbs_end>元和三年三月十三·酉时</bbs_end>`;
}

/** 发送剧本里的下一条用户发言。只走到「用户楼已渲染」,回复留给「让 AI 回复」。 */
async function sendNext() {
  const user = takeFloor('user');
  if (!user) {
    return { ok: false, reason: lastIsUser() ? '上一条发言还没有得到回复' : '剧本已走完' };
  }
  await eventSource.emit(event_types.GENERATION_STARTED, 'normal', {}, false);
  const id = await sendUserFloor(user.text);
  logEvent('bench:send', [id]);
  return { ok: true, id };
}

/**
 * 发送一条自拟的用户发言(相当于在聊天输入框里打字发送),只走到「用户楼已渲染」。
 * 不消耗剧本;用来在任意节点触发插件「发新消息时摘要上一条 AI」的处理。
 */
async function sendUser(text) {
  const content = String(text ?? '').trim();
  if (!content) return { ok: false, reason: '发言内容是空的' };
  await eventSource.emit(event_types.GENERATION_STARTED, 'normal', {}, false);
  const id = await sendUserFloor(content);
  logEvent('bench:send', [id]);
  return { ok: true, id };
}

/**
 * 让 AI 回复:走完一轮真实生成的全部顺序。没有待回复的用户发言时先发送剧本里的下一条;
 * 传入 userText 时用它当用户发言(聊天输入框发送走这条)。
 */
async function generateNext(options = {}) {
  await eventSource.emit(event_types.GENERATION_STARTED, 'normal', {}, false);
  if (options.userText !== undefined) {
    await sendUserFloor(options.userText);
  } else if (!lastIsUser()) {
    const user = takeFloor('user');
    if (user) await sendUserFloor(user.text);
  }
  return finishTurn(() => takeFloor('ai')?.text ?? FALLBACK_AI);
}

/** 只追加一条 AI 楼,不过生成拦截器、不触发自动摘要:用来手动造出未摘要的楼层。 */
async function appendAi(text) {
  const chat = currentMessages();
  const content = text ?? takeFloor('ai')?.text ?? FALLBACK_AI;
  chat.push(makeMessage({ isUser: false, name: currentChat().name2, text: content, extra: { api: 'bench-main', model: 'bench-main', gen_id: ++genSeq } }));
  const id = chat.length - 1;
  await announceAiFloor(id, 'normal');
  schedulePersist();
  return { ok: true, id };
}

/**
 * 制造积压:连着追加 count 条没有摘要的 AI 楼。插件把「除末楼外的未摘要 AI 楼」算作缺口,
 * 所以默认造 3 条正好留下 2 个缺口,下一次生成会被拦截并插入提示楼。
 */
async function makeBacklog(count = 3) {
  const n = Math.min(Math.max(1, Number(count) || 3), 10);
  const ids = [];
  for (let i = 1; i <= n; i++) ids.push((await appendAi(syntheticAi(i))).id);
  logEvent('bench:backlog', [n]);
  return { ok: true, ids };
}

/** 翻到另一页。缺省翻最后一条 AI 楼(酒馆里翻页翻的就是末楼)。 */
async function swipe(mesId, direction = 'right') {
  const chat = currentMessages();
  let idx = Number.isInteger(mesId) ? mesId : -1;
  if (idx < 0) {
    for (let i = chat.length - 1; i >= 0; i--) {
      if (!chat[i].is_user) {
        idx = i;
        break;
      }
    }
  }
  const message = chat[idx];
  if (!message || message.is_user) return { ok: false, reason: '这一楼不是 AI 楼,不能翻页' };
  const swipes = Array.isArray(message.swipes) && message.swipes.length ? message.swipes : [message.mes];
  const page = (message.swipe_id ?? 0) + (direction === 'left' ? -1 : 1);
  if (page < 0) return { ok: false, reason: '已经是第一页' };

  const isNew = page >= swipes.length;
  if (isNew) {
    // 酒馆翻过最后一页等于重新生成:测试台没有真的模型,就地合成一页不同的正文
    swipes.push(variantOf(swipes[0]));
    await eventSource.emit(event_types.GENERATION_STARTED, 'swipe', {}, false);
  }
  message.swipes = swipes;
  message.swipe_id = page;
  message.mes = swipes[page];
  await eventSource.emit(event_types.MESSAGE_SWIPED, idx);
  if (isNew) {
    await announceAiFloor(idx, 'swipe');
    await eventSource.emit(event_types.GENERATION_ENDED, chat.length);
  } else {
    view.renderFloor(idx);
  }
  logEvent('bench:swipe', [idx, direction, page]);
  schedulePersist();
  return { ok: true, id: idx, page };
}

/** 合成「另一种写法」的正文:只往正文里加一句,时间标签原样保留。 */
function variantOf(text) {
  const body = String(text);
  const patched = body.replace(/(\r?\n)(<bbs_end>)/, '$1陆青岚把话咽了回去,没有再说下去。$1$2');
  return patched !== body ? patched : `${body}\n陆青岚把话咽了回去,没有再说下去。`;
}

async function deleteFloor(mesId) {
  const chat = currentMessages();
  if (!Number.isInteger(mesId) || !chat[mesId]) return { ok: false, reason: `没有第 ${mesId} 楼` };
  chat.splice(mesId, 1);
  // 后面所有楼的 mesid 都变了,只能整段重画
  view.renderAll();
  logEvent('bench:delete', [mesId]);
  await eventSource.emit(event_types.MESSAGE_DELETED, chat.length);
  schedulePersist();
  return { ok: true, id: mesId };
}

async function editFloor(mesId, text) {
  const message = currentMessages()[mesId];
  if (!message) return { ok: false, reason: `没有第 ${mesId} 楼` };
  message.mes = String(text ?? '');
  const page = message.swipe_id ?? 0;
  if (Array.isArray(message.swipes) && page < message.swipes.length) message.swipes[page] = message.mes;
  view.renderFloor(mesId);
  logEvent('bench:edit', [mesId]);
  await eventSource.emit(event_types.MESSAGE_EDITED, mesId);
  await eventSource.emit(event_types.MESSAGE_UPDATED, mesId);
  schedulePersist();
  return { ok: true, id: mesId };
}

/* ============ 宏、注入位、生成、世界书(getContext 用到的) ============ */

function substituteParams(content) {
  const chat = currentChat();
  return String(content ?? '')
    .replaceAll('{{user}}', chat?.name1 ?? USER_NAME)
    .replaceAll('{{char}}', chat?.name2 ?? SEED_CHARACTER.name)
    .replaceAll('{{persona}}', power_user.persona_description)
    .replaceAll('{{newline}}', '\n');
}

/** 照酒馆:值就是提示词正文,空值代表移除这个注入位。注入位只存在内存里,刷新后由插件重建。 */
const extensionPrompts = {};

function setExtensionPrompt(key, value, position, depth, scan, role, filter) {
  if (!key) return;
  if (!value) {
    delete extensionPrompts[key];
    return;
  }
  const prev = extensionPrompts[key];
  extensionPrompts[key] = {
    value,
    position,
    depth,
    scan: scan ?? false,
    role,
    filter,
    // 下面两项是测试台自己加的,用来看这个注入位被写过多少次、最近一次是什么时候
    sets: (prev?.sets ?? 0) + 1,
    setAt: Date.now(),
  };
}

/** 酒馆 generateRaw 的替身:用「当前主 API」发一次性补全,返回整段文本。 */
async function generateRaw({ prompt } = {}) {
  const messages = typeof prompt === 'string' ? [{ role: 'user', content: prompt }] : (prompt ?? []);
  return respond(messages, { via: 'main' });
}

/* ============ 斜杠命令 ============ */

function parseRange(text) {
  const m = String(text ?? '').trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
  if (!m) return null;
  const start = Number(m[1]);
  const end = m[2] === undefined ? start : Number(m[2]);
  return { start, end: Math.max(start, end) };
}

/** 照酒馆 hideChatMessageRange:改数据、同步页面上的 is_system 属性、保存。不广播事件。 */
async function hideRange(text, unhide) {
  const range = parseRange(text);
  if (!range) throw new Error(`/hide 的参数不对:「${text}」,应为楼层号或 起始-结束`);
  const chat = currentMessages();
  const hide = !unhide;
  for (let i = range.start; i <= range.end; i++) {
    const message = chat[i];
    if (!message) continue;
    message.is_system = hide;
    document.querySelector(`.mes[mesid="${i}"]`)?.setAttribute('is_system', String(hide));
  }
  logEvent(unhide ? 'bench:unhide' : 'bench:hide', [range.start === range.end ? range.start : `${range.start}-${range.end}`]);
  await flushPersist();
}

/** 照酒馆 /sendas:推入一条普通角色消息(非系统楼),api 标成 manual;不触发用户楼事件。 */
async function sendAs(rest) {
  const m = String(rest ?? '').match(/^\s*name=("([^"]*)"|'([^']*)'|(\S*))\s*([\s\S]*)$/);
  if (!m) throw new Error('/sendas 需要 name="角色名"');
  const name = m[2] ?? m[3] ?? m[4] ?? '';
  const text = substituteParams(m[5]);
  const chat = currentMessages();
  chat.push(makeMessage({ isUser: false, name, text, extra: { api: 'manual' } }));
  const id = chat.length - 1;
  await announceAiFloor(id, 'command');
  logEvent('bench:sendas', [name]);
  await flushPersist();
  return text;
}

/** 简易参数拆分:key=value / key="value" 记为具名参数,其余按空白切开记为无名参数。 */
function parseArgs(rest) {
  const named = {};
  const unnamed = [];
  const re = /(\w+)=("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s|]+)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s|]+/g;
  const unquote = s => s.replace(/^["']|["']$/g, '');
  for (const token of String(rest ?? '').match(re) ?? []) {
    const kv = token.match(/^(\w+)=(.*)$/s);
    if (kv) named[kv[1]] = unquote(kv[2]);
    else unnamed.push(unquote(token));
  }
  return { named, unnamed };
}

/** 测试台只实现插件会用到的几条;其它扩展注册过的命令按注册表转发。 */
async function executeSlashCommandsWithOptions(command) {
  const raw = String(command ?? '').trim();
  const m = raw.match(/^\/([\w:-]+)(?:\s+([\s\S]*))?$/);
  if (!m) throw new Error(`测试台只认以 / 开头的单条斜杠命令:「${raw}」`);
  const name = m[1].toLowerCase();
  const rest = m[2] ?? '';
  switch (name) {
    case 'sendas':
      return sendAs(rest);
    case 'hide':
      return hideRange(rest, false);
    case 'unhide':
      return hideRange(rest, true);
    case 'echo':
      return substituteParams(rest);
    default: {
      const registered = SlashCommandParser.commands[name];
      if (registered && typeof registered.callback === 'function') {
        const { named, unnamed } = parseArgs(rest);
        logEvent('bench:slash', [name]);
        return registered.callback(named, unnamed[0] ?? '');
      }
      throw new Error(`测试台没有实现斜杠命令:/${name}`);
    }
  }
}

/* ============ getContext:插件看酒馆的唯一窗口 ============ */

export function getContext() {
  const chat = currentChat();
  return {
    chatId: state.currentChatId,
    chat: chat?.messages ?? [],
    chatMetadata: chat?.metadata ?? {},
    characters: state.characters,
    groups: [],
    name1: chat?.name1 ?? USER_NAME,
    name2: chat?.name2 ?? SEED_CHARACTER.name,
    this_chid: 0,
    characterId: 0,
    groupId: null,
    onlineStatus: 'connected',
    maxContext: MAX_CONTEXT,
    extensionSettings: state.extensionSettings,
    extensionPrompts,
    eventSource,
    eventTypes: event_types,
    event_types,
    getCurrentChatId: () => state.currentChatId,
    getRequestHeaders: () => ({ 'X-CSRF-Token': 'bench', 'Content-Type': 'application/json' }),
    saveSettingsDebounced: schedulePersist,
    saveMetadataDebounced: schedulePersist,
    saveMetadata: flushPersist,
    saveChat: flushPersist,
    saveChatConditional: flushPersist,
    reloadCurrentChat,
    setExtensionPrompt,
    executeSlashCommandsWithOptions,
    executeSlashCommands: executeSlashCommandsWithOptions,
    substituteParams,
    substituteParamsExtended: substituteParams,
    generateRaw,
    getWorldInfoPrompt,
    getWorldInfoNames,
    // 与酒馆 getContext 同款:命令与参数类的引用,供不方便动态 import 的调用方使用
    SlashCommandParser,
    SlashCommand,
    SlashCommandArgument,
    SlashCommandNamedArgument,
    SlashCommandEnumValue,
    ARGUMENT_TYPE,
  };
}

/* ============ 主题(照酒馆 applyThemeColor 一族) ============ */

const THEME_VARS = [
  ['--SmartThemeBodyColor', 'main_text_color'],
  ['--SmartThemeEmColor', 'italics_text_color'],
  ['--SmartThemeUnderlineColor', 'underline_text_color'],
  ['--SmartThemeQuoteColor', 'quote_text_color'],
  ['--SmartThemeBlurTintColor', 'blur_tint_color'],
  ['--SmartThemeChatTintColor', 'chat_tint_color'],
  ['--SmartThemeUserMesBlurTintColor', 'user_mes_blur_tint_color'],
  ['--SmartThemeBotMesBlurTintColor', 'bot_mes_blur_tint_color'],
  ['--SmartThemeShadowColor', 'shadow_color'],
  ['--SmartThemeBorderColor', 'border_color'],
];
const THEME_PROPS = [
  ...THEME_VARS.map(([cssVar]) => cssVar),
  '--SmartThemeCheckboxBgColorR',
  '--SmartThemeCheckboxBgColorG',
  '--SmartThemeCheckboxBgColorB',
  '--SmartThemeCheckboxBgColorA',
  '--blurStrength',
  '--shadowWidth',
  '--fontScale',
  '--sheldWidth',
];

function toggleBodyClass(cls, on) {
  document.body.classList.toggle(cls, !!on);
}

/**
 * 把主题 JSON 写到页面根节点的 CSS 变量上,并切 body 的外观类。传 null 等于酒馆默认外观。
 * 插件的「跟随ST」主题读的正是这些变量,所以必须在加载插件之前先应用。
 */
export function applyTheme(theme) {
  const style = document.documentElement.style;
  for (const prop of THEME_PROPS) style.removeProperty(prop);
  const custom = document.getElementById('custom-style');
  if (custom) custom.remove();

  if (!theme) {
    // 酒馆 index.html 的初始状态:body 带 no-blur,无气泡、无阴影
    toggleBodyClass('no-blur', true);
    toggleBodyClass('bubblechat', false);
    toggleBodyClass('noShadows', false);
    return;
  }

  for (const [cssVar, key] of THEME_VARS) {
    if (typeof theme[key] === 'string' && theme[key]) style.setProperty(cssVar, theme[key]);
  }
  // 复选框等控件要从主文字色里拆出 RGBA 分量
  const rgba = String(theme.main_text_color ?? '').match(/\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/);
  if (rgba) {
    style.setProperty('--SmartThemeCheckboxBgColorR', rgba[1]);
    style.setProperty('--SmartThemeCheckboxBgColorG', rgba[2]);
    style.setProperty('--SmartThemeCheckboxBgColorB', rgba[3]);
    style.setProperty('--SmartThemeCheckboxBgColorA', rgba[4]);
  }
  style.setProperty('--blurStrength', String(theme.blur_strength ?? 10));
  style.setProperty('--shadowWidth', String(theme.shadow_width ?? 2));
  style.setProperty('--fontScale', String(theme.font_scale ?? 1));
  style.setProperty('--sheldWidth', `${theme.chat_width ?? 50}vw`);
  toggleBodyClass('no-blur', !!theme.fast_ui_mode);
  toggleBodyClass('bubblechat', Number(theme.chat_display) === 1);
  toggleBodyClass('noShadows', !!theme.noShadows);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', String(theme.blur_tint_color ?? '#333'));
  if (theme.custom_css) {
    const node = document.createElement('style');
    node.id = 'custom-style';
    node.type = 'text/css';
    node.textContent = String(theme.custom_css);
    document.head.appendChild(node);
  }
}

let themeCache = null;

async function fetchThemes() {
  const res = await fetch('/__bench/themes');
  if (!res.ok) throw new Error('取不到主题列表');
  themeCache = await res.json();
  return themeCache;
}

async function setTheme(id) {
  const list = themeCache ?? (await fetchThemes());
  const entry = list.find(t => t.id === id);
  if (!entry) throw new Error(`没有这个主题:${id}`);
  applyTheme(entry.theme);
  state.prefs.theme = id;
  schedulePersist();
  logEvent('bench:theme', [id]);
  return entry;
}

/* ============ 插件界面(只读 DOM 与点按钮,不进插件内部) ============ */

function pluginRoot() {
  return document.getElementById('bbs-app-host')?.shadowRoot ?? null;
}

function pluginReady() {
  return typeof window !== 'undefined' && !!window.STBaiBaiBook;
}

function pluginUi() {
  const root = pluginRoot();
  const nav = root ? [...root.querySelectorAll('.bbs-nav-item')] : [];
  const active = nav.find(b => b.getAttribute('aria-current') === 'page') ?? null;
  return {
    loaded: pluginReady(),
    mount: !!root?.querySelector('.bbs-root'),
    open: !!root?.querySelector('.bbs-overlay .bbs-window'),
    page: active?.getAttribute('title') ?? null,
    pageIndex: nav.indexOf(active),
    theme: root?.querySelector('.bbs-root')?.getAttribute('data-theme') ?? null,
    floorPanels: document.querySelectorAll('.bbs-fp-host').length,
    orb: !!root?.querySelector('.bbs-orb'),
    topBarButton: !!document.getElementById('bbs-topbar-button'),
    quickReplyButton: !!document.getElementById('bbs-qr-button'),
    menuItem: !!document.getElementById('bbs-menu-item'),
  };
}

/** 打开插件窗口并(可选)切到指定页。页码按导航顺序,见 PAGE_IDS。 */
async function openPlugin(page) {
  const item = document.getElementById('bbs-menu-item');
  if (!item) return { ok: false, reason: '插件还没有加载完' };
  if (!pluginUi().open) item.click();
  // 等窗口挂上;进场动画很短,不依赖它
  for (let i = 0; i < 20 && !pluginUi().open; i++) await new Promise(resolve => setTimeout(resolve, 25));
  const idx = typeof page === 'number' ? page : PAGE_IDS.indexOf(String(page ?? ''));
  if (idx >= 0 && pluginUi().pageIndex !== idx) {
    // 移动端再点当前页会关窗,所以只在目标不是当前页时才点
    pluginRoot()?.querySelectorAll('.bbs-nav-item')[idx]?.click();
  }
  return { ok: true, ui: pluginUi() };
}

function closePlugin() {
  const root = pluginRoot();
  const closeButton = root?.querySelector('.bbs-head button[title="关闭"]');
  if (closeButton) closeButton.click();
  return pluginUi();
}

function pluginUiFlags() {
  const ui = state.extensionSettings.baibai_book?.ui ?? {};
  return Object.fromEntries(PLUGIN_UI_KEYS.map(key => [key, ui[key] === true]));
}

/** 改插件设置里的宿主侧入口开关(顶栏按钮等)。改完需要重载页面才生效。 */
async function setPluginUi(key, on) {
  if (!PLUGIN_UI_KEYS.includes(key)) throw new Error(`不认识的界面开关:${key}`);
  if (!state.extensionSettings.baibai_book || typeof state.extensionSettings.baibai_book !== 'object') {
    throw new Error('插件还没有写入设置,请等它加载完再试');
  }
  const settings = state.extensionSettings.baibai_book;
  settings.ui = { ...(settings.ui ?? {}), [key]: !!on };
  await flushPersist();
}

/* ============ 对外:window.bench ============ */

function injections() {
  return Object.entries(extensionPrompts).map(([key, p]) => ({
    key,
    value: p.value,
    chars: p.value.length,
    depth: p.depth,
    role: p.role,
    position: p.position,
    scan: p.scan,
    sets: p.sets,
    setAt: p.setAt,
  }));
}

function validateImported(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text ?? ''));
  } catch {
    throw new Error('不是合法的 JSON 文本');
  }
  if (parsed?.version !== STATE_VERSION || !parsed.chats || typeof parsed.chats !== 'object' || !parsed.currentChatId) {
    throw new Error('不是测试台导出的状态文件');
  }
  return parsed;
}

/** 触发摘要后,插件还要先读世界书等上下文才发请求;这么久还没发就当这一步没有请求。 */
const REQUEST_START_GRACE_MS = 2000;

/** 把测试台自己的偏好落到页面上:body 上的外观类与背景图。 */
export function applyPrefs() {
  const { dimHidden, swipeAll, background } = state.prefs;
  document.body.classList.toggle('bench-dim-hidden', !!dimHidden);
  // 酒馆 power_user.show_swipe_num_all_messages 对应的 body 类:开了才在非末楼上显示翻页箭头
  document.body.classList.toggle('swipeAllMessages', !!swipeAll);
  const bg = document.getElementById('bg1');
  if (bg) {
    bg.classList.add('cover');
    bg.style.backgroundImage = background ? `url("${BACKGROUND_URL_PREFIX}${encodeURI(background)}")` : '';
  }
}

function setPrefs(patch) {
  Object.assign(state.prefs, patch);
  applyPrefs();
  schedulePersist();
}

/**
 * 等副 API 请求告一段落:面板与自检用,避免靠固定延时猜。
 * @param {{ after?: number, timeoutMs?: number, settleMs?: number }} [options]
 *   after:只看编号大于它的请求(调用前先记下 fake.requests()[0]?.id);settleMs:最后一个请求结束后再观察多久。
 * @returns {Promise<boolean>} 请求都结束了返回 true;超时(或一直在等请求却没等到)返回 false。
 */
async function waitIdle(options = {}) {
  const { after = 0, timeoutMs = 20000, settleMs = 400 } = options;
  const start = performance.now();
  let idleSince = 0;
  for (;;) {
    const log = fake.requests();
    const sawNew = (log[0]?.id ?? 0) > after;
    const pending = log.some(r => r.status === 'pending');
    const waited = performance.now() - start;
    if (sawNew && !pending) {
      if (!idleSince) idleSince = performance.now();
      // 请求回来后插件还要解析、落盘、刷新注入,留一段静默期再算完
      if (performance.now() - idleSince >= settleMs) return true;
    } else if (!sawNew && !pending && waited >= REQUEST_START_GRACE_MS) {
      return false;
    } else {
      idleSince = 0;
    }
    if (waited >= timeoutMs) return false;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

export const bench = {
  pages: PAGE_IDS,
  snapshot() {
    const chat = currentChat();
    const messages = chat?.messages ?? [];
    const script = scriptState();
    return {
      chatId: state.currentChatId,
      seed: chat?.bench?.seed ?? null,
      floors: messages.length,
      hidden: messages.filter(m => m.is_system).length,
      pendingUserTurn: lastIsUser(),
      script: { cursor: script.cursor, total: script.total, nextKind: script.nextKind, exhausted: script.exhausted },
      mode: fake.mode,
      hanging: fake.hangingCount,
      pendingRequests: fake.requests().filter(r => r.status === 'pending').length,
      theme: state.prefs.theme,
      prefs: { ...state.prefs },
      plugin: pluginUi(),
    };
  },
  chats() {
    return Object.values(state.chats).map(c => ({
      id: c.id,
      seed: c.bench?.seed ?? null,
      floors: c.messages?.length ?? 0,
      current: c.id === state.currentChatId,
    }));
  },
  floor(mesId) {
    const message = currentMessages()[mesId];
    return message
      ? { mesid: mesId, name: message.name, is_user: message.is_user, is_system: message.is_system, mes: message.mes, swipe_id: message.swipe_id ?? 0, swipes: message.swipes?.length ?? 1, hasLeaf: !!message.extra?.bbs_leaf, omit: message.extra?.bbs_omit === true }
      : null;
  },
  // 聊天区渲染要用的数据
  messageList: () => currentMessages(),
  names: () => ({ name1: currentChat()?.name1 ?? USER_NAME, name2: currentChat()?.name2 ?? SEED_CHARACTER.name }),
  regexScripts: () => (Array.isArray(state.extensionSettings.regex) ? state.extensionSettings.regex : []),

  // 插件界面
  pluginReady,
  pluginUi,
  pluginUiFlags,
  openPlugin,
  closePlugin,
  setPluginUi,

  // 主题与外观
  async themes() {
    return (themeCache ?? (await fetchThemes())).map(({ id, name, source }) => ({ id, name, source }));
  },
  themeId: () => state.prefs.theme,
  setTheme,
  setPrefs,

  // 剧本动作
  sendNext,
  sendUser,
  generateNext,
  appendAi,
  swipe,
  deleteFloor,
  editFloor,
  makeBacklog,
  waitIdle,

  // 对话
  switchChat,
  resetChat,
  newChat: doNewChat,

  // 假模型
  modes: () => MODES.map(({ id, label, hint }) => ({ id, label, hint })),
  setMode: mode => fake.setMode(mode),
  release: () => fake.release(),
  requests: () => fake.requests(),
  clearRequests: () => fake.clearRequests(),

  // 查看器
  injections,
  events() {
    return eventLog.map(e => ({ ...e }));
  },
  clearEvents() {
    eventLog.length = 0;
  },
  registrations() {
    return {
      slash: registrations.slash.map(c => ({ name: c.name, help: String(c.helpString ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() })),
      macros: registrations.macros.map(m => ({ ...m })),
    };
  },

  // 状态
  exportState() {
    return JSON.stringify(state, null, 2);
  },
  /** 用导出的状态文件覆盖当前状态。调用方随后应重载页面;在此之前不会再保存当前状态。 */
  importState(text) {
    const parsed = validateImported(text);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    discarded = true;
  },
  /** 清掉测试台保存的一切。调用方随后应重载页面;在此之前不会再保存当前状态。 */
  resetAll() {
    localStorage.removeItem(STORAGE_KEY);
    discarded = true;
  },

  // 给 boot.js 用的挂钩
  /** boot.js 读完扩展的 manifest 后登记,生成拦截器的函数名从这里取。 */
  registerExtensionManifest(manifest) {
    extensionManifest = manifest;
  },
  flush: flushPersist,
  /** 构建状态(boot.js 轮询 /__bench/status 后写入),面板刷新前可先读。 */
  build: { rev: 0, building: true, error: '', builtAt: 0 },
};
