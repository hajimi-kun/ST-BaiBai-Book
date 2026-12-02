// 测试台外框的逻辑:面板上的每个控件都转成对假酒馆页面里 window.bench 的调用。
// 外框与假酒馆页面同源,可以直接访问 iframe.contentWindow,不需要 postMessage。

const iframe = document.getElementById('tavern');
const $ = (selector, root = document) => root.querySelector(selector);

/** 视口预设。自适应 = 填满右侧舞台;其余给固定尺寸,酒馆的移动端样式按 iframe 宽度生效。 */
const VIEWPORTS = [
  { id: 'auto', label: '自适应' },
  { id: 'desktop', label: '桌面 1280', width: 1280, height: 860 },
  { id: 'tablet', label: '平板 768', width: 768, height: 1024 },
  { id: 'phone', label: '手机 390', width: 390, height: 844 },
];
/** 插件设置里会在酒馆界面上加入口的四项(文案对齐插件设置页)。 */
const HOST_UI = [
  { key: 'showTopBar', label: '顶栏按钮' },
  { key: 'showQuickReply', label: '快速回复按钮' },
  { key: 'showFloorPanel', label: '楼内面板' },
  { key: 'showOrb', label: '悬浮球' },
];
/** 插件六个页面的中文名,顺序与插件导航一致(见 bench/host/runtime.js 的 PAGE_IDS)。 */
const PAGE_LABELS = ['摘要', '物品', '场景', '角色', '变量', '设置'];
const POLL_MS = 600;
const STATUS_TEXT = { ok: '完成', error: '出错', aborted: '已取消', pending: '进行中' };
const KIND_LABEL = { summary: '单楼摘要', batch: '批量补摘', resummary: '总结', ping: '连通测试', chat: '未识别' };

/** 请求列表里的一行说明,例如「单楼摘要 · 副 API 渠道 · 正常」。 */
function describeRequest(record) {
  const kind = KIND_LABEL[record.kind] ?? record.kind;
  const via = record.via === 'main' ? '主 API' : '副 API 渠道';
  return [kind, via, record.mode].join(' · ');
}

const ui = {
  build: $('#st-build'),
  plugin: $('#st-plugin'),
  buildError: $('#st-build-error'),
  chat: $('#st-chat'),
  note: $('#st-note'),
  wrap: $('#frame-wrap'),
  overlay: $('#stage-overlay'),
  presets: $('#viewport-presets'),
  landscape: $('#viewport-landscape'),
  theme: $('#theme-select'),
  background: $('#background-select'),
  dim: $('#pref-dim'),
  swipeAll: $('#pref-swipe-all'),
  autoOpen: $('#pref-auto-open'),
  pageButtons: $('#page-buttons'),
  hostToggles: $('#plugin-ui-toggles'),
  scriptProgress: $('#script-progress'),
  floorSelect: $('#floor-select'),
  floorText: $('#floor-text'),
  chatSelect: $('#chat-select'),
  mode: $('#mode-select'),
  modeHint: $('#mode-hint'),
  hanging: $('#hanging'),
  tabs: $('#viewer-tabs'),
  viewerList: $('#viewer-list'),
  viewerDetail: $('#viewer-detail'),
  viewerCount: $('#viewer-count'),
};

const state = {
  /** @type {{ rev: number, building: boolean, error: string, builtAt: number } | null} */
  build: null,
  /** 插件窗口在重载前是否打开、停在哪一页;重载后恢复 */
  restore: null,
  tab: 'requests',
  selected: { requests: null, injections: null },
  selectedFloor: null,
  viewport: 'auto',
  busy: false,
  noteTimer: 0,
  /** 遮罩当前是哪种:reload / first-build / error / not-ready;空串 = 没有遮罩 */
  overlayKind: '',
};

/* ============ 小工具 ============ */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) node.append(child);
  return node;
}

