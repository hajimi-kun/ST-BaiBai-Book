// 测试台 HTTP 服务:按酒馆的路径布局分发请求。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {
  BENCH_DIR,
  BUILD_OUT,
  EXT_NAME,
  HOST,
  PORT,
  REPO_ROOT,
  ST_DATA,
  ST_DEFAULT_BACKGROUNDS,
  ST_PUBLIC,
  UPLOAD_DIR,
  USER_VARS_TEMPLATE,
} from './config.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

/** 挂在酒馆真实路径上的桩模块:URL 路径 → bench/ 下的文件。 */
const HOST_MODULES = new Map([
  ['/script.js', 'host/script.js'],
  ['/scripts/world-info.js', 'host/world-info.js'],
  ['/scripts/power-user.js', 'host/power-user.js'],
  ['/scripts/macros.js', 'host/macros.js'],
  ['/scripts/macros/macro-system.js', 'host/macros/macro-system.js'],
  ['/scripts/slash-commands/SlashCommandParser.js', 'host/slash-commands/SlashCommandParser.js'],
  ['/scripts/slash-commands/SlashCommand.js', 'host/slash-commands/SlashCommand.js'],
  ['/scripts/slash-commands/SlashCommandArgument.js', 'host/slash-commands/SlashCommandArgument.js'],
]);

const EXT_PREFIX = `/scripts/extensions/third-party/${EXT_NAME}/`;
/** bench 下允许作为静态资源的子目录(启动脚本、自检脚本不对外提供)。 */
const BENCH_STATIC_DIRS = new Set(['shell', 'host', 'frame', 'fake', 'seed']);

/** 测试台自带的浅色主题:酒馆内置主题全是深色,补一套用来检查「跟随ST」主题在浅色下的观感。 */
const LIGHT_THEME = {
  name: '浅色示例',
  blur_strength: 10,
  main_text_color: 'rgba(28, 32, 38, 1)',
  italics_text_color: 'rgba(90, 96, 106, 1)',
  underline_text_color: 'rgba(40, 110, 140, 1)',
  quote_text_color: 'rgba(150, 82, 30, 1)',
  blur_tint_color: 'rgba(243, 241, 236, 0.92)',
  chat_tint_color: 'rgba(255, 255, 255, 0.85)',
  user_mes_blur_tint_color: 'rgba(226, 232, 240, 0.9)',
  bot_mes_blur_tint_color: 'rgba(247, 244, 239, 0.9)',
  shadow_color: 'rgba(60, 50, 40, 0.25)',
  shadow_width: 1,
  border_color: 'rgba(120, 110, 100, 0.45)',
  font_scale: 1,
  fast_ui_mode: true,
  chat_display: 1,
  noShadows: false,
  chat_width: 50,
  custom_css: '',
};

function sendJson(res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function sendFile(res, file) {
  const stat = await fsp.stat(file).catch(() => null);
  if (!stat?.isFile()) {
    sendJson(res, 404, { error: { message: `测试台找不到文件:${path.basename(file)}` } });
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}

/** 把 URL 路径安全地限制在 root 之下,挡掉 ../ 穿越。 */
function safeJoin(root, rel) {
  const abs = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  const prefix = path.resolve(root) + path.sep;
  return abs.startsWith(prefix) ? abs : null;
}

function readBody(req, limitBytes = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function listDirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isDirectory())
      .map(e => e.name);
  } catch {
    return [];
  }
}

/** 酒馆主题:每个用户目录下的 themes/*.json。只读主题文件本身,不碰 settings.json 等其它数据。 */
function listThemes() {
  const out = [
    { id: 'st-default', name: '酒馆默认(深色)', source: '内置', theme: null },
    { id: 'bench-light', name: LIGHT_THEME.name, source: '测试台', theme: LIGHT_THEME },
  ];
  for (const user of listDirs(ST_DATA)) {
    const dir = path.join(ST_DATA, user, 'themes');
    let files = [];
    try {
      files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.json'));
    } catch {
      continue;
    }
    for (const file of files.sort()) {
      try {
        const theme = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        if (!theme || typeof theme !== 'object') continue;
        out.push({
          id: `file:${user}/${file}`,
          name: String(theme.name || file.replace(/\.json$/i, '')),
          source: `${user}/themes`,
          theme,
        });
      } catch {
        // 坏文件跳过,不影响其它主题
      }
    }
  }
  return out;
}

