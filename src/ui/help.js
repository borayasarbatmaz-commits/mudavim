// Lazım — Tam Sayfa Akıllı Çağrı & Hazine Avı Akışı
// Biriken çağrılar (X kişi bekliyor), çarpanlı XP, Kurtarıcı görevleri,
// otomatik kategori ağacı, konum/ilçe/mahalle/semt filtreleme ve stoklu cevaplama.
import { App } from '../app.js';
import {
  S, addEvent, userOf, newId, productOf, nearestMah, mahName, districtOfMah,
  myProgress, saveSettings, findMatchingHelp,
} from '../lib/state.js';
import { search, matchProducts } from '../lib/search.js';
import { analyzeItem } from '../lib/taxonomy.js';
import { bountyInfo } from '../lib/game.js';
import { catInfo } from '../data/catalog.js';
import { distance } from '../lib/geo.js';
import { hash } from '../lib/sim.js';
import { esc, fmtDist, timeAgo, norm } from '../lib/text.js';
import { $, $$, ic, icons, openPage, toast, userLine, goBack } from './dom.js';
import { setHelpMarkers, setExtraMarkers, fitTo, pickLocation, flyTo, clearResultMarkers } from './map.js';
import { setSheet } from './sheet.js';
import { celebrate } from './forms.js';
import { placeLabel } from './views.js';

const here = () => (S.pos ? [S.pos.lat, S.pos.lon] : S.center);

const H = {
  mode: 'relevant', // 'relevant' | 'nearby' | 'area' | 'mine'
  radius: 1500,
  districtIdx: -1,
  mahIdx: -1,
  areaQuery: '',
};

let helpPageEl = null;
let detailPageEl = null;

function helpMah(h) {
  if (h.mah != null && h.mah >= 0) return h.mah;
  const m = nearestMah(h.lat, h.lon);
  h.mah = m;
  return m;
}

function helpDistrictIdx(h) {
  const m = helpMah(h);
  return m >= 0 && S.mahalle[m] ? S.mahalle[m][3] : -1;
}

function personalContext() {
  const [lat, lon] = here();
  const myMah = nearestMah(lat, lon);
  const st = myProgress().stats;
  const frequentMahs = new Set([...st.perMah.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m]) => m));
  // Bilinen bölgeler isimle saklanır (mahalle sırası kareler yüklendikçe değişebilir)
  const knownNames = new Set((S.settings.knownMahs || []).map(String));
  const knownMahs = new Set();
  S.mahalle.forEach((m, i) => { if (knownNames.has(`${m[0]}|${S.districts[m[3]] || ''}`)) knownMahs.add(i); });
  const regularPlaces = [];
  const seenP = new Set();
  for (const [pid, top] of S.placeTop) {
    if (top.u === 'me') {
      const p = S.placeById.get(pid);
      if (p) { regularPlaces.push(p); seenP.add(pid); }
    }
  }
  for (const [pid, cnt] of st.perPlace) {
    if (cnt >= 2 && !seenP.has(pid)) {
      const p = S.placeById.get(pid);
      if (p) { regularPlaces.push(p); seenP.add(pid); }
    }
  }
  return { lat, lon, myMah, frequentMahs, knownMahs, regularPlaces };
}

export function helpRelevance(h, ctx = personalContext()) {
  const d = distance(ctx.lat, ctx.lon, h.lat, h.lon);
  const m = helpMah(h);
  const b = bountyInfo(h);
  const tax = h.taxonomy || analyzeItem(h.text, { productId: h.productId });
  const reasons = [];
  let score = 0;

  if (h.u === 'me') {
    reasons.push({ kind: 'mine', label: '🙋 Senin çağrın' });
    score += 100;
  } else if ((h.waiterIds || []).includes('me')) {
    reasons.push({ kind: 'mine', label: '⏳ Sen de bekliyorsun' });
    score += 88;
  } else if (h.answers.some((a) => a.u === 'me')) {
    reasons.push({ kind: 'answered', label: '💬 Cevap verdin' });
    score += 82;
  }
  if (d <= 1500) {
    reasons.push({ kind: 'near', label: `📍 Yakınında · ${fmtDist(d)}` });
    score += 65 - d / 100;
  }
  if (m >= 0 && m === ctx.myMah) {
    reasons.push({ kind: 'mah', label: `🏘️ ${mahName(m)}` });
    score += 55;
  }
  const nearReg = ctx.regularPlaces.find((p) => distance(p.lat, p.lon, h.lat, h.lon) <= 1000);
  if (nearReg) {
    reasons.push({ kind: 'regular', label: `🏪 ${placeLabel(nearReg)} civarı` });
    score += 50;
  }
  if (m >= 0 && ctx.frequentMahs.has(m) && m !== ctx.myMah) {
    reasons.push({ kind: 'freq', label: '⭐ Sık gittiğin bölge' });
    score += 42;
  }
  if (m >= 0 && ctx.knownMahs.has(m)) {
    reasons.push({ kind: 'known', label: '📌 Bildiğin bölge' });
    score += 46;
  }
  if (b.isSavior && d <= 8000) {
    reasons.push({ kind: 'savior', label: '🦸 Kurtarıcı Görevi' });
    score += 60;
  }
  score += Math.min(45, b.xp / 10);

  return { h, d, mah: m, b, tax, reasons, score, relevant: reasons.length > 0 };
}

