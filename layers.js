// ============================================================
// DUE STRATI: PERSONAGGIO / EFFETTI
//
// Un fotogramma di un APNG e' gia' montato (personaggio + luci + effetti). Qui ogni pixel va in uno di due strati
// che, rimessi uno sopra l'altro, danno ESATTAMENTE il fotogramma di partenza (nessun pixel e' in tutti e due):
//   - personaggio = quello che resta;
//   - effetti     = la luce.
// Si parte da una regola automatica (i pixel semitrasparenti lontani dal personaggio sono luce) e poi si corregge
// a mano con il pennello e la bacchetta. Le correzioni stanno in "edits": per ogni fotogramma una mappa a tutto
// fotogramma (0 = automatico, 1 = effetto, 2 = personaggio).
// Ogni strato diventa un pezzo a parte nell'atlas PNG e nel CGG (gli effetti, se vuoi, in modalita' additiva).
// ============================================================

export const LAYER_DEFAULTS = Object.freeze({
    below: 250,      // pixel piu' trasparenti di cosi' = luce (0 = niente automatico)
    edge: 1,         // i pixel semitrasparenti a meno di cosi' dal personaggio restano suoi (bordo morbido)
    shadow: true,    // l'ombra scura sotto i piedi resta al personaggio
    islands: false,  // le isole opache staccate dal corpo (piume, anello) sono effetti
    additive: false  // gli effetti sono pezzi "additivi" nel CGG (come nel gioco)
});

export function createLayerState() {

    return { edits: new Map(), opts: { ...LAYER_DEFAULTS } };
}

export function cleanLayerOpts(o) {

    const int = (v, d, lo, hi) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.floor(Number(v)))) : d);

    const s = o || {};

    return {
        below: int(s.below, LAYER_DEFAULTS.below, 0, 255),
        edge: int(s.edge, LAYER_DEFAULTS.edge, 0, 6),
        shadow: s.shadow === undefined ? LAYER_DEFAULTS.shadow : !!s.shadow,
        islands: !!s.islands,
        additive: !!s.additive
    };
}

// ------------------------------------------------------------
// REGOLA AUTOMATICA
// ------------------------------------------------------------

// allarga una maschera di "r" pixel (distanza a scacchiera)
function dilate(src, w, h, r) {

    if (r <= 0) return src;

    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    const dist = new Int32Array(Math.max(w, h));

    for (let y = 0; y < h; y++) {

        const row = y * w;

        let last = -1e9;

        for (let x = 0; x < w; x++) { if (src[row + x]) last = x; dist[x] = x - last; }

        last = 1e9;

        for (let x = w - 1; x >= 0; x--) { if (src[row + x]) last = x; if (last - x < dist[x]) dist[x] = last - x; }

        for (let x = 0; x < w; x++) tmp[row + x] = dist[x] <= r ? 1 : 0;
    }

    for (let x = 0; x < w; x++) {

        let last = -1e9;

        for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; dist[y] = y - last; }

        last = 1e9;

        for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y < dist[y]) dist[y] = last - y; }

        for (let y = 0; y < h; y++) out[y * w + x] = dist[y] <= r ? 1 : 0;
    }

    return out;
}

// il pezzo piu' grande della maschera (le isole piu' vicine di "gap" pixel contano come uno)
function biggestBlob(mask, w, h, gap) {

    const n = w * h;

    const near = dilate(mask, w, h, gap);

    const label = new Int32Array(n);
    const stack = new Int32Array(n);
    const count = [0];

    let best = 0, bestPx = 0, labels = 0;

    for (let i = 0; i < n; i++) {

        if (!near[i] || label[i]) continue;

        labels++;

        let sp = 0, px = 0;

        stack[sp++] = i;
        label[i] = labels;

        while (sp) {

            const k = stack[--sp];

            if (mask[k]) px++;

            const kx = k % w, ky = (k / w) | 0;

            for (let dy = -1; dy <= 1; dy++) {

                const ny = ky + dy;

                if (ny < 0 || ny >= h) continue;

                for (let dx = -1; dx <= 1; dx++) {

                    const nx = kx + dx;

                    if (nx < 0 || nx >= w) continue;

                    const nk = ny * w + nx;

                    if (near[nk] && !label[nk]) { label[nk] = labels; stack[sp++] = nk; }
                }
            }
        }

        if (px > bestPx) { bestPx = px; best = labels; }
    }

    const keep = new Uint8Array(n);

    if (best) for (let i = 0; i < n; i++) if (mask[i] && label[i] === best) keep[i] = 1;

    return keep;
}