function formatTime(ms) {
  const d = new Date(ms);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const formatCount = n => Number(n || 0).toLocaleString('zh-CN');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function tavern() {
  return iframe.contentWindow;
}

/** 假酒馆页面重载后 window.bench 会消失,所以每次都现取。 */
function bench() {
  return tavern().bench ?? null;
}

function setNote(text, tone = '') {
  clearTimeout(state.noteTimer);
  if (!text) {
    ui.note.hidden = true;
    ui.note.textContent = '';
    return;
  }
  ui.note.hidden = false;
  ui.note.textContent = text;
  ui.note.dataset.tone = tone;
  if (tone !== 'busy') state.noteTimer = setTimeout(() => setNote(''), tone === 'bad' ? 9000 : 4000);
}

/** kind 标明遮罩的来源,状态刷新时据此决定要不要自动关掉它。 */
function setOverlay(kind, text = '', tone = 'busy') {
  state.overlayKind = kind;
  if (!kind) {
    ui.overlay.hidden = true;
    return;
  }
  ui.overlay.hidden = false;
  ui.overlay.dataset.tone = tone;
  ui.overlay.textContent = text;
}

/** 等插件的公共接口就位。 */
async function untilReady(timeoutMs = 30000) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (bench()?.pluginReady()) return true;
    await sleep(150);
  }
  return false;
}

/** 跑一个会改状态的动作:期间锁住面板,把进度和报错写在状态区。 */
async function run(label, task) {
  if (state.busy) {
    setNote('上一个动作还没结束,请稍等');
    return undefined;
  }
  state.busy = true;
  document.body.classList.add('is-busy');
  setNote(`${label}…`, 'busy');
  try {
    return await task();
  } catch (e) {
    console.error(`[测试台] ${label}失败`, e);
    setNote(`${label}失败:${e instanceof Error ? e.message : String(e)}`, 'bad');
    return undefined;
  } finally {
    state.busy = false;
    document.body.classList.remove('is-busy');
    await refreshStatus();
  }
}

/** 记下触发前的请求编号:waitIdle 只看编号比它大的请求。 */
const latestRequestId = () => bench().requests()[0]?.id ?? 0;

/* ============ 重载与恢复 ============ */

function capturePluginWindow() {
  const plugin = bench()?.snapshot().plugin;
  return plugin ? { open: plugin.open, pageIndex: plugin.pageIndex } : null;
}

function reloadTavern(restore = capturePluginWindow()) {
  state.restore = restore;
  state.selectedFloor = null;
  setOverlay('reload', '正在重载假酒馆页面…');
  tavern().location.reload();
}

function bindTavernEvents() {
  // 假酒馆页面上点了楼层号或编辑按钮:在面板里选中这一层
  tavern().addEventListener('bench:pick-floor', event => selectFloor(event.detail.mesid, false));
  tavern().addEventListener('bench:edit-floor', event => selectFloor(event.detail.mesid, true));
}

/**
 * 假酒馆页面加载完之后做的事。可能被调用两次(监听挂上时页面已经加载完,随后 load 事件又到一次),
 * 所以用一个递增的令牌让后到的调用作废。
 */
let tavernLoadToken = 0;

async function onTavernLoad() {
  const token = ++tavernLoadToken;
  bindTavernEvents();
  // 页面刚换文档、模块还没执行:等 window.bench 挂上
  for (let i = 0; i < 100 && !bench(); i++) await sleep(100);
  if (token !== tavernLoadToken) return;
  if (!bench()) {
    setOverlay('not-ready', '假酒馆页面没有启动起来(没找到 window.bench)。按 F12 看控制台,或看构建是否报错。点击关闭这层提示。', 'bad');
    return;
  }
  setOverlay('reload', '正在加载插件…');
  const ready = await untilReady();
  if (token !== tavernLoadToken) return;
  if (!ready) {
    setOverlay('not-ready', '插件没有加载成功(window.STBaiBaiBook 未注册)。按 F12 看控制台里的报错。点击关闭这层提示。', 'bad');
    return;
  }
  const restore = state.restore;
  state.restore = null;
  if (restore?.open) await bench().openPlugin(restore.pageIndex);
  setOverlay(null);
  await initSelects();
  await refreshStatus();
}