export function visibleHelp() {
  const ctx = personalContext();
  const scored = [...S.help.values()].map((h) => helpRelevance(h, ctx));
  let relevant = scored.filter((x) => x.relevant);
  if (!relevant.length) relevant = scored.sort((a, b) => a.d - b.d).slice(0, 6);
  else relevant.sort((a, b) => b.score - a.score || b.h.t - a.h.t);
  return relevant.map((x) => x.h);
}

function areaSummaryChips(ctx) {
  const tags = [];
  if (ctx.myMah >= 0) tags.push(`🏘️ ${mahName(ctx.myMah)}`);
  tags.push('📍 1,5 km civarın');
  if (ctx.regularPlaces.length) tags.push(`🏪 ${ctx.regularPlaces.length} bildiğin mekân civarı`);
  if (ctx.frequentMahs.size) tags.push(`⭐ ${ctx.frequentMahs.size} sık gittiğin bölge`);
  if (ctx.knownMahs.size) tags.push(`📌 ${ctx.knownMahs.size} kayıtlı bölge`);
  return tags;
}

function helpCard(item, showReasons = true) {
  const { h, d, mah, b, tax, reasons } = item;
  const u = userOf(h.u);
  const ans = h.answers.length;
  const myA = h.answers.find((a) => a.u === 'me');
  const waitText = `${b.waiters} kişi cevap bekliyor`;
  const st = h.status === 'solved'
    ? '<span class="pill lv3">Çözüldü ✓</span>'
    : myA
      ? `<span class="pill ${myA.status === 'ok' ? 'lv3' : myA.status === 'wrong' ? 'closed' : 'lv1'}">${myA.status === 'ok' ? 'Cevabın doğru çıktı' : myA.status === 'wrong' ? 'Orada bulamamış' : 'Teyit bekleniyor'}</span>`
      : ans
        ? `<span class="pill lv2">${ans} öneri · ${waitText}</span>`
        : `<span class="pill ${b.waiters >= 10 ? 'savior-pill' : 'lv1'}">👥 ${waitText}</span>`;
  const locStr = [mahName(mah), districtOfMah(mah)].filter(Boolean).join(', ');
  const ageBadges = b.tags.filter((t) => t.cls === 'legend' || t.cls === 'hot' || t.cls === 'savior').slice(0, 2);

  return `<button class="help-card ${b.isSavior ? 'savior-card' : b.ageDays >= 30 ? 'legend-card' : ''}" data-h="${esc(h.id)}">
    ${ageBadges.length ? `<div class="bc-tags">${ageBadges.map((t) => `<span class="btag ${t.cls}">${esc(t.text)}</span>`).join('')}</div>` : ''}
    <div class="hc-top">
      <span class="hc-ico ${h.status === 'solved' ? 'solved' : h.u === 'me' ? 'mine' : ''}">${h.status === 'solved' ? '✅' : tax.icon}</span>
      <div class="hc-main">
        <div class="hc-title">${esc(h.text)}</div>
        <div class="hc-path">${tax.path.map(esc).join(' › ')}</div>
        <div class="hc-meta">${h.u === 'me' ? 'Senin çağrın' : esc(u.nick)} · ${timeAgo(h.t)} · ${fmtDist(d)}</div>
        ${locStr ? `<div class="hc-loc">${ic('map-pin')} ${esc(locStr)}</div>` : ''}
      </div>
      <span class="hc-chev">${ic('chevron-right')}</span>
    </div>
    ${showReasons && reasons.length ? `<div class="help-reasons">${reasons.slice(0, 2).map((r) => `<span class="rtag ${r.kind}">${esc(r.label)}</span>`).join('')}</div>` : ''}
    <div class="hc-foot">${st}<span class="hc-xp">+${b.xp} XP</span></div>
  </button>`;
}

function renderAreaControls(ctx, allItems) {
  const qn = norm(H.areaQuery);
  const countByMah = new Map();
  const countByDist = new Map();
  for (const item of allItems) {
    if (item.h.status !== 'open') continue;
    if (item.mah >= 0) {
      countByMah.set(item.mah, (countByMah.get(item.mah) || 0) + 1);
      const di = S.mahalle[item.mah]?.[3] ?? -1;
      if (di >= 0) countByDist.set(di, (countByDist.get(di) || 0) + 1);
    }
  }

  const distPills = `<button class="seg-pill ${H.districtIdx === -1 ? 'on' : ''}" data-dist="-1">Tüm ilçeler</button>`
    + S.districts.map((name, idx) => {
      const c = countByDist.get(idx) || 0;
      return `<button class="seg-pill ${H.districtIdx === idx ? 'on' : ''}" data-dist="${idx}">${esc(name)}${c ? ` <b>${c}</b>` : ''}</button>`;
    }).join('');

  let mahs = S.mahalle.map((m, i) => ({
    i, name: m[0], distIdx: m[3], distName: m[3] >= 0 ? S.districts[m[3]] : '',
    count: countByMah.get(i) || 0, known: ctx.knownMahs.has(i), distM: distance(ctx.lat, ctx.lon, m[1], m[2]),
  }));
  if (H.districtIdx >= 0) mahs = mahs.filter((m) => m.distIdx === H.districtIdx);
  if (qn) mahs = mahs.filter((m) => norm(m.name).includes(qn) || norm(m.distName).includes(qn));
  mahs.sort((a, b) => (b.known - a.known) || (b.count - a.count) || (a.distM - b.distM));
  const shownMahs = qn ? mahs.slice(0, 18) : mahs.slice(0, 12);

  const selectedKnown = H.mahIdx >= 0 && ctx.knownMahs.has(H.mahIdx);
  const knownBar = H.mahIdx >= 0
    ? `<div class="area-sel-bar">
        <div><b>${esc(mahName(H.mahIdx))}</b><small>${esc(districtOfMah(H.mahIdx))}</small></div>
        <div class="area-sel-acts">
          <button class="btn small ${selectedKnown ? 'primary' : 'ghost'}" data-toggle-known="${H.mahIdx}">
            ${ic('bookmark')} ${selectedKnown ? 'Bildiğim bölge ✓' : 'Bildiğim bölge ekle'}
          </button>
          <button class="icon-btn" data-clear-mah aria-label="Temizle">${ic('x')}</button>
        </div>
      </div>`
    : '';

  return `<div class="area-box">
    <div class="area-search">
      ${ic('search')}
      <input id="helpAreaQ" type="search" value="${esc(H.areaQuery)}" placeholder="İlçe, mahalle veya semt ara…" />
      ${H.areaQuery ? `<button type="button" class="icon-btn" id="helpAreaClear" aria-label="Temizle">${ic('x')}</button>` : ''}
    </div>
    <div class="pill-scroll">${distPills}</div>
    ${knownBar}
    <div class="mah-chips">
      ${shownMahs.map((m) => `<button class="mah-chip ${H.mahIdx === m.i ? 'on' : ''} ${m.known ? 'known' : ''}" data-mah="${m.i}">
        ${m.known ? '📌 ' : ''}${esc(m.name)}${m.count ? ` <b>${m.count}</b>` : ''}
      </button>`).join('') || '<span class="muted" style="font-size:13px">Eşleşen mahalle bulunamadı.</span>'}
    </div>
  </div>`;
}