/** 酒馆自带的背景图文件名(只列图片),给面板的背景下拉用。 */
function listBackgrounds() {
  try {
    return fs
      .readdirSync(ST_DEFAULT_BACKGROUNDS, { withFileTypes: true })
      .filter(e => e.isFile() && /\.(jpe?g|png|webp|gif)$/i.test(e.name))
      .map(e => e.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/** 文件名只留安全字符:上传接口的 ch_name / filename 来自请求体,落到磁盘前必须清洗。 */
function safeName(value, fallback) {
  const cleaned = String(value ?? '').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 64);
  return cleaned || fallback;
}

async function routeApi(req, res, pathname) {
  if (!pathname.startsWith('/api/')) return false;
  // 副 API 渠道的「拉取模型」:返回一份固定的模型列表。
  if (req.method === 'POST' && pathname === '/api/backends/chat-completions/status') {
    sendJson(res, 200, { object: 'list', data: [{ id: 'bench-mini', object: 'model' }, { id: 'bench-pro', object: 'model' }] });
    return true;
  }
  if (req.method === 'GET' && pathname === '/api/extensions/discover') {
    sendJson(res, 200, [{ name: `third-party/${EXT_NAME}`, type: 'local' }]);
    return true;
  }
  if (req.method === 'POST' && pathname === '/api/extensions/update') {
    sendJson(res, 501, { error: '测试台不支持更新扩展' });
    return true;
  }
  // 悬浮球自定义图片:照酒馆把文件存到 user/images/<ch_name>/ 下,再返回同款路径。
  if (req.method === 'POST' && pathname === '/api/images/upload') {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      sendJson(res, 400, { error: '请求体不是合法 JSON' });
      return true;
    }
    const format = body.format === 'gif' ? 'gif' : 'webp';
    const chName = safeName(body.ch_name, 'bench');
    const filename = safeName(body.filename, `upload_${Date.now()}`);
    const target = path.join(UPLOAD_DIR, chName, `${filename}.${format}`);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, Buffer.from(String(body.image ?? ''), 'base64'));
    sendJson(res, 200, { path: `/user/images/${chName}/${filename}.${format}` });
    return true;
  }
  // 其余接口(含向量后端探测)一律 404:插件会按「后端不可用」降级,也保证不会打到真实服务。
  sendJson(res, 404, { error: { message: `测试台未实现该接口:${pathname}` } });
  return true;
}