// zona dell'ombra sotto i piedi (misurata sulle unita' della libreria: sta un po' a sinistra del punto dei piedi)
const SHADOW = { dx: -22, rx: 56, ry: 16, dark: 60 };

/*
    Maschera degli effetti di un fotogramma f ({bx, by, bw, bh, data}) in un fotogramma intero W x H:
    Uint8Array(bw * bh), 1 = effetto, 0 = personaggio (i pixel trasparenti sono sempre 0).
    edit = correzioni a mano (Uint8Array W*H: 0 automatico, 1 effetto, 2 personaggio) o null; anchor = {x, y} piedi.
*/
export function effectMask(f, W, H, edit, opts, anchor) {

    const w = f.bw, h = f.bh, d = f.data;

    const n = w * h;

    const out = new Uint8Array(n);

    if (!d || !n) return out;

    // correzioni a mano, nelle coordinate del ritaglio
    const ovr = new Uint8Array(n);

    if (edit) {

        for (let y = 0; y < h; y++) {

            const s = (f.by + y) * W + f.bx;

            for (let x = 0; x < w; x++) ovr[y * w + x] = edit[s + x];
        }
    }

    const o = cleanLayerOpts(opts);

    const T = o.below;

    if (T > 0) {

        // pixel "pieni" (del personaggio, salvo che tu li abbia segnati come effetto)
        const solid = new Uint8Array(n);

        for (let i = 0; i < n; i++) if (d[i * 4 + 3] >= T && ovr[i] !== 1) solid[i] = 1;

        let main = null;

        if (o.islands) main = biggestBlob(solid, w, h, 3);

        // da cui parte il bordo morbido: il corpo (con "isole") oppure tutti i pixel pieni; piu' quelli che hai segnato tu
        let core = solid;

        if (main) {

            core = new Uint8Array(n);

            for (let i = 0; i < n; i++) if (main[i] || (ovr[i] === 2 && d[i * 4 + 3] >= T)) core[i] = 1;
        }

        const near = o.edge > 0 ? dilate(core, w, h, o.edge) : null;

        const ax = anchor ? anchor.x + SHADOW.dx - f.bx : 0, ay = anchor ? anchor.y - f.by : 0;

        for (let i = 0; i < n; i++) {

            const a = d[i * 4 + 3];

            if (a === 0) continue;

            if (a < T) {

                if (near && near[i]) continue;

                if (o.shadow && anchor && Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) <= SHADOW.dark) {

                    const x = (i % w) - ax, y = ((i / w) | 0) - ay;

                    if ((x * x) / (SHADOW.rx * SHADOW.rx) + (y * y) / (SHADOW.ry * SHADOW.ry) <= 1) continue;
                }

                out[i] = 1;

            } else if (main && !main[i]) {

                out[i] = 1;
            }
        }
    }

    // le tue correzioni vincono sempre
    for (let i = 0; i < n; i++) {

        if (d[i * 4 + 3] === 0) { out[i] = 0; continue; }

        if (ovr[i] === 1) out[i] = 1;
        else if (ovr[i] === 2) out[i] = 0;
    }

    return out;
}

// un fotogramma -> { char, fx } (ognuno ritagliato sul suo disegno, oppure null se e' vuoto)
export function splitLayers(f, mask) {

    const w = f.bw, h = f.bh, d = f.data;

    const box = { c: { x0: 1e9, y0: 1e9, x1: -1, y1: -1, n: 0 }, e: { x0: 1e9, y0: 1e9, x1: -1, y1: -1, n: 0 } };

    for (let y = 0; y < h; y++) {

        for (let x = 0; x < w; x++) {

            const i = y * w + x;

            if (d[i * 4 + 3] === 0) continue;

            const b = mask[i] ? box.e : box.c;

            b.n++;

            if (x < b.x0) b.x0 = x;
            if (x > b.x1) b.x1 = x;
            if (y < b.y0) b.y0 = y;
            if (y > b.y1) b.y1 = y;
        }
    }

    const crop = (b, want) => {

        if (!b.n) return null;

        const pw = b.x1 - b.x0 + 1, ph = b.y1 - b.y0 + 1;

        const data = new Uint8ClampedArray(pw * ph * 4);

        for (let y = 0; y < ph; y++) {

            for (let x = 0; x < pw; x++) {

                const i = (b.y0 + y) * w + b.x0 + x;

                if (d[i * 4 + 3] === 0 || mask[i] !== want) continue;

                const s = i * 4, t = (y * pw + x) * 4;

                data[t] = d[s]; data[t + 1] = d[s + 1]; data[t + 2] = d[s + 2]; data[t + 3] = d[s + 3];
            }
        }

        return { bx: f.bx + b.x0, by: f.by + b.y0, bw: pw, bh: ph, data, delay: f.delay };
    };

    return { char: crop(box.c, 0), fx: crop(box.e, 1) };
}