function buildHelpBody() {
  const ctx = personalContext();
  const allItems = [...S.help.values()].map((h) => helpRelevance(h, ctx));
  const relevantOpen = allItems.filter((x) => x.relevant && x.h.u !== 'me' && x.h.status === 'open');
  const mineItems = allItems.filter((x) => x.h.u === 'me' || (x.h.waiterIds || []).includes('me') || x.h.answers.some((a) => a.u === 'me')).sort((a, b) => b.h.t - a.h.t);

  let html = `<div class="help-hero">
    <div class="hh-text">
      <span class="hh-badge">${ic('sparkles')} Hazine Avı & Çağrılar</span>
      <h2>Seninle ilgili ${relevantOpen.length} açık av var</h2>
      <p>Aynı ürünü arayanlar tek çağrıda birikir; bekleyen arttıkça çözüm ödülü katlanır. 100+ bekleyenli çağrıda <b>Kurtarıcı</b> rozeti açılır!</p>
    </div>
    <button class="btn hero-btn block" id="ask">${ic('hand-helping')} Aradığımı bulamadım · Çağrı aç</button>
  </div>`;

  html += `<div class="help-tabs" role="tablist">
    <button class="${H.mode === 'relevant' ? 'on' : ''}" data-hmode="relevant">${ic('sparkles')}<span>Bana göre</span></button>
    <button class="${H.mode === 'nearby' ? 'on' : ''}" data-hmode="nearby">${ic('locate-fixed')}<span>Civarım</span></button>
    <button class="${H.mode === 'area' ? 'on' : ''}" data-hmode="area">${ic('map-pin')}<span>Bölge ara</span></button>
    <button class="${H.mode === 'mine' ? 'on' : ''}" data-hmode="mine">${ic('user')}<span>Takibim${mineItems.length ? ` (${mineItems.length})` : ''}</span></button>
  </div>`;

  if (H.mode === 'relevant') {
    const tags = areaSummaryChips(ctx);
    const list = allItems.filter((x) => x.relevant).sort((a, b) => b.score - a.score || b.h.t - a.h.t);
    const mine = list.filter((x) => x.h.u === 'me');
    const others = list.filter((x) => x.h.u !== 'me');

    html += `<div class="ctx-strip">
      <div class="ctx-lbl">Kişiselleştirilmiş radar aktif:</div>
      <div class="ctx-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>
    </div>`;

    if (mine.length) html += `<div class="sec-title">Açtığın çağrılar (${mine.length})</div>${mine.map((x) => helpCard(x, false)).join('')}`;
    if (others.length) html += `<div class="sec-title">Sana uygun görevler (${others.length})</div>${others.map((x) => helpCard(x, true)).join('')}`;
    else if (!mine.length) {
      html += `<div class="empty"><div class="big">🧭</div>Bölgende şu an açık çağrı yok.<br>
        <button class="btn small primary" style="margin-top:12px" data-hmode="area">${ic('map-pin')} Bildiğin başka bölgeye bak</button></div>`;
    }
  } else if (H.mode === 'nearby') {
    const nearList = allItems.filter((x) => x.d <= H.radius).sort((a, b) => b.b.xp - a.b.xp || a.d - b.d);
    html += `<div class="seg" style="margin-top:4px">
      ${[[500, '500 m'], [1500, '1,5 km'], [3000, '3 km'], [8000, '8 km']].map(([r, lbl]) =>
        `<button data-rad="${r}" class="${H.radius === r ? 'on' : ''}">${lbl}</button>`).join('')}
    </div>`;
    if (nearList.length) html += `<div class="sec-title">${fmtDist(H.radius)} içinde ${nearList.length} çağrı</div>${nearList.map((x) => helpCard(x, true)).join('')}`;
    else html += `<div class="empty"><div class="big">📍</div>${fmtDist(H.radius)} içinde açık çağrı yok.</div>`;
  } else if (H.mode === 'area') {
    html += renderAreaControls(ctx, allItems);
    const qn = norm(H.areaQuery);
    let filtered = allItems;
    if (H.mahIdx >= 0) filtered = allItems.filter((x) => x.mah === H.mahIdx);
    else if (H.districtIdx >= 0) filtered = allItems.filter((x) => helpDistrictIdx(x.h) === H.districtIdx);
    else if (qn) filtered = allItems.filter((x) => norm(mahName(x.mah)).includes(qn) || norm(districtOfMah(x.mah)).includes(qn) || norm(x.h.text).includes(qn));
    filtered = filtered.sort((a, b) => (a.h.status === 'open' ? -1 : 1) - (b.h.status === 'open' ? -1 : 1) || b.b.xp - a.b.xp);
    const heading = H.mahIdx >= 0 ? `${mahName(H.mahIdx)} çağrıları (${filtered.length})` : H.districtIdx >= 0 ? `${S.districts[H.districtIdx]} çağrıları (${filtered.length})` : qn ? `“${H.areaQuery}” için ${filtered.length} çağrı` : `Bölge seç veya ara · ${filtered.length} çağrı`;
    html += `<div class="sec-title">${esc(heading)}</div>`;
    html += filtered.length ? filtered.slice(0, 30).map((x) => helpCard(x, false)).join('') : '<div class="empty"><div class="big">🗺️</div>Bu bölgede henüz açık çağrı yok.</div>';
  } else if (H.mode === 'mine') {
    const asked = mineItems.filter((x) => x.h.u === 'me');
    const waiting = mineItems.filter((x) => x.h.u !== 'me' && (x.h.waiterIds || []).includes('me'));
    const answered = mineItems.filter((x) => x.h.u !== 'me' && x.h.answers.some((a) => a.u === 'me'));
    if (asked.length) html += `<div class="sec-title">Açtığın çağrılar (${asked.length})</div>${asked.map((x) => helpCard(x, false)).join('')}`;
    if (waiting.length) html += `<div class="sec-title">Senin de beklediklerin (${waiting.length})</div>${waiting.map((x) => helpCard(x, false)).join('')}`;
    if (answered.length) html += `<div class="sec-title">Cevap verdiklerin (${answered.length})</div>${answered.map((x) => helpCard(x, false)).join('')}`;
    if (!mineItems.length) html += '<div class="empty"><div class="big">🙋</div>Henüz takip ettiğin veya cevapladığın bir çağrı yok.</div>';
  }
  return html;
}

