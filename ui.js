/* ============================================================
   ui.js — interfaccia in stile Photoshop

   Non cambia niente di come funziona l'Animator: tutti i pulsanti, le
   caselle e gli id sono quelli di prima (li usa main.js). Qui ci sono
   solo le cose dell'interfaccia:
     · menu in alto (File, Modifica, Animazione, Esporta, Finestra, Aiuto)
     · strumenti a sinistra
     · pannelli a schede a destra
     · pulsanti Idle / Attack / Move nella barra in basso
     · scelta del formato nel pannello Esporta
     · barra di stato con l'ultimo messaggio
     · scorciatoie da tastiera
   Le voci dei menu e gli strumenti "premono" il pulsante vero, quindi
   fanno esattamente la stessa cosa.
   ============================================================ */
(() => {
    'use strict';

    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => [...r.querySelectorAll(s)];

    const store = {
        get(k, d) { try { const v = localStorage.getItem('animator.ui.' + k); return v === null ? d : v; } catch { return d; } },
        set(k, v) { try { localStorage.setItem('animator.ui.' + k, v); } catch { /* niente */ } }
    };

    // preme il pulsante vero (o apre la finestra dei file)
    function fire(sel) {
        const el = $(sel);
        if (!el || el.disabled) return false;
        el.click();
        return true;
    }

    // ------------------------------------------------------------
    // PANNELLI A SCHEDE
    // ------------------------------------------------------------
    const tabs = $$('.dock-tab');
    const pages = $$('.dock-page');
    const TAB_NAMES = tabs.map(t => t.dataset.tab);
    let currentTab = '';

    // telefono / tablet in verticale: i pannelli stanno sotto la tela e si chiudono
    const mobileMq = window.matchMedia('(max-width: 820px)');
    const isMobile = () => mobileMq.matches;
    const dock = $('#dock');

    function setCollapsed(c) {
        dock.classList.toggle('collapsed', !!c);
    }

    mobileMq.addEventListener('change', () => setCollapsed(isMobile()));

    function showTab(name, opts = {}) {
        if (isMobile() && !opts.keepCollapsed) setCollapsed(false);
        if (!TAB_NAMES.includes(name)) name = 'file';
        currentTab = name;
        tabs.forEach(t => t.classList.toggle('on', t.dataset.tab === name));
        pages.forEach(p => p.classList.toggle('on', p.dataset.page === name));
        const t = tabs.find(x => x.dataset.tab === name);
        if (t) t.classList.remove('news');
        store.set('tab', name);
        updateWorkflow();
    }

    // un campo che riceve il cursore (anche da main.js) apre il suo pannello
    document.addEventListener('focusin', (e) => {
        const el = e.target;
        if (!el || !el.closest) return;
        const page = el.closest('.dock-page');
        if (page && !page.classList.contains('on')) showTab(page.dataset.page);
        const block = el.closest('.fmt-block');
        if (block && !block.classList.contains('on')) showFmt(block.dataset.fmtBlock);
        // (non quando si clicca il titolo della sezione: quello la apre/chiude da solo)
        const det = el.closest('details');
        if (det && !det.open && !el.closest('summary')) det.open = true;
    });

    // ------------------------------------------------------------
    // FORMATO DI ESPORTAZIONE
    // ------------------------------------------------------------
    const fmtBtns = $$('#fmtPicker [data-fmt]');
    const fmtBlocks = $$('.fmt-block');
    const common = $('#exportCommon');
    const FMTS = fmtBtns.map(b => b.dataset.fmt);

    function showFmt(f) {
        if (!FMTS.includes(f)) f = 'site';
        fmtBtns.forEach(b => b.classList.toggle('on', b.dataset.fmt === f));
        fmtBlocks.forEach(b => b.classList.toggle('on', b.dataset.fmtBlock === f));
        // l'esportazione per il sito ha le sue regole (tela comune, sfondo trasparente, tempi originali)
        if (common) common.classList.toggle('hide', f === 'site');
        store.set('fmt', f);
    }

    fmtBtns.forEach(b => b.addEventListener('click', () => showFmt(b.dataset.fmt)));

    // ------------------------------------------------------------
    // MENU IN ALTO
    // ------------------------------------------------------------
    const menus = $$('.menu');
    let openMenu = null;

    const menusEl = $('#menus');
    const backdrop = $('#menuBackdrop');

    const drawerOpen = () => menusEl.classList.contains('open');

    // telefono: tutti i menu uno sotto l'altro in un cassetto (☰)
    function setDrawer(open) {
        menusEl.classList.toggle('open', open);
        backdrop.classList.toggle('open', open);
        if (open) menus.forEach(refreshMenu);
    }

    function closeMenus() {
        menus.forEach(m => m.classList.remove('open'));
        openMenu = null;
        if (drawerOpen()) setDrawer(false);
    }

    function refreshMenu(m) {
        $$('.menu-pop button[data-click]', m).forEach(b => {
            const t = $(b.dataset.click);
            b.disabled = !t || t.disabled;
        });
    }

    function openOne(m) {
        closeMenus();
        refreshMenu(m);
        m.classList.add('open');
        openMenu = m;
    }

    menus.forEach(m => {
        const b = $('.menu-btn', m);
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            if (drawerOpen()) return;   // nel cassetto i titoli non si aprono e chiudono
            if (m.classList.contains('open')) closeMenus(); else openOne(m);
        });
        // come nei programmi: con un menu aperto basta passare sugli altri
        b.addEventListener('mouseenter', () => { if (openMenu && openMenu !== m) openOne(m); });
    });

    // ------------------------------------------------------------
    // CLIC SU MENU, STRUMENTI, SCHEDE, PULSANTI "SCORCIATOIA"
    // data-click = preme quel pulsante · data-tab = apre quel pannello
    // data-fmt-go = pannello Esporta con quel formato · data-fn = funzione
    // ------------------------------------------------------------
    document.addEventListener('click', (e) => {
        const el = e.target.closest('[data-click],[data-tab],[data-fn],[data-fmt-go],[data-tool]');

        if (!el || el.matches('.menu-btn')) {
            if (!e.target.closest('.menu')) closeMenus();
            return;
        }

        if (el.tagName === 'A') e.preventDefault();

        if (el.dataset.fn === 'drawer') { setDrawer(!drawerOpen()); return; }

        // telefono: toccare la scheda già aperta chiude il pannello (la tela torna grande)
        if (el.classList.contains('dock-tab') && isMobile() && el.dataset.tab === currentTab && !dock.classList.contains('collapsed')) {
            setCollapsed(true);
            closeMenus();
            return;
        }

        if (el.dataset.tool === 'hand') handTool();
        if (el.dataset.click) fire(el.dataset.click);
        if (el.dataset.tab) showTab(el.dataset.tab);
        if (el.dataset.fmtGo) { showTab('export'); showFmt(el.dataset.fmtGo); }
        if (el.dataset.fn && FN[el.dataset.fn]) FN[el.dataset.fn]();

        closeMenus();
    });

    // strumento "mano": spegne la gomma e annulla "segna i piedi" / "togli il logo"
    function handTool() {
        if (eraserOn()) fire('#eraserToggle');
        if (armed('#apngFeet') || armed('#apngCut')) {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        }
    }

    function eraserOn() {
        const o = $('#eraserOpts');
        return !!o && o.style.display !== 'none' && o.style.display !== '';
    }

    // main.js colora il pulsante quando aspetta il clic sulla tela
    function armed(sel) {
        const el = $(sel);
        return !!el && !!el.style.background;
    }

    // ------------------------------------------------------------
    // IDLE / ATTACK / MOVE nella barra in basso
    // (i pulsanti si creano dalle voci del menu vero: con i .sam cambiano)
    // ------------------------------------------------------------
    const sel = $('#select');
    const pick = $('#animPick');
    const ICON = { idle: '🧍', atk: '⚔️', move: '🏃', all: '🔁' };

    function shortLabel(o) {
        if (o.value === 'all') return 'Completa';
        return o.text.replace(/\s*\(.*\)\s*$/, '');
    }

    function buildPick() {
        $$('button', pick).forEach(b => b.remove());
        [...sel.options].forEach(o => {
            const b = document.createElement('button');
            b.type = 'button';
            b.dataset.v = o.value;
            b.textContent = (ICON[o.value] ? ICON[o.value] + ' ' : '') + shortLabel(o);
            b.title = o.text;
            b.addEventListener('click', () => {
                if (sel.value === o.value) return;
                sel.value = o.value;
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                syncPick();
            });
            pick.insertBefore(b, sel);
        });
        syncPick();
    }

    function syncPick() {
        $$('button', pick).forEach(b => b.classList.toggle('on', b.dataset.v === sel.value));
    }

    new MutationObserver(buildPick).observe(sel, { childList: true });

    // ------------------------------------------------------------
    // BARRA DI STATO: l'ultimo messaggio dei pannelli
    // ------------------------------------------------------------
    const statusMsg = $('#statusMsg');
    let statusTab = '';

    function say(text, tab = '', kind = '') {
        statusMsg.textContent = text;
        statusMsg.title = text + (tab ? '\n(clic: apri il pannello)' : '');
        statusMsg.className = (tab ? 'link ' : '') + kind;
        statusTab = tab;
    }

    statusMsg.addEventListener('click', () => { if (statusTab) showTab(statusTab); });

    // riassunto dell'elenco "cosa è caricato"
    function summarizeLoaded(text) {
        const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
        const slots = lines.filter(l => /^[✔✖]/.test(l));
        const other = lines.filter(l => !/^[✔✖]/.test(l));
        if (slots.length >= 3) {
            const ok = slots.filter(l => l.startsWith('✔')).length;
            const miss = slots.filter(l => l.startsWith('✖')).map(l => l.replace(/^✖\s*/, '').replace(/:.*/, ''));
            let s = `File caricati: ${ok} su ${slots.length}`;
            if (miss.length && ok) s += ` · mancano: ${miss.join(', ')}`;
            if (other.length) s += ` · ${other[0]}`;
            return { s, kind: other.some(l => l.startsWith('⚠')) ? 'warn' : (ok === slots.length ? 'ok' : '') };
        }
        return { s: lines[0] || '', kind: /^[⚠✖]/.test(lines[0] || '') ? 'warn' : '' };
    }

    const SOURCES = [
        ['#multiInfo', 'file', true],
        ['#apngInfo', 'apng'],
        ['#apngSplitInfo', 'apng'],
        ['#webpInfo', 'export'],
        ['#siteInfo', 'export']
    ];

    // all'avvio main.js riempie i campi da solo: quei messaggi non contano
    const startedAt = performance.now();

    for (const [s, tab, isList] of SOURCES) {
        const el = $(s);
        if (!el) continue;
        new MutationObserver(() => {
            if (performance.now() - startedAt < 1500) return;
            const text = (el.innerText || el.textContent || '').trim();
            if (!text) return;
            const r = isList ? summarizeLoaded(text) : { s: text.split('\n')[0], kind: /^\s*[⚠✖]/.test(text) ? 'warn' : '' };
            if (!r.s) return;
            say(r.s, tab, r.kind);
            if (tab !== currentTab) {
                const t = tabs.find(x => x.dataset.tab === tab);
                if (t) t.classList.add('news');
            }
        }).observe(el, { childList: true, characterData: true, subtree: true });
    }

    // ------------------------------------------------------------
    // I 3 PASSI in alto a destra
    // ------------------------------------------------------------
    let loaded = false;

    function updateWorkflow() {
        const group = { file: 'file', apng: 'file', anim: 'anim', eraser: 'anim', export: 'export' }[currentTab];
        $$('#workflow [data-step]').forEach(b => {
            b.classList.toggle('on', b.dataset.step === group);
            b.classList.toggle('done', b.dataset.step === 'file' && loaded && group !== 'file');
        });
    }

    // ------------------------------------------------------------
    // CONTROLLO CONTINUO (leggero): stato di strumenti, menu, tela vuota
    // ------------------------------------------------------------
    const hint = $('#emptyHint');
    const frameCounter = $('#frameCounter');
    const toolBtns = $$('.tool');
    let apngWasReady = false;

    function tick() {
        // tela vuota?
        const fc = (frameCounter.textContent || '').trim();
        const nowLoaded = !/^0\s*\/\s*0$/.test(fc) && fc !== '';
        if (nowLoaded !== loaded) {
            loaded = nowLoaded;
            hint.classList.toggle('hide', loaded);
            if (loaded) say('✔ Unità pronta. Scegli Idle, Attack o Move qui sopra, poi esporta dal pannello 📤 Esporta.', 'export', 'ok');
            updateWorkflow();
        }

        // strumenti: acceso / spento / non disponibile
        const er = eraserOn();
        const feet = armed('#apngFeet');
        const cut = armed('#apngCut');
        toolBtns.forEach(b => {
            if (b.dataset.click) {
                const t = $(b.dataset.click);
                b.disabled = !t || t.disabled;
            }
            const tool = b.dataset.tool;
            const on = tool === 'eraser' ? er : tool === 'feet' ? feet : tool === 'cut' ? cut : tool === 'hand' ? !(er || feet || cut) : false;
            b.classList.toggle('on', on);
        });
        const tog = $('#eraserToggle');
        if (tog) tog.classList.toggle('is-on', er);

        // menu Idle / Attack / Move allineato a quello vero
        syncPick();

        // un'unità APNG appena importata: apro il suo pannello (una volta).
        // «Segna i piedi» si accende solo con gli APNG («Salva come unità» anche con i CGG)
        const feetBtn = $('#apngFeet');
        const ready = !!feetBtn && !feetBtn.disabled;
        if (ready && !apngWasReady && currentTab !== 'apng') showTab('apng');
        apngWasReady = ready;

        // se un menu è aperto, voci attive / non attive
        if (openMenu) refreshMenu(openMenu);
    }

    // ------------------------------------------------------------
    // SCORCIATOIE DA TASTIERA
    // ------------------------------------------------------------
    const appRoot = $('.app');

    function overlayOpen() {
        return [...document.body.children].some(el => {
            if (el === appRoot || el.tagName === 'SCRIPT') return false;
            const cs = getComputedStyle(el);
            return cs.position === 'fixed' && cs.display !== 'none' && cs.visibility !== 'hidden';
        });
    }

    function typing() {
        const t = document.activeElement;
        if (!t) return false;
        if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return true;
        return t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'file', 'color'].includes(t.type);
    }

    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && (openMenu || drawerOpen())) { closeMenus(); return; }
        if (e.defaultPrevented || overlayOpen() || typing()) return;

        const ctrl = e.ctrlKey || e.metaKey;

        if (ctrl && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') {
            e.preventDefault();
            fire('#multiFiles');
            return;
        }

        if (ctrl || e.altKey) return;

        const k = e.key;

        if (k === ' ' || e.code === 'Space') {
            e.preventDefault();
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            fire('#togglePause');
        } else if (k === 'ArrowLeft') {
            e.preventDefault();
            fire('#prevFrame');
        } else if (k === 'ArrowRight') {
            e.preventDefault();
            fire('#nextFrame');
        } else if (k === 'e' || k === 'E') {
            if (fire('#eraserToggle')) showTab('eraser');
        } else if (k === '0') {
            fire('#resetView');
        } else if (/^[1-5]$/.test(k)) {
            showTab(TAB_NAMES[Number(k) - 1]);
        }
    });

    // ------------------------------------------------------------
    // AIUTO
    // ------------------------------------------------------------
    const help = $('#helpOverlay');

    const GUIDE = `
        <ol>
          <li><b>Carica l'unità.</b> Menu <b>File → Carica tutti i file</b> (o trascinali sulla tela):
              PNG, CGG e i CGS di idle, atk e move insieme. Per i .sam scegli la cartella.
              Se hai solo gli APNG usa il pannello <b>🖼 APNG</b>; se non hai il CGG usa <b>🛠 Costruisci il CGG</b>.</li>
          <li><b>Guardala e sistemala.</b> Nella barra in basso scegli <b>Idle, Attack, Move</b> o <b>Completa</b>,
              con ⏸ fermi e con ⏮ ⏭ vai di un frame. Rotella = zoom, trascina = sposta.
              Pixel di troppo? Strumento <b>🧽 Gomma</b> a sinistra.</li>
          <li><b>Esportala.</b> Pannello <b>📤 Esporta</b>: scegli il formato (Sito, WebP, GIF, Video, APNG, PNG ZIP,
              1 frame) e premi il pulsante verde. Le impostazioni comuni (velocità, sfondo, inquadratura)
              sono più in basso, chiuse finché non ti servono.</li>
        </ol>
        <h4>Dove trovo le cose</h4>
        <ul>
          <li><b>In alto</b>: i menu con tutti i comandi (sul telefono dietro ☰) e i 3 passi (clic per andare al pannello giusto).</li>
          <li><b>A sinistra</b> (sul telefono: sopra la tela): gli strumenti che lavorano sulla tela (mano, gomma, piedi, logo).</li>
          <li><b>A destra</b> (sul telefono: in fondo): i pannelli Carica · APNG · Animazione · Gomma · Esporta (tasti 1-5).
              Sul telefono tocca di nuovo la scheda aperta per chiudere il pannello e vedere la tela più grande.</li>
          <li><b>Con le dita</b>: un dito sposta la vista (o usa lo strumento acceso), due dita fanno lo zoom.</li>
          <li><b>In basso</b>: quale animazione guardare, riproduzione e timeline; sotto, l'ultimo messaggio
              (clic per aprire il pannello che l'ha scritto). Un pallino arancione su una scheda = messaggio nuovo lì.</li>
          <li>Passa il mouse su un pulsante per la spiegazione completa.</li>
        </ul>`;

    const KEYS = `
        <table>
          <tr><td><kbd>Ctrl</kbd>+<kbd>O</kbd></td><td>Carica tutti i file dell'unità</td></tr>
          <tr><td><kbd>Spazio</kbd></td><td>Pausa / riprendi</td></tr>
          <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>Frame precedente / successivo</td></tr>
          <tr><td><kbd>E</kbd></td><td>Gomma accesa / spenta</td></tr>
          <tr><td><kbd>[</kbd> <kbd>]</kbd></td><td>Pennello della gomma più piccolo / più grande</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> · <kbd>Ctrl</kbd>+<kbd>Y</kbd></td><td>Annulla / ripeti la gomma</td></tr>
          <tr><td><kbd>0</kbd></td><td>Reset vista (zoom e posizione)</td></tr>
          <tr><td><kbd>1</kbd> … <kbd>5</kbd></td><td>Pannelli Carica · APNG · Animazione · Gomma · Esporta</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>Chiude i menu e annulla «Segna i piedi» / «Togli il logo»</td></tr>
          <tr><td>rotella</td><td>Zoom sulla tela</td></tr>
        </table>`;

    function openHelp(title, html) {
        $('#helpTitle').textContent = title;
        $('#helpBody').innerHTML = html;
        help.style.display = 'flex';
    }

    const FN = {
        guide: () => openHelp('❓ Come si usa', GUIDE),
        keys: () => openHelp('⌨ Scorciatoie da tastiera', KEYS)
    };

    $('#helpClose').addEventListener('click', () => { help.style.display = 'none'; });
    help.addEventListener('click', (e) => { if (e.target === help) help.style.display = 'none'; });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && help.style.display !== 'none') help.style.display = 'none'; });

    // ------------------------------------------------------------
    // AVVIO
    // ------------------------------------------------------------
    // ------------------------------------------------------------
    // LA TELA CAMBIA MISURA (pannello aperto/chiuso, telefono girato...)
    // il disegno si ricalcola sulla nuova misura
    // ------------------------------------------------------------
    const stage = $('#stage');
    let rzFrame = 0;

    if (window.ResizeObserver && stage) {
        new ResizeObserver(() => {
            cancelAnimationFrame(rzFrame);
            rzFrame = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
        }).observe(stage);
    }

    // ------------------------------------------------------------
    // DITA NELL'EDITOR «COSTRUISCI CGG»: un dito = come il tasto sinistro,
    // due dita = zoom (come la rotella)
    // ------------------------------------------------------------
    function touchAsMouse(cv) {
        if (!cv) return;
        let last = null;
        let pinch = 0;
        let mode = null;

        const fake = (type, p) => cv.dispatchEvent(new MouseEvent(type, {
            bubbles: true, cancelable: true, view: window,
            clientX: p.clientX, clientY: p.clientY, button: 0, buttons: type === 'mouseup' ? 0 : 1
        }));
        const dist = (ts) => Math.hypot(ts[1].clientX - ts[0].clientX, ts[1].clientY - ts[0].clientY) || 1;
        const mid = (ts) => ({ clientX: (ts[0].clientX + ts[1].clientX) / 2, clientY: (ts[0].clientY + ts[1].clientY) / 2 });

        cv.addEventListener('touchstart', (e) => {
            e.preventDefault();
            if (e.touches.length >= 2) {
                if (mode === 'drag' && last) fake('mouseup', last);
                mode = 'pinch';
                pinch = dist(e.touches);
                return;
            }
            last = { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
            mode = 'drag';
            fake('mousedown', last);
        }, { passive: false });

        cv.addEventListener('touchmove', (e) => {
            e.preventDefault();
            if (mode === 'pinch' && e.touches.length >= 2) {
                const d = dist(e.touches);
                if (Math.abs(Math.log(d / pinch)) > 0.12) {
                    const m = mid(e.touches);
                    cv.dispatchEvent(new WheelEvent('wheel', {
                        bubbles: true, cancelable: true, clientX: m.clientX, clientY: m.clientY, deltaY: d > pinch ? -100 : 100
                    }));
                    pinch = d;
                }
                return;
            }
            if (mode !== 'drag' || e.touches.length !== 1) return;
            last = { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
            fake('mousemove', last);
        }, { passive: false });

        const end = (e) => {
            if (mode === 'drag' && last) fake('mouseup', last);
            if (!e.touches.length) mode = null;
            else if (mode === 'pinch' && e.touches.length === 1) mode = 'wait';
        };

        cv.addEventListener('touchend', end);
        cv.addEventListener('touchcancel', end);
    }

    touchAsMouse($('#asmCanvas'));

    buildPick();
    showFmt(store.get('fmt', 'site'));
    showTab(store.get('tab', 'file'), { keepCollapsed: true });
    setCollapsed(isMobile());
    tick();
    setInterval(tick, 250);
})();
