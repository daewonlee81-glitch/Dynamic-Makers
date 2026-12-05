/**
 * 가벼운 모드 — for slow tablets and school PCs.
 *
 *  level 'auto'  (default) light when this device looks slow, otherwise normal
 *        'light' always light      'high' always normal
 *
 * Light mode: 3D drawn at 1× pixels without anti-aliasing and shadows, simple shapes instead of
 * the part models, at most 20 drawings a second (the physics still runs in real time); the
 * camera skeleton is worked out ~12 times a second instead of 25.
 * The 3D view also switches itself to light mode once if it draws fewer than ~15 frames a second.
 */
const KEY = 'dm.perf';
const listeners = new Set();

const read = () => {
    try {
        const v = localStorage.getItem(KEY);
        return v === 'light' || v === 'high' ? v : 'auto';
    } catch (e) {
        return 'auto';
    }
};

const gpuName = () => {
    try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
        if (!gl) return 'none';
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        return name;
    } catch (e) {
        return '';
    }
};

/** Software drawing, or graphics chips of cheap tablets / old school PCs. */
export const weakGpu = name => /SwiftShader|llvmpipe|softpipe|Microsoft Basic Render/i.test(name) || // drawn by the CPU
    /Mali-(T|4|G31|G51|G52|G57)|Adreno \(TM\) [3-5]\d\d|PowerVR|GMA /i.test(name) || // tablet chips
    /Intel\(R\) HD Graphics( (2|3|4|5)\d{2,3})?\b(?!\s*\d)/i.test(name.replace(/Direct3D.*$/, '')); // pre-2016 Intel

/** Why this device looks slow ([] = it does not). */
export const detectSlow = () => {
    const why = [];
    const nav = typeof navigator === 'undefined' ? {} : navigator;
    if (nav.deviceMemory && nav.deviceMemory <= 4) why.push(`메모리 ${nav.deviceMemory} GB`);
    if (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) why.push(`CPU ${nav.hardwareConcurrency}코어`);
    const ua = nav.userAgent || '';
    const tablet = /iPad|Android|Mobile|CrOS/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1); // iPadOS says Macintosh
    if (tablet) why.push(/CrOS/.test(ua) ? '크롬북' : '태블릿');
    const gpu = gpuName();
    if (gpu === 'none') why.push('WebGL 없음');
    else if (weakGpu(gpu)) {
        why.push(`그래픽 ${gpu.replace(/^ANGLE \(|\)$/g, '').slice(0, 40)}`);
    }
    // two weak signs together (e.g. 4 cores + 4 GB) or any strong one (tablet, software graphics)
    const strong = why.some(w => /태블릿|크롬북|그래픽|WebGL/.test(w));
    return strong || why.length >= 2 ? why : [];
};

export const perf = {
    level: 'auto',
    low: false,
    why: [],
    /** milliseconds between 3D drawings (0 = every frame) */
    get renderInterval () { return this.low ? 50 : 0; },
    /** milliseconds between skeleton estimates */
    get poseInterval () { return this.low ? 80 : 40; },
    /** CPU time the physics may use per frame to keep real time (ms) */
    get physicsBudget () { return this.low ? 20 : 28; },
    onChange (fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    },
    /** @param {'auto'|'light'|'high'} level */
    set (level, {save = true} = {}) {
        this.level = level;
        if (save) {
            try {
                localStorage.setItem(KEY, level);
            } catch (e) { /* storage blocked */ }
        }
        const low = level === 'light' || (level === 'auto' && this.why.length > 0);
        const changed = low !== this.low;
        this.low = low;
        if (typeof document !== 'undefined') document.documentElement.classList.toggle('dm-light', low);
        if (changed) for (const fn of listeners) fn(this);
        return this;
    },
    init () {
        this.why = detectSlow();
        this.set(read(), {save: false});
        return this;
    }
};
