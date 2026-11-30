// Arama sonuçları, dükkan kartı ve ürün kartı. Puanlanan şey ürün; dükkan kartı ürünleri ve stokları listeler.
import { App } from '../app.js';
import { S, offerInfo, offersAt, productOf, mahName, districtOfMah, userOf, findMatchingHelp, addEvent, merchantStatus } from '../lib/state.js';
import { catInfo, PRODUCTS_BY_CAT, PRODUCT_BY_ID, inSeason } from '../data/catalog.js';
import { bountyInfo } from '../lib/game.js';
import { distance } from '../lib/geo.js';
import { esc, fmtDist, fmtNum, timeAgo, isOpenNow } from '../lib/text.js';
import { $, $$, ic, avatar, userLine, stars, toast } from './dom.js';
import { showSheet, setSheet } from './sheet.js';
import { setResultMarkers, highlightPlace, fitTo, flyTo } from './map.js';
import { openStockUpdate, celebrate } from './forms.js';

export const placeLabel = (p) => p?.name || `İsimsiz ${catInfo(p?.cat).name.toLocaleLowerCase('tr-TR')}`;
export const distTo = (p) => (S.pos ? distance(S.pos.lat, S.pos.lon, p.lat, p.lon) : null);

function openPill(p) {
  const o = isOpenNow(p.hours);
  if (o === true) return '<span class="pill open">Şu an açık</span>';
  if (o === false) return '<span class="pill closed">Şu an kapalı</span>';
  return '';
}
export function levelPill(inf) {
  return `<span class="pill ${inf.level.cls}">${inf.level.name}${inf.count ? ` · ${inf.count}` : ''}</span>`;
}
const demoPill = (o) => (o.sim && o.confirms.every((x) => x.sim) ? '<span class="pill demo">demo</span>' : '');

/** Stok durumu: tek satırlık, renkli ve okunaklı */
export function stockState(inf) {
  if (!inf) return { cls: 'maybe', text: 'Tahmini · kimse teyit etmedi' };
  if (inf.reportsOpen > 0) return { cls: 'out', text: `“Yok” bildirildi · ${timeAgo(inf.reportsLast || inf.last)}` };
  if (inf.stock && inf.stock.t >= inf.last - 1000) {
    const c = inf.stock.count;
    if (c === 0) return { cls: 'out', text: `Tükendi · ${timeAgo(inf.stock.t)}` };
    if (c <= 2) return { cls: 'low', text: `Son ${c} adet · ${timeAgo(inf.stock.t)}` };
    return { cls: 'in', text: `Stokta ${c} adet · ${timeAgo(inf.stock.t)}` };
  }
  if (!inf.last) return { cls: 'maybe', text: 'Tahmini' };
  if (inf.fresh.cls === 'fresh') return { cls: 'in', text: `Var · ${timeAgo(inf.last)} görüldü` };
  if (inf.fresh.cls === 'aging') return { cls: 'low', text: `Muhtemelen var · ${timeAgo(inf.last)}` };
  return { cls: 'maybe', text: `Eski bilgi · ${timeAgo(inf.last)}` };
}
const stockLine = (inf) => {
  const s = stockState(inf);
  return `<span class="stock-line ${s.cls}">${esc(s.text)}</span>`;
};

