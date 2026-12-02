// 假酒馆页面的启动脚本:恢复状态 → 挂上酒馆的全局对象 → 照酒馆的方式加载插件。
// 顺序不能乱:插件一加载就会读 getContext() 并把设置写进 extensionSettings,所以宿主必须先就位。
import { fetchResponse } from '../fake/model.js';
import { renderAll, renderFloor, scrollChatToBottom, bindChatUi } from '../shell/render.js';
import { PAGE_IDS, applyPrefs, bench, getContext, init, view } from './runtime.js';

const EXT_PREFIX = '/scripts/extensions/third-party/ST-BaiBai-Book/';
/** 插件发给酒馆服务端代理的补全请求路径(src/api/client.ts 的 GENERATE_URL)。 */
const GENERATE_PATH = '/api/backends/chat-completions/generate';
const STATUS_POLL_MS = 1000;
/** 插件自己记录「上次停在哪一页」的本机存储键(src/state/ui.ts)。 */
const PLUGIN_PAGE_KEY = 'bbs.ui.page.v1';

const nativeFetch = window.fetch.bind(window);
/** 插件的 manifest:加载扩展时读入,也是更新检测被接管后回给插件的内容。 */
let extensionManifest = null;

/**
 * 接管页面发出的请求。三件事:
 *  1. 副 API 渠道的请求在酒馆里发往服务端代理,这里直接交给假模型;
 *  2. 测试台服务端没实现的酒馆接口(柏宝库、向量后端探测等)照服务端的口径回 404,但不走网络:
 *     真的 404 会在控制台留下一条报错,淹没真正的问题;
 *  3. 发往外网的请求一律拦下(更新检测回一份本地 manifest,等于「已是最新」;其余回 502 让插件按「后端不可用」降级),
 *     保证测试台不会把任何东西发到真实服务上。
 */
const SERVER_API_PREFIXES = ['/api/backends/chat-completions/status', '/api/extensions/discover', '/api/images/upload'];

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

function installFetchWrapper() {
  const unimplemented = new Set();
  window.fetch = async (input, options) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : (input?.url ?? '');
    let url;
    try {
      url = new URL(raw, location.href);
    } catch {
      return nativeFetch(input, options);
    }
    if (url.origin !== location.origin) {
      if (url.host === 'raw.githubusercontent.com' && url.pathname.endsWith('/ST-BaiBai-Book/main/manifest.json')) {
        return jsonResponse(200, extensionManifest);
      }
      console.info(`[测试台] 外网请求已拦下:${url.host}`);
      return jsonResponse(502, { error: { message: `测试台不访问外网,已拦下:${url.host}` } });
    }
    if (url.pathname === GENERATE_PATH) return fetchResponse(options ?? {});
    if (url.pathname.startsWith('/api/') && !SERVER_API_PREFIXES.some(prefix => url.pathname.startsWith(prefix))) {
      if (!unimplemented.has(url.pathname)) {
        unimplemented.add(url.pathname);
        console.info(`[测试台] 酒馆接口测试台没有实现,已按未安装处理(404):${url.pathname}`);
      }
      return jsonResponse(404, { error: { message: `测试台未实现该接口:${url.pathname}` } });
    }
    return nativeFetch(input, options);
  };
}

