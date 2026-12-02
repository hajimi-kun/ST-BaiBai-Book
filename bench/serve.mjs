// 测试台入口:构建监听 + HTTP 服务 + 打开浏览器。用法:pnpm bench
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createLogger } from 'vite';
import * as cfg from './config.mjs';
import { createBenchServer } from './server.mjs';

function openBrowser(url) {
  const opts = { detached: true, stdio: 'ignore', windowsHide: true };
  const platform = process.platform;
  let child;
  if (platform === 'win32') child = spawn('cmd', ['/c', 'start', '', url], opts);
  else if (platform === 'darwin') child = spawn('open', [url], opts);
  else child = spawn('xdg-open', [url], opts);
  child.on('error', () => {});
  child.unref();
}

/**
 * 启动测试台。返回 { bench, watcher, url, stop }。
 * @param {{ open?: boolean }} [options] open=false 时不打开浏览器(自检脚本用)。
 */
export async function startBench(options = {}) {
  if (!cfg.stPublicExists()) {
    throw new Error(
      `未找到酒馆目录:${cfg.ST_PUBLIC}\n请用环境变量 BBS_BENCH_ST_ROOT 指向酒馆安装目录,或修改 bench/config.mjs。`,
    );
  }

  const bench = createBenchServer();
  try {
    await bench.listen();
  } catch (err) {
    if (err?.code === 'EADDRINUSE') {
      // 测试台的浏览器状态按端口隔离,换端口状态就找不回,所以不自动改端口,直接提示。
      throw new Error(`端口 ${cfg.PORT} 已被占用。请先关掉占用该端口的进程(多半是另一个测试台),再启动。`);
    }
    throw err;
  }

  const url = cfg.ORIGIN;
  console.log(`[测试台] ${url}   (酒馆目录:${cfg.ST_ROOT})`);
  if (options.open) openBrowser(url);

  // Rollup 的 buildEnd 只覆盖打包阶段的错误;SFC 编译错误在 watch 模式下只走 Vite 日志,所以再拦一道日志。
  const logger = createLogger('warn', { allowWarnings: true });
  const origError = logger.error.bind(logger);
  logger.error = (msg, logOptions) => {
    bench.setError(typeof msg === 'string' ? msg : (msg?.message ?? String(msg)));
    origError(msg, logOptions);
  };

  // 沿用仓库的 vite.config.ts,只改输出目录与监听:产物进 .preview/dist,不碰需要提交的 dist/。
  const watcher = await build({
    root: cfg.REPO_ROOT,
    configFile: path.join(cfg.REPO_ROOT, 'vite.config.ts'),
    mode: 'development',
    logLevel: 'warn',
    customLogger: logger,
    build: { outDir: cfg.BUILD_OUT, emptyOutDir: true, sourcemap: true, watch: {} },
    plugins: [bench.vitePlugin()],
  });
  console.log(`[测试台] 首次构建完成 → ${path.relative(cfg.REPO_ROOT, cfg.BUILD_OUT)};改动 src/ 后自动重建并刷新页面`);

  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    try {
      watcher?.close?.();
    } catch {
      /* 关闭监听失败不阻塞退出 */
    }
    await bench.close();
  }

  return { bench, watcher, url, stop };
}

async function main() {
  let app;
  try {
    app = await startBench({ open: cfg.OPEN_BROWSER });
  } catch (err) {
    console.error(`[测试台] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  const shutdown = () => void app.stop().then(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const executedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (executedDirectly) main();
