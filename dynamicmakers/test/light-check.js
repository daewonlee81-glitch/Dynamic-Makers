// 가벼운 모드: picked automatically on a slow device (this test machine draws 3D in software),
// the ⚡ button, what the 3D view does in each mode, real-time physics, and that the physics stops
// while nobody needs it. Usage: node test/light-check.js http://localhost:8700/index.html
const {chromium} = require('playwright');

const URL = process.argv[2] || 'http://localhost:8700/index.html';
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'ok' : 'FAIL'} - ${m}`); if (!c) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
    const b = await chromium.launch({args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']});
    const ctx = await b.newContext({viewport: {width: 1180, height: 820}, deviceScaleFactor: 2});
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { if (!sessionStorage.getItem('k')) localStorage.clear(); sessionStorage.setItem('k', 1); });
    await p.goto(URL, {waitUntil: 'networkidle'});
    const out = () => p.$eval('#console-lines', e => e.textContent);

    const st = await p.evaluate(() => ({low: window.dynamicmakers.perf.low, level: window.dynamicmakers.perf.level,
        why: window.dynamicmakers.perf.why.join(', '), pressed: document.getElementById('btn-light').getAttribute('aria-pressed'),
        title: document.getElementById('btn-light').title, cls: document.documentElement.classList.contains('dm-light')}));
    check(st.low && st.level === 'auto' && st.pressed === 'true' && st.cls && /자동:.*그래픽/.test(st.title),
        `slow device → 가벼운 모드 automatically (${st.why})`);

    // 3D in light mode
    await p.click('#view-sim');
    await p.click('.simp button:has-text("3D 가상 로봇 연결")');
    await p.waitForFunction(() => document.getElementById('console-lines').textContent.includes('12개 인식'), null, {timeout: 120000});
    await sleep(1500);
    const measure = () => p.evaluate(async () => {
        const s = window.dynamicmakers.simPanel;
        const v = s.view;
        let n = 0;
        const rd = v.render.bind(v);
        v.render = () => { n++; rd(); };
        const t0 = s.physics.data.time;
        const w0 = performance.now();
        await new Promise(r => setTimeout(r, 3000));
        const wall = (performance.now() - w0) / 1000;
        v.render = rd;
        return {draws: n / wall, realtime: (s.physics.data.time - t0) / wall, pr: v.renderer.getPixelRatio(),
            shadows: v.renderer.shadowMap.enabled, parts: v.showParts, tris: v.renderer.info.render.triangles};
    });
    const L = await measure();
    check(L.pr === 1 && !L.shadows && !L.parts && L.tris < 10000, `light 3D: 1× pixels, no shadows, simple shapes (${L.tris} triangles)`);
    check(L.draws <= 21 && L.realtime > 0.9, `light 3D: at most 20 drawings a second (${L.draws.toFixed(1)}), robot moves in real time (×${L.realtime.toFixed(2)})`);

    // ⚡ off → full quality right away (the robot stays connected)
    await p.click('#btn-light');
    const H = await p.evaluate(() => {
        const v = window.dynamicmakers.simPanel.view;
        return {low: window.dynamicmakers.perf.low, level: window.dynamicmakers.perf.level, pr: v.renderer.getPixelRatio(),
            shadows: v.renderer.shadowMap.enabled, parts: v.showParts, saved: localStorage.getItem('dm.perf')};
    });
    check(!H.low && H.level === 'high' && H.saved === 'high' && H.pr === 1.5 && H.shadows && H.parts,
        `⚡ button off → full quality now (pixels ×${H.pr} at most 1.5, shadows, part shapes), remembered`);
    check(/가벼운 모드를 껐습니다/.test(await out()), 'the change is written in the output window');
    const R = await measure();
    check(R.realtime > 0.6, `full quality on a slow machine: the robot still moves at ×${R.realtime.toFixed(2)} (catches up on slow frames)`);
    await p.click('#btn-light');
    check(await p.evaluate(() => window.dynamicmakers.perf.low && window.dynamicmakers.simPanel.view.renderer.getPixelRatio() === 1), '⚡ on again → light');

    // physics runs only while needed
    await p.click('.simp button:has-text("연결 끊기")');
    await p.click('#view-monitor');
    await sleep(1600);
    const idle = await p.evaluate(() => window.dynamicmakers.simPanel.physics.running);
    await p.click('#view-sim');
    await sleep(300);
    const back = await p.evaluate(() => window.dynamicmakers.simPanel.physics.running);
    check(!idle && back, 'physics stops while the 3D tab is hidden and nothing uses it, and starts again when shown');
    await p.click('.simp button:has-text("3D 가상 로봇 연결")');
    await p.waitForFunction(() => window.dynamicmakers.simPanel.connected, null, {timeout: 60000});
    await p.click('#view-monitor');
    await sleep(1600);
    check(await p.evaluate(() => window.dynamicmakers.simPanel.physics.running), 'while the 3D robot is connected it keeps running in the background (blocks can move it)');

    // automatic switch: in 자동 mode a slow 3D view turns light mode on by itself
    await p.click('#view-sim');
    await p.evaluate(() => {
        const pf = window.dynamicmakers.perf;
        pf.why = []; // pretend the device looked fast
        pf.set('auto');
    });
    const before = await p.evaluate(() => window.dynamicmakers.perf.low);
    await p.waitForFunction(() => window.dynamicmakers.perf.low, null, {timeout: 20000}).catch(() => {});
    const after = await p.evaluate(() => ({low: window.dynamicmakers.perf.low, why: window.dynamicmakers.perf.why.join(', ')}));
    check(!before && after.low && /3D \d+장\/초/.test(after.why) && /3D 화면이 느려/.test(await out()),
        `자동: a slow 3D view switches to 가벼운 모드 by itself (${after.why})`);
    check(!errs.length, `no page errors ${errs.join(' | ')}`);
    await b.close();
    console.log(failed ? `${failed} FAILED` : 'all passed');
    process.exit(failed ? 1 : 0);
})();
