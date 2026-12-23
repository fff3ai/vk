(function () {
  const IS_VK = /(^|\.)vk\.(com|ru)$/.test(location.hostname);
  const LOG = (...a) => console.log('[VK Mini Player]', ...a);
  function whenReady(fn) { if (document.body) fn(); else document.addEventListener('DOMContentLoaded', fn); }

  // ---------- resize (proportional scale of the whole panel) ----------
  const BASE_WIDTH = 340;
  const MIN_SCALE = 0.5;
  const MAX_SCALE = 2.5;
  function clampScale(s) { return Math.max(MIN_SCALE, Math.min(MAX_SCALE, s)); }
  function getSavedScale() {
    try {
      const s = parseFloat(localStorage.getItem('vmp-scale'));
      return isFinite(s) && s > 0 ? clampScale(s) : 1;
    } catch (err) { return 1; }
  }

  // ---------- audio data from MAIN world (VK only) ----------
  let live = { cur: 0, dur: 0, paused: true, has: false };
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.type === 'vmp-time') {
      live = { cur: d.cur, dur: d.dur, paused: d.paused, has: true };
    }
  });
  function hasLiveAudio() { return live.has && live.dur > 0; }

  // ---------- shared state ----------
  let state = { title: '-', artist: '', cover: '', cur: 0, dur: 0, paused: true, next: '', updatedAt: 0 };
  let panel = null, els = null;
  let isMinimized = false, isSeeking = false;

  function formatTime(sec) { if (!sec || isNaN(sec) || sec < 0) return '0:00'; const m = Math.floor(sec/60), s = Math.floor(sec%60); return m+':'+(s<10?'0':'')+s; }

  function buildPanel(allowSiteCollapse) {
    if (document.getElementById('vk-mini-player')) return null;
    const p = document.createElement('div'); p.id = 'vk-mini-player';
    p.innerHTML = `<div class="vmp-header"><span style="font-size:calc(11px * var(--vmp-scale,1));opacity:0.5;">VK Player</span><div class="vmp-header-btns">${allowSiteCollapse ? '<span class="vmp-collapse-site">Hide VK</span>' : ''}<span class="vmp-minimize">-</span></div></div><div class="vmp-body"><div class="vmp-top"><img class="vmp-cover"><div class="vmp-meta"><div class="vmp-title">-</div><div class="vmp-artist">-</div></div></div><div class="vmp-next"></div><div class="vmp-progress-wrap"><span class="vmp-cur">0:00</span><div class="vmp-progress"><div class="vmp-progress-track"><div class="vmp-progress-fill"></div><div class="vmp-progress-thumb"></div></div></div><span class="vmp-dur">--:--</span></div><div class="vmp-controls"><button data-act="prev">&#9198;</button><button data-act="toggle">&#9209;</button><button data-act="next">&#9197;</button></div><div class="vmp-volume-wrap"><span style="font-size:calc(11px * var(--vmp-scale,1));opacity:0.5;">Vol</span><input class="vmp-volume" type="range" min="0" max="1" step="0.01" value="0.5"></div></div><div class="vmp-mini"><img class="vmp-mini-cover" style="width:calc(24px * var(--vmp-scale,1));height:calc(24px * var(--vmp-scale,1));border-radius:calc(4px * var(--vmp-scale,1));object-fit:cover;"><span class="vmp-mini-title" style="max-width:calc(120px * var(--vmp-scale,1));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">-</span><button data-act="toggle" style="font-size:calc(14px * var(--vmp-scale,1));padding:calc(2px * var(--vmp-scale,1)) calc(4px * var(--vmp-scale,1));">&#9209;</button></div><div class="vmp-resize-handle"></div>`;
    p.style.setProperty('--vmp-scale', String(getSavedScale()));
    document.body.appendChild(p);
    return {
      panel: p,
      title: p.querySelector('.vmp-title'), artist: p.querySelector('.vmp-artist'),
      cover: p.querySelector('.vmp-cover'), next: p.querySelector('.vmp-next'),
      cur: p.querySelector('.vmp-cur'), dur: p.querySelector('.vmp-dur'),
      fill: p.querySelector('.vmp-progress-fill'), thumb: p.querySelector('.vmp-progress-thumb'),
      progress: p.querySelector('.vmp-progress'), volume: p.querySelector('.vmp-volume'),
      miniCover: p.querySelector('.vmp-mini-cover'), miniTitle: p.querySelector('.vmp-mini-title'),
      header: p.querySelector('.vmp-header')
    };
  }

  function setProgressUI(pct) {
    pct = Math.max(0, Math.min(1, pct));
    els.fill.style.width = (pct*100)+'%'; els.thumb.style.left = (pct*100)+'%';
    return pct;
  }
  function getPctFromEvent(e) { const rect = els.progress.getBoundingClientRect(); return Math.max(0, Math.min(e.clientX-rect.left, rect.width))/rect.width; }

  function setToggleIcon() {
    const glyph = state.paused ? '&#9654;' : '&#9209;';
    panel.querySelectorAll('[data-act="toggle"]').forEach(b => b.innerHTML = glyph);
  }

  function renderState() {
    els.title.textContent = state.title || '-';
    els.artist.textContent = state.artist || '-';
    els.miniTitle.textContent = state.title || '-';
    if (state.cover) { els.cover.src = state.cover; els.miniCover.src = state.cover; }
    els.cur.textContent = formatTime(state.cur);
    els.dur.textContent = state.dur ? formatTime(state.dur) : '--:--';
    if (!isSeeking && state.dur) setProgressUI(state.cur / state.dur);
    els.next.textContent = state.next ? 'Next: '+state.next : '';
    setToggleIcon();
  }

  // ---------- dragging: anywhere on the panel, position saved ----------
  function restorePosition() {
    try {
      const p = JSON.parse(localStorage.getItem('vmp-pos'));
      if (p && p.left) { panel.style.right = 'auto'; panel.style.bottom = 'auto'; panel.style.left = p.left; panel.style.top = p.top; }
    } catch (err) {}
  }
  function makeDraggable() {
    panel.addEventListener('mousedown', (e) => {
      if (e.target.closest('button, input, .vmp-progress, .vmp-header-btns, .vmp-resize-handle')) return;
      e.preventDefault();
      const rect = panel.getBoundingClientRect(); const offX = e.clientX - rect.left, offY = e.clientY - rect.top;
      panel.classList.add('dragging');
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
      function onMove(ev) { panel.style.left = (ev.clientX-offX)+'px'; panel.style.top = (ev.clientY-offY)+'px'; }
      function onUp() {
        panel.classList.remove('dragging');
        try { localStorage.setItem('vmp-pos', JSON.stringify({ left: panel.style.left, top: panel.style.top })); } catch (err) {}
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
      }
      document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
    });
  }

  // ---------- resizing: drag the bottom-right corner, scale is saved ----------
  function makeResizable() {
    const handle = panel.querySelector('.vmp-resize-handle');
    if (!handle) return;
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX, startY = e.clientY;
      const startWidth = panel.getBoundingClientRect().width;
      panel.classList.add('resizing');
      function onMove(ev) {
        const delta = (ev.clientX - startX) + (ev.clientY - startY);
        const w = Math.max(BASE_WIDTH * MIN_SCALE, Math.min(BASE_WIDTH * MAX_SCALE, startWidth + delta));
        panel.style.setProperty('--vmp-scale', String(w / BASE_WIDTH));
      }
      function onUp() {
        panel.classList.remove('resizing');
        try { localStorage.setItem('vmp-scale', panel.style.getPropertyValue('--vmp-scale')); } catch (err) {}
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
      }
      document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
    });
  }

  // ==================== VK TAB ====================
  if (IS_VK) {
    function getTopBar() {
      const all = document.querySelectorAll('div, header, section, nav');
      for (const el of all) {
        const r = el.getBoundingClientRect();
        if (r.top < 150 && r.height > 35 && r.height < 100 && r.width > 350) {
          const text = el.textContent || '';
          if (/\d{1,2}:\d{2}/.test(text)) {
            const btns = el.querySelectorAll('button, [role="button"]');
            if (btns.length >= 3) return el;
          }
        }
      }
      return null;
    }
    function getPlaybackButtons() {
      const bar = getTopBar(); if (!bar) return {};
      const iconBtns = Array.from(bar.querySelectorAll('button, [role="button"]')).filter(b => b.querySelector('svg'));
      const filtered = iconBtns.filter(b => {
        const s = (b.className + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
        return !s.includes('shuffle') && !s.includes('repeat') && !s.includes('like') && !s.includes('dislike');
      });
      if (filtered.length >= 3) return { prev: filtered[0], toggle: filtered[1], next: filtered[2] };
      return {};
    }
    function setVKVolume(val) {
      if (live.has) { window.postMessage({ type: 'vmp-volume', val: val }, '*'); return; }
      const bar = getTopBar(); if (!bar) return;
      const sliders = Array.from(bar.querySelectorAll('div, input')).filter(el => { const r = el.getBoundingClientRect(); return r.width > 40 && r.width < 150 && r.height <= 15; }).sort((a,b)=>b.getBoundingClientRect().right-a.getBoundingClientRect().right);
      if (!sliders.length) return; const s = sliders[0]; const r = s.getBoundingClientRect();
      const x = r.left + r.width*val, y = r.top + r.height/2;
      s.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: x, clientY: y }));
      s.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x, clientY: y }));
      s.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
    }
    function seekTo(pct) {
      if (live.has) { window.postMessage({ type: 'vmp-seek', pct: pct }, '*'); return true; }
      return false;
    }
    function getNextTrackInfo() {
      const ms = navigator.mediaSession && navigator.mediaSession.metadata; if (!ms || !ms.title) return '';
      const rows = Array.from(document.querySelectorAll('[class*="AudioRow"], [class*="audio_row"], [class*="track"]'));
      let idx = rows.findIndex(r => r.className && /playing|active|current/i.test(r.className));
      if (idx === -1) idx = rows.findIndex(r => r.textContent.includes(ms.title));
      if (idx !== -1 && rows[idx+1]) {
        const nt = rows[idx+1].querySelector('[class*="title"], [class*="name"]');
        const na = rows[idx+1].querySelector('[class*="artist"], [class*="performer"]');
        if (nt) return (na ? na.textContent.trim()+' - ' : '') + nt.textContent.trim();
      }
      return '';
    }

    function pushState() {
      const ms = navigator.mediaSession && navigator.mediaSession.metadata;
      try { chrome.storage.local.set({ vmpState: {
        title: ms ? ms.title : '-', artist: ms ? ms.artist : '',
        cover: ms && ms.artwork && ms.artwork.length ? ms.artwork[0].src : '',
        cur: live.cur, dur: live.dur, paused: live.paused,
        next: state.next, updatedAt: Date.now()
      }}); } catch (err) {}
    }

    // commands from other tabs
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || msg.type !== 'vmp-command') return;
      if (msg.action === 'seek') seekTo(msg.value);
      else if (msg.action === 'volume') setVKVolume(msg.value);
      else { const b = getPlaybackButtons()[msg.action]; if (b) b.click(); }
    });

    whenReady(() => {
      els = buildPanel(true); panel = els.panel;
      restorePosition(); makeDraggable(); makeResizable();
      let siteCollapsed = false;
      panel.querySelector('.vmp-minimize').addEventListener('click', () => {
        isMinimized = !isMinimized; panel.classList.toggle('minimized', isMinimized);
      });
      const collapseBtn = panel.querySelector('.vmp-collapse-site');
      if (collapseBtn) collapseBtn.addEventListener('click', () => {
        siteCollapsed = !siteCollapsed;
        document.body.classList.toggle('vmp-site-collapsed', siteCollapsed);
        collapseBtn.textContent = siteCollapsed ? 'Show VK' : 'Hide VK';
      });

      panel.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-act]'); if (!btn) return;
        const target = getPlaybackButtons()[btn.dataset.act]; if (target) target.click();
      });
      els.volume.addEventListener('input', () => setVKVolume(parseFloat(els.volume.value)));
      els.progress.addEventListener('mousedown', (e) => {
        e.preventDefault();
        isSeeking = true; setProgressUI(getPctFromEvent(e));
        function onMove(ev) { setProgressUI(getPctFromEvent(ev)); }
        function onUp(ev) {
          isSeeking = false;
          const pct = setProgressUI(getPctFromEvent(ev));
          if (!seekTo(pct)) LOG('Seek unavailable: audio element not captured');
          document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
        }
        document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
      });

      function updateTrackInfo() {
        const ms = navigator.mediaSession && navigator.mediaSession.metadata;
        if (ms) {
          state.title = ms.title || '-'; state.artist = ms.artist || '-';
          if (ms.artwork && ms.artwork.length) state.cover = ms.artwork[0].src;
        }
        if (hasLiveAudio()) {
          state.cur = live.cur; state.dur = live.dur; state.paused = live.paused;
        } else {
          const t = getDomTimeInfo();
          state.cur = parseTime(t.cur); state.dur = t.dur === '--:--' ? 0 : parseTime(t.dur); state.paused = false;
        }
        state.next = getNextTrackInfo();
        renderState();
        pushState();
      }
      function parseTime(str) { if (!str) return 0; const p = String(str).trim().split(':').map(Number); if (p.some(isNaN)) return 0; return p.length === 2 ? p[0]*60+p[1] : p.length === 3 ? p[0]*3600+p[1]*60+p[2] : 0; }
      function getDomTimeInfo() {
        const bar = getTopBar(); if (!bar) return { cur: '0:00', dur: '--:--' };
        const timeRegex = /^\d{1,2}:\d{2}(:\d{2})?$/;
        const nodes = Array.from(bar.querySelectorAll('span, div')).filter(el => el.children.length === 0 && timeRegex.test(el.textContent.trim())).map(el => ({ el, r: el.getBoundingClientRect(), txt: el.textContent.trim() })).sort((a,b)=>a.r.left-b.r.left);
        const c = nodes.length >= 1 ? nodes[0].txt : '0:00';
        const d = findExactDuration(state.title, state.artist, parseTime(c));
        return { cur: c, dur: d ? formatTime(d) : '--:--' };
      }
      function findExactDuration(titleText, artistText, curSec) {
        if (!titleText) return 0;
        const bar = getTopBar(); const timeRegex = /^\d{1,2}:\d{2}(:\d{2})?$/;
        let best = null;
        for (const row of Array.from(document.querySelectorAll('div, li, a, tr'))) {
          if (bar && (row === bar || bar.contains(row) || row.contains(bar))) continue;
          const r = row.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
          const txt = row.textContent || '';
          if (!txt.includes(titleText)) continue;
          if (artistText && !txt.toLowerCase().includes(artistText.toLowerCase())) continue;
          const timeNodes = Array.from(row.querySelectorAll('span, div')).filter(x => x.children.length === 0 && timeRegex.test(x.textContent.trim()));
          if (timeNodes.length === 1) {
            const val = parseTime(timeNodes[0].textContent.trim());
            if (val > curSec && val < 3600 && (!best || txt.length < best.len)) best = { len: txt.length, val };
          }
        }
        return best ? best.val : 0;
      }

      setInterval(updateTrackInfo, 1000); updateTrackInfo();
    });
    return;
  }

  // ==================== OTHER SITES (remote control) ====================
  function sendCommand(action, value) {
    try { chrome.runtime.sendMessage({ type: 'vmp-command', action: action, value: value }); } catch (err) {}
  }

  function createRemotePanel() {
    els = buildPanel(false); if (!els) return;
    panel = els.panel;
    restorePosition(); makeDraggable(); makeResizable();
    panel.querySelector('.vmp-minimize').addEventListener('click', () => {
      isMinimized = !isMinimized; panel.classList.toggle('minimized', isMinimized);
    });
    panel.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]'); if (!btn) return;
      sendCommand(btn.dataset.act);
    });
    els.volume.addEventListener('input', () => sendCommand('volume', parseFloat(els.volume.value)));
    els.progress.addEventListener('mousedown', (e) => {
      e.preventDefault();
      isSeeking = true; setProgressUI(getPctFromEvent(e));
      function onMove(ev) { setProgressUI(getPctFromEvent(ev)); }
      function onUp(ev) {
        isSeeking = false;
        const pct = setProgressUI(getPctFromEvent(ev));
        sendCommand('seek', pct);
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
      }
      document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
    });
    renderState();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.vmpState) return;
    state = changes.vmpState.newValue;
    if (!panel) createRemotePanel();
    if (panel) renderState();
  });

  chrome.storage.local.get('vmpState', (d) => {
    if (d.vmpState && Date.now() - d.vmpState.updatedAt < 15000) {
      state = d.vmpState;
      createRemotePanel();
    }
  });

  // hide panel if VK tab stopped reporting
  setInterval(() => {
    if (panel && state.updatedAt && Date.now() - state.updatedAt > 15000) {
      panel.remove(); panel = null; els = null;
    }
  }, 3000);
})();
