// Lazım — sade ana sayfa: en üstte büyük arama, altında hızlı aramalar ve öne çıkan görevler.
import { App } from '../app.js';
import { S, myProgress, nearestMah, mahName, districtOfMah, productOf } from '../lib/state.js';
import { matchProducts } from '../lib/search.js';
import { bountyInfo } from '../lib/game.js';
import { analyzeItem } from '../lib/taxonomy.js';
import { distance } from '../lib/geo.js';
import { esc, norm, fmtDist } from '../lib/text.js';
import { $, $$, ic, icons, avatar } from './dom.js';
import { openHelpDetail, askHelp } from './help.js';

const DEFAULT_CHIPS = ['Beyran', 'Havai pizza', 'Cıvata', 'Mavi A4', 'Klima gider borusu', 'Fermuar', 'Gül buketi'];

function here() {
  return S.pos ? [S.pos.lat, S.pos.lon] : S.center;
}

function areaLabel() {
  const [lat, lon] = here();
  const m = nearestMah(lat, lon);
  if (m >= 0) return [mahName(m), districtOfMah(m)].filter(Boolean).join(', ');
  if (S.liveArea?.mah || S.liveArea?.district) return [S.liveArea.mah, S.liveArea.district || S.liveArea.province].filter(Boolean).join(', ');
  return S.pos ? 'Konumun' : 'Konum bekleniyor';
}

// Çevrede en çok teyit alan ürünler -> hızlı arama çipleri
function popularChips(limit = 7) {
  const [lat, lon] = here();
  const count = new Map();
  for (const o of S.offers.values()) {
    if (o.closed || o.confirms.length < 3) continue;
    const p = S.placeById.get(o.placeId);
    if (!p || Math.abs(p.lat - lat) > 0.03 || Math.abs(p.lon - lon) > 0.04) continue;
    count.set(o.productId, (count.get(o.productId) || 0) + o.confirms.length);
  }
  const ids = [...count].sort((a, b) => b[1] - a[1]).slice(0, limit * 2).map(([id]) => id);
  const out = [];
  const seen = new Set();
  for (const n of [...ids.map((id) => productOf(id).name), ...DEFAULT_CHIPS]) {
    const k = norm(n);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(n);
    if (out.length >= limit) break;
  }
  return out;
}

function featuredTasks(limit = 4) {
  const [lat, lon] = here();
  return [...S.help.values()]
    .filter((h) => h.status === 'open' && !h.answers.some((a) => a.u === 'me'))
    .map((h) => {
      const b = bountyInfo(h);
      const d = distance(lat, lon, h.lat, h.lon);
      const priority = b.xp * 1.2 + (b.ageDays >= 30 ? 160 : b.ageDays >= 7 ? 70 : 0) - d / 120;
      return { h, b, d, priority };
    })
    .filter((x) => x.d < 25000)
    .sort((a, b) => b.priority - a.priority)
    .filter((x, i, arr) => arr.findIndex((y) => norm(y.h.text) === norm(x.h.text)) === i) // aynı metinli çağrıyı bir kez göster
    .slice(0, limit);
}

function taskTag(b) {
  if (b.ageDays >= 30) return { text: '1 aydır bulunamadı', hot: true };
  if (b.ageDays >= 7) return { text: '1 haftadır bekliyor', hot: true };
  if (b.waiters >= 25) return { text: `${b.waiters} kişi arıyor`, hot: true };
  return { text: b.waiters > 1 ? `${b.waiters} kişi arıyor` : 'Yeni çağrı', hot: false };
}