iframe.addEventListener('load', () => void onTavernLoad());

// 重载中的遮罩不能点掉(页面确实还没就绪);其余提示点一下就关
ui.overlay.addEventListener('click', () => {
  if (state.overlayKind !== 'reload') setOverlay(null);
});

/* ============ 状态刷新 ============ */

async function fetchBuildStatus() {
  try {
    const res = await fetch('/__bench/status', { cache: 'no-store' });
    state.build = await res.json();
  } catch {
    state.build = { rev: 0, building: false, error: '连不上测试台服务(serve.mjs 可能已退出)', builtAt: 0 };
  }
}

function renderBuildStatus() {
  const { rev, building, error, builtAt } = state.build ?? {};
  if (!state.build) return;
  if (error) {
    ui.build.textContent = `构建:失败${building ? '(正在重试…)' : ''}`;
    ui.build.dataset.tone = 'bad';
    ui.buildError.hidden = false;
    ui.buildError.textContent = error;
    if (state.overlayKind !== 'reload') setOverlay('error', `构建失败,页面里还是上一次成功的产物:\n\n${error}\n\n点击关闭这层提示。`, 'bad');
  } else if (building) {
    ui.build.textContent = '构建:进行中…';
    ui.build.dataset.tone = 'busy';
    ui.buildError.hidden = true;
    if (state.overlayKind === 'error') setOverlay(null);
    if (!rev && state.overlayKind !== 'reload') setOverlay('first-build', '首次构建中,请稍候…');
  } else {
    ui.build.textContent = `构建:成功(#${rev},${formatTime(builtAt)})`;
    ui.build.dataset.tone = 'ok';
    ui.buildError.hidden = true;
    if (state.overlayKind === 'error' || state.overlayKind === 'first-build') setOverlay(null);
  }
}

function renderSnapshot() {
  const snapshot = bench()?.snapshot();
  if (!snapshot) {
    ui.plugin.textContent = '插件:未就绪';
    ui.plugin.dataset.tone = 'busy';
    return;
  }
  ui.plugin.textContent = snapshot.plugin.loaded ? '插件:已加载' : '插件:加载中…';
  ui.plugin.dataset.tone = snapshot.plugin.loaded ? 'ok' : 'busy';
  const pending = snapshot.pendingRequests ? `,${snapshot.pendingRequests} 个请求进行中` : '';
  ui.chat.textContent = `${snapshot.chatId} · ${snapshot.floors} 楼 · 已隐藏 ${snapshot.hidden} 楼${pending}`;

  const canSend = !snapshot.pendingUserTurn && snapshot.script.nextKind === 'user';
  // 剧本走完之后「让 AI 回复」「只追加 AI 楼」改用兜底回复,所以只在还在等回复时禁用前者
  $('button[data-act="sendNext"]').disabled = !canSend;
  $('button[data-act="generateNext"]').disabled = false;
  $('button[data-act="appendAi"]').disabled = false;
  const next = snapshot.script.exhausted ? '已走完,之后用兜底回复' : `下一楼是${snapshot.script.nextKind === 'user' ? '用户发言' : 'AI 回复'}`;
  ui.scriptProgress.textContent = `剧本进度:${snapshot.script.cursor} / ${snapshot.script.total},${next}${snapshot.pendingUserTurn ? ';上一条发言还等着回复' : ''}`;
  ui.hanging.textContent = snapshot.hanging ? `${snapshot.hanging} 个请求卡着` : '';
  $('button#btn-release').disabled = snapshot.hanging === 0;
}

async function refreshStatus() {
  await fetchBuildStatus();
  renderBuildStatus();
  renderSnapshot();
  renderPageButtons();
  renderHostToggles();
  syncPrefs();
  refreshFloorSelect();
  refreshChatSelect();
  if (state.tab === 'requests' || state.tab === 'events') renderViewer();
}

