// How heavy the app is on a slow tablet / school PC: the page runs with the CPU slowed down
// (Chrome DevTools CPU throttling) at tablet size, and reports load time, main-thread blocking,
// downloaded bytes, and the 3D tab's frame rate, physics speed and draw cost.
// Usage: node test/perf-check.js http://localhost:8700/index.html [cpuSlowdown=6] [--json out.json]
const fs = require('fs');
const {chromium} = require('playwright');

const URL = process.argv[2] || 'http://localhost:8700/index.html';
const SLOW = Number(process.argv[3] || 6);
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const level = process.argv.includes('--level') ? process.argv[process.argv.indexOf('--level') + 1] : null; // auto | light | high
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
    const b = await chromium.launch({args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']});
    const ctx = await b.newContext({viewport: {width: 1180, height: 820}, deviceScaleFactor: 2});
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Emulation.setCPUThrottlingRate', {rate: SLOW});
    const bytes = {own: 0, cdn: 0};
    p.on('response', async r => {
        try {
            const len = Number(r.headers()['content-length']) || (await r.body()).length;
            if (/jsdelivr|unpkg/.test(r.url())) bytes.cdn += len;
            else bytes.own += len;
        } catch (e) { /* aborted */ }
    });
    await p.addInitScript(() => {
        window.__long = 0;
        window.__longN = 0;
        try {
            new PerformanceObserver(l => {
                for (const e of l.getEntries()) {
                    window.__long += Math.max(0, e.duration - 50); // total blocking time
                    window.__longN++;
                }
            }).observe({type: 'longtask', buffered: true});
        } catch (e) { /* no longtask API */ }
        try { localStorage.clear(); } catch (e) { /* ignore */ }
    });
    if (level) await p.addInitScript(l => { try { localStorage.setItem('dm.perf', l); } catch (e) { /* ignore */ } }, level);
    const t0 = Date.now();
    await p.goto(URL, {waitUntil: 'domcontentloaded'});
    await p.waitForFunction(() => window.dynamicmakers && window.dynamicmakers.workspace &&
        document.querySelectorAll('.blocklyToolboxCategory, .scratchCategoryMenuItem').length > 3, null, {timeout: 180000});
    const ready = Date.now() - t0;
    await sleep(1500);
    const load = await p.evaluate(() => ({tbt: Math.round(window.__long), n: window.__longN,
        heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null}));
    const lowOn = await p.evaluate(() => (window.dynamicmakers.perf ? window.dynamicmakers.perf.low : null));

    // switching panels
    const sw = {};
    for (const v of ['view-python', 'view-monitor', 'view-sim']) {
        const s = Date.now();
        await p.click(`#${v}`);
        await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        sw[v] = Date.now() - s;
    }

    // 3D: connect, then watch 6 s
    const c0 = Date.now();
    await p.click('.simp button:has-text("3D 가상 로봇 연결")');
    await p.waitForFunction(() => document.getElementById('console-lines').textContent.includes('12개 인식'), null, {timeout: 240000});
    const connect3d = Date.now() - c0;
    await sleep(2000);
    const sim = await p.evaluate(async () => {
        const s = window.dynamicmakers.simPanel;
        const ph = s.physics;
        const v = s.view;
        const acc = {step: 0, nStep: 0, render: 0, nRender: 0, frames: 0};
        const st = ph.step.bind(ph);
        const rd = v.render.bind(v);
        ph.step = dt => { const a = performance.now(); st(dt); acc.step += performance.now() - a; acc.nStep++; };
        v.render = () => { const a = performance.now(); rd(); acc.render += performance.now() - a; acc.nRender++; };
        let on = true;
        const count = () => { acc.frames++; if (on) requestAnimationFrame(count); };
        requestAnimationFrame(count);
        const sim0 = ph.data.time;
        const w0 = performance.now();
        await new Promise(r => setTimeout(r, 6000));
        on = false;
        const wall = (performance.now() - w0) / 1000;
        ph.step = st;
        v.render = rd;
        const info = v.renderer.info.render;
        return {fps: +(acc.frames / wall).toFixed(1), realtime: +((ph.data.time - sim0) / wall).toFixed(2),
            stepMs: +(acc.step / Math.max(1, acc.nStep)).toFixed(1), renderMs: +(acc.render / Math.max(1, acc.nRender)).toFixed(1),
            renders: +(acc.nRender / wall).toFixed(1), triangles: info.triangles, calls: info.calls,
            pixels: v.renderer.domElement.width * v.renderer.domElement.height,
            shadows: v.renderer.shadowMap.enabled, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null};
    });
    const out = {cpuSlowdown: SLOW, low: lowOn, readyMs: ready, blockingMs: load.tbt, longTasks: load.n, heapMB: load.heap,
        ownKB: Math.round(bytes.own / 1024), cdnKB: Math.round(bytes.cdn / 1024), switchMs: sw, connect3dMs: connect3d, sim};
    console.log(JSON.stringify(out, null, 1));
    if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
    await b.close();
})();