/** 构建错误的文本:Vite 的报错带终端颜色码,面板是当纯文本显示的,先去掉再截断。 */
function formatError(err) {
  if (!err) return '';
  const text = typeof err === 'string' ? err : (err.message ?? String(err));
  return String(text)
    .replace(/\u001b\[[0-9;]*m/g, '')
    .slice(0, 2000);
}

export function createBenchServer() {
  /** 构建状态:假酒馆页和控制面板轮询它,版本号变化就刷新。 */
  const status = { rev: 0, building: true, error: '', builtAt: 0, startedAt: Date.now() };

  async function handle(req, res) {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://bench.local').pathname);
    } catch {
      sendJson(res, 400, { error: { message: '非法路径' } });
      return;
    }
    try {
      if (await routeApi(req, res, pathname)) return;

      if (pathname === '/__bench/status') {
        sendJson(res, 200, status);
        return;
      }
      if (pathname === '/__bench/themes') {
        sendJson(res, 200, listThemes());
        return;
      }
      if (pathname === '/__bench/backgrounds') {
        sendJson(res, 200, listBackgrounds());
        return;
      }
      if (pathname === '/__bench/vars-template') {
        // 工作区里用户自己导出的变量模板:存在才给。不存在时回 null 而不是 404:
        // 这只是可选文件,404 会在浏览器控制台留下一条报错,干扰自检。
        if (fs.existsSync(USER_VARS_TEMPLATE)) await sendFile(res, USER_VARS_TEMPLATE);
        else sendJson(res, 200, null);
        return;
      }

      if (pathname === '/' || pathname === '/index.html' || pathname === '/bench' || pathname === '/bench/') {
        await sendFile(res, path.join(BENCH_DIR, 'frame', 'index.html'));
        return;
      }
      if (pathname === '/tavern' || pathname === '/bench/tavern') {
        await sendFile(res, path.join(BENCH_DIR, 'shell', 'tavern.html'));
        return;
      }

      // 酒馆真实路径上的桩模块
      const hostModule = HOST_MODULES.get(pathname);
      if (hostModule) {
        await sendFile(res, path.join(BENCH_DIR, hostModule));
        return;
      }

      // 插件本体:manifest 取仓库根目录,构建产物取测试台专用目录
      if (pathname === `${EXT_PREFIX}manifest.json`) {
        await sendFile(res, path.join(REPO_ROOT, 'manifest.json'));
        return;
      }
      if (pathname.startsWith(`${EXT_PREFIX}dist/`)) {
        const file = safeJoin(BUILD_OUT, pathname.slice(`${EXT_PREFIX}dist/`.length));
        if (file) await sendFile(res, file);
        else sendJson(res, 403, { error: { message: '禁止访问' } });
        return;
      }

      // 上传文件
      if (pathname.startsWith('/user/images/')) {
        const file = safeJoin(UPLOAD_DIR, pathname.slice('/user/images/'.length));
        if (file) await sendFile(res, file);
        else sendJson(res, 403, { error: { message: '禁止访问' } });
        return;
      }

      // 酒馆自己的静态文件(只读):/st-assets/* 对应 public/*;/st-assets/backgrounds/* 对应自带的背景图目录
      if (pathname.startsWith('/st-assets/')) {
        const rel = pathname.slice('/st-assets/'.length);
        const isBackground = rel.startsWith('backgrounds/');
        const root = isBackground ? ST_DEFAULT_BACKGROUNDS : ST_PUBLIC;
        const file = safeJoin(root, isBackground ? rel.slice('backgrounds/'.length) : rel);
        if (!file) {
          sendJson(res, 403, { error: { message: '禁止访问' } });
          return;
        }
        if (!fs.existsSync(path.join(ST_PUBLIC, 'style.css'))) {
          sendJson(res, 404, { error: { message: '未找到酒馆目录,请检查 bench/config.mjs 的 ST_ROOT' } });
          return;
        }
        await sendFile(res, file);
        return;
      }

      // 测试台自己的静态资源
      if (pathname.startsWith('/bench/')) {
        const rel = pathname.slice('/bench/'.length);
        if (BENCH_STATIC_DIRS.has(rel.split('/')[0])) {
          const file = safeJoin(BENCH_DIR, rel);
          if (file) await sendFile(res, file);
          else sendJson(res, 403, { error: { message: '禁止访问' } });
          return;
        }
      }

      if (pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }

      // 其余带扩展名的路径照酒馆的做法:当作 public/ 下的静态文件(只读)。
      // 酒馆自己的样式表里写死了 /lib/… /img/… 这类根路径,逐条改写既费事又容易漏,不如照原样提供。
      if (path.extname(pathname)) {
        const file = safeJoin(ST_PUBLIC, pathname);
        if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
          await sendFile(res, file);
          return;
        }
      }

      sendJson(res, 404, { error: { message: `测试台没有这个路径:${pathname}` } });
    } catch (err) {
      sendJson(res, 500, { error: { message: formatError(err) } });
    }
  }

  const server = http.createServer((req, res) => {
    void handle(req, res);
  });

  return {
    server,
    status,
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(PORT, HOST, () => {
          server.off('error', reject);
          resolve();
        });
      });
    },
    close: () => new Promise(resolve => server.close(() => resolve())),
    /** 记一次编译错误(供 Vite 日志钩子调用)。 */
    setError(message) {
      status.error = formatError(message);
      status.building = false;
    },
    /** 挂进 Vite 构建流程的插件:用 Rollup 的构建钩子维护构建状态。 */
    vitePlugin() {
      return {
        name: 'bbs-bench:build-status',
        buildStart() {
          status.building = true;
        },
        buildEnd(err) {
          if (err) status.error = formatError(err);
        },
        writeBundle() {
          status.building = false;
          status.error = '';
          status.rev += 1;
          status.builtAt = Date.now();
        },
      };
    },
  };
}