// ---------------- Sonuç listesi ----------------
export function renderResults(q, res) {
  App.lastResults = { q, res };
  const offers = res.results.filter((r) => r.kind === 'offer');
  const infers = res.results.filter((r) => r.kind === 'infer');
  const places = res.results.filter((r) => r.kind === 'place');
  const prodNames = res.products.map((p) => p.name);
  const title = prodNames.length ? prodNames.slice(0, 2).join(', ') : res.cats.length ? res.cats.map((c) => catInfo(c).name).join(', ') : q;
  const from = S.pos ? [S.pos.lat, S.pos.lon] : S.center;
  const existingCall = findMatchingHelp(q, from[0], from[1], res.products[0]?.id || null);
  const nearest = res.results.length ? Math.min(...res.results.map((r) => r.d)) : null;

  let h = `<div class="res-head"><h2>${esc(title)}</h2>
    <small>${offers.length ? `${offers.length} yerde görüldü` : res.results.length ? `${res.results.length} olası yer` : 'Kayıt yok'}${nearest != null ? ` · en yakını ${fmtDist(nearest)}` : ''}</small></div>`;
  h += `<div class="seg" id="sortSeg">
    ${[['onerilen', 'Önerilen'], ['yakin', 'En yakın'], ['puan', 'En iyi puan']].map(([k, n]) => `<button data-sort="${k}" class="${App.sort === k ? 'on' : ''}">${n}</button>`).join('')}
    <button data-open class="${App.openNow ? 'on' : ''}">Şu an açık</button></div>`;

  if (existingCall) {
    const b = bountyInfo(existingCall.help);
    h += `<div class="stack-match-card">
      <div class="smc-top">Bu ürün için açık çağrı var</div>
      <div class="smc-title">${esc(existingCall.help.text)}</div>
      <div class="smc-meta">${b.waiters} kişi bekliyor · bulana +${b.xp} XP</div>
      <div style="display:flex;gap:10px;margin-top:12px">
        <button class="btn small primary" style="flex:1" data-join-res="${esc(existingCall.help.id)}">Ben de arıyorum</button>
        <button class="btn small ghost" data-open-call="${esc(existingCall.help.id)}">İncele</button>
      </div>
    </div>`;
  }

  if (!res.results.length) {
    h += `<div class="empty"><div class="big">🧭</div>Bu çevrede “${esc(q)}” için henüz kayıt yok.<br>Bilenlere soralım mı?
      <div style="margin-top:16px"><button class="btn primary" data-askhelp>${ic('hand-helping')} Çağrı aç</button></div></div>`;
  }
  if (offers.length) {
    h += '<div class="sec-title">Görüldüğü yerler</div>';
    h += offers.map(rowOffer).join('');
  }
  if (infers.length) {
    h += '<div class="sec-title">Muhtemelen bulursun</div>';
    if (!offers.length) h += `<div class="banner-demo warn">Burada henüz kimse “${esc(prodNames[0] || q)}” görmedi. Aşağıdakiler dükkan türüne göre tahmin. İlk gören sen olursan keşif bonusu alırsın.</div>`;
    h += infers.map(rowInfer).join('');
  }
  if (places.length) {
    h += '<div class="sec-title">Dükkanlar</div>';
    h += places.map(rowPlace).join('');
  }
  if (res.results.length) h += `<div style="margin-top:18px"><button class="btn ghost block" data-askhelp>${ic('hand-helping')} Bulamadın mı? Bilenlere sor</button></div>`;
  const body = showSheet(h, 'half');
  $$('[data-sort]', body).forEach((b) => (b.onclick = () => { App.sort = b.dataset.sort; App.runSearch(q, { keepView: true }); }));
  $('[data-open]', body).onclick = () => { App.openNow = !App.openNow; App.runSearch(q, { keepView: true }); };
  $$('[data-askhelp]', body).forEach((b) => (b.onclick = () => App.askHelp(q)));
  const jr = $('[data-join-res]', body);
  if (jr) jr.onclick = async () => {
    const cid = jr.dataset.joinRes;
    celebrate(await addEvent({ type: 'waitHelp', helpId: cid }));
    toast('Bekleyenlere katıldın');
    App.setTab('help', true);
    App.openHelpDetail?.(cid);
  };
  const oc = $('[data-open-call]', body);
  if (oc) oc.onclick = () => {
    App.setTab('help', true);
    App.openHelpDetail?.(oc.dataset.openCall);
  };
  $$('[data-r]', body).forEach((el) => (el.onclick = () => onResultClick(res.results[+el.dataset.r])));
  setResultMarkers(res.results, onResultClick);
  return body;
}

function onResultClick(r) {
  if (r.kind === 'offer') App.openOffer(r.offer.key);
  else App.openPlace(r.place.id, { product: r.product?.id });
}

const idxOf = (r) => App.lastResults.res.results.indexOf(r);

