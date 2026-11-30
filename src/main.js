import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-ext-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-ext-500.css';
import '@fontsource/onest/latin-600.css';
import '@fontsource/onest/latin-ext-600.css';
import '@fontsource/unbounded/latin-500.css';
import '@fontsource/unbounded/latin-ext-500.css';
import './styles.css';
import { App } from './app.js';
import { S, loadData, init, addNearbyHelp, onChange, myProgress, saveMe, saveSettings, syncLiveAround, allProducts } from './lib/state.js';
import { search, matchProducts } from './lib/search.js';
import { analyzeItem } from './lib/taxonomy.js';
import { esc, norm, matchScore } from './lib/text.js';
import { $, $$, html, icons, ic, toast, avatar, openPage, closeAllPages, syncPages, pageCount, goBack, consumePop } from './ui/dom.js';
import { initMap, updateMe, flyTo, clearResultMarkers, setHelpMarkers, setExtraMarkers, fitTo, refreshPlaces } from './ui/map.js';
import { initSheet, setSheet } from './ui/sheet.js';
import { renderHome } from './ui/home.js';
import { renderResults, renderPlace, renderOffer } from './ui/views.js';
import { openConfirm, openRate, reportOffer, reportPlace, markEntrance, addPlace } from './ui/forms.js';
import { openHelpTab, openHelpDetail, askHelp, simTick, visibleHelp, refreshHelpUi } from './ui/help.js';
import { openProfile } from './ui/profile.js';
import { openBoard } from './ui/board.js';
import { startNav, navOnPos, stopNav } from './ui/nav.js';
import { openAR, closeAR } from './ui/ar.js';
import { startCompass, onOrient, filterGpsFix } from './ui/sensors.js';

// ---- App fonksiyonları ----
App.runSearch = (q, { keepView = false } = {}) => {
  q = q.trim();
  if (!q) return;
  App.query = q;
  App.sheetView = 'results';
  $('#q').value = q;
  $('#qClear').hidden = false;
  $('#suggest').hidden = true;
  const from = S.pos ? [S.pos.lat, S.pos.lon] : mapCenter();
  const track = S.settings.trackFilter || 'all';
  const res = search(q, from, { sort: App.sort, openNow: App.openNow, track });
  App.focusProduct = res.products[0]?.id || null;
  saveSettings({ lastSearch: { q, t: Date.now(), count: res.results.length } }).catch(() => {});
  if (App.tab !== 'explore') setTab('explore', true);
  setHelpMarkers([], () => {});
  setExtraMarkers([]);
  renderResults(q, res);
  if (!keepView) {
    const pts = res.results.slice(0, 8).map((r) => [r.place.lat, r.place.lon]);
    if (S.pos) pts.push([S.pos.lat, S.pos.lon]);
    fitTo(pts);
  }
};
App.openPlace = (id, opts = {}) => {
  App.sheetView = 'place';
  if (opts.product) App.focusProduct = opts.product;
  if (App.tab !== 'explore') setTab('explore', true);
  renderPlace(id, opts);
};
App.openOffer = (key) => {
  App.sheetView = 'offer';
  const o = S.offers.get(key);
  if (o) App.focusProduct = o.productId;
  if (App.tab !== 'explore') setTab('explore', true);
  renderOffer(key);
};
App.openHelpDetail = openHelpDetail;
App.startNav = (p) => {
  if (App.tab !== 'explore') setTab('explore', true);
  startNav(p, { productId: App.focusProduct });
};
App.openAR = openAR;
App.openConfirm = openConfirm;
App.openRate = openRate;
App.reportOffer = reportOffer;
App.reportPlace = reportPlace;
App.markEntrance = markEntrance;
App.addPlace = addPlace;
App.askHelp = (t) => askHelp(t);
App.setTab = (t, silent = false) => setTab(t, silent);
App.syncTab = () => {
  if (switchingTab || pageCount()) return;
  if (App.tab === 'help' || App.tab === 'board' || App.tab === 'profile') {
    App.tab = 'home';
    applyTabVisual('home');
    renderHome();
  }
};
App.refreshTab = () => {
  updateHelpDot();
  refreshHelpUi();
  if (App.tab === 'home') renderHome();
};
App.updateMeBtn = updateMeBtn;