function wireHelpPage(pg) {
  const rerender = () => {
    const scrollEl = $('.page-body', pg);
    const prevFocus = document.activeElement?.id === 'helpAreaQ';
    const selStart = prevFocus ? document.activeElement.selectionStart : null;
    scrollEl.innerHTML = buildHelpBody();
    icons(pg);
    wireHelpPage(pg);
    if (prevFocus) {
      const inp = $('#helpAreaQ', pg);
      if (inp) { inp.focus(); if (selStart != null) inp.setSelectionRange(selStart, selStart); }
    }
  };
  $('#ask', pg).onclick = () => askHelp('');
  $$('[data-hmode]', pg).forEach((b) => (b.onclick = () => { H.mode = b.dataset.hmode; rerender(); }));
  $$('[data-rad]', pg).forEach((b) => (b.onclick = () => { H.radius = +b.dataset.rad; rerender(); }));
  $$('[data-dist]', pg).forEach((b) => (b.onclick = () => { H.districtIdx = +b.dataset.dist; H.mahIdx = -1; rerender(); }));
  $$('[data-mah]', pg).forEach((b) => (b.onclick = () => { const idx = +b.dataset.mah; H.mahIdx = H.mahIdx === idx ? -1 : idx; rerender(); }));
  const clearMah = $('[data-clear-mah]', pg);
  if (clearMah) clearMah.onclick = () => { H.mahIdx = -1; rerender(); };
  const toggleKnown = $('[data-toggle-known]', pg);
  if (toggleKnown) toggleKnown.onclick = async () => {
    const idx = +toggleKnown.dataset.toggleKnown;
    const set = new Set((S.settings.knownMahs || []).map(String));
    const m = S.mahalle[idx];
    const key = m ? `${m[0]}|${S.districts[m[3]] || ''}` : '';
    if (!key) return;
    if (set.has(key)) { set.delete(key); toast(`${mahName(idx)} çıkarıldı`); }
    else { set.add(key); toast(`${mahName(idx)} bildiğin bölgelere eklendi`); }
    await saveSettings({ knownMahs: [...set] });
    rerender();
  };
  const aq = $('#helpAreaQ', pg);
  if (aq) aq.addEventListener('input', (e) => { H.areaQuery = e.target.value; H.mahIdx = -1; rerender(); });
  const aqClear = $('#helpAreaClear', pg);
  if (aqClear) aqClear.onclick = () => { H.areaQuery = ''; H.mahIdx = -1; rerender(); };
  $$('[data-h]', pg).forEach((b) => (b.onclick = () => openHelpDetail(b.dataset.h)));
}