function rowOffer(r) {
  const c = catInfo(r.place.cat);
  return `<button class="res-card ${r.inf.fresh.cls === 'stale' ? 'dim' : ''}" data-r="${idxOf(r)}">
    <span class="ico">${c.icon}</span>
    <span class="main">
      <div class="t1">${esc(placeLabel(r.place))}</div>
      <div class="t2">${esc(r.product.name)}${r.place.mah >= 0 ? ` · ${esc(mahName(r.place.mah))}` : ''}</div>
      <div class="t3">${stockLine(r.inf)}</div>
      <div class="t3">${levelPill(r.inf)}${openPill(r.place)}${demoPill(r.offer)}</div>
      ${r.note ? `<div class="note">“${esc(r.note)}”</div>` : ''}
    </span>
    <span class="side">${r.score ? `<div class="score">${fmtNum(r.score)}★</div><div class="dist">${r.inf.ratings} puan</div>` : ''}<div class="dist">${fmtDist(r.d)}</div></span>
  </button>`;
}
function rowInfer(r) {
  const c = catInfo(r.place.cat);
  return `<button class="res-card" data-r="${idxOf(r)}">
    <span class="ico">${c.icon}</span>
    <span class="main">
      <div class="t1">${esc(placeLabel(r.place))}</div>
      <div class="t2">${esc(c.name)}${r.place.mah >= 0 ? ` · ${esc(mahName(r.place.mah))}` : ''}</div>
      <div class="t3">${stockLine(null)}${r.season ? '' : '<span class="pill season">Mevsimi değil</span>'}${openPill(r.place)}</div>
    </span>
    <span class="side"><div class="dist">${fmtDist(r.d)}</div></span>
  </button>`;
}
function rowPlace(r) {
  const c = catInfo(r.place.cat);
  const n = offersAt(r.place.id).length;
  return `<button class="res-card" data-r="${idxOf(r)}">
    <span class="ico">${c.icon}</span>
    <span class="main">
      <div class="t1">${esc(placeLabel(r.place))}</div>
      <div class="t2">${esc(c.name)}${r.place.mah >= 0 ? ` · ${esc(mahName(r.place.mah))}` : ''}</div>
      <div class="t3">${n ? `<span class="pill">${n} ürün kayıtlı</span>` : ''}${openPill(r.place)}</div>
    </span>
    <span class="side"><div class="dist">${fmtDist(r.d)}</div></span>
  </button>`;
}

