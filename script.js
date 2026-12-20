/**
 * BahriConnect — application logic
 * ---------------------------------------------------------------
 * Data-driven front end. All content comes from window.BAHRI_DATA
 * (data.js). User-created catches and registrations are persisted
 * in localStorage. Sea conditions are fetched live from Open-Meteo
 * with an automatic fallback to the offline dataset.
 */

(() => {
  'use strict';

  const D = window.BAHRI_DATA;
  if (!D) {
    console.error('BahriConnect: data.js failed to load.');
    return;
  }

  document.documentElement.classList.add('js');

  // ----- helpers -----
  const $ = (s, ctx = document) => ctx.querySelector(s);
  const $$ = (s, ctx = document) => Array.from(ctx.querySelectorAll(s));
  const number = new Intl.NumberFormat(D.locale);
  const money = (n) => `${number.format(Math.round(n))} ${D.currencySymbol}`;
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const initialOf = (s) => String(s).trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'YO';

  const STORES = {
    catches: 'bahriconnect.catches.ma.v2',
    members: 'bahriconnect.members.ma.v2'
  };

  function readStore(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (_) { return fallback; }
  }

  function writeStore(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (_) { return false; }
  }

  function timeAgo(iso) {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.max(0, Math.floor(diff / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  }

  function speciesBy(value) {
    const key = String(value || '').trim().toLowerCase();
    return D.species.find(s => s.id === key || s.name.toLowerCase() === key) || null;
  }

  function priceOf(id) {
    const series = D.priceHistory[id];
    return series ? series[series.length - 1] : (speciesBy(id)?.price || 0);
  }

  function trendOf(id) {
    const series = D.priceHistory[id];
    if (!series || series.length < 2) return 0;
    const prev = series[series.length - 2];
    return prev ? ((series[series.length - 1] - prev) / prev) * 100 : 0;
  }

  function compass(deg) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round((Number(deg) || 0) / 45) % 8];
  }

  function weatherIcon(code) {
    const c = Number(code);
    if (c === 0) return '☀';
    if ([1, 2].includes(c)) return '🌤';
    if (c === 3 || [45, 48].includes(c)) return '☁';
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return '🌧';
    if ([71, 73, 75, 77, 85, 86].includes(c)) return '❄';
    if ([95, 96, 99].includes(c)) return '⛈';
    return '🌤';
  }

  function seaVerdict(windKmh, waveM) {
    const knots = windKmh / 1.852;
    if (knots <= 14 && waveM <= 1.2) return { verdict: 'Good to sail', pill: 'Calm seas', caution: false };
    if (knots <= 24 && waveM <= 2.0) return { verdict: 'Sail with care', pill: 'Choppy swell', caution: true };
    return { verdict: 'Hold at harbour', pill: 'Rough seas', caution: true };
  }

  function fallbackSea(port) {
    const f = port.fallback;
    return {
      windKmh: f.windKmh, windDir: f.windDir, waveM: f.waveM, swellS: f.swellS,
      visibilityKm: f.visibilityKm, tempC: f.tempC,
      forecast: [
        { day: 'Today', icon: f.weather, temp: f.tempC },
        { day: 'Tue', icon: '🌤', temp: f.tempC - 1 },
        { day: 'Wed', icon: '🌧', temp: f.tempC - 2 },
        { day: 'Thu', icon: '☀', temp: f.tempC + 1 }
      ]
    };
  }

  // ----- state -----
  const state = {
    catches: [
      ...D.catches.map(c => ({ ...c })),
      ...readStore(STORES.catches, [])
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    members: readStore(STORES.members, []),
    filter: 'all',
    query: '',
    marketQuery: '',
    activePort: D.ports[0].name,
    sea: fallbackSea(D.ports[0]),
    seaRequest: 0
  };

  // ----- toast -----
  function showToast(message) {
    const toast = $('#toast');
    toast.querySelector('span').textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.remove('show'), 3400);
  }

  // ----- scroll reveal -----
  const observer = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.1, rootMargin: '0px 0px -30px 0px' })
    : null;

  function observeReveals() {
    $$('.reveal:not(.visible)').forEach(el => observer ? observer.observe(el) : el.classList.add('visible'));
  }

  // ----- render: catches -----
  function visibleCatches() {
    const q = state.query.trim().toLowerCase();
    return state.catches.filter(c => {
      const sp = speciesBy(c.speciesId || c.speciesName);
      const name = sp ? sp.name : (c.speciesName || c.speciesId);
      const filterMatch = state.filter === 'all' || name === state.filter;
      if (!filterMatch) return false;
      if (!q) return true;
      const fisher = D.fishermen.find(f => f.id === c.fishermanId);
      const hay = [name, sp?.scientific, c.port, fisher?.name, c.fisherName, c.tag].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  function catchCardHtml(c) {
    const sp = speciesBy(c.speciesId || c.speciesName);
    const color = sp?.color || c.color || '#5aa9a3';
    const name = sp?.name || c.speciesName || c.speciesId;
    const fisher = D.fishermen.find(f => f.id === c.fishermanId);
    const fisherName = c.fisherName || fisher?.name || 'You';
    const initials = c.fisherInitials || fisher?.initials || initialOf(fisherName);
    const price = c.price || priceOf(sp?.id) * Number(c.kg);
    const badgeClass = c.local ? 'catch-badge own' : 'catch-badge';

    return `
      <article class="catch-card reveal" data-species="${escapeHtml(name)}" style="--fish:${escapeHtml(color)}">
        <div class="catch-art">
          <span class="${badgeClass}">${escapeHtml(c.local ? 'Your catch · saved' : c.tag || 'Fresh')}</span>
          <svg class="big-fish" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><use href="#i-fish"/></svg>
        </div>
        <div class="catch-body">
          <div class="catch-title"><h3>${escapeHtml(name)}</h3><span class="catch-weight">${escapeHtml(c.kg)} kg</span></div>
          <p class="catch-meta">
            <svg fill="none" stroke="currentColor" stroke-width="2"><use href="#i-pin"/></svg> ${escapeHtml(c.port)} ·
            <svg fill="none" stroke="currentColor" stroke-width="2"><use href="#i-clock"/></svg> ${escapeHtml(timeAgo(c.createdAt))}
          </p>
          <div class="catch-footer">
            <div class="fisher"><span class="fisher-avatar">${escapeHtml(initials)}</span><span>${escapeHtml(fisherName)}</span></div>
            <div class="catch-price"><small>Asking</small><strong>${money(price)}</strong></div>
          </div>
        </div>
      </article>`;
  }

  function renderCatches() {
    const list = visibleCatches();
    const grid = $('#catch-grid');
    grid.innerHTML = list.length
      ? list.map(catchCardHtml).join('')
      : '<p class="no-results">No catches match that search yet. Try another species or port.</p>';
    $('#catch-count').textContent = `${list.length} catch${list.length === 1 ? '' : 'es'}`;
    observeReveals();
  }

  // ----- render: filter chips -----
  function renderChips() {
    const names = D.species.map(s => s.name);
    $('#catch-filters').innerHTML = ['all', ...names].map(name => `
      <button class="chip${name === state.filter ? ' active' : ''}" data-filter="${escapeHtml(name)}">${name === 'all' ? 'All catches' : escapeHtml(name)}</button>
    `).join('');
  }

  // ----- render: market prices -----
  function renderPrices() {
    const q = state.marketQuery.trim().toLowerCase();
    const rows = D.species.filter(s => !q || s.name.toLowerCase().includes(q) || s.scientific.toLowerCase().includes(q));
    $('#price-rows').innerHTML = rows.length
      ? rows.map(s => {
          const trend = trendOf(s.id);
          const cls = trend >= 0 ? 'up' : 'down';
          const arrow = trend >= 0 ? '▲' : '▼';
          return `<tr data-species="${escapeHtml(s.name)}">
            <td><span class="dot" style="--dot:${escapeHtml(s.color)}"></span>${escapeHtml(s.name)}</td>
            <td>${money(priceOf(s.id))}</td>
            <td class="${cls}">${arrow} ${Math.abs(trend).toFixed(1)}%</td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="3" class="empty-row">No species match that search.</td></tr>';
  }

  // ----- render: ports / sea -----
  function renderPortTabs() {
    $('#port-tabs').innerHTML = D.ports.map(p => `
      <button class="port-tab${p.name === state.activePort ? ' active' : ''}" data-port="${escapeHtml(p.name)}">${escapeHtml(p.name)}</button>
    `).join('');
  }

  function setSeaSource(text, kind) {
    const el = $('#sea-source');
    el.textContent = text;
    el.className = 'source-badge ' + kind;
  }

  function renderSea() {
    const s = state.sea;
    const verdict = seaVerdict(s.windKmh, s.waveM);
    $('#sea-verdict').textContent = verdict.verdict;
    $('#sea-pill').textContent = verdict.pill;
    $('#m-wind').textContent = `${Math.round(s.windKmh / 1.852)} kn ${s.windDir}`;
    $('#m-wave').textContent = `${Number(s.waveM).toFixed(1)} m`;
    $('#m-swell').textContent = `${s.swellS} s`;
    $('#m-vis').textContent = `${s.visibilityKm} km`;
    $('#sea-status').classList.toggle('caution', verdict.caution);
    $('#forecast').innerHTML = s.forecast.map(f => `
      <div class="forecast-day"><small>${escapeHtml(f.day)}</small><span>${escapeHtml(f.icon)}</span><span>${Math.round(f.temp)}°</span></div>
    `).join('');
  }

  function buildSeaUrls(port) {
    const common = `latitude=${port.lat}&longitude=${port.lon}&timezone=${encodeURIComponent(D.timezone)}`;
    const weather = `${D.endpoints.weather}?${common}&current=wind_speed_10m,wind_direction_10m,visibility,temperature_2m,weather_code&daily=weather_code,temperature_2m_max&forecast_days=4`;
    const marine = `${D.endpoints.marine}?${common}&current=wave_height,wave_period`;
    return { weather, marine };
  }

  async function fetchSea(port) {
    const requestId = ++state.seaRequest;
    setSeaSource('Fetching live data…', 'loading');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const urls = buildSeaUrls(port);
      const [weatherRes, marineRes] = await Promise.all([
        fetch(urls.weather, { signal: controller.signal }),
        fetch(urls.marine, { signal: controller.signal })
      ]);
      clearTimeout(timeout);
      if (!weatherRes.ok || !marineRes.ok) throw new Error('Weather service unavailable');

      const w = await weatherRes.json();
      const m = await marineRes.json();
      if (requestId !== state.seaRequest) return; // a newer port was selected

      const cur = w.current || {};
      const wave = (m.current || {});
      const days = w.daily || {};
      const f = port.fallback;

      state.sea = {
        windKmh: cur.wind_speed_10m ?? f.windKmh,
        windDir: compass(cur.wind_direction_10m),
        waveM: wave.wave_height ?? f.waveM,
        swellS: Math.round(wave.wave_period ?? f.swellS),
        visibilityKm: cur.visibility != null ? Math.round(cur.visibility / 1000) : f.visibilityKm,
        tempC: cur.temperature_2m ?? f.tempC,
        forecast: (days.time || []).slice(0, 4).map((date, i) => ({
          day: i === 0 ? 'Today' : new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' }),
          icon: weatherIcon(days.weather_code?.[i]),
          temp: days.temperature_2m_max?.[i] ?? f.tempC
        }))
      };
      if (!state.sea.forecast.length) state.sea.forecast = fallbackSea(port).forecast;
      renderSea();
      setSeaSource('Live · Open-Meteo', 'live');
    } catch (err) {
      clearTimeout(timeout);
      if (requestId !== state.seaRequest) return;
      state.sea = fallbackSea(port);
      renderSea();
      setSeaSource('Offline sample data', 'offline');
    }
  }

  function selectPort(name) {
    const port = D.ports.find(p => p.name === name);
    if (!port) return;
    state.activePort = port.name;
    $$('.port-tab').forEach(t => t.classList.toggle('active', t.dataset.port === port.name));
    state.sea = fallbackSea(port); // instant display, then replace with live values
    renderSea();
    fetchSea(port);
  }

  // ----- render: static content from data -----
  function renderSteps() {
    $('#steps-grid').innerHTML = D.steps.map(s => `
      <div class="step reveal">
        <span class="step-num">${escapeHtml(s.num)}</span>
        <span class="step-icon"><svg><use href="#${escapeHtml(s.icon)}"/></svg></span>
        <h3>${escapeHtml(s.title)}</h3>
        <p>${escapeHtml(s.text)}</p>
      </div>`).join('');
  }

  function renderTestimonials() {
    $('#testimonial-grid').innerHTML = D.testimonials.map(t => `
      <blockquote class="testimonial reveal">
        <div class="stars">${'<svg><use href="#i-star"/></svg>'.repeat(5)}</div>
        <p>"${escapeHtml(t.quote)}"</p>
        <footer><span class="t-avatar">${escapeHtml(t.initials)}</span>
          <span><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(t.detail)}</small></span>
        </footer>
      </blockquote>`).join('');
  }

  function renderDatalists() {
    $('#species-list').innerHTML = D.species.map(s => `<option value="${escapeHtml(s.name)}"></option>`).join('');
    $('#port-list').innerHTML = D.ports.map(p => `<option value="${escapeHtml(p.name)}"></option>`).join('');
  }

  // ----- header / mobile nav -----
  function initHeader() {
    const header = $('.site-header');
    const toggle = $('#menu-toggle');
    const nav = $('#primary-nav');

    window.addEventListener('scroll', () => header.classList.toggle('scrolled', window.scrollY > 10), { passive: true });

    const closeNav = () => {
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.querySelector('use').setAttribute('href', '#i-menu');
    };

    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.querySelector('use').setAttribute('href', open ? '#i-close' : '#i-menu');
    });
    $$('#primary-nav a').forEach(a => a.addEventListener('click', closeNav));
  }

  // ----- interactions -----
  function initInteractions() {
    // Catch chips (delegated so re-rendered chips keep working)
    $('#catch-filters').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      state.filter = chip.dataset.filter;
      $$('.chip').forEach(c => c.classList.toggle('active', c === chip));
      $('#hero-search-input').value = '';
      state.query = '';
      renderCatches();
    });

    // Hero search across species, scientific names, ports and fishermen
    $('#hero-search').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('#hero-search-input').value.trim();
      if (!q) { showToast('Type a species, fisherman or port to search.'); return; }
      state.query = q;
      state.filter = 'all';
      $$('.chip').forEach(c => c.classList.toggle('active', c.dataset.filter === 'all'));
      renderCatches();
      $('#catches').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Market search
    $('#market-search').addEventListener('input', (e) => {
      state.marketQuery = e.target.value;
      renderPrices();
    });

    // Port tabs (delegated)
    $('#port-tabs').addEventListener('click', (e) => {
      const tab = e.target.closest('.port-tab');
      if (tab) selectPort(tab.dataset.port);
    });

    // Log-a-catch modal
    const modal = $('#log-modal');
    const openModal = () => { modal.hidden = false; document.body.style.overflow = 'hidden'; $('#log-species').focus(); };
    const closeModal = () => { modal.hidden = true; document.body.style.overflow = ''; };

    ['#open-log-modal', '#open-log-modal-footer'].forEach(sel => {
      const btn = $(sel);
      if (btn) btn.addEventListener('click', (e) => { e.preventDefault(); openModal(); });
    });
    $$('.modal [data-close], .modal-backdrop').forEach(el => el.addEventListener('click', closeModal));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

    $('#log-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const speciesName = $('#log-species').value.trim();
      const kg = Number($('#log-weight').value);
      const port = $('#log-port').value.trim();
      const enteredPrice = Number($('#log-price').value);

      if (!speciesName || !kg || !port || !enteredPrice) {
        showToast('Please fill in all the catch details.');
        return;
      }

      const sp = speciesBy(speciesName);
      const hue = Math.floor((speciesName.charCodeAt(0) * 37) % 360);
      const entry = {
        id: `local-${Date.now()}`,
        speciesId: sp?.id || speciesName.toLowerCase(),
        speciesName: sp?.name || speciesName,
        color: sp?.color || `hsl(${hue} 45% 55%)`,
        kg,
        port,
        price: sp ? priceOf(sp.id) * kg : enteredPrice,
        fishermanId: 'me',
        fisherName: 'You',
        fisherInitials: initialOf(speciesName),
        createdAt: new Date().toISOString(),
        tag: 'Your catch',
        local: true
      };

      state.catches.unshift(entry);
      const saved = writeStore(STORES.catches, state.catches.filter(c => c.local));
      state.filter = 'all';
      state.query = '';
      $('#hero-search-input').value = '';
      $$('.chip').forEach(c => c.classList.toggle('active', c.dataset.filter === 'all'));
      renderCatches();
      e.target.reset();
      closeModal();
      showToast(saved ? `Your ${entry.speciesName} catch is listed and saved on this device.` : `Your ${entry.speciesName} catch is listed.`);
      $('#catches').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Join form — real registration record saved locally
    $('#join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('#join-name');
      const email = $('#join-email');
      const role = $('#join-role');
      [name, email, role].forEach(f => f.classList.remove('invalid'));

      let valid = true;
      if (name.value.trim().length < 2) { name.classList.add('invalid'); valid = false; }
      if (email.value.trim().length < 5 || !email.value.includes('@')) { email.classList.add('invalid'); valid = false; }
      if (!role.value) { role.classList.add('invalid'); valid = false; }
      if (!valid) { showToast('Please complete all fields to join.'); return; }

      state.members.push({
        name: name.value.trim(),
        contact: email.value.trim(),
        role: role.value,
        joinedAt: new Date().toISOString()
      });
      writeStore(STORES.members, state.members);

      const success = $('#form-success');
      success.innerHTML = `<svg><use href="#i-check"/></svg> You're on the crew list as member #${state.members.length}.`;
      success.hidden = false;
      e.target.reset();
      showToast('Welcome to BahriConnect! Your registration is saved.');
    });

    // Reset locally saved data
    const reset = $('#reset-data');
    if (reset) reset.addEventListener('click', (e) => {
      e.preventDefault();
      Object.values(STORES).forEach(k => { try { localStorage.removeItem(k); } catch (_) {} });
      showToast('Saved catches and registrations cleared.');
      setTimeout(() => location.reload(), 900);
    });
  }

  // ----- boot -----
  renderChips();
  renderCatches();
  renderPrices();
  renderPortTabs();
  renderSteps();
  renderTestimonials();
  renderDatalists();
  renderSea();
  initHeader();
  initInteractions();
  observeReveals();

  $('#year').textContent = new Date().getFullYear();
  $('#data-note').textContent = `${D.species.length} species · ${D.ports.length} Moroccan ports · ${state.catches.length} landings tracked`;
  fetchSea(D.ports[0]); // live conditions for the default port
})();