/*
    Per buildApngUnit: { split(f, key, W, H, ax, ay) -> { char, fx }, additive }.
    key = "origine:numero" del fotogramma (origine = 'D' per il default, altrimenti il nome dell'animazione).
*/
export function layersForBuild(L) {

    const opts = cleanLayerOpts(L.opts);

    return {

        additive: opts.additive,

        split: (f, key, W, H, ax, ay) => splitLayers(f, effectMask(f, W, H, L.edits.get(key), opts, { x: ax, y: ay }))
    };
}

export const frameKey = (src, f, i) => `${src}:${Number.isFinite(f && f.fi) ? f.fi : i}`;


// ------------------------------------------------------------
// EDITOR A SCHERMO INTERO
// ------------------------------------------------------------

const UI = {
    tool: 'brush',      // brush | wand
    mark: 1,            // 1 effetto, 2 personaggio, 0 automatico
    size: 6,
    allFrames: false,   // il pennello lavora su tutti i fotogrammi dell'animazione
    wandMode: 'area',   // area | color | colorAll
    tol: 32,
    view: 'hl',         // hl | all | char | fx
    bg: 'dark',         // dark | light | checker
    zoom: 'auto'
};

const css = (el, s) => { el.style.cssText = s; return el; };

const INPUT = 'background:#2a2f3a;color:#e5e7eb;border:1px solid #4b5563;border-radius:4px;padding:3px 5px;font-size:12px';
const BTN = 'background:#374151;color:#e5e7eb;border:1px solid #4b5563;border-radius:4px;padding:5px 9px;font-size:12px;cursor:pointer';