/* ============ 视口 ============ */

function applyViewport() {
  const preset = VIEWPORTS.find(v => v.id === state.viewport);
  for (const button of ui.presets.children) button.setAttribute('aria-pressed', String(button.dataset.id === state.viewport));
  if (!preset.width) {
    ui.wrap.classList.remove('is-fixed');
    ui.wrap.style.width = '';
    ui.wrap.style.height = '';
    return;
  }
  let { width, height } = preset;
  if (ui.landscape.checked) [width, height] = [height, width];
  ui.wrap.classList.add('is-fixed');
  ui.wrap.style.width = `${width}px`;
  ui.wrap.style.height = `${height}px`;
}

for (const preset of VIEWPORTS) {
  ui.presets.append(
    el('button', { type: 'button', class: 'secondary', 'data-id': preset.id, title: preset.width ? `${preset.width} × ${preset.height}` : '填满右侧区域' }, preset.label),
  );
}
ui.presets.addEventListener('click', event => {
  const id = event.target.closest('button')?.dataset.id;
  if (!id) return;
  state.viewport = id;
  applyViewport();
});
ui.landscape.addEventListener('change', applyViewport);

/* ============ 外观 ============ */

function replaceOptions(select, entries, current) {
  select.replaceChildren(...entries.map(([value, label]) => el('option', { value }, label)));
  select.value = current ?? '';
}

async function initSelects() {
  const b = bench();
  if (!b) return;
  replaceOptions(ui.theme, (await b.themes()).map(t => [t.id, `${t.name}(${t.source})`]), b.themeId());
  let backgrounds = [];
  try {
    backgrounds = await (await fetch('/__bench/backgrounds', { cache: 'no-store' })).json();
  } catch {
    backgrounds = [];
  }
  replaceOptions(ui.background, [['', '(无背景)'], ...backgrounds.map(name => [name, name])], b.snapshot().prefs.background);
  replaceOptions(ui.mode, b.modes().map(m => [m.id, m.label]), b.snapshot().mode);
  renderModeHint();
}

function renderModeHint() {
  const mode = bench()?.modes().find(m => m.id === ui.mode.value);
  ui.modeHint.textContent = mode?.hint ?? '';
}

ui.theme.addEventListener('change', () => void run('切换主题', () => bench().setTheme(ui.theme.value)));

ui.background.addEventListener('change', () => void run('切换背景', () => bench().setPrefs({ background: ui.background.value })));

ui.mode.addEventListener('change', () => {
  bench().setMode(ui.mode.value);
  renderModeHint();
});

/** 偏好复选框:值以假酒馆页为准,只有用户操作时才写回去。 */
function syncPrefs() {
  const prefs = bench()?.snapshot().prefs;
  if (!prefs) return;
  ui.dim.checked = !!prefs.dimHidden;
  ui.swipeAll.checked = !!prefs.swipeAll;
  ui.autoOpen.checked = !!prefs.openOnLoad;
}

ui.dim.addEventListener('change', () => void bench().setPrefs({ dimHidden: ui.dim.checked }));
ui.swipeAll.addEventListener('change', () => void bench().setPrefs({ swipeAll: ui.swipeAll.checked }));
ui.autoOpen.addEventListener('change', () => void bench().setPrefs({ openOnLoad: ui.autoOpen.checked }));

/* ============ 插件界面 ============ */

function renderPageButtons() {
  const plugin = bench()?.snapshot().plugin;
  for (const button of ui.pageButtons.children) {
    button.setAttribute('aria-pressed', String(!!plugin?.open && Number(button.dataset.index) === plugin.pageIndex));
  }
}

PAGE_LABELS.forEach((label, index) => {
  ui.pageButtons.append(el('button', { type: 'button', 'data-index': String(index), title: `打开插件并停在「${label}」页` }, label));
});
ui.pageButtons.addEventListener('click', event => {
  const index = event.target.closest('button')?.dataset.index;
  if (index === undefined) return;
  void run('打开插件', async () => {
    const result = await bench().openPlugin(Number(index));
    if (!result.ok) throw new Error(result.reason);
  });
});