export function openHelpTab() {
  App.helpDetailId = null;
  App.sheetView = null;
  setSheet('hidden');
  clearResultMarkers();
  setExtraMarkers([]);
  setHelpMarkers([], () => {});
  if (helpPageEl && document.body.contains(helpPageEl)) {
    $('.page-body', helpPageEl).innerHTML = buildHelpBody();
    icons(helpPageEl);
    wireHelpPage(helpPageEl);
    return helpPageEl;
  }
  const pg = openPage('Çağrılar & Avlar', buildHelpBody(), {
    cls: 'over-tabs',
    onClose: () => {
      if (helpPageEl === pg) helpPageEl = null;
      App.syncTab?.();
    },
  });
  helpPageEl = pg;
  wireHelpPage(pg);
  return pg;
}

function buildHelpDetailBody(h) {
  const ctx = personalContext();
  const item = helpRelevance(h, ctx);
  const { b, tax } = item;
  const mine = h.u === 'me';
  const waiting = (h.waiterIds || []).includes('me');
  const myA = h.answers.find((a) => a.u === 'me');
  const locStr = [mahName(item.mah), districtOfMah(item.mah)].filter(Boolean).join(', ');

  let html = `<div class="card help-detail-head ${b.isSavior ? 'savior-card' : ''}">
    ${b.tags.length ? `<div class="bc-tags" style="margin-bottom:8px">${b.tags.map((t) => `<span class="btag ${t.cls}">${esc(t.text)}</span>`).join('')}</div>` : ''}
    <div class="ph">
      <span class="ico" style="background:var(--violet-soft)">${h.status === 'solved' ? '✅' : tax.icon}</span>
      <div style="flex:1;min-width:0">
        <h2>${esc(h.text)}</h2>
        <div class="hc-path" style="margin-top:3px">${tax.path.map(esc).join(' › ')}</div>
        <div class="sub" style="margin-top:3px">${mine ? 'Senin çağrın' : esc(userOf(h.u).nick)} · ${timeAgo(h.t)} · ${fmtDist(item.d)}</div>
        <div class="meta">
          ${locStr ? `<span class="pill stale">${ic('map-pin')} ${esc(locStr)}</span>` : ''}
          <span class="pill ${b.waiters >= 10 ? 'savior-pill' : 'lv1'}">👥 ${b.waiters} kişi bekliyor</span>
        </div>
      </div>
    </div>
    <div class="bounty-xp-box">
      <div>
        <small>Çözüm Ödülü (${tax.track === 'food' ? 'Lezzet Avı' : 'Ürün Avı'})</small>
        <b>+${b.xp} XP</b>
      </div>
      <span class="muted" style="font-size:12px">Hesap: ${esc(b.formula)}${b.isSavior ? ' · 🦸 Kurtarıcı!' : ''}</span>
    </div>
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      <button class="btn small ghost" id="showOnMap" style="flex:1">${ic('map')} Haritada gör</button>
      ${!mine && h.status === 'open' && !waiting ? `<button class="btn small" id="joinWait" style="flex:1.2">⏳ Ben de bekliyorum (+1)</button>` : ''}
      ${!mine && h.status === 'open' && !myA ? `<button class="btn small primary" id="knowTop" style="flex:1.4">${ic('map-pin')} Yerini biliyorum</button>` : ''}
    </div>
  </div>`;

  if (h.answers.length) {
    html += `<div class="sec-title">Gelen Öneriler (${h.answers.length})</div>`;
    html += h.answers.map((a) => {
      const p = S.placeById.get(a.placeId);
      if (!p) return '';
      const st = a.status === 'ok' ? '<span class="pill lv3">Doğru çıktı ✓</span>' : a.status === 'wrong' ? '<span class="pill closed">Bulunamadı</span>' : '<span class="pill lv1">Teyit bekliyor</span>';
      return `<div class="card"><div class="comment" style="padding:0;border:0"><div class="who">${userLine(a.u)}<span class="muted" style="margin-left:auto">${timeAgo(a.t)}</span></div></div>
        <div style="margin:10px 0 6px"><b>${catInfo(p.cat).icon} ${esc(placeLabel(p))}</b> · ${fmtDist(distance(ctx.lat, ctx.lon, p.lat, p.lon))}</div>
        ${a.stock != null ? `<div style="margin-bottom:6px"><span class="pill lv2">📦 ${a.stock} adet görüldü</span></div>` : ''}
        ${a.note ? `<div>“${esc(a.note)}”</div>` : ''}<div class="t3" style="margin:8px 0">${st}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn small" data-go="${esc(a.placeId)}">${ic('navigation')} Git</button>
          <button class="btn small" data-see="${esc(a.placeId)}">${ic('store')} Dükkan</button>
          ${(mine || waiting) && a.status === 'pending' ? `<button class="btn small primary" data-ok="${a.id}">${ic('check')} Buldum</button><button class="btn small" data-no="${a.id}">Yoktu</button>` : ''}
        </div></div>`;
    }).join('');
  } else if (mine || waiting) {
    html += `<div class="empty"><div class="big">📣</div>Çağrı bölgedeki kaşiflere iletildi (${b.waiters} kişi bekliyor).<br>Öneri geldiğinde burada göreceksin.</div>`;
  }
  if (!mine && h.status === 'open' && !myA) {
    html += `<button class="btn primary block" id="know" style="margin-top:14px">${ic('map-pin')} Ben biliyorum · +${b.xp} XP kazan</button>
      <p class="muted" style="font-size:12.5px;text-align:center;margin-top:8px">Doğru çıkarsa <b>+${b.xp} XP</b>${b.isSavior ? ' ve <b>Kurtarıcı 🦸</b> rozeti' : ''}. Yanlış öneriler güven skorunu düşürür.</p>`;
  }
  return html;
}