function mapCenter() {
  const c = App.map?.getCenter();
  return c ? [c.lat, c.lng] : S.center;
}

function applyTabVisual(t) {
  $('#app').dataset.tab = t;
  $$('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  const hv = $('#homeView');
  if (hv) hv.hidden = t !== 'home';
  if (t === 'explore') {
    setTimeout(() => App.map?.resize(), 30);
  }
}

let switchingTab = false;
function setTab(t, silent = false) {
  App.tab = t;
  applyTabVisual(t);
  switchingTab = true;
  try {
    closeAllPages();
  } finally {
    switchingTab = false;
  }
  if (silent) return;
  if (t === 'home') {
    setSheet('hidden');
    renderHome();
  } else if (t === 'explore') {
    setHelpMarkers([], () => {});
    setExtraMarkers([]);
    if (App.query) App.runSearch(App.query, { keepView: true });
    else setSheet('hidden');
  } else if (t === 'help') openHelpTab();
  else if (t === 'board') openBoard();
  else if (t === 'profile') openProfile();
}

function updateMeBtn() {
  html($('#meBtn'), avatar('me', 'md'));
}

function updateHelpDot() {
  const open = visibleHelp().filter((h) => h.u !== 'me' && h.status === 'open' && !h.answers.some((a) => a.u === 'me'));
  const mineNew = visibleHelp().some((h) => (h.u === 'me' || (h.waiterIds || []).includes('me')) && h.answers.some((a) => a.status === 'pending'));
  $('#helpDot').hidden = !(open.length || mineNew);
}

// ---- harita arama kutusu (altında kolay arama çipi yok) ----
function initSearch() {
  const q = $('#q');
  const sug = $('#suggest');
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    q.blur();
    App.runSearch(q.value);
  });
  q.addEventListener('input', () => {
    $('#qClear').hidden = !q.value;
    const qn = norm(q.value);
    if (qn.length < 2) {
      sug.hidden = true;
      return;
    }
    const items = matchProducts(q.value).map((x) => x.p).slice(0, 5);
    if (!items.length) {
      const loose = allProducts().map((p) => ({ p, s: matchScore(qn, norm(p.name)) })).filter((x) => x.s > 0.5).sort((a, b) => b.s - a.s).slice(0, 4).map((x) => x.p);
      items.push(...loose);
    }
    if (!items.length) {
      const tax = analyzeItem(q.value);
      sug.innerHTML = `<button data-s="${esc(q.value.trim())}">${ic('search')}<span>${esc(q.value.trim())}</span><small>${esc(tax.domainName)}</small></button>`;
    } else {
      sug.innerHTML = items.map((p) => `<button data-s="${esc(p.name)}">${ic('search')}<span>${esc(p.name)}</span><small>${p.learned ? 'topluluk' : 'ürün'}</small></button>`).join('');
    }
    icons(sug);
    sug.hidden = false;
    $$('[data-s]', sug).forEach((b) => (b.onclick = () => {
      q.blur();
      App.runSearch(b.dataset.s);
    }));
  });
  q.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 200));
  $('#qClear').onclick = () => {
    q.value = '';
    App.query = '';
    App.lastResults = null;
    $('#qClear').hidden = true;
    clearResultMarkers();
    setSheet('hidden');
  };
}

// ---- yüksek doğruluklu GPS & canlı dükkan senkronizasyonu ----
function initGeo() {
  if (!('geolocation' in navigator)) return toast('Bu cihazda konum servisi yok');
  let first = true;
  navigator.geolocation.watchPosition((p) => {
    S.pos = filterGpsFix(p.coords, Date.now());
    if (App.heading == null && S.pos.heading != null) App.heading = S.pos.heading;
    updateMe();
    if (first) {
      first = false;
      saveSettings({ lastPos: [+S.pos.lat.toFixed(4), +S.pos.lon.toFixed(4)] }).catch(() => {});
      flyTo(S.pos.lat, S.pos.lon, 15.5);
      addNearbyHelp(S.pos.lat, S.pos.lon);
      updateHelpDot();
      syncLiveAround(S.pos.lat, S.pos.lon, { updateArea: true }).then((r) => {
        if (r.added > 0) refreshPlaces();
        if (App.tab === 'home') renderHome();
      });
    }
    navOnPos();
  }, (err) => {
    if (first) toast(err.code === 1 ? 'Konum izni verilmedi. Haritadan istediğin bölgeyi gezebilirsin.' : 'Konum bekleniyor…', '', 3800);
  }, { enableHighAccuracy: true, maximumAge: 1500, timeout: 20000 });
}