$('button#btn-close-plugin').addEventListener('click', () => void run('关闭窗口', () => bench().closePlugin()));
$('button#btn-reload').addEventListener('click', () => run('重载', async () => reloadTavern()));

function renderHostToggles() {
  const flags = bench()?.pluginUiFlags();
  if (!flags) return;
  for (const button of ui.hostToggles.children) button.setAttribute('aria-pressed', String(!!flags[button.dataset.key]));
}

for (const { key, label } of HOST_UI) {
  ui.hostToggles.append(el('button', { type: 'button', class: 'secondary', 'data-key': key, title: '对应插件设置页里的同名开关' }, label));
}
ui.hostToggles.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const on = button.getAttribute('aria-pressed') !== 'true';
  void run(`${on ? '打开' : '关闭'}「${button.textContent}」`, async () => {
    await bench().setPluginUi(button.dataset.key, on);
    // 插件只在启动时按开关注入/移除这些入口,所以改完要重载
    reloadTavern();
  });
});

/* ============ 剧本 ============ */

function floorLabel(floor) {
  const marks = [];
  if (floor.is_user) marks.push('用户');
  if (floor.omit) marks.push('番外');
  else if (!floor.is_user) marks.push(floor.hasLeaf ? '已摘要' : '待摘要');
  if (floor.is_system) marks.push('已隐藏');
  if (!floor.is_user && floor.swipes > 1) marks.push(`第 ${floor.swipe_id + 1}/${floor.swipes} 页`);
  return `#${floor.mesid} ${floor.name}${marks.length ? ` · ${marks.join(' · ')}` : ''}`;
}

function refreshFloorSelect() {
  const list = bench()?.messageList() ?? [];
  const signature = list.map((_, i) => floorLabel(bench().floor(i))).join('|');
  if (ui.floorSelect.dataset.signature === signature) return;
  ui.floorSelect.dataset.signature = signature;
  const kept = state.selectedFloor !== null && state.selectedFloor < list.length;
  // 之前选中的楼还在就保持选中、不动正文;否则改选末楼并载入它的正文
  const next = kept ? state.selectedFloor : list.length - 1;
  ui.floorSelect.replaceChildren(...list.map((_, i) => el('option', { value: String(i) }, floorLabel(bench().floor(i)))));
  ui.floorSelect.value = String(next);
  if (!kept) loadFloorText(next);
  state.selectedFloor = next;
}

function loadFloorText(mesid) {
  ui.floorText.value = bench()?.floor(mesid)?.mes ?? '';
}

function selectFloor(mesid, focusEditor) {
  state.selectedFloor = mesid;
  ui.floorSelect.value = String(mesid);
  loadFloorText(mesid);
  ui.floorSelect.closest('.group')?.scrollIntoView({ block: 'nearest' });
  if (focusEditor) {
    ui.floorText.focus();
    const end = ui.floorText.value.length;
    ui.floorText.setSelectionRange(end, end);
  }
}

ui.floorSelect.addEventListener('change', () => selectFloor(Number(ui.floorSelect.value), false));

function selectedFloorId() {
  const id = Number(ui.floorSelect.value);
  return Number.isInteger(id) ? id : -1;
}

async function swipeFloor(direction) {
  const result = await bench().swipe(selectedFloorId(), direction);
  if (!result.ok) throw new Error(result.reason);
}

$('button#btn-swipe-left').addEventListener('click', () => void run('翻到上一页', () => swipeFloor('left')));
$('button#btn-swipe-right').addEventListener('click', () => void run('翻到下一页', () => swipeFloor('right')));