export function googleUrl(p) {
  const q = p.name ? `${p.name} ${mahName(p.mah)} ${districtOfMah(p.mah)}`.trim() : `${p.lat},${p.lon}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

function merchantBanner(pid) {
  const m = S.merchants.get(pid);
  const st = merchantStatus(pid);
  if (!m || !st) return '';
  const who = m.role === 'owner' ? 'sahibisin' : 'çalışanısın';
  if (st.active) {
    return `<div class="merch-banner"><span class="e">🏪</span><span>Bu dükkanın <b>${who}</b>. Stoklar doğru oldukça burada kazandığın XP <b>%${Math.round(st.bonus * 100)} fazla</b>.</span></div>`;
  }
  const pn = st.lostProduct ? productOf(st.lostProduct).name : 'bir ürün';
  return `<div class="merch-banner off"><span class="e">⏸️</span><span><b>Esnaf bonusu durdu.</b> “${esc(pn)}” için müşteri “yok” dedi. ${st.need} doğru stok güncellemesiyle geri gelir (<b>${st.streak}/${st.need}</b>).</span></div>`;
}

// ---------------- Dükkan ----------------
export function renderPlace(pid, { product } = {}) {
  const p = S.placeById.get(pid);
  if (!p) return;
  const c = catInfo(p.cat);
  const d = distTo(p);
  const offers = offersAt(pid).map((o) => ({ o, inf: offerInfo(o) })).sort((a, b) => (b.inf.score?.score || 0) - (a.inf.score?.score || 0) || b.inf.count - a.inf.count);
  const have = new Set(offers.map((x) => x.o.productId));
  const month = new Date().getMonth() + 1;
  const guesses = (PRODUCTS_BY_CAT[p.cat] || []).filter((id) => !have.has(id)).map((id) => PRODUCT_BY_ID[id]).filter(Boolean);
  if (product && !have.has(product) && !guesses.some((g) => g.id === product)) guesses.unshift(productOf(product));
  const closedReq = (S.placeReports.get(pid) || []).length;
  const src = [p.src & 1 ? 'OpenStreetMap' : '', p.src & 2 ? 'Overture/Foursquare' : '', p.user ? 'Lazım topluluğu' : ''].filter(Boolean).join(' + ');
  const focus = product ? productOf(product) : null;

  let h = `<div class="ph"><span class="ico">${c.icon}</span><div style="flex:1;min-width:0">
    <h2>${esc(placeLabel(p))}</h2><div class="sub">${esc(c.name)}${p.mah >= 0 ? ` · ${esc(mahName(p.mah))}` : ''}${d != null ? ` · ${fmtDist(d)}` : ''}</div>
    <div class="meta">${openPill(p)}${p.addr ? `<span class="pill">${esc(p.addr)}</span>` : ''}</div></div></div>
    <div class="place-acts">
      <button class="btn primary" data-nav>${ic('navigation')} Yol tarifi</button>
      <button class="btn" data-ar>${ic('scan-eye')} AR'da gör</button>
    </div>`;
  h += merchantBanner(pid);
  if (focus && !have.has(focus.id)) {
    h += `<div class="banner-demo warn" style="margin-top:16px">Burada <b>${esc(focus.name)}</b> olduğu tahmin ediliyor${inSeason(focus, month) ? '' : ' ama şu an mevsimi değil'}. Gidip görürsen aşağıdan ekle.</div>`;
  }
  h += `<div class="sec-title">Ürünler ve stok${offers.length ? ` (${offers.length})` : ''}</div>`;
  if (!offers.length) h += '<div class="muted" style="padding:4px 0 8px">Henüz kimse bu dükkandan ürün eklemedi.</div>';
  h += `<div class="stock-list">${offers.map(({ o, inf }) => {
    const pr = productOf(o.productId);
    const sc = inf.score?.score;
    return `<button class="res-card prod-row ${inf.fresh.cls === 'stale' ? 'dim' : ''}" data-offer="${esc(o.key)}">
      <span class="main"><div class="t1">${esc(pr.name)}</div>
        <div class="t3">${stockLine(inf)}</div>
        <div class="t3">${levelPill(inf)}${demoPill(o)}</div></span>
      <span class="side">${sc ? `<div class="score">${fmtNum(sc)}★</div><div class="dist">${inf.ratings} puan</div>` : '<div class="dist">puan yok</div>'}</span></button>`;
  }).join('')}</div>`;
  if (guesses.length) {
    h += `<div class="sec-title">Muhtemelen vardır</div><div class="legend">${guesses.slice(0, 10).map((g) =>
      `<button class="chip dashed" data-guess="${g.id}">${esc(g.name)}${inSeason(g, month) ? '' : ' · mevsimi değil'}</button>`).join('')}</div>
      <div class="hint" style="margin-top:10px">Gördüysen dokun, ekle. İlk ekleyen keşif bonusu alır.</div>`;
  }
  h += `<div class="foot-links">
    <button data-addprod>${ic('plus')} Burada başka bir ürün gördüm</button>
    <a href="${googleUrl(p)}" target="_blank" rel="noopener">${ic('external-link')} Google Haritalar'da aç</a>
    <button data-entrance>${ic('door-open')} ${S.entrances.has(pid) ? 'Giriş kapısı işaretli · değiştir' : 'Giriş kapısını işaretle'}</button>
    <button data-preport>${ic('flag')} Kapandı / burada yok${closedReq ? ` (${closedReq} bildirim)` : ''}</button>
    <span class="hint" style="padding-top:6px">Kaynak: ${esc(src || '—')}</span></div>`;
  const body = showSheet(h, 'half');
  $('[data-nav]', body).onclick = () => App.startNav(p);
  $('[data-ar]', body).onclick = () => App.openAR(p);
  $('[data-addprod]', body).onclick = () => App.openConfirm(pid, null);
  $$('[data-offer]', body).forEach((b) => (b.onclick = () => App.openOffer(b.dataset.offer)));
  $$('[data-guess]', body).forEach((b) => (b.onclick = () => App.openConfirm(pid, b.dataset.guess)));
  $('[data-entrance]', body).onclick = () => App.markEntrance(pid);
  $('[data-preport]', body).onclick = () => App.reportPlace(pid);
  highlightPlace(pid);
  App.selectedPlace = p;
  if (!App.lastResults) flyTo(p.lat, p.lon, 16.5);
  else fitTo([[p.lat, p.lon]]);
}

// ---------------- Ürün @ dükkan ----------------
export function renderOffer(key) {
  const o = S.offers.get(key);
  if (!o) return;
  const p = S.placeById.get(o.placeId);
  const pr = productOf(o.productId);
  const inf = offerInfo(o);
  const sc = inf.score;
  const d = distTo(p);
  const myRating = o.ratings.find((r) => r.u === 'me');
  const comments = [...o.ratings].sort((a, b) => b.t - a.t);
  const confirms = [...o.confirms].sort((a, b) => b.t - a.t);
  const stkCount = inf.stock?.count;
  const ss = stockState(inf);

  let h = `<button class="btn small ghost" data-back style="margin-bottom:14px">${ic('chevron-left')} ${esc(placeLabel(p))}</button>
    <div class="ph"><span class="ico">${catInfo(p.cat).icon}</span><div style="flex:1;min-width:0"><h2>${esc(pr.name)}</h2>
    <div class="sub">${esc(placeLabel(p))}${d != null ? ` · ${fmtDist(d)}` : ''}</div>
    <div class="meta">${levelPill(inf)}${openPill(p)}${demoPill(o)}</div></div></div>`;
  if (o.closed) h += '<div class="banner-demo bad" style="margin-top:14px">Bu ürün bildirimler sonrası kapatıldı.</div>';
  h += sc
    ? `<div class="big-score"><span class="n">${fmtNum(sc.score)}</span><div>${stars(sc.score)}<div class="muted" style="font-size:14px;margin-top:2px">${inf.ratings} değerlendirme${myRating ? ` · senin puanın ${fmtNum(myRating.r)}` : ''}</div></div></div>`
    : `<div class="big-score"><div><b>Henüz puan yok</b><div class="muted" style="font-size:14px;margin-top:2px">İlk puanı sen ver.</div></div></div>`;
  h += `<div class="stock-card ${ss.cls === 'out' ? 'out' : ss.cls === 'low' ? 'low' : ''}">
    <small>Stok durumu</small>
    <b><span class="stock-line ${ss.cls}">${esc(ss.text)}</span></b>
    ${inf.stock ? `<div class="hint" style="margin-top:6px">${esc(userOf(inf.stock.u).nick)} girdi${inf.stock.note ? ` · “${esc(inf.stock.note)}”` : ''}</div>` : ''}
    <div class="sc-btns">
      ${stkCount != null && stkCount > 0 ? `<button class="btn small" id="takeOne">−1 Aldım</button>` : ''}
      <button class="btn small" id="editStock">${ic('package')} Stok güncelle</button>
    </div>
  </div>`;
  h += `<div class="offer-acts">
    <button class="btn primary" data-rate>${ic('star')} ${myRating ? 'Puanını değiştir' : 'Puan ver'}</button>
    <button class="btn" data-confirm>${ic('check')} Hâlâ var</button></div>
    <div class="nav-mini"><button class="btn ghost small" data-nav>${ic('navigation')} Yol tarifi</button><button class="btn ghost small" data-ar>${ic('scan-eye')} AR'da gör</button></div>`;
  if (inf.photos.length) h += `<div class="sec-title">Fotoğraflar</div><div class="photos">${inf.photos.map((id) => (S.photos.get(id) ? `<img src="${S.photos.get(id)}" alt="">` : '')).join('')}</div>`;
  if (comments.length) {
    h += '<div class="sec-title">Değerlendirmeler</div>';
    h += comments.slice(0, 30).map((r) => `<div class="comment"><div class="who">${userLine(r.u)}<span style="margin-left:auto" class="muted">${timeAgo(r.t)}</span></div>
      <div class="txt">${stars(r.r)} <b>${fmtNum(r.r)}</b>${r.text ? `<br>${esc(r.text)}` : ''}</div>${r.photo && S.photos.get(r.photo) ? `<img src="${S.photos.get(r.photo)}">` : ''}</div>`).join('');
  }
  h += `<div class="sec-title">Son görenler (${inf.count})</div>`;
  h += confirms.slice(0, 6).map((cf) => `<div class="comment"><div class="who">${userLine(cf.u)}<span style="margin-left:auto" class="muted">${timeAgo(cf.t)}</span></div>
    ${cf.stock != null ? `<div class="txt">${cf.stock} adet gördü</div>` : ''}${cf.note ? `<div class="txt">“${esc(cf.note)}”</div>` : ''}${cf.photo && S.photos.get(cf.photo) ? `<img src="${S.photos.get(cf.photo)}">` : ''}</div>`).join('');
  h += `<div class="foot-links"><button data-report>${ic('flag')} Bu ürün artık burada yok${inf.reportsOpen ? ` (${inf.reportsOpen} bildirim)` : ''}</button></div>`;
  const body = showSheet(h, 'full');
  $('[data-back]', body).onclick = () => App.openPlace(p.id);
  $('[data-confirm]', body).onclick = () => App.openConfirm(p.id, o.productId);
  $('[data-rate]', body).onclick = () => App.openRate(p.id, o.productId);
  $('[data-nav]', body).onclick = () => App.startNav(p);
  $('[data-ar]', body).onclick = () => App.openAR(p);
  $('[data-report]', body).onclick = () => App.reportOffer(key);
  $('#editStock', body).onclick = () => openStockUpdate(p.id, o.productId, stkCount ?? null);
  const t1 = $('#takeOne', body);
  if (t1) t1.onclick = async () => {
    const nextCnt = Math.max(0, stkCount - 1);
    celebrate(await addEvent({ type: 'stock', placeId: p.id, productId: o.productId, name: pr.name, count: nextCnt, delta: -1, note: `${stkCount} kalmıştı, 1 tane aldım` }));
    toast(`Stok güncellendi: ${nextCnt} adet kaldı`);
    renderOffer(key);
  };
  highlightPlace(p.id);
  App.selectedPlace = p;
}

export { setSheet, avatar, userOf };