function wireHelpDetail(pg, id) {
  const h = S.help.get(id);
  if (!h) return;
  const body = $('.page-body', pg);
  $('#showOnMap', body).onclick = () => {
    App.setTab('explore', true);
    setSheet('hidden');
    setHelpMarkers([h], () => openHelpDetail(h.id));
    const pts = h.answers.map((a) => S.placeById.get(a.placeId)).filter(Boolean);
    setExtraMarkers(pts.map((p) => ({ lat: p.lat, lon: p.lon, html: catInfo(p.cat).icon, onClick: () => App.openPlace(p.id) })));
    fitTo([[h.lat, h.lon], ...pts.map((p) => [p.lat, p.lon])]);
    toast('Çağrı haritada gösteriliyor');
  };
  const join = $('#joinWait', body);
  if (join) join.onclick = async () => {
    const res = await addEvent({ type: 'waitHelp', helpId: id });
    celebrate(res);
    toast('Bekleyenlere katıldın! Çözülünce haber vereceğiz.');
    refreshHelpUi();
  };
  $$('[data-go]', body).forEach((b) => (b.onclick = () => {
    const pl = S.placeById.get(b.dataset.go);
    App.setTab('explore', true);
    App.startNav(pl);
  }));
  $$('[data-see]', body).forEach((b) => (b.onclick = () => {
    const pid = b.dataset.see;
    App.setTab('explore', true);
    setTimeout(() => App.openPlace(pid), 120);
  }));
  $$('[data-ok]', body).forEach((b) => (b.onclick = async () => {
    const res = await addEvent({ type: 'resolve', helpId: id, answerId: b.dataset.ok, ok: true });
    toast('Harika! Ürün haritada canlı pin oldu.');
    celebrate(res);
    refreshHelpUi();
  }));
  $$('[data-no]', body).forEach((b) => (b.onclick = async () => {
    await addEvent({ type: 'resolve', helpId: id, answerId: b.dataset.no, ok: false });
    refreshHelpUi();
  }));
  const know = $('#know', body);
  if (know) know.onclick = () => answerFlow(h);
  const knowTop = $('#knowTop', body);
  if (knowTop) knowTop.onclick = () => answerFlow(h);
}

export function openHelpDetail(id) {
  const h = S.help.get(id);
  if (!h) return;
  App.helpDetailId = id;
  if (detailPageEl && document.body.contains(detailPageEl)) {
    $('.page-body', detailPageEl).innerHTML = buildHelpDetailBody(h);
    icons(detailPageEl);
    wireHelpDetail(detailPageEl, id);
    return detailPageEl;
  }
  const pg = openPage('Çağrı Detayı', buildHelpDetailBody(h), {
    cls: 'over-tabs',
    onClose: () => {
      if (detailPageEl === pg) { detailPageEl = null; App.helpDetailId = null; }
      if (helpPageEl && document.body.contains(helpPageEl)) {
        $('.page-body', helpPageEl).innerHTML = buildHelpBody();
        icons(helpPageEl);
        wireHelpPage(helpPageEl);
      }
    },
  });
  detailPageEl = pg;
  wireHelpDetail(pg, id);
  return pg;
}

export function refreshHelpUi() {
  if (detailPageEl && document.body.contains(detailPageEl) && App.helpDetailId) {
    const h = S.help.get(App.helpDetailId);
    if (h) {
      $('.page-body', detailPageEl).innerHTML = buildHelpDetailBody(h);
      icons(detailPageEl);
      wireHelpDetail(detailPageEl, App.helpDetailId);
    }
  }
  if (helpPageEl && document.body.contains(helpPageEl)) {
    $('.page-body', helpPageEl).innerHTML = buildHelpBody();
    icons(helpPageEl);
    wireHelpPage(helpPageEl);
  }
}