$('button#btn-delete-floor').addEventListener('click', () => {
  const id = selectedFloorId();
  if (id < 0) return;
  if (!window.confirm(`删除第 ${id} 楼?后面的楼层号会依次前移。`)) return;
  void run('删除楼层', async () => {
    const result = await bench().deleteFloor(id);
    if (!result.ok) throw new Error(result.reason);
    state.selectedFloor = Math.min(id, bench().snapshot().floors - 1);
    ui.floorSelect.dataset.signature = '';
    loadFloorText(state.selectedFloor);
  });
});

$('button#btn-edit-floor').addEventListener('click', () => {
  const id = selectedFloorId();
  if (id < 0) return;
  void run('保存正文', async () => {
    const result = await bench().editFloor(id, ui.floorText.value);
    if (!result.ok) throw new Error(result.reason);
  });
});

/** 触发一轮动作后等假模型的请求告一段落,再把结果说清楚。 */
async function afterAction(label, action) {
  const before = latestRequestId();
  const result = await action();
  if (result && result.ok === false) throw new Error(result.reason ?? '动作没有执行');
  const idle = await bench().waitIdle({ after: before });
  if (result?.intercepted) {
    setNote(`${label}:生成被插件拦截,末尾插入了提示楼。到摘要页的「未摘要楼层」里补摘,或切换假模型后重试。`);
  } else if (idle) {
    setNote(`${label}:完成,假模型的请求已处理完。`);
  } else {
    setNote(`${label}:已执行,但没有等到摘要请求(这一步可能本来就没有要摘要的楼层,或假模型卡住了)。`);
  }
}

for (const button of document.querySelectorAll('button[data-act]')) {
  button.addEventListener('click', () => {
    const act = button.dataset.act;
    void run(button.textContent, async () => {
      const b = bench();
      if (act === 'sendNext') return afterAction('发送', () => b.sendNext());
      if (act === 'generateNext') return afterAction('生成', () => b.generateNext());
      if (act === 'appendAi') return b.appendAi();
      const result = await b.makeBacklog();
      setNote(`追加了 ${result.ids.length} 条没有摘要的 AI 楼:除末楼外都算缺口,再点「让 AI 回复」会被拦截。`);
    });
  });
}

function refreshChatSelect() {
  const chats = bench()?.chats();
  if (!chats) return;
  const signature = chats.map(c => `${c.id}:${c.current ? 1 : 0}:${c.floors}`).join('|');
  if (ui.chatSelect.dataset.signature === signature) return;
  ui.chatSelect.dataset.signature = signature;
  const options = [
    ['rich', '丰富剧本(带完整记忆的示例)'],
    ['blank', '空白剧本(只有开场白)'],
    ...chats.filter(c => c.seed === 'new').map(c => [c.id, `新建的对话 ${c.id}(${c.floors} 楼)`]),
  ];
  ui.chatSelect.replaceChildren(...options.map(([value, label]) => el('option', { value }, label)));
  const current = chats.find(c => c.current);
  ui.chatSelect.value = current?.seed === 'new' ? current.id : current?.seed === 'blank' ? 'blank' : 'rich';
}

ui.chatSelect.addEventListener('change', () =>
  void run('切换对话', async () => {
    await bench().switchChat(ui.chatSelect.value);
    state.selectedFloor = null;
    ui.floorSelect.dataset.signature = '';
  }),
);

$('button#btn-reset-chat').addEventListener('click', () => {
  if (!window.confirm('把当前这份剧本恢复成初始样子?插件设置不动;在它上面追加的楼层和改动会丢。')) return;
  void run('恢复剧本', async () => {
    await bench().resetChat(ui.chatSelect.value === 'blank' ? 'blank' : 'rich');
    state.selectedFloor = null;
    ui.floorSelect.dataset.signature = '';
  });
});

$('button#btn-new-chat').addEventListener('click', () =>
  void run('新建对话', async () => {
    await bench().newChat();
    state.selectedFloor = null;
    ui.floorSelect.dataset.signature = '';
  }),
);

/* ============ 假模型 ============ */

$('button#btn-release').addEventListener('click', () => {
  const count = bench().release();
  setNote(count ? `放行了 ${count} 个卡住的请求` : '没有卡住的请求');
});

