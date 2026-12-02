// 无头浏览器驱动:用系统自带的 Edge 或 Chrome,经 DevTools 协议控制,不装任何依赖。
// 只做自检脚本需要的几件事:打开页面、执行表达式、收集控制台报错与失败的请求。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 按顺序找第一个存在的浏览器可执行文件;可用环境变量 BBS_BENCH_BROWSER 指定。 */
const CANDIDATES = [
  process.env.BBS_BENCH_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** DevTools 协议的最小客户端:发命令、收事件。 */
class DevTools {
  #ws;
  #nextId = 1;
  #pending = new Map();
  #listeners = new Map();

  constructor(ws) {
    this.#ws = ws;
    ws.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const waiter = this.#pending.get(message.id);
        if (!waiter) return;
        this.#pending.delete(message.id);
        if (message.error) waiter.reject(new Error(`${message.error.message}(${message.error.code})`));
        else waiter.resolve(message.result);
        return;
      }
      for (const listener of this.#listeners.get(message.method) ?? []) listener(message.params, message.sessionId);
    });
  }

  send(method, params = {}, sessionId) {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  on(method, listener) {
    const list = this.#listeners.get(method) ?? [];
    list.push(listener);
    this.#listeners.set(method, list);
  }

  once(method, sessionId, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`等待事件超时:${method}`));
      }, timeoutMs);
      const listener = (params, eventSession) => {
        if (eventSession !== sessionId) return;
        clearTimeout(timer);
        off();
        resolve(params);
      };
      const off = () => {
        const list = this.#listeners.get(method) ?? [];
        this.#listeners.set(
          method,
          list.filter(l => l !== listener),
        );
      };
      this.on(method, listener);
    });
  }
}

/** 把控制台参数压成一行文本。 */
function argText(arg) {
  if (arg.value !== undefined) return typeof arg.value === 'string' ? arg.value : JSON.stringify(arg.value);
  return arg.description ?? arg.unserializableValue ?? arg.type;
}

/**
 * 启动无头浏览器并打开一个空白页。
 * @returns {Promise<{ evaluate, navigate, sleep, close, errors, warnings, failedRequests }>}
 */
export async function launchBrowser() {
  const executable = CANDIDATES.find(candidate => fs.existsSync(candidate));
  if (!executable) {
    throw new Error('找不到 Edge 或 Chrome。可用环境变量 BBS_BENCH_BROWSER 指定浏览器可执行文件的路径。');
  }

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbs-bench-profile-'));
  const child = spawn(
    executable,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--window-size=1500,950',
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  );

  const cleanup = () => {
    try {
      child.kill();
    } catch {
      /* 浏览器已经退出 */
    }
    // 配置目录里还有浏览器在写的文件,稍等后再删;删不掉也不影响结果
    setTimeout(() => fs.rmSync(profileDir, { recursive: true, force: true }), 1500).unref?.();
  };

  // 端口写 0 时浏览器自选端口,并把端口与路径写进配置目录下的这个文件
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  let portInfo = null;
  for (let i = 0; i < 150 && !portInfo; i++) {
    try {
      const text = fs.readFileSync(portFile, 'utf8').split('\n');
      if (text[0] && text[1]) portInfo = { port: text[0].trim(), path: text[1].trim() };
    } catch {
      /* 文件还没写出来 */
    }
    if (!portInfo) await sleep(100);
  }
  if (!portInfo) {
    cleanup();
    throw new Error('无头浏览器没有报出调试端口(启动失败?)');
  }

  const ws = new WebSocket(`ws://127.0.0.1:${portInfo.port}${portInfo.path}`);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('连不上无头浏览器的调试端口')), { once: true });
  });
  const devtools = new DevTools(ws);

  const { targetId } = await devtools.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await devtools.send('Target.attachToTarget', { targetId, flatten: true });
  for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await devtools.send(`${domain}.enable`, {}, sessionId);

  /** 控制台报错与未捕获异常(自检的判定依据之一是「没有这些」)。 */
  const errors = [];
  const warnings = [];
  const failedRequests = [];
  devtools.on('Runtime.exceptionThrown', params => {
    const detail = params.exceptionDetails;
    errors.push(`未捕获异常:${detail.exception?.description ?? detail.text}`.trim());
  }, );
  devtools.on('Runtime.consoleAPICalled', params => {
    const text = params.args.map(argText).join(' ');
    if (params.type === 'error') errors.push(`console.error:${text}`);
    else if (params.type === 'warning') warnings.push(text);
  });
  devtools.on('Log.entryAdded', ({ entry }) => {
    // 资源加载失败(404 等)只走这条日志,不一定有 console.error,所以单独收
    if (entry.level === 'error') errors.push(`日志:${entry.text}${entry.url ? `(${entry.url})` : ''}`);
  });
  devtools.on('Network.responseReceived', ({ response }) => {
    if (response.status >= 400) failedRequests.push(`${response.status} ${response.url}`);
  });
  devtools.on('Network.loadingFailed', ({ request, errorText, canceled }) => {
    if (!canceled) failedRequests.push(`加载失败 ${errorText}${request?.url ? `(${request.url})` : ''}`);
  });

  return {
    /** 在页面里执行表达式并取回结果(可返回 Promise)。表达式抛错时在这里原样抛出。 */
    async evaluate(expression) {
      const result = await devtools.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (result.exceptionDetails) {
        throw new Error(`页面内执行出错:${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
      }
      return result.result.value;
    },
    /** 打开地址并等它加载完。 */
    async navigate(url) {
      const loaded = devtools.once('Page.loadEventFired', sessionId);
      await devtools.send('Page.navigate', { url }, sessionId);
      await loaded;
    },
    sleep,
    errors,
    warnings,
    failedRequests,
    async close() {
      try {
        await Promise.race([devtools.send('Browser.close'), sleep(2000)]);
      } catch {
        /* 浏览器已经关了 */
      }
      try {
        ws.close();
      } catch {
        /* 连接已断 */
      }
      cleanup();
    },
  };
}