// Çağrı aç (aynı bölgede benzer açık çağrı varsa otomatik birleştirir!)
export function askHelp(text = '') {
  const pg = openPage('Çağrı Aç', `<div class="field">
      <label>Sana ne lazım?</label>
      <input id="ht" value="${esc(text)}" placeholder="ör. Yacht Türkiye Kasım sayısı, Rossmann Advent Calendar, Nivea deodorant">
      <div class="hint" id="taxPrev">Sistem aradığını otomatik kategorize eder.</div>
    </div>
    <div id="matchBox"></div>
    <div class="field"><label>Hangi bölgede arıyorsun?</label>
      <button class="btn block ghost" id="hereBtn">${ic('locate-fixed')} Bulunduğum yer</button>
      <button class="btn block ghost" id="mapBtn" style="margin-top:8px">${ic('crosshair')} Haritadan bölge seç</button>
      <div class="hint" id="locHint"></div></div>
    <div class="err" id="err" hidden></div>
    <button class="btn primary block" id="go">${ic('hand-helping')} Kaşiflere Sor</button>`);

  let loc = S.pos ? { lat: S.pos.lat, lon: S.pos.lon } : { lat: S.center[0], lon: S.center[1] };

  const hint = () => {
    if (!loc) return ($('#locHint', pg).textContent = 'Konum seçilmedi');
    const m = nearestMah(loc.lat, loc.lon);
    const label = m >= 0 ? `${mahName(m)}, ${districtOfMah(m)}` : `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`;
    $('#locHint', pg).textContent = `Seçili bölge: ${label}`;
  };

  const updatePreviewAndMatch = () => {
    const val = $('#ht', pg).value.trim();
    const prev = $('#taxPrev', pg);
    const mb = $('#matchBox', pg);
    if (val.length < 2) {
      prev.textContent = 'Ölçü, marka, sayı veya çeşit yazarsan daha hızlı bulunur.';
      mb.innerHTML = '';
      return;
    }
    const pid = matchProducts(val)[0]?.p.id || null;
    const tax = analyzeItem(val, { productId: pid });
    prev.innerHTML = `Otomatik kategori: <b>${tax.icon} ${tax.path.map(esc).join(' › ')}</b> (${tax.track === 'food' ? 'Lezzet Avı' : 'Ürün Avı'})`;

    const match = loc ? findMatchingHelp(val, loc.lat, loc.lon, pid) : null;
    if (match) {
      const mh = match.help;
      const b = bountyInfo(mh);
      mb.innerHTML = `<div class="stack-match-card">
        <div class="smc-top">⚡ Bu bölgede aynı çağrı zaten açık!</div>
        <div class="smc-title">${esc(mh.text)}</div>
        <div class="smc-meta">👥 <b>${b.waiters} kişi</b> cevap bekliyor · ${fmtDist(match.d)} · Ödül +${b.xp} XP</div>
        <p class="muted" style="font-size:12.5px;margin:6px 0 10px">Yeni çağrı açmak yerine bu çağrıya katıl; bekleyen sayısı artınca kaşiflerin kazanacağı XP büyür ve daha hızlı bulunur!</p>
        <button type="button" class="btn primary block" id="joinExisting">⏳ Ben de bekliyorum (+1 kişi yap)</button>
      </div>`;
      $('#joinExisting', mb).onclick = async () => {
        const res = await addEvent({ type: 'waitHelp', helpId: mh.id });
        goBack();
        celebrate(res);
        toast(`Çağrıya katıldın! Artık ${b.waiters + 1} kişi bekliyor.`);
        App.setTab('help');
        setTimeout(() => openHelpDetail(mh.id), 220);
      };
    } else {
      mb.innerHTML = '';
    }
  };

  hint();
  updatePreviewAndMatch();
  $('#ht', pg).addEventListener('input', updatePreviewAndMatch);

  $('#hereBtn', pg).onclick = () => {
    if (!S.pos) return toast('Konumun alınamadı, haritadan seç');
    loc = { lat: S.pos.lat, lon: S.pos.lon };
    hint();
    updatePreviewAndMatch();
  };
  $('#mapBtn', pg).onclick = async () => {
    const hiddenPages = $$('#pages .page');
    hiddenPages.forEach((p) => (p.style.display = 'none'));
    const v = await pickLocation('Pini, ürünü aradığın bölgeye getir');
    hiddenPages.forEach((p) => (p.style.display = ''));
    if (v) loc = v;
    hint();
    updatePreviewAndMatch();
  };
  $('#go', pg).onclick = async () => {
    const t = $('#ht', pg).value.trim();
    const err = $('#err', pg);
    err.hidden = false;
    if (t.length < 2) return (err.textContent = 'Ne aradığını yaz.');
    if (!loc) return (err.textContent = 'Konum seç.');
    const productId = matchProducts(t)[0]?.p.id || null;
    const match = findMatchingHelp(t, loc.lat, loc.lon, productId);
    if (match && !(match.help.waiterIds || []).includes('me') && match.help.u !== 'me') {
      const res = await addEvent({ type: 'waitHelp', helpId: match.help.id });
      goBack();
      celebrate(res);
      toast('Mevcut çağrıya eklendin! Bekleyen sayısı arttı.');
      App.setTab('help');
      setTimeout(() => openHelpDetail(match.help.id), 220);
      return;
    }
    const taxonomy = analyzeItem(t, { productId });
    const id = newId('h');
    const res = await addEvent({ type: 'help', id, lat: loc.lat, lon: loc.lon, text: t, productId, taxonomy });
    goBack();
    celebrate(res);
    toast('Çağrın yakındaki kaşiflere iletildi');
    App.setTab('help');
    setTimeout(() => openHelpDetail(id), 250);
  };
}

