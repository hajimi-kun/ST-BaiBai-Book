// 测试台自检:自己起一个测试台(不开浏览器窗口),用无头浏览器把界面和流程走一遍,只做断言、不截图。
// 用法:node bench/selfcheck.mjs(或 pnpm bench:check)。需要本机有 Edge 或 Chrome,以及 bench/config.mjs 里的酒馆目录。
import { startBench } from './serve.mjs';
import { launchBrowser } from './browser.mjs';

const results = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(name, task) {
  try {
    const detail = await task();
    results.push({ name, ok: true });
    console.log(`  通过  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log(`  失败  ${name}\n        ${String(e.message).split('\n').join('\n        ')}`);
  }
}

/** 等待首次构建成功;失败则把编译错误原样抛出。 */
async function waitForFirstBuild(bench, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { building, error, rev } = bench.status;
    if (error) throw new Error(`构建失败:\n${error}`);
    if (!building && rev > 0) return rev;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('等待首次构建超时');
}

async function main() {
  console.log('[自检] 启动测试台…');
  const app = await startBench({ open: false });
  let browser = null;
  try {
    const rev = await waitForFirstBuild(app.bench);
    console.log(`[自检] 构建完成(#${rev}),打开无头浏览器…`);
    browser = await launchBrowser();
    await browser.navigate(app.url);

    /**
     * 在外框页面里执行。T 是假酒馆页面的 window,b 是它的 bench 接口,D 是它的 document。
     * 每段表达式都要以 return 结尾。
     */
    const runIn = body => browser.evaluate(`(async () => { const T = document.getElementById('tavern').contentWindow; const b = T.bench; const D = T.document; ${body} })()`);

    async function waitReady(timeoutMs = 40000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const ready = await browser
          .evaluate(`!!document.getElementById('tavern')?.contentWindow?.bench?.pluginReady?.()`)
          .catch(() => false);
        if (ready) return true;
        await browser.sleep(200);
      }
      return false;
    }

    /** 重载假酒馆页面并等插件重新就绪。 */
    async function reload() {
      await runIn(`T.location.reload(); return true;`);
      await browser.sleep(400);
      assert(await waitReady(), '重载后插件没有重新就绪');
      await browser.sleep(600);
    }

    /** 触发一个动作并等假模型的请求告一段落。 */
    const act = body => runIn(`const before = b.requests()[0]?.id ?? 0; const result = await (${body}); const idle = await b.waitIdle({ after: before }); return { result, idle };`);

    console.log('[自检] 等插件加载…');
    assert(await waitReady(), '插件没有在 40 秒内就绪(看下面的控制台报错)');
    await browser.sleep(800);

    console.log('\n一、加载');
    await check('构建与页面:外框里嵌着假酒馆,构建状态为成功', async () => {
      const status = await browser.evaluate(`fetch('/__bench/status').then(r => r.json())`);
      assert(!status.building && !status.error && status.rev > 0, `构建状态不对:${JSON.stringify(status)}`);
      return `版本 #${status.rev}`;
    });
    await check('插件已加载:shadow root 里有 .bbs-root,window.STBaiBaiBook 已注册', async () => {
      const loaded = await runIn(`
        const root = D.getElementById('bbs-app-host')?.shadowRoot;
        return { root: !!root?.querySelector('.bbs-root'), api: typeof T.STBaiBaiBook, css: !!root?.querySelector('link[rel="stylesheet"]') };
      `);
      assert(loaded.root, '#bbs-app-host 的 shadow root 里没有 .bbs-root');
      assert(loaded.api === 'object', 'window.STBaiBaiBook 没有注册');
      assert(loaded.css, '样式表没有注入 shadow root');
    });
    await check('启动期控制台没有报错,也没有加载失败的请求', async () => {
      assert(browser.errors.length === 0, browser.errors.join('\n'));
      assert(browser.failedRequests.length === 0, browser.failedRequests.join('\n'));
    });
    await check('示例剧本就位:26 楼、12 条叶子、按滑动窗口隐藏了前面的楼层', async () => {
      const snapshot = await runIn(`return { ...b.snapshot(), leaves: b.messageList().filter(m => m.extra?.bbs_leaf).length };`);
      assert(snapshot.floors === 26, `楼层数应为 26,实际 ${snapshot.floors}`);
      assert(snapshot.leaves === 12, `带叶子的楼层应为 12,实际 ${snapshot.leaves}`);
      assert(snapshot.hidden === 20, `已隐藏楼层应为 20,实际 ${snapshot.hidden}`);
      return `${snapshot.floors} 楼 / ${snapshot.leaves} 条叶子 / 隐藏 ${snapshot.hidden} 楼`;
    });
    await check('时间标签的隐藏正则已注册,且页面上确实不显示时间标签', async () => {
      const names = await runIn(`return (b.regexScripts() || []).map(s => s.scriptName);`);
      assert(names.length === 3, `应有 3 条隐藏正则,实际 ${JSON.stringify(names)}`);
      const shown = await runIn(`return D.querySelector('.mes[mesid="2"] .mes_text').textContent;`);
      assert(!shown.includes('<bbs_start>') && !shown.includes('<bbs_items>'), `正文里还能看到标签:${shown.slice(0, 80)}`);
      assert(shown.includes('柳三娘'), '正文没有渲染出来');
    });
    await check('酒馆的样式、字体、图标确实加载了(不是只有骨架没有皮)', async () => {
      const look = await runIn(`
        const cs = (el, pseudo) => T.getComputedStyle(el, pseudo);
        const icon = D.getElementById('leftNavDrawerIcon');
        const mes = D.querySelector('.mes[mesid="2"]');
        return {
          bodyFont: cs(D.body).fontFamily,
          iconFont: cs(icon, '::before').fontFamily,
          iconGlyph: cs(icon, '::before').content,
          iconColor: cs(icon).color,
          mesSheldWidth: cs(D.getElementById('sheld')).width,
          viewport: T.innerWidth,
          bg: cs(D.getElementById('bg1')).backgroundImage.slice(0, 60),
          bodyClass: D.body.className,
        };
      `);
      assert(/Noto ?Sans/i.test(look.bodyFont), `正文字体不是酒馆的 Noto Sans:${look.bodyFont}`);
      assert(/Font Awesome/i.test(look.iconFont) && look.iconGlyph && look.iconGlyph !== 'none' && look.iconGlyph !== 'normal', `顶栏图标没有用上 Font Awesome:${look.iconFont} / ${look.iconGlyph}`);
      assert(look.bg.includes('backgrounds/'), `背景图没有挂上:${look.bg}`);
      // 酒馆默认 --sheldWidth 是 50vw:聊天区宽度应约为视口的一半
      const ratio = parseFloat(look.mesSheldWidth) / look.viewport;
      assert(ratio > 0.4 && ratio < 0.6, `聊天区宽度应是视口的一半左右,实际 ${Math.round(ratio * 100)}%`);
      return `字体 ${look.bodyFont.split(',')[0]},聊天区占宽 ${Math.round(ratio * 100)}%`;
    });
    await check('/bbs-get 命令与 7 个 {{bbs…}} 宏注册成功(走新版宏引擎)', async () => {
      const reg = await runIn(`return b.registrations();`);
      assert(reg.slash.some(c => c.name === 'bbs-get'), `没有注册 bbs-get:${JSON.stringify(reg.slash)}`);
      assert(reg.macros.length === 7, `应注册 7 个宏,实际 ${reg.macros.length}`);
      assert(reg.macros.every(m => m.engine === 'experimental'), '宏没有走新版宏引擎');
      const value = await runIn(`return T.SillyTavern.getContext().executeSlashCommandsWithOptions('/bbs-get resource=state format=json');`);
      const state = JSON.parse(value);
      assert(state && typeof state === 'object', '/bbs-get 没有返回 JSON');
      return `当前时间「${state.time}」、地点「${state.location}」`;
    });
    await check('注入槽位已写入:历史剧情、当前状态、时间标签提示', async () => {
      const injections = await runIn(`return b.injections();`);
      for (const key of ['baibai_book_memory_history', 'baibai_book_memory_state', 'baibai_book_time_tag']) {
        const entry = injections.find(i => i.key === key);
        assert(entry, `缺少注入槽位 ${key}(现有:${injections.map(i => i.key).join(', ')})`);
        assert(entry.chars > 0, `${key} 是空的`);
      }
      return injections.map(i => `${i.key.replace('baibai_book_', '')} ${i.chars} 字/深度 ${i.depth}`).join(', ');
    });

    console.log('\n二、界面');
    const labels = ['摘要', '物品', '场景', '角色', '变量', '设置'];
    for (const [index, label] of labels.entries()) {
      await check(`打开「${label}」页:窗口可见、有高度、停在正确的那一页`, async () => {
        await runIn(`return b.openPlugin(${index});`);
        await browser.sleep(450);
        const ui = await runIn(`
          const root = D.getElementById('bbs-app-host').shadowRoot;
          const win = root.querySelector('.bbs-window');
          const rect = win?.getBoundingClientRect();
          const active = root.querySelector('.bbs-nav-item[aria-current="page"]');
          return { open: !!win, height: rect?.height ?? 0, width: rect?.width ?? 0, page: active?.getAttribute('title'), overflowX: win ? win.scrollWidth > win.clientWidth + 1 : false };
        `);
        assert(ui.open && ui.height > 200, `窗口不可见或太矮:${JSON.stringify(ui)}`);
        assert(ui.page === label, `当前页应为「${label}」,实际「${ui.page}」`);
        assert(!ui.overflowX, '窗口出现横向溢出');
        return `${Math.round(ui.width)} × ${Math.round(ui.height)}`;
      });
    }
    await check('关闭窗口', async () => {
      await runIn(`return b.closePlugin();`);
      await browser.sleep(500);
      const open = await runIn(`return !!D.getElementById('bbs-app-host').shadowRoot.querySelector('.bbs-window');`);
      assert(!open, '窗口没有关掉');
    });
    await check('宿主侧入口:四项全开后重载,顶栏按钮、快速回复按钮、楼内面板、悬浮球都出现', async () => {
      for (const key of ['showTopBar', 'showQuickReply', 'showFloorPanel', 'showOrb']) await runIn(`return b.setPluginUi('${key}', true);`);
      await reload();
      const ui = await runIn(`
        const realAi = b.messageList().filter(m => !m.is_user).length;
        return { ...b.pluginUi(), realAi, mes: D.querySelectorAll('#chat .mes').length };
      `);
      assert(ui.topBarButton, '顶栏没有出现柏宝书按钮');
      assert(ui.quickReplyButton, '聊天框上方没有出现快速回复按钮');
      assert(ui.orb, '悬浮球没有出现');
      assert(ui.floorPanels === ui.realAi, `楼内面板数应为 ${ui.realAi}(全部真实 AI 楼),实际 ${ui.floorPanels}`);
      assert(ui.mes === 26, `聊天区应有 26 条消息,实际 ${ui.mes}`);
      return `楼内面板 ${ui.floorPanels} 个`;
    });
    await check('点击顶栏按钮能打开插件', async () => {
      await runIn(`D.getElementById('bbs-topbar-button').querySelector('.drawer-toggle').click(); return true;`);
      await browser.sleep(400);
      assert(await runIn(`return !!D.getElementById('bbs-app-host').shadowRoot.querySelector('.bbs-window');`), '点了顶栏按钮窗口没打开');
      await runIn(`return b.closePlugin();`);
    });
    await check('手机布局:视口 390 宽时插件走底部导航、带下滑关闭的抓手', async () => {
      await browser.evaluate(`document.querySelector('#viewport-presets [data-id="phone"]').click(); true`);
      await browser.sleep(400);
      await runIn(`return b.openPlugin(0);`);
      await browser.sleep(450);
      const ui = await runIn(`
        const root = D.getElementById('bbs-app-host').shadowRoot;
        const grabber = root.querySelector('.bbs-grabber');
        const win = root.querySelector('.bbs-window');
        return {
          narrow: T.matchMedia('(max-width: 640px)').matches,
          tavernMobile: T.matchMedia('(max-width: 1000px)').matches,
          grabber: grabber ? T.getComputedStyle(grabber).display : null,
          navBottom: !!root.querySelector('.bbs-nav.is-bottom'),
          navTop: !!root.querySelector('.bbs-nav.is-top'),
          width: win?.getBoundingClientRect().width ?? 0,
          viewport: T.innerWidth,
        };
      `);
      assert(ui.narrow && ui.tavernMobile, `视口应为 390 宽,实际 ${ui.viewport}`);
      assert(ui.grabber === 'flex', `抓手应显示,实际 display:${ui.grabber}`);
      assert(ui.navBottom && !ui.navTop, '手机宽度下导航应在底部');
      assert(ui.width <= 390, `窗口宽度 ${ui.width} 超出了视口`);
      return `窗口宽 ${Math.round(ui.width)}`;
    });
    await check('桌面布局:视口 1280 宽时插件走顶部导航、没有抓手', async () => {
      await browser.evaluate(`document.querySelector('#viewport-presets [data-id="desktop"]').click(); true`);
      await browser.sleep(400);
      const ui = await runIn(`
        const root = D.getElementById('bbs-app-host').shadowRoot;
        const grabber = root.querySelector('.bbs-grabber');
        return {
          narrow: T.matchMedia('(max-width: 640px)').matches,
          grabber: grabber ? T.getComputedStyle(grabber).display : 'not rendered',
          navTop: !!root.querySelector('.bbs-nav.is-top'),
          navBottom: !!root.querySelector('.bbs-nav.is-bottom'),
        };
      `);
      assert(!ui.narrow, '视口不是桌面宽度');
      assert(ui.grabber === 'none' || ui.grabber === 'not rendered', `桌面不应显示抓手,实际:${ui.grabber}`);
      assert(ui.navTop && !ui.navBottom, '桌面宽度下导航应在顶部');
    });
    await browser.evaluate(`document.querySelector('#viewport-presets [data-id="auto"]').click(); true`);
    await runIn(`return b.closePlugin();`);

    console.log('\n三、流程');
    await check('发送一条消息:先广播「开始生成」再推入用户楼,待摘要的那一楼随后拿到叶子', async () => {
      const { result, idle } = await act(`b.sendNext()`);
      assert(result.ok, `发送失败:${result.reason}`);
      assert(idle, '没有等到摘要请求结束');
      const snapshot = await runIn(`return { ...b.snapshot(), floor: b.floor(25) };`);
      assert(snapshot.floors === 27, `发送后应为 27 楼,实际 ${snapshot.floors}`);
      assert(snapshot.floor.hasLeaf, '第 25 楼仍然没有叶子');
      assert(snapshot.pendingUserTurn, '发完言应该处在「等 AI 回复」的状态');
      const request = await runIn(`return b.requests().find(r => r.kind === 'summary');`);
      assert(request && request.status === 'ok', '请求记录里没有成功的单楼摘要');
      assert(request.via === 'channel', `摘要应走副 API 渠道,实际 ${request.via}`);
      assert(request.response.includes('小六儿'), '假模型没有按剧本回第 25 楼的摘要');
      return `第 25 楼已摘要,摘要请求 ${request.durationMs}ms`;
    });
    await check('事件时序:generation_started 早于 user_message_rendered,后者早于摘要请求', async () => {
      const order = await runIn(`
        const events = b.events().reverse();
        const names = events.map(e => e.event);
        const last = name => names.lastIndexOf(name);
        return { started: last('generation_started'), sent: last('message_sent'), userRendered: last('user_message_rendered'), startedCount: names.filter(n => n === 'generation_started').length };
      `);
      assert(order.started >= 0 && order.sent > order.started, `message_sent 应晚于 generation_started:${JSON.stringify(order)}`);
      assert(order.userRendered > order.sent, `user_message_rendered 应晚于 message_sent:${JSON.stringify(order)}`);
      const requestAt = await runIn(`return b.requests().find(r => r.kind === 'summary')?.at ?? 0;`);
      const renderedAt = await runIn(`return b.events().find(e => e.event === 'user_message_rendered')?.at ?? 0;`);
      assert(requestAt >= renderedAt, `摘要请求(${requestAt})不应早于用户楼渲染(${renderedAt})`);
    });
    await check('上一条发言还没得到回复时,再点「发送下一条」会被拒绝,剧本不动', async () => {
      const { result } = await act(`b.sendNext()`);
      assert(!result.ok, '不应该允许连续发送两条用户发言');
      const floors = await runIn(`return b.snapshot().floors;`);
      assert(floors === 27, `楼层数应保持 27,实际 ${floors}`);
      return result.reason;
    });
    await check('制造积压后再生成:被插件拦截,末尾插入提示楼,没有 AI 回复', async () => {
      await runIn(`return b.makeBacklog(3);`);
      const before = await runIn(`return b.snapshot().floors;`);
      const { result } = await act(`b.generateNext()`);
      assert(result?.intercepted, '生成没有被拦截');
      const after = await runIn(`
        const list = b.messageList();
        const last = list[list.length - 1];
        return { floors: list.length, last: { name: last.name, mes: last.mes, notice: last.extra?.bbs_internal_notice }, script: b.snapshot().script };
      `);
      // 此刻没有待回复的用户发言,而剧本的下一楼是 AI:所以只应多出提示楼
      assert(after.floors === before + 1, `应只多出提示楼(${before} → ${after.floors})`);
      assert(after.last.name === '柏宝书' && after.last.mes.includes('本次生成已拦截'), `末楼不是提示楼:${JSON.stringify(after.last).slice(0, 120)}`);
      assert(after.last.notice === 'backlog', '提示楼没有被标成内部楼层');
      assert(after.script.cursor === 1, `被拦截的那一轮不应消耗剧本里的 AI 楼,游标应为 1,实际 ${after.script.cursor}`);
      return `现在 ${after.floors} 楼,末楼是提示楼`;
    });
    await check('拦截之后:只有提示楼触发了「收到回复」,没有普通回复', async () => {
      const after = await runIn(`
        const events = b.events().reverse();
        const names = events.map(e => e.event);
        const sinceAbort = events.slice(names.lastIndexOf('bench:abort') + 1);
        return {
          received: sinceAbort.filter(e => e.event === 'message_received').map(e => e.args),
          rendered: sinceAbort.filter(e => e.event === 'character_message_rendered').map(e => e.args),
          ended: sinceAbort.some(e => e.event === 'generation_ended'),
        };
      `);
      assert(after.received.length === 1 && after.received[0][1] === 'command', `拦截后应只有提示楼的一条 message_received(command):${JSON.stringify(after.received)}`);
      assert(after.rendered.length === 1 && after.rendered[0][1] === 'command', `character_message_rendered 应只属于提示楼:${JSON.stringify(after.rendered)}`);
      assert(!after.ended, '被拦截的生成不应广播 generation_ended');
    });
    // 接下来的几项都要「发一条消息 → 插件自动补摘上一楼」。插件在缺口多于一个时会停掉自动补摘、等用户处理,
    // 而上一步刚造出一堆缺口,所以每一项都先把剧本恢复干净再测。
    await check('假模型 · 卡住:请求一直挂着,点「放行」后才返回', async () => {
      await runIn(`await b.resetChat('rich'); b.setMode('hang'); return true;`);
      await runIn(`return b.sendUser('沈砚决定明天去玉市问问那块青玉料的来历。');`);
      let hanging = 0;
      for (let i = 0; i < 30 && !hanging; i++) {
        await browser.sleep(150);
        hanging = await runIn(`return b.snapshot().hanging;`);
      }
      assert(hanging >= 1, '没有请求进入卡住状态');
      const floorsWhileHanging = await runIn(`return b.floor(25).hasLeaf;`);
      assert(!floorsWhileHanging, '请求还卡着,第 25 楼不应该已经有叶子');
      const released = await runIn(`const n = b.release(); const idle = await b.waitIdle({ timeoutMs: 10000 }); return { n, idle, record: b.requests().find(r => r.mode === 'hang'), leaf: b.floor(25).hasLeaf };`);
      assert(released.n >= 1 && released.idle, `放行后请求没有结束:${JSON.stringify(released).slice(0, 160)}`);
      assert(released.record?.status === 'ok' && released.record.released, `卡住的请求记录不对:${JSON.stringify(released.record).slice(0, 160)}`);
      assert(released.leaf, '放行后第 25 楼应拿到叶子');
      await runIn(`b.setMode('normal'); return true;`);
      return `放行了 ${released.n} 个请求`;
    });
    await check('假模型 · 坏 JSON / 报错 / 空回:三种失败都能从请求记录里看出来,楼层保持待摘要', async () => {
      const outcomes = {};
      for (const mode of ['badjson', 'error', 'empty']) {
        await runIn(`await b.resetChat('rich'); b.setMode('${mode}'); return true;`);
        // 等请求全部结束再进入下一种模式:失败后插件会重试,上一轮还在飞时切模式会串
        outcomes[mode] = await act(`b.sendUser('(试着补摘)沈砚又发了一条消息。')`);
        outcomes[mode].record = await runIn(`return b.requests().find(r => r.mode === '${mode}' && r.status !== 'pending') ?? null;`);
        outcomes[mode].leaf = await runIn(`return b.floor(25).hasLeaf;`);
        outcomes[mode].attempts = await runIn(`return b.requests().filter(r => r.mode === '${mode}').length;`);
      }
      await runIn(`b.setMode('normal'); return true;`);
      const { badjson, error, empty } = outcomes;
      assert(badjson.idle && badjson.record, `坏 JSON 模式没有请求记录:${JSON.stringify(badjson).slice(0, 100)}`);
      assert(badjson.record.status === 'ok' && !badjson.record.response.includes('"summary"'), `坏 JSON 模式应返回不带 JSON 的文字:${JSON.stringify(badjson.record).slice(0, 100)}`);
      assert(error.idle && error.record, `报错模式没有请求记录:${JSON.stringify(error).slice(0, 100)}`);
      assert(error.record.status === 'error' && /500/.test(error.record.error), `报错模式应记录 HTTP 500:${JSON.stringify(error.record).slice(0, 100)}`);
      assert(empty.idle && empty.record, `空回模式没有请求记录:${JSON.stringify(empty).slice(0, 100)}`);
      assert(empty.record.status === 'ok' && empty.record.response === '', `空回模式应返回空内容:${JSON.stringify(empty.record).slice(0, 100)}`);
      for (const mode of ['badjson', 'error', 'empty']) {
        assert(outcomes[mode].leaf === false, `${mode} 模式下第 25 楼不应该拿到叶子`);
      }
      return `三种都已记录;各模式的请求次数 ${badjson.attempts}/${error.attempts}/${empty.attempts}(含重试)`;
    });
    await check('副 API 渠道的流式(SSE)返回能被正确拼成整段', async () => {
      const text = await runIn(`
        const res = await T.fetch('/api/backends/chat-completions/generate', { method: 'POST', body: JSON.stringify({ stream: true, model: 'bench-mini', messages: [{ role: 'user', content: '回复"ok"两个字符即可。' }] }) });
        return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
      `);
      assert(text.status === 200 && /event-stream/.test(text.type), `响应不对:${JSON.stringify(text).slice(0, 100)}`);
      assert(text.body.includes('"delta":{"content":"ok"}') && text.body.includes('data: [DONE]'), `流内容不对:${text.body.slice(0, 120)}`);
    });
    await check('测试台没实现的酒馆接口在页面里直接回 404(不走网络),外网请求被拦下', async () => {
      const probe = await runIn(`
        const plugin = await T.fetch('/api/plugins/baibaoku/v1/status');
        const update = await T.fetch('https://raw.githubusercontent.com/baibai-git/ST-BaiBai-Book/main/manifest.json?t=1');
        const other = await T.fetch('https://api.siliconflow.cn/v1/embeddings', { method: 'POST', body: '{}' });
        return { pluginStatus: plugin.status, update: await update.json(), otherStatus: other.status };
      `);
      assert(probe.pluginStatus === 404, `未实现的接口应回 404,实际 ${probe.pluginStatus}`);
      assert(probe.update.version, `更新检测应返回本地 manifest:${JSON.stringify(probe.update).slice(0, 80)}`);
      assert(probe.otherStatus === 502, `其余外网请求应回 502,实际 ${probe.otherStatus}`);
      assert(browser.failedRequests.length === 0, browser.failedRequests.join('\n'));
    });

    console.log('\n四、楼层与对话');
    await check('翻页:第 6 楼翻到第二页,页数计数跟着变;再翻会合成新的一页', async () => {
      const first = await runIn(`return b.swipe(6, 'right');`);
      assert(first.ok && first.page === 1, `翻页结果不对:${JSON.stringify(first)}`);
      const second = await runIn(`return b.swipe(6, 'right');`);
      assert(second.ok && second.page === 2, `再翻一次应合成第 3 页:${JSON.stringify(second)}`);
      const shown = await runIn(`return D.querySelector('.mes[mesid="6"] .swipes-counter').textContent.trim();`);
      assert(shown === '3 / 3', `翻页计数应为 3 / 3,实际「${shown}」`);
      return '第 6 楼现在有 3 页';
    });
    await check('编辑正文会触发插件的「消息已编辑」处理', async () => {
      const before = await runIn(`return b.events().filter(e => e.event === 'message_edited').length;`);
      await runIn(`return b.editFloor(21, b.floor(21).mes + '\\n(测试台补的一句)');`);
      const after = await runIn(`return { edited: b.events().filter(e => e.event === 'message_edited').length, mes: b.floor(21).mes };`);
      assert(after.edited === before + 1, '没有广播 message_edited');
      assert(after.mes.includes('测试台补的一句'), '正文没有写回');
    });
    await check('删除楼层后,聊天区的消息数与数据一致', async () => {
      const before = await runIn(`return b.snapshot().floors;`);
      await runIn(`return b.deleteFloor(5);`);
      const after = await runIn(`return { floors: b.snapshot().floors, mes: D.querySelectorAll('#chat .mes').length };`);
      assert(after.floors === before - 1, `楼层数应为 ${before - 1},实际 ${after.floors}`);
      assert(after.mes === after.floors, `聊天区应有 ${after.floors} 条消息,实际 ${after.mes}`);
    });
    await check('新建对话只有开场白;切回丰富剧本后数据恢复', async () => {
      const id = await runIn(`return b.newChat();`);
      const fresh = await runIn(`return { ...b.snapshot(), mes: D.querySelectorAll('#chat .mes').length };`);
      assert(fresh.chatId === id && fresh.floors === 1 && fresh.mes === 1, `新建对话不对:${JSON.stringify(fresh).slice(0, 120)}`);
      await runIn(`return b.switchChat('rich');`);
      const back = await runIn(`const s = b.snapshot(); return { id: s.chatId, floors: s.floors, injections: b.injections().length };`);
      assert(back.id === 'bench-rich' && back.floors > 1, `切回后不对:${JSON.stringify(back)}`);
      assert(back.injections > 0, '切回丰富剧本后注入槽位是空的');
      return `新对话 ${id},切回后 ${back.floors} 楼`;
    });
    await check('重载后状态还在(聊天、插件设置、主题选择都从本地存储恢复)', async () => {
      const before = await runIn(`return { floors: b.snapshot().floors, theme: b.themeId(), chat: b.snapshot().chatId, channels: T.SillyTavern.getContext().extensionSettings.baibai_api_channels?.channels?.length ?? 0 };`);
      await reload();
      const after = await runIn(`return { floors: b.snapshot().floors, theme: b.themeId(), chat: b.snapshot().chatId, channels: T.SillyTavern.getContext().extensionSettings.baibai_api_channels?.channels?.length ?? 0 };`);
      assert(JSON.stringify(before) === JSON.stringify(after), `重载前后不一致:${JSON.stringify(before)} → ${JSON.stringify(after)}`);
      return `${after.floors} 楼,${after.channels} 个副 API 渠道`;
    });
    await check('导出的状态能原样导入', async () => {
      const roundtrip = await runIn(`
        const before = { floors: b.snapshot().floors, chats: b.chats().length, leaf25: b.floor(25).hasLeaf, last: b.messageList()[b.messageList().length - 1].mes.slice(0, 20) };
        const text = b.exportState();
        const parsed = JSON.parse(text);
        await b.importState(text);
        return { before, chats: Object.keys(parsed.chats).length, current: parsed.currentChatId };
      `);
      assert(roundtrip.chats >= 2 && roundtrip.current, `导出内容不对:${JSON.stringify(roundtrip)}`);
      await reload();
      const after = await runIn(`return { floors: b.snapshot().floors, chats: b.chats().length, leaf25: b.floor(25).hasLeaf, last: b.messageList()[b.messageList().length - 1].mes.slice(0, 20) };`);
      assert(JSON.stringify(after) === JSON.stringify(roundtrip.before), `导入前后不一致:${JSON.stringify(roundtrip.before)} → ${JSON.stringify(after)}`);
      return `${roundtrip.chats} 份对话,导入后 ${after.floors} 楼`;
    });
    await check('全部重置:清空后重载,回到 26 楼的初始剧本', async () => {
      await runIn(`b.resetAll(); return true;`);
      await reload();
      const snapshot = await runIn(`return { ...b.snapshot(), mes: D.querySelectorAll('#chat .mes').length };`);
      assert(snapshot.floors === 26 && snapshot.chatId === 'bench-rich', `重置后不对:${JSON.stringify(snapshot).slice(0, 100)}`);
      assert(snapshot.mes === 26, `聊天区应有 26 条消息,实际 ${snapshot.mes}`);
      assert(snapshot.plugin.floorPanels === 0, '重置后插件设置也该回到默认(楼内面板默认关)');
    });

    console.log('\n五、控制面板');
    const panel = body => browser.evaluate(`(async () => { const T = document.getElementById('tavern').contentWindow; const b = T.bench; ${body} })()`);
    await check('四个查看标签都能列出内容:请求记录、注入槽位、事件日志、注册结果', async () => {
      const counts = {};
      for (const tab of ['requests', 'injections', 'events', 'registrations']) {
        await browser.evaluate(`document.querySelector('#viewer-tabs [data-tab="${tab}"]').click(); true`);
        counts[tab] = await browser.evaluate(`document.querySelectorAll('#viewer-list .viewer-item, #viewer-list .viewer-event').length`);
      }
      assert(counts.requests === 0, `重置后请求记录应为空(之前的记录留在上一个页面里),实际 ${counts.requests}`);
      assert(counts.injections >= 3, `注入槽位应不少于 3 个,实际 ${counts.injections}`);
      assert(counts.events >= 1, `事件日志应有内容,实际 ${counts.events}`);
      assert(counts.registrations === 8, `注册结果应为 1 条命令 + 7 个宏,实际 ${counts.registrations}`);
      // 切到注入槽位并点开一条,右侧应显示全文
      await browser.evaluate(`document.querySelector('#viewer-tabs [data-tab="injections"]').click(); true`);
      await browser.evaluate(`document.querySelector('#viewer-list .viewer-item').click(); true`);
      const detail = await browser.evaluate(`document.querySelector('#viewer-detail pre')?.textContent ?? ''`);
      assert(detail.length > 50, '点开注入槽位后右侧没有显示全文');
      return Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ');
    });
    await check('面板按钮驱动剧本:点「发送下一条」,楼层增加且请求记录里出现摘要', async () => {
      await browser.evaluate(`document.querySelector('#viewer-tabs [data-tab="requests"]').click(); true`);
      await browser.evaluate(`document.querySelector('button[data-act="sendNext"]').click(); true`);
      const deadline = Date.now() + 20000;
      let state = null;
      while (Date.now() < deadline) {
        await browser.sleep(300);
        state = await browser.evaluate(`({ busy: document.body.classList.contains('is-busy'), rows: document.querySelectorAll('#viewer-list .viewer-item').length, note: document.querySelector('#st-note').textContent })`);
        if (!state.busy && state.rows > 0) break;
      }
      const floors = await runIn(`return b.snapshot().floors;`);
      assert(floors === 27, `点按钮后应为 27 楼,实际 ${floors}`);
      assert(state.rows > 0, `请求记录没有出现:${state.note}`);
      assert(/完成/.test(state.note), `状态提示不对:${state.note}`);
      return state.note;
    });
    await check('点楼层号:面板里选中这一层并载入正文;点编辑图标:光标进到编辑框', async () => {
      await runIn(`D.querySelector('.mes[mesid="4"] .mesIDDisplay').click(); return true;`);
      await browser.sleep(200);
      const picked = await browser.evaluate(`({ value: document.querySelector('#floor-select').value, text: document.querySelector('#floor-text').value.slice(0, 30) })`);
      assert(picked.value === '4', `面板应选中第 4 楼,实际 ${picked.value}`);
      assert(picked.text.length > 0, '编辑框里没有载入正文');
      await runIn(`D.querySelector('.mes[mesid="6"] .mes_edit').click(); return true;`);
      await browser.sleep(200);
      const editing = await browser.evaluate(`({ value: document.querySelector('#floor-select').value, focused: document.activeElement === document.querySelector('#floor-text') })`);
      assert(editing.value === '6' && editing.focused, `点编辑后面板没切到第 6 楼或没聚焦:${JSON.stringify(editing)}`);
    });
    await check('「让 AI 回复」按钮走完整生成:插件不拦,末楼是剧本里的 AI 回复', async () => {
      await browser.evaluate(`document.querySelector('button[data-act="generateNext"]').click(); true`);
      const deadline = Date.now() + 20000;
      let busy = true;
      while (Date.now() < deadline && busy) {
        await browser.sleep(300);
        busy = await browser.evaluate(`document.body.classList.contains('is-busy')`);
      }
      const last = await runIn(`const list = b.messageList(); const m = list[list.length - 1]; return { floors: list.length, user: m.is_user, mes: m.mes.slice(0, 24), pending: b.snapshot().pendingUserTurn };`);
      assert(!last.user && last.floors === 28, `应为 28 楼且末楼是 AI,实际 ${last.floors} 楼、用户楼=${last.user}`);
      assert(!last.pending, '生成后不应再处于等回复状态');
      return `第 27 楼:「${last.mes}…」`;
    });

    console.log('\n六、收尾');
    await check('全程控制台没有报错,也没有加载失败的请求', async () => {
      assert(browser.errors.length === 0, browser.errors.join('\n'));
      assert(browser.failedRequests.length === 0, browser.failedRequests.join('\n'));
    });

    if (browser.warnings.length) {
      console.log(`\n(控制台警告 ${browser.warnings.length} 条,不计入失败:)`);
      for (const warning of browser.warnings.slice(0, 8)) console.log(`  - ${warning.slice(0, 200)}`);
    }
  } finally {
    await browser?.close();
    await app.stop();
  }

  const failed = results.filter(r => !r.ok);
  console.log(`\n[自检] ${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length) {
    console.log('[自检] 未通过:');
    for (const item of failed) console.log(`  - ${item.name}:${item.error.split('\n')[0]}`);
    process.exitCode = 1;
  }
}

main().catch(e => {
  console.error(`[自检] 中断:${e instanceof Error ? e.message : String(e)}`);
  if (e instanceof Error && e.stack) console.error(e.stack.split('\n').slice(1, 6).join('\n'));
  process.exitCode = 1;
});