export function renderHome() {
  const el = $('#homeView');
  if (!el) return;
  const p = myProgress();
  const tasks = featuredTasks(4);
  const last = S.settings.lastSearch;
  const chips = popularChips();
  const nick = (S.me?.nick || '').split(' ')[0];

  el.innerHTML = `<div class="home-scroll">
    <div class="hm-top">
      <span class="hm-loc"><i></i><span>${esc(areaLabel())}</span></span>
      <button class="hm-me" id="homeProfileBtn" aria-label="Profil"><small>Sv.${p.level.n}</small>${avatar('me')}</button>
    </div>

    <div class="hm-hero">
      <h1>${nick ? `${esc(nick)}, ` : ''}bugün<br>ne <em>lazım?</em></h1>
      <p>Ürünü yaz, çevrende nerede olduğunu ve en iyisini gör.</p>
      <form class="hm-search" id="homeSearchForm" autocomplete="off">
        ${ic('search')}
        <input id="homeQ" type="search" enterkeyhint="search" placeholder="Beyran, cıvata, mavi A4…" />
        <button type="submit" class="go">Ara</button>
      </form>
      <div class="home-suggest" id="homeSuggest" hidden></div>
      <div class="hm-chips">
        ${last?.q ? `<button class="chip" data-hs="${esc(last.q)}">${ic('history')} ${esc(last.q)}</button>` : ''}
        ${chips.map((c) => `<button class="chip" data-hs="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
    </div>

    <div class="hm-sec">
      <div>
        <h2>Öne çıkan görevler</h2>
        <p>Çevrende birinin aradığı şeyler. Yerini gösteren XP kazanır.</p>
      </div>
      <button class="link-btn" id="homeAllTasks">Tümü</button>
    </div>
    <div class="task-list">
      ${tasks.map(({ h, b, d }) => {
        const tag = taskTag(b);
        const tax = h.taxonomy || analyzeItem(h.text, { productId: h.productId });
        return `<button class="task-card ${tag.hot ? 'hot' : ''}" data-task="${esc(h.id)}">
          <div class="tc-row">
            <span class="tc-tag ${tag.hot ? 'hot' : ''}">${tag.hot ? ic('flame') : ic('sparkles')} ${esc(tag.text)}</span>
            <span class="tc-xp">+${b.xp} XP</span>
          </div>
          <div class="tc-title">${esc(h.text)}</div>
          <div class="tc-meta">
            <span>${ic('map-pin')} ${fmtDist(d)}</span>
            <span>${ic('users')} ${b.waiters} kişi</span>
            <span>${tax.icon || ''} ${esc(tax.domainName || '')}</span>
          </div>
        </button>`;
      }).join('') || `<div class="card muted">Çevrende şu an açık görev yok. Aradığın bir şey varsa ilk çağrıyı sen aç.</div>`}
    </div>
    <button class="btn ghost block hm-ask" id="homeAskBtn">${ic('hand-helping')} Bulamadığın bir şey mi var? Çağrı aç</button>
  </div>`;

  icons(el);
  $('#homeProfileBtn', el).onclick = () => App.setTab('profile');
  $('#homeAllTasks', el).onclick = () => App.setTab('help');
  $('#homeAskBtn', el).onclick = () => askHelp('');
  $$('[data-task]', el).forEach((b) => (b.onclick = () => {
    App.setTab('help', true);
    openHelpDetail(b.dataset.task);
  }));
  $$('[data-hs]', el).forEach((b) => (b.onclick = () => App.runSearch(b.dataset.hs)));

  const form = $('#homeSearchForm', el);
  const inp = $('#homeQ', el);
  const sug = $('#homeSuggest', el);
  form.onsubmit = (e) => {
    e.preventDefault();
    const v = inp.value.trim();
    if (!v) return inp.focus();
    inp.blur();
    App.runSearch(v);
  };
  inp.addEventListener('input', () => {
    if (norm(inp.value).length < 2) {
      sug.hidden = true;
      return;
    }
    const items = matchProducts(inp.value).map((x) => x.p).slice(0, 5);
    sug.innerHTML = (items.length ? items.map((pr) => pr.name) : [inp.value.trim()])
      .map((n) => `<button type="button" data-sg="${esc(n)}">${ic('search')}<span>${esc(n)}</span></button>`).join('');
    icons(sug);
    sug.hidden = false;
    $$('[data-sg]', sug).forEach((b) => (b.onclick = () => {
      sug.hidden = true;
      App.runSearch(b.dataset.sg);
    }));
  });
  inp.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 180));
}