/*
    cfg = {
        L,                      // createLayerState()
        getAnims(),             // [{ name, src, dec }] (dec = APNG decodificato: width, height, frames)
        getAnchor(name),        // {x, y} punto dei piedi nel fotogramma
        onApply()               // dopo "Fine", se qualcosa e' cambiato
    }
*/
export function createLayerEditor(cfg) {

    const L = cfg.L;

    let root = null, wrap = null, cv = null, ctx = null, ui = {};
    const off = document.createElement('canvas');
    const octx = off.getContext('2d');

    let animName = null, idx = 0, view = null, zoom = 1, hover = null, playing = null, dirty = false;

    const masks = new Map();
    const undo = [];
    let gesture = null;
    let stroke = null;

    const anims = () => cfg.getAnims() || [];
    const curAnim = () => anims().find(a => a.name === animName) || anims()[0] || null;
    const curFrame = () => { const a = curAnim(); return a ? a.dec.frames[idx] : null; };
    const keyOf = (a, i) => frameKey(a.src, a.dec.frames[i], i);

    // ---- maschere
    function maskFor(a, i) {

        const f = a.dec.frames[i];

        if (!f || !f.data) return null;

        const k = keyOf(a, i);

        let m = masks.get(k);

        if (!m) {

            m = effectMask(f, a.dec.width, a.dec.height, L.edits.get(k), L.opts, cfg.getAnchor(a.name));

            masks.set(k, m);
        }

        return m;
    }

    // ---- correzioni con annulla
    function beginGesture() { gesture = new Map(); }

    function editFor(a, i) {

        const k = keyOf(a, i);

        let e = L.edits.get(k);

        if (gesture && !gesture.has(k)) gesture.set(k, e ? e.slice() : null);

        if (!e) { e = new Uint8Array(a.dec.width * a.dec.height); L.edits.set(k, e); }

        return e;
    }

    function endGesture() {

        if (gesture && gesture.size) {

            undo.push(gesture);

            if (undo.length > 30) undo.shift();

            dirty = true;

            masks.clear();
        }

        gesture = null;

        refresh();
    }

    function undoOnce() {

        const g = undo.pop();

        if (!g) return;

        for (const [k, prev] of g) { if (prev) L.edits.set(k, prev); else L.edits.delete(k); }

        masks.clear();

        dirty = true;

        refresh();
    }

    // ---- strumenti
    function stamp(a, i, cx, cy, r, value) {

        const f = a.dec.frames[i];

        if (!f || !f.data) return;

        const e = editFor(a, i);

        const W = a.dec.width;

        const x0 = Math.max(f.bx, Math.floor(cx - r)), x1 = Math.min(f.bx + f.bw - 1, Math.ceil(cx + r));
        const y0 = Math.max(f.by, Math.floor(cy - r)), y1 = Math.min(f.by + f.bh - 1, Math.ceil(cy + r));

        const r2 = r * r + r * 0.5;

        for (let y = y0; y <= y1; y++) {

            for (let x = x0; x <= x1; x++) {

                const dx = x + 0.5 - cx, dy = y + 0.5 - cy;

                if (dx * dx + dy * dy > r2) continue;

                if (f.data[((y - f.by) * f.bw + x - f.bx) * 4 + 3] === 0) continue;

                e[y * W + x] = value;
            }
        }
    }

    function brushAt(x, y) {

        const a = curAnim();

        const targets = UI.allFrames ? a.dec.frames.map((_, i) => i) : [idx];

        for (const i of targets) stamp(a, i, x, y, UI.size / 2, UI.mark);

        masks.clear();
    }

    const pixelAt = (f, x, y) => {

        if (!f || !f.data || x < f.bx || y < f.by || x >= f.bx + f.bw || y >= f.by + f.bh) return null;

        const o = ((y - f.by) * f.bw + x - f.bx) * 4;

        return [f.data[o], f.data[o + 1], f.data[o + 2], f.data[o + 3]];
    };

    const sameColor = (p, q, tol) => {

        if (p[3] < 8 && q[3] < 8) return true;

        return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]), Math.abs(p[3] - q[3])) <= tol;
    };

    function wandAt(x, y) {

        const a = curAnim();

        const f = a.dec.frames[idx];

        const seed = pixelAt(f, x, y);

        if (!seed || seed[3] === 0) { ui.status.textContent = 'Clicca su un punto colorato del disegno.'; return; }

        const W = a.dec.width;

        const tol = UI.tol;

        const paint = (i, mark) => {

            const fr = a.dec.frames[i];

            if (!fr || !fr.data) return;

            const e = editFor(a, i);

            if (mark === 'flood') {

                const w = fr.bw, h = fr.bh, seen = new Uint8Array(w * h), stack = [];

                const sx = x - fr.bx, sy = y - fr.by;

                stack.push(sy * w + sx);

                seen[sy * w + sx] = 1;

                while (stack.length) {

                    const k = stack.pop();

                    const kx = k % w, ky = (k / w) | 0;

                    e[(fr.by + ky) * W + fr.bx + kx] = UI.mark;

                    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {

                        const nx = kx + dx, ny = ky + dy;

                        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;

                        const nk = ny * w + nx;

                        if (seen[nk]) continue;

                        seen[nk] = 1;

                        const o = nk * 4;

                        if (fr.data[o + 3] === 0) continue;

                        if (sameColor(seed, [fr.data[o], fr.data[o + 1], fr.data[o + 2], fr.data[o + 3]], tol)) stack.push(nk);
                    }
                }

                return;
            }

            for (let ky = 0; ky < fr.bh; ky++) {

                for (let kx = 0; kx < fr.bw; kx++) {

                    const o = (ky * fr.bw + kx) * 4;

                    if (fr.data[o + 3] === 0) continue;

                    if (sameColor(seed, [fr.data[o], fr.data[o + 1], fr.data[o + 2], fr.data[o + 3]], tol)) e[(fr.by + ky) * W + fr.bx + kx] = UI.mark;
                }
            }
        };

        beginGesture();

        if (UI.wandMode === 'area') paint(idx, 'flood');
        else if (UI.wandMode === 'color') paint(idx, 'color');
        else for (let i = 0; i < a.dec.frames.length; i++) paint(i, 'color');

        masks.clear();

        endGesture();
    }

    function clearFrames(all) {

        const a = curAnim();

        beginGesture();

        for (let i = 0; i < a.dec.frames.length; i++) {

            if (!all && i !== idx) continue;

            const k = keyOf(a, i);

            if (!L.edits.has(k)) continue;

            editFor(a, i).fill(0);
        }

        endGesture();
    }

    // ---- disegno
    function computeView() {

        const a = curAnim();

        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;

        for (const f of a.dec.frames) {

            if (!f || !f.data) continue;

            x0 = Math.min(x0, f.bx); y0 = Math.min(y0, f.by);
            x1 = Math.max(x1, f.bx + f.bw); y1 = Math.max(y1, f.by + f.bh);
        }

        if (x1 < x0) { x0 = 0; y0 = 0; x1 = a.dec.width; y1 = a.dec.height; }

        const M = 12;

        x0 = Math.max(0, x0 - M); y0 = Math.max(0, y0 - M);
        x1 = Math.min(a.dec.width, x1 + M); y1 = Math.min(a.dec.height, y1 + M);

        const vw = x1 - x0, vh = y1 - y0;

        // "Adatta" riempie la finestra (anche con zoom a mezzi numeri); gli altri sono numeri interi
        let z = UI.zoom === 'auto' ? Math.floor(Math.min((wrap.clientWidth - 16) / vw, (wrap.clientHeight - 16) / vh) * 10) / 10 : Number(UI.zoom);

        z = Math.max(1, Math.min(10, z || 1));

        view = { x: x0, y: y0, w: vw, h: vh };
        zoom = z;

        cv.width = Math.round(vw * z);
        cv.height = Math.round(vh * z);
    }

    let counts = { fx: 0, ch: 0 };

    function renderImage() {

        const a = curAnim();

        off.width = view.w;
        off.height = view.h;

        const img = octx.createImageData(view.w, view.h);

        const o = img.data;

        const f = a.dec.frames[idx];

        counts = { fx: 0, ch: 0 };

        if (f && f.data) {

            const m = maskFor(a, idx);

            for (let y = 0; y < f.bh; y++) {

                const yy = f.by + y - view.y;

                if (yy < 0 || yy >= view.h) continue;

                for (let x = 0; x < f.bw; x++) {

                    const xx = f.bx + x - view.x;

                    const i = y * f.bw + x;

                    const al = f.data[i * 4 + 3];

                    if (!al) continue;

                    const fx = m[i];

                    if (fx) counts.fx++; else counts.ch++;

                    if (UI.view === 'char' && fx) continue;
                    if (UI.view === 'fx' && !fx) continue;

                    const t = (yy * view.w + xx) * 4;

                    let r = f.data[i * 4], g = f.data[i * 4 + 1], b = f.data[i * 4 + 2], aa = al;

                    if (UI.view === 'hl' && fx) {

                        // gli effetti si vedono rosati e ben visibili anche se quasi trasparenti
                        r = (r + 255 * 1.5) / 2.5; g = (g + 40 * 1.5) / 2.5; b = (b + 255 * 1.5) / 2.5;

                        aa = Math.max(al, 150);
                    }

                    o[t] = r; o[t + 1] = g; o[t + 2] = b; o[t + 3] = aa;
                }
            }
        }

        octx.putImageData(img, 0, 0);
    }

    function paint() {

        if (!view) return;

        const W = cv.width, H = cv.height;

        const kx = W / view.w, ky = H / view.h;

        if (UI.bg === 'checker') {

            const s = 12;

            for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) {

                ctx.fillStyle = ((x / s + y / s) & 1) ? '#8a8a8a' : '#b5b5b5';
                ctx.fillRect(x, y, s, s);
            }

        } else {

            ctx.fillStyle = UI.bg === 'light' ? '#f3f4f6' : '#202226';
            ctx.fillRect(0, 0, W, H);
        }

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0, W, H);

        // punto dei piedi
        const an = cfg.getAnchor(curAnim().name);

        if (an) {

            const px = (an.x - view.x) * kx, py = (an.y - view.y) * ky;

            ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(px - 6, py); ctx.lineTo(px + 6, py);
            ctx.moveTo(px, py - 6); ctx.lineTo(px, py + 6);
            ctx.stroke();
        }

        if (hover) {

            ctx.strokeStyle = UI.mark === 1 ? '#f0abfc' : UI.mark === 2 ? '#38bdf8' : '#facc15';
            ctx.lineWidth = 1.5;
            ctx.beginPath();

            if (UI.tool === 'brush') {

                ctx.arc((hover.x - view.x) * kx, (hover.y - view.y) * ky, Math.max(2, (UI.size / 2) * kx), 0, Math.PI * 2);

            } else {

                ctx.rect((hover.x - view.x) * kx - 4, (hover.y - view.y) * ky - 4, 8, 8);
            }

            ctx.stroke();
        }
    }

    function refresh() {

        if (!root || root.style.display === 'none') return;

        renderImage();
        paint();

        const a = curAnim();

        const n = a.dec.frames.length;

        ui.slider.max = Math.max(0, n - 1);
        ui.slider.value = idx;
        ui.frameLabel.textContent = `${idx + 1} / ${n}`;

        ui.status.textContent = `Effetti ${counts.fx} px · personaggio ${counts.ch} px${L.edits.size ? ` · ritoccati a mano: ${[...L.edits.values()].filter(e => e.some(v => v)).length} fotogrammi` : ''}`;
    }

    function fullRefresh() {

        masks.clear();

        computeView();

        refresh();
    }

    function setFrame(i) {

        const a = curAnim();

        idx = Math.max(0, Math.min(a.dec.frames.length - 1, i));

        refresh();
    }

    function play(on) {

        if (playing) { clearTimeout(playing); playing = null; }

        ui.play.textContent = on ? '⏸' : '▶';

        if (!on) return;

        const step = () => {

            const a = curAnim();

            idx = (idx + 1) % a.dec.frames.length;

            refresh();

            const f = a.dec.frames[idx];

            playing = setTimeout(step, Math.max(40, Math.min(400, (f && f.delay) || 100)));
        };

        playing = setTimeout(step, 100);
    }

    const toFrame = (ev) => {

        const r = cv.getBoundingClientRect();

        return {
            x: view.x + ((ev.clientX - r.left) / r.width) * view.w,
            y: view.y + ((ev.clientY - r.top) / r.height) * view.h
        };
    };

    // ---- costruzione della finestra
    function build() {

        root = css(document.createElement('div'), 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.82);display:none;align-items:center;justify-content:center');

        const box = css(document.createElement('div'), 'width:min(1280px,97vw);height:94vh;background:#16181d;border:1px solid #4b5563;border-radius:8px;display:flex;flex-direction:column;padding:8px;gap:6px;color:#e5e7eb;font:12px/1.4 system-ui,sans-serif');

        root.append(box);

        const row = () => { const r = css(document.createElement('div'), 'display:flex;align-items:center;flex-wrap:wrap;gap:8px'); box.append(r); return r; };

        const label = (r, text, title) => { const s = document.createElement('span'); s.textContent = text; if (title) s.title = title; s.style.color = '#9ca3af'; r.append(s); return s; };

        const button = (r, text, title, fn) => { const b = css(document.createElement('button'), BTN); b.textContent = text; if (title) b.title = title; b.addEventListener('click', fn); r.append(b); return b; };

        const select = (r, opts, value, fn) => {

            const s = css(document.createElement('select'), INPUT);

            for (const [v, t] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = t; s.append(o); }

            s.value = value;

            s.addEventListener('change', () => fn(s.value));

            r.append(s);

            return s;
        };

        const number = (r, value, min, max, w, fn) => {

            const i = css(document.createElement('input'), INPUT + `;width:${w}px`);

            i.type = 'number'; i.min = min; i.max = max; i.step = 1; i.value = value;

            i.addEventListener('change', fn);

            r.append(i);

            return i;
        };

        const check = (r, text, title, value, fn) => {

            const l = css(document.createElement('label'), 'display:flex;align-items:center;gap:4px;cursor:pointer');

            if (title) l.title = title;

            const c = document.createElement('input'); c.type = 'checkbox'; c.checked = value;

            c.addEventListener('change', () => fn(c.checked));

            l.append(c, document.createTextNode(text));

            r.append(l);

            return c;
        };

        // riga 1: titolo, animazione, fotogramma
        let r = row();

        const title = document.createElement('b');
        title.textContent = '🎭 Due strati: personaggio / effetti';
        title.style.fontSize = '14px';
        r.append(title);

        ui.anim = select(r, [], 'idle', (v) => { play(false); animName = v; idx = 0; fullRefresh(); });

        ui.prev = button(r, '◀', 'Fotogramma precedente', () => { play(false); setFrame(idx - 1); });

        ui.slider = css(document.createElement('input'), 'width:220px');
        ui.slider.type = 'range'; ui.slider.min = 0; ui.slider.max = 0; ui.slider.value = 0;
        ui.slider.addEventListener('input', () => { play(false); setFrame(Number(ui.slider.value)); });
        r.append(ui.slider);

        ui.next = button(r, '▶', 'Fotogramma successivo', () => { play(false); setFrame(idx + 1); });

        ui.play = button(r, '▶', 'Guarda l\'animazione', () => play(!playing));

        ui.frameLabel = label(r, '1 / 1');

        const spacer = css(document.createElement('span'), 'flex:1');
        r.append(spacer);

        ui.done = button(r, '✔ Fine', 'Applica le correzioni all\'unità e chiudi', () => close(true));
        ui.done.style.background = '#0f766e';

        // riga 2: vista
        r = row();

        label(r, 'Vista');

        ui.view = select(r, [['hl', 'Effetti in rosa'], ['all', 'Insieme'], ['char', 'Solo personaggio'], ['fx', 'Solo effetti']], UI.view, (v) => { UI.view = v; refresh(); });
        ui.bg = select(r, [['dark', 'Sfondo scuro'], ['light', 'Sfondo chiaro'], ['checker', 'Scacchi']], UI.bg, (v) => { UI.bg = v; refresh(); });

        label(r, 'Zoom');

        ui.zoom = select(r, [['auto', 'Adatta'], ['1', '1×'], ['1.5', '1,5×'], ['2', '2×'], ['3', '3×'], ['4', '4×'], ['6', '6×'], ['8', '8×']], UI.zoom, (v) => { UI.zoom = v; fullRefresh(); });

        // riga 3: strumenti
        r = row();

        label(r, 'Strumento');

        ui.tool = select(r, [['brush', '🖌 Pennello'], ['wand', '🪄 Bacchetta']], UI.tool, (v) => { UI.tool = v; syncTools(); });

        label(r, 'Segna come');

        ui.mark = select(r, [['1', '✨ Effetto'], ['2', '🧍 Personaggio'], ['0', '↺ Automatico (gomma)']], String(UI.mark), (v) => { UI.mark = Number(v); paint(); });

        ui.sizeLabel = label(r, 'Misura');

        ui.size = css(document.createElement('input'), 'width:110px');
        ui.size.type = 'range'; ui.size.min = 1; ui.size.max = 60; ui.size.value = UI.size;
        ui.size.addEventListener('input', () => { UI.size = Number(ui.size.value); ui.sizeNum.textContent = UI.size + ' px'; });
        r.append(ui.size);

        ui.sizeNum = label(r, UI.size + ' px');

        ui.all = check(r, 'su tutti i fotogrammi', 'Il pennello colora lo stesso punto in tutti i fotogrammi dell\'animazione (utile per cose che non si muovono)', UI.allFrames, (v) => { UI.allFrames = v; });

        ui.wandMode = select(r, [['area', 'Area dello stesso colore (questo fotogramma)'], ['color', 'Stesso colore ovunque (questo fotogramma)'], ['colorAll', 'Stesso colore ovunque (TUTTI i fotogrammi)']], UI.wandMode, (v) => { UI.wandMode = v; });

        ui.tolLabel = label(r, 'Tolleranza');

        ui.tol = css(document.createElement('input'), 'width:90px');
        ui.tol.type = 'range'; ui.tol.min = 0; ui.tol.max = 120; ui.tol.value = UI.tol;
        ui.tol.addEventListener('input', () => { UI.tol = Number(ui.tol.value); ui.tolNum.textContent = String(UI.tol); });
        r.append(ui.tol);

        ui.tolNum = label(r, String(UI.tol));

        // riga 4: regola automatica
        r = row();

        label(r, 'Regola automatica:', 'Quello che non correggi a mano lo decide questa regola');

        label(r, 'luce = più trasparente di', 'I pixel con opacità (0-255) sotto questo numero sono luce. 0 = niente automatico: tutto resta al personaggio finché non lo segni tu.');

        ui.below = number(r, L.opts.below, 0, 255, 54, () => optChange());

        label(r, 'bordo morbido', 'Pixel semitrasparenti vicini al personaggio (il suo contorno) restano suoi: quanti pixel di distanza');

        ui.edge = number(r, L.opts.edge, 0, 6, 42, () => optChange());

        ui.shadow = check(r, 'ombra ai piedi = personaggio', 'L\'ombra scura sotto i piedi resta nello strato del personaggio', L.opts.shadow, () => optChange());

        ui.islands = check(r, 'isole staccate = effetto', 'I pezzi opachi staccati dal corpo (piume, anelli) vanno negli effetti. Se un\'arma o un pezzo del personaggio è staccato, segnalo come personaggio con il pennello.', L.opts.islands, () => optChange());

        ui.additive = check(r, 'effetti additivi nel CGG', 'Nel CGG i pezzi degli effetti hanno il blend "additivo" (come nel gioco). L\'animazione cambia: la luce si somma invece di coprire.', L.opts.additive, () => optChange());

        // riga 5: annulla, azzera
        r = row();

        ui.undo = button(r, '↶ Annulla', 'Annulla l\'ultima correzione (Ctrl+Z)', undoOnce);
        button(r, 'Azzera questo fotogramma', 'Torna alla regola automatica su questo fotogramma', () => clearFrames(false));
        button(r, 'Azzera tutta l\'animazione', 'Torna alla regola automatica su tutti i fotogrammi di questa animazione', () => clearFrames(true));

        ui.status = css(document.createElement('span'), 'color:#9ca3af;margin-left:8px');
        r.append(ui.status);

        // tela
        wrap = css(document.createElement('div'), 'flex:1;min-height:0;overflow:auto;background:#0d0e11;border:1px solid #374151;border-radius:6px;display:flex');

        cv = css(document.createElement('canvas'), 'margin:auto;display:block;touch-action:none;cursor:crosshair');

        ctx = cv.getContext('2d');

        wrap.append(cv);

        box.append(wrap);

        const help = css(document.createElement('div'), 'color:#9ca3af;font-size:11px');
        help.textContent = 'Pennello: trascina sui pixel. Bacchetta: clic su un colore (anello, piume…) per segnarlo tutto in una volta. Rotella del mouse: cambia fotogramma. Ctrl+Z annulla. Ogni correzione vale solo per i fotogrammi che tocchi; il resto lo decide la regola automatica.';
        box.append(help);

        document.body.append(root);

        // mouse
        cv.addEventListener('pointerdown', (ev) => {

            if (ev.button !== 0) return;

            play(false);

            const p = toFrame(ev);

            if (UI.tool === 'wand') { wandAt(Math.floor(p.x), Math.floor(p.y)); return; }

            cv.setPointerCapture(ev.pointerId);

            beginGesture();

            stroke = p;

            brushAt(p.x, p.y);

            refresh();
        });

        cv.addEventListener('pointermove', (ev) => {

            const p = toFrame(ev);

            hover = p;

            if (stroke) {

                // senza buchi tra un punto e l'altro
                const dx = p.x - stroke.x, dy = p.y - stroke.y;

                const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, UI.size / 3)));

                for (let s = 1; s <= steps; s++) brushAt(stroke.x + (dx * s) / steps, stroke.y + (dy * s) / steps);

                stroke = p;

                refresh();

            } else {

                paint();
            }
        });

        const up = () => { if (stroke) { stroke = null; endGesture(); } };

        cv.addEventListener('pointerup', up);
        cv.addEventListener('pointercancel', up);
        cv.addEventListener('pointerleave', () => { hover = null; if (!stroke) paint(); });

        wrap.addEventListener('wheel', (ev) => {

            ev.preventDefault();

            play(false);

            setFrame(idx + (ev.deltaY > 0 ? 1 : -1));

        }, { passive: false });

        window.addEventListener('keydown', (ev) => {

            if (!root || root.style.display === 'none') return;

            const tag = ev.target && ev.target.tagName;

            if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); undoOnce(); return; }

            if (tag === 'INPUT' || tag === 'SELECT') return;

            if (ev.key === 'ArrowLeft') { ev.preventDefault(); play(false); setFrame(idx - 1); }
            else if (ev.key === 'ArrowRight') { ev.preventDefault(); play(false); setFrame(idx + 1); }
            else if (ev.key === 'Escape') close(true);
        });

        window.addEventListener('resize', () => { if (root.style.display !== 'none') fullRefresh(); });
    }

    function syncTools() {

        const brush = UI.tool === 'brush';

        for (const el of [ui.sizeLabel, ui.size, ui.sizeNum, ui.all.parentElement]) el.style.display = brush ? '' : 'none';
        for (const el of [ui.wandMode, ui.tolLabel, ui.tol, ui.tolNum]) el.style.display = brush ? 'none' : '';

        paint();
    }

    function optChange() {

        const o = cleanLayerOpts({
            below: ui.below.value, edge: ui.edge.value, shadow: ui.shadow.checked, islands: ui.islands.checked, additive: ui.additive.checked
        });

        ui.below.value = o.below;
        ui.edge.value = o.edge;

        Object.assign(L.opts, o);

        dirty = true;

        masks.clear();

        refresh();
    }

    function open(startAnim) {

        const list = anims();

        if (!list.length) return;

        if (!root) build();

        ui.anim.replaceChildren();

        for (const a of list) {

            const o = document.createElement('option');

            o.value = a.name;
            o.textContent = ({ idle: 'Idle', atk: 'Attack', move: 'Move' })[a.name] || a.name;

            ui.anim.append(o);
        }

        animName = list.some(a => a.name === startAnim) ? startAnim : (list.some(a => a.name === 'atk') ? 'atk' : list[0].name);

        ui.anim.value = animName;

        // le scelte della regola automatica come sono adesso
        ui.below.value = L.opts.below;
        ui.edge.value = L.opts.edge;
        ui.shadow.checked = L.opts.shadow;
        ui.islands.checked = L.opts.islands;
        ui.additive.checked = L.opts.additive;

        idx = 0;
        dirty = false;
        undo.length = 0;
        masks.clear();
        view = null;

        root.style.display = 'flex';

        syncTools();

        // la finestra deve avere le misure vere prima di adattare lo zoom
        requestAnimationFrame(() => { computeView(); refresh(); });
    }

    function close(apply) {

        if (!root || root.style.display === 'none') return;

        play(false);

        root.style.display = 'none';

        if (apply && dirty) cfg.onApply();

        dirty = false;
    }

    return {
        open, close,
        isOpen: () => !!root && root.style.display !== 'none',
        // per i test
        _state: () => ({ idx, animName, dirty, view, zoom, UI, undo: undo.length }),
        _ui: () => ui
    };
}