// ---- karşılama ----
function onboarding() {
  if (S.settings.onboarded) return;
  const pg = openPage('Hoş geldin', `<div class="onb">
    <img class="onb-ic" src="./icons/icon-192.png" alt="Lazım" />
    <h2>Lazım</h2>
    <p>Dükkanı değil, <b>ürünü</b> ara. Çevrende nerede olduğunu, stoğunu ve en iyisini gör.</p></div>
    <div class="onb-step"><span class="n">1</span><div><b>Ürünü ara</b><span>Beyran, cıvata, mavi A4… Görenlerin bilgisiyle en yakın ve en iyi yer çıkar.</span></div></div>
    <div class="onb-step"><span class="n">2</span><div><b>Gördüğünü ekle, ürünü puanla</b><span>Puan dükkana değil ürüne verilir. Her katkı XP kazandırır.</span></div></div>
    <div class="onb-step"><span class="n">3</span><div><b>Bulamadığını sor</b><span>İstek aç, çevreyi bilenler yerini göstersin.</span></div></div>
    <div class="field" style="margin-top:18px"><label>Sana ne diyelim?</label><input id="onbNick" maxlength="24" placeholder="İsim ya da mahlas"></div>
    <button class="btn primary block" id="onbGo">Başla</button>`);
  $('#onbGo', pg).onclick = async () => {
    await saveMe({ nick: $('#onbNick', pg).value.trim() || 'Kaşif' });
    await saveSettings({ onboarded: true });
    updateMeBtn();
    startCompass(true);
    goBack();
    renderHome();
  };
}

// ---- açılış ----
async function boot() {
  try {
    await loadData();
  } catch (e) {
    console.warn('Türkiye veri dizini alınamadı, canlı harita kullanılacak', e);
  }
  await init();
  const start = S.settings.lastPos || S.center;
  S.center = start;
  try {
    await Promise.race([syncLiveAround(start[0], start[1], { radiusM: 2500 }), new Promise((r) => setTimeout(r, 5000))]);
  } catch { /* ağ yoksa harita yine açılır */ }
  initMap();
  initSheet();
  initSearch();
  icons();
  updateMeBtn();
  applyTabVisual('home');
  renderHome();
  initGeo();
  startCompass(false);
  onOrient(() => {
    if (!App.navActive) updateMe();
  });
  $$('#tabbar button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  $('#meBtn').onclick = () => setTab('profile');
  $('#fabLocate').onclick = () => {
    startCompass(true);
    if (S.pos) {
      flyTo(S.pos.lat, S.pos.lon, 16.5);
      syncLiveAround(S.pos.lat, S.pos.lon, { updateArea: true }).then((r) => {
        if (r.added > 0) refreshPlaces();
      });
    } else toast('Konum bekleniyor…');
  };
  $('#fabHelp').onclick = () => askHelp(App.query || '');
  window.addEventListener('popstate', (e) => {
    if (consumePop()) return;
    const st = e.state || {};
    if (App.arOpen && !st.ar) closeAR(true);
    syncPages(st.page || 0);
    if (!pageCount() && (App.tab === 'help' || App.tab === 'board' || App.tab === 'profile')) {
      App.tab = 'home';
      applyTabVisual('home');
      renderHome();
    }
  });
  let placesTimer = null;
  onChange(() => {
    updateMeBtn();
    updateHelpDot();
    if (App.tab === 'home') renderHome();
    clearTimeout(placesTimer);
    placesTimer = setTimeout(refreshPlaces, 400);
  });
  setInterval(simTick, 4000);
  updateHelpDot();
  $('#boot').classList.add('out');
  setTimeout(() => $('#boot').remove(), 500);
  onboarding();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  window.__lazim = { S, App };
  window.__mudavim = { S, App };
}

boot();

export { myProgress, refreshPlaces, openHelpDetail, stopNav };