// Cevap ver: dükkan + isteğe bağlı güncel stok sayısı
function answerFlow(h) {
  const res = search(h.text, [h.lat, h.lon]);
  const likely = res.results.filter((r) => r.kind !== 'place').slice(0, 6).map((r) => r.place);
  const near = S.places.map((p) => ({ p, d: distance(h.lat, h.lon, p.lat, p.lon) })).filter((x) => x.d < 3500).sort((a, b) => a.d - b.d).map((x) => x.p);
  const pg = openPage('Nerede gördün?', `<div class="muted" style="margin-bottom:10px">“${esc(h.text)}”</div>
    <div class="field"><input id="f" placeholder="Dükkan adı ya da türü ile ara"></div><div id="lst"></div>
    <button class="btn ghost block" id="mapPick" style="margin-top:10px">${ic('crosshair')} Haritada göster (dükkana en yakın)</button>`);
  let chosen = null;
  const rowP = (p) => `<button class="row" data-p="${esc(p.id)}"><span class="ico">${catInfo(p.cat).icon}</span><span class="main"><div class="t1">${esc(placeLabel(p))}</div>
    <div class="t2">${esc(catInfo(p.cat).name)} · ${fmtDist(distance(h.lat, h.lon, p.lat, p.lon))}</div></span></button>`;
  const render = () => {
    const q = norm($('#f', pg).value);
    const filt = (p) => !q || norm(p.name).includes(q) || norm(catInfo(p.cat).name).includes(q);
    const a = likely.filter(filt);
    const b = near.filter((p) => !likely.includes(p) && filt(p)).slice(0, 40);
    $('#lst', pg).innerHTML = `${a.length ? `<div class="sec-title">Muhtemel yerler</div>${a.map(rowP).join('')}` : ''}<div class="sec-title">Çevredeki dükkanlar</div>${b.map(rowP).join('') || '<div class="muted">Sonuç yok</div>'}`;
    $$('[data-p]', pg).forEach((x) => (x.onclick = () => choose(S.placeById.get(x.dataset.p))));
  };
  const choose = (p) => {
    chosen = p;
    $('.page-body', pg).innerHTML = `<div class="card"><b>${catInfo(p.cat).icon} ${esc(placeLabel(p))}</b><div class="muted">${esc(catInfo(p.cat).name)}</div></div>
      <div class="field"><label>Kaç adet gördün? <span class="muted" style="font-weight:400">(canlı stok için)</span></label>
        <input id="stk" type="number" min="0" inputmode="numeric" placeholder="ör. 3">
        <div class="seg" style="margin-top:8px">${[1, 2, 3, 5, 10].map((n) => `<button type="button" data-qstk="${n}">${n === 10 ? '10+' : n}</button>`).join('')}</div>
      </div>
      <div class="field"><label>Not <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label><input id="nt" placeholder="ör. Giriş sağdaki rafta, 3 tane kalmıştı"></div>
      <button class="btn primary block" id="send">${ic('map-pin')} Öneriyi gönder</button>`;
    icons(pg);
    $$('[data-qstk]', pg).forEach((b) => (b.onclick = () => ($('#stk', pg).value = b.dataset.qstk)));
    $('#send', pg).onclick = async () => {
      const req = h.sim ? { id: h.id, u: h.u, lat: h.lat, lon: h.lon, text: h.text, productId: h.productId, taxonomy: h.taxonomy, waiters: h.waiters, t: h.t, sim: true } : null;
      const stkVal = $('#stk', pg).value.trim();
      const r = await addEvent({ type: 'answer', id: newId('a'), helpId: h.id, placeId: chosen.id, note: $('#nt', pg).value.trim(), stock: stkVal === '' ? null : Number(stkVal), req });
      goBack();
      celebrate(r);
      toast(`${userOf(h.u).nick} gidip bakınca haber vereceğiz`);
      refreshHelpUi();
    };
  };
  $('#f', pg).addEventListener('input', render);
  $('#mapPick', pg).onclick = async () => {
    const hiddenPages = $$('#pages .page');
    hiddenPages.forEach((p) => (p.style.display = 'none'));
    flyTo(h.lat, h.lon, 16);
    const v = await pickLocation('Pini, ürünün bulunduğu dükkanın üstüne getir');
    hiddenPages.forEach((p) => (p.style.display = ''));
    if (!v) return;
    const best = S.places.map((p) => ({ p, d: distance(v.lat, v.lon, p.lat, p.lon) })).sort((a, b) => a.d - b.d)[0];
    if (!best || best.d > 60) return toast('Orada kayıtlı dükkan yok.');
    choose(best.p);
  };
  render();
}

const noAnswer = new Set();
export function simTick() {
  if (!S.settings.sim) return;
  const now = Date.now();
  for (const h of S.help.values()) {
    if (h.u === 'me' && h.status === 'open' && !h.answers.length && now - h.t > 14000 && !noAnswer.has(h.id)) {
      const res = search(h.text, [h.lat, h.lon]).results.filter((r) => r.kind !== 'place' && distance(h.lat, h.lon, r.place.lat, r.place.lon) < 4500);
      const pick = res.find((r) => r.kind === 'offer') || res[0];
      if (!pick) { noAnswer.add(h.id); continue; }
      const sims = [...S.users.values()].filter((u) => u.sim && u.persona === 'dengeli');
      const u = sims.find((x) => x.home === pick.place.mah) || sims[hash(h.id) % sims.length];
      const note = pick.kind === 'offer' ? (pick.note || 'Az önce rafta gördüm, 3 adet vardı.') : 'Bu dükkanda bulunma ihtimali yüksek, bir sor.';
      addEvent({ type: 'simAnswer', id: `sa_${h.id}`, helpId: h.id, u: u.id, placeId: pick.place.id, note, stock: 3 }).then(() => {
        toast(`🙋 ${u.nick} çağrına cevap verdi`);
        App.refreshTab?.();
      });
      return;
    }
    if (h.sim) {
      const a = h.answers.find((x) => x.u === 'me' && x.status === 'pending');
      if (a && now - a.t > 8000) {
        const p = S.placeById.get(a.placeId);
        const prod = h.productId ? productOf(h.productId) : null;
        const fits = p && prod && (prod.cats.includes(p.cat) || S.offers.has(`${p.id}|${prod.id}`));
        const ok = fits ? hash(a.id) % 10 < 9 : hash(a.id) % 10 < 4;
        addEvent({ type: 'simResolve', helpId: h.id, answerId: a.id, ok }).then((res) => {
          if (ok) {
            toast(`✅ ${userOf(h.u).nick}: “Buldum, harikasın!”`);
            celebrate(res);
          } else toast(`❌ ${userOf(h.u).nick}: “Gittim ama kalmamış.”`);
          App.refreshTab?.();
        });
        return;
      }
    }
  }
}