/* ============ 查看器 ============ */

function showDetail(...children) {
  ui.viewerDetail.replaceChildren(...children);
}

function pre(text) {
  return el('pre', { text: text || '(空)' });
}

function hint(text) {
  return el('p', { class: 'hint', text });
}

function renderViewer() {
  const b = bench();
  if (!b) return;
  if (state.tab === 'requests') renderRequests(b);
  else if (state.tab === 'events') renderEvents(b);
  else if (state.tab === 'injections') renderInjections(b);
  else renderRegistrations(b);
}

function renderRequests(b) {
  const list = b.requests();
  const signature = list.map(r => `${r.id}${r.status}`).join('|');
  ui.viewerCount.textContent = `${list.length} 条(最多保留 60 条)`;
  if (ui.viewerList.dataset.signature !== signature) {
    ui.viewerList.dataset.signature = signature;
    ui.viewerList.replaceChildren(
      ...list.map(record => {
        const tone = record.status === 'ok' ? 'ok' : record.status === 'pending' ? 'busy' : 'bad';
        return el(
          'button',
          { type: 'button', class: 'viewer-item', 'data-id': String(record.id), 'aria-current': state.selected.requests === record.id },
          `#${record.id} ${formatTime(record.at)} · ${describeRequest(record)} · `,
          el('span', { class: tone, text: STATUS_TEXT[record.status] ?? record.status }),
          ` · ${record.durationMs}ms${record.model ? ` · ${record.model}` : ''}`,
        );
      }),
    );
  }
  const current = list.find(record => record.id === state.selected.requests);
  if (current) renderRequestDetail(current);
  else if (state.selected.requests !== null) {
    state.selected.requests = null;
    showDetail(hint('选中的那条已被挤掉。点左边的一条查看内容。'));
  }
}

function renderRequestDetail(record) {
  const children = [
    el('p', {
      class: 'detail-title',
      text: `请求 #${record.id} · ${describeRequest(record)} · ${STATUS_TEXT[record.status] ?? record.status} · ${record.durationMs}ms`,
    }),
  ];
  record.messages.forEach((message, i) => {
    const role = String(message?.role ?? '?');
    const content = typeof message?.content === 'string' ? message.content : JSON.stringify(message?.content ?? '', null, 2);
    // 第一条用户消息默认展开:待摘要的正文就在里面
    children.push(
      el('details', { class: 'msg', open: i === 0 && role === 'user' }, el('summary', { text: `[${i + 1}] ${role} · ${formatCount(content.length)} 字` }), pre(content)),
    );
  });
  if (record.error) children.push(el('p', { class: 'detail-title', text: '出错' }), pre(record.error));
  children.push(el('p', { class: 'detail-title', text: '模型返回' }), pre(record.response));
  showDetail(...children);
}

function renderInjections(b) {
  const list = b.injections();
  ui.viewerCount.textContent = `${list.length} 个槽位`;
  ui.viewerList.replaceChildren(
    ...list.map(entry =>
      el(
        'button',
        { type: 'button', class: 'viewer-item', 'data-key': entry.key, 'aria-current': state.selected.injections === entry.key },
        `${entry.key}\n`,
        el('span', {
          class: 'muted',
          text: `  ${formatCount(entry.chars)} 字 · 深度 ${entry.depth} · 角色 ${entry.role} · 写过 ${entry.sets} 次`,
        }),
      ),
    ),
  );
  const current = list.find(entry => entry.key === state.selected.injections);
  if (current) {
    showDetail(el('p', { class: 'detail-title', text: `${current.key}(深度 ${current.depth},角色 ${current.role},第 ${current.sets} 次写入)` }), pre(current.value));
  } else {
    showDetail(hint(list.length ? '点左边的一个槽位查看注入的全文。' : '还没有注入。插件加载或摘要完成后会写入。'));
  }
}