/** 照酒馆 addExtensionScript:读 manifest,再以模块脚本的形式加载 manifest.js 指向的入口。 */
async function loadExtension() {
  const res = await nativeFetch(`${EXT_PREFIX}manifest.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`读不到插件 manifest(HTTP ${res.status})`);
  const manifest = await res.json();
  extensionManifest = manifest;
  bench.registerExtensionManifest(manifest);
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = 'ST-BaiBai-Book-js';
    script.type = 'module';
    script.src = `${EXT_PREFIX}${manifest.js}`;
    script.async = true;
    script.onerror = () => reject(new Error(`插件脚本加载失败:${script.src}`));
    script.onload = () => resolve();
    document.body.appendChild(script);
  });
}

/** 等插件的公共只读接口挂上 window.STBaiBaiBook(它在设置 hydrate、引擎绑定之后才注册)。 */
async function waitForPlugin(timeoutMs = 20000) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (bench.pluginReady()) return true;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return false;
}

/** 魔法棒菜单:酒馆用 Popper 把菜单定位在按钮上方;测试台自己算位置,效果相同。 */
let wandOpen = false;

function placeWandMenu() {
  const button = document.getElementById('extensionsMenuButton');
  const menu = document.getElementById('extensionsMenu');
  if (!button || !menu) return;
  const rect = button.getBoundingClientRect();
  menu.style.position = 'fixed';
  menu.style.top = 'auto';
  menu.style.left = `${Math.max(4, Math.round(rect.left))}px`;
  menu.style.bottom = `${Math.max(4, Math.round(window.innerHeight - rect.top + 6))}px`;
}

function setWandOpen(open) {
  wandOpen = open;
  const menu = document.getElementById('extensionsMenu');
  if (!menu) return;
  if (open) {
    placeWandMenu();
    menu.style.display = 'flex';
  } else {
    menu.style.display = 'none';
  }
}

function bindWandMenu() {
  const button = document.getElementById('extensionsMenuButton');
  const menu = document.getElementById('extensionsMenu');
  if (!button || !menu) return;

  // 酒馆:菜单里有可见项才显示魔法棒按钮。这里只有一个扩展(插件),它把入口追加进来时才显示。
  const syncButton = () => {
    const hasItems = [...menu.children].some(child => child.style.display !== 'none');
    button.style.display = hasItems ? 'flex' : 'none';
    if (!hasItems) setWandOpen(false);
  };
  syncButton();
  new MutationObserver(syncButton).observe(menu, { childList: true });

  button.addEventListener('click', event => {
    event.stopPropagation();
    setWandOpen(!wandOpen);
  });
  // 点菜单里的项(插件入口自己会把菜单收起)或点页面别处都关闭菜单
  document.addEventListener('click', event => {
    if (!wandOpen) return;
    if (event.target.closest('#extensionsMenuButton')) return;
    setWandOpen(false);
  });
  window.addEventListener('resize', () => {
    if (wandOpen) placeWandMenu();
  });
}

/**
 * 构建状态轮询。单独打开时版本号一变就自己整页刷新;带外框时刷新由外框控制(它要记住插件窗口的状态),
 * 这里只把状态写到 bench.build 供外框读取。
 */
function watchBuild() {
  let lastRev = null;
  const standalone = window.parent === window;
  setInterval(async () => {
    let status;
    try {
      status = await (await nativeFetch('/__bench/status', { cache: 'no-store' })).json();
    } catch {
      return;
    }
    Object.assign(bench.build, status);
    if (!standalone) return;
    if (lastRev === null) lastRev = status.rev;
    else if (status.rev !== lastRev) {
      await bench.flush();
      window.removeEventListener('beforeunload', persistOnLeave);
      location.reload();
    }
  }, STATUS_POLL_MS);
}

function persistOnLeave() {
  void bench.flush();
}

async function main() {
  await init();
  view.renderAll = () => {
    renderAll();
    scrollChatToBottom();
  };
  view.renderFloor = mesid => {
    const isLast = mesid === bench.snapshot().floors - 1;
    renderFloor(mesid);
    if (isLast) scrollChatToBottom();
  };

  applyPrefs();
  await bench.setTheme(bench.themeId());
  bindChatUi();

  // 宿主就位后才能加载插件
  window.SillyTavern = { getContext };
  window.bench = bench;
  installFetchWrapper();
  window.addEventListener('beforeunload', persistOnLeave);

  view.renderAll();
  bindWandMenu();
  watchBuild();

  try {
    await loadExtension();
  } catch (e) {
    console.error('[测试台] 插件加载失败', e);
    window.toastr?.error?.(e instanceof Error ? e.message : String(e), '测试台');
    return;
  }

  const ready = await waitForPlugin();
  if (!ready) {
    console.warn('[测试台] 等了 20 秒插件还没就绪(window.STBaiBaiBook 未注册),请看控制台报错');
    return;
  }
  if (!bench.snapshot().prefs.openOnLoad) return;
  // 单独打开 /tavern 时按插件自己记住的页打开;带外框时由外框面板决定停在哪一页
  const stored = localStorage.getItem(PLUGIN_PAGE_KEY);
  await bench.openPlugin(PAGE_IDS.indexOf(stored ?? ''));
}

main().catch(e => {
  console.error('[测试台] 启动失败', e);
  document.getElementById('chat')?.replaceChildren();
  const notice = document.createElement('div');
  notice.className = 'bench-notice';
  notice.textContent = `测试台启动失败:${e instanceof Error ? e.message : String(e)}`;
  document.body.appendChild(notice);
});