function renderEvents(b) {
  const list = b.events();
  const signature = `${list.length}:${list[0]?.seq ?? 0}`;
  ui.viewerCount.textContent = `${list.length} 条`;
  if (ui.viewerList.dataset.signature === signature) return;
  ui.viewerList.dataset.signature = signature;
  ui.viewerList.replaceChildren(
    ...list.map(entry =>
      el(
        'div',
        { class: 'viewer-event' },
        el('span', { class: 'ev', text: `#${entry.seq} ${formatTime(entry.at)} ${entry.event}` }),
        ` ${entry.args.join(', ')}`,
      ),
    ),
  );
  showDetail(hint('事件按发生顺序记录(新的在上)。带 bench: 前缀的是测试台自己的动作,用来和酒馆事件对照时序。'));
}

function renderRegistrations(b) {
  const { slash, macros } = b.registrations();
  ui.viewerCount.textContent = `${slash.length} 条命令 · ${macros.length} 个宏`;
  const engineLabel = engine => (engine === 'experimental' ? '新版宏引擎' : '旧版宏引擎');
  ui.viewerList.replaceChildren(
    ...[
      ...slash.map(command => el('div', { class: 'viewer-event' }, el('span', { class: 'ev', text: `/${command.name}` }), ` ${command.help}`)),
      ...macros.map(macro =>
        el('div', { class: 'viewer-event' }, el('span', { class: 'ev', text: `{{${macro.name}}}` }), ` (${engineLabel(macro.engine)}) ${macro.description}`),
      ),
    ],
  );
  showDetail(hint('插件启动时会向酒馆注册 /bbs-get 命令和一组 {{bbs…}} 宏。这里为空说明注册那一步失败或插件还没加载完(看控制台)。'));
}

ui.tabs.addEventListener('click', event => {
  const tab = event.target.closest('[role="tab"]')?.dataset.tab;
  if (!tab) return;
  state.tab = tab;
  for (const button of ui.tabs.children) button.setAttribute('aria-selected', String(button.dataset.tab === tab));
  renderViewer();
});

ui.viewerList.addEventListener('click', event => {
  const item = event.target.closest('.viewer-item');
  if (!item) return;
  if (state.tab === 'requests') state.selected.requests = Number(item.dataset.id);
  if (state.tab === 'injections') state.selected.injections = item.dataset.key;
  renderViewer();
});

$('button#btn-clear-viewer').addEventListener('click', () => {
  const b = bench();
  if (state.tab === 'requests') b.clearRequests();
  if (state.tab === 'events') b.clearEvents();
  state.selected.requests = null;
  ui.viewerList.dataset.signature = '';
  renderViewer();
});

/* ============ 状态导出 / 导入 / 重置 ============ */

$('button#btn-export').addEventListener('click', () => {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/, '-');
  const url = URL.createObjectURL(new Blob([bench().exportState()], { type: 'application/json' }));
  const link = el('a', { href: url, download: `bbs-bench-${stamp}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

$('#import-file').addEventListener('change', event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  void run('导入状态', async () => {
    await bench().importState(await file.text());
    reloadTavern(null);
  });
});

$('button#btn-reset-all').addEventListener('click', () => {
  if (!window.confirm('全部重置?会清掉测试台保存的一切(聊天、插件设置、主题选择),回到初始剧本。不影响真实酒馆。')) return;
  bench().resetAll();
  reloadTavern(null);
});

/* ============ 启动与轮询 ============ */

applyViewport();

setInterval(async () => {
  if (state.busy) return;
  const previousRev = state.build?.rev;
  await refreshStatus();
  // 构建出了新产物:重载假酒馆页面,并恢复插件窗口的开关与所在页
  const build = state.build;
  if (previousRev && build.rev !== previousRev && !build.error && !build.building) reloadTavern();
}, POLL_MS);

(async () => {
  await refreshStatus();
  // 监听挂上时假酒馆页面可能已经加载完(load 事件不会再补发),这里主动检查一次
  if (iframe.contentDocument?.readyState === 'complete' && bench()) await onTavernLoad();
})();
