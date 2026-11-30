import { App } from '../app.js';
import { S, addEvent, savePhoto, productOf, customProductId, myProgress, saveSettings, newId, nearestMah, allProducts } from '../lib/state.js';
import { CATEGORIES, catInfo, PRODUCT_BY_ID } from '../data/catalog.js';
import { analyzeItem } from '../lib/taxonomy.js';
import { BADGE_BY_ID, ADD_PLACE_LEVEL, ADD_PLACE_TRUST, PLACE_CLOSE_REPORTS, PLACE_AUTOCLOSE_REPORTS, LEVELS } from '../lib/game.js';
import { distance } from '../lib/geo.js';
import { esc, norm, matchScore, fmtDist, fmtNum } from '../lib/text.js';
import { pickPhoto } from '../lib/photo.js';
import { $, $$, ic, openPage, toast, modal, confirmBox, goBack } from './dom.js';
import { pickLocation, refreshPlaces, setHelpMarkers, setExtraMarkers } from './map.js';
import { setSheet } from './sheet.js';
import { placeLabel } from './views.js';

// ---- kutlama & esnaf tespiti kuyruğu ----
const cq = [];
let showing = false;
function nextCelebration() {
  const item = cq.shift();
  if (!item) { showing = false; return; }
  showing = true;
  if (typeof item === 'function') {
    item(() => setTimeout(nextCelebration, 150));
    return;
  }
  modal(`${item}<button class="btn primary block" data-close>Süper!</button>`, { onClose: () => setTimeout(nextCelebration, 150) });
}

export function celebrate(res) {
  if (!res) return;
  if (res.xp > 0) toast(`+${res.xp} XP`, 'xp');
  if (res.levelUp) {
    cq.push(`<div class="big">🎉</div><h3>Seviye ${res.levelUp.n}: ${esc(res.levelUp.name)}</h3><p>${res.levelUp.unlock ? esc(res.levelUp.unlock) : 'Keşif gücün artıyor!'}</p>`);
  }
  for (const b of res.newBadges || []) {
    const bd = BADGE_BY_ID[b];
    if (bd) cq.push(`<div class="big">${bd.icon}</div><h3>Yeni rozet: ${esc(bd.name)}</h3><p>${esc(bd.desc)}</p>`);
  }
  for (const t of res.newTitles || []) {
    cq.push(`<div class="big">👑</div><h3>Yeni ünvan kazandın</h3><p><b>${esc(t)}</b><br>Profilinden görünür ünvan olarak seçebilirsin.</p>`);
  }
  if (res.askMerchantPlaceId) {
    const pid = res.askMerchantPlaceId;
    const pl = S.placeById.get(pid);
    if (pl) {
      cq.push((done) => promptMerchantRole(pl, done));
    }
  }
  if (!showing && cq.length) setTimeout(nextCelebration, 320);
}

function promptMerchantRole(place, onDone) {
  const pname = placeLabel(place);
  const m = modal(`<div class="big">🏪</div>
    <h3>Esnaf / Çalışan Tespiti</h3>
    <p><b>${esc(pname)}</b> için sık sık ürün ve stok güncelliyorsun. Buranın sahibi veya çalışanı mısın?</p>
    <p style="font-size:12.5px">Doğrulanırsan <b>+15 Güven Skoru</b> alırsın; stokları doğru tuttuğun sürece bu dükkandaki katkılarında <b>%10 fazla XP</b> kazanırsın. Bir müşteri “yok” derse bonus durur, 3 doğru güncellemeyle geri gelir. Profilinde gösterip göstermemek sana kalmış.</p>
    <button class="btn primary block" data-role="owner">🏪 Evet, dükkan sahibiyim</button>
    <button class="btn block" data-role="staff" style="margin-top:8px">🧑‍🔧 Evet, burada çalışıyorum</button>
    <button class="btn ghost block" data-role="none" style="margin-top:8px">🧭 Hayır, sadece kaşifim</button>`, { onClose: onDone });
  $$('[data-role]', m.el).forEach((b) => (b.onclick = async () => {
    const role = b.dataset.role;
    m.close();
    await addEvent({ type: 'merchantClaim', placeId: place.id, placeName: pname, role });
    if (role !== 'none') toast(`🎉 ${pname} ${role === 'owner' ? 'sahibi' : 'çalışanı'} olarak eklendin! +15 Güven`);
  }));
}

// ---- 50 m konum kontrolü ----
export function nearEnough(place) {
  if (!S.settings.geofence) return true;
  if (!S.pos) {
    toast('Konumun alınamadı. Konum iznini aç ya da Profil → Demo araçlarından kontrolü kapat.');
    return false;
  }
  const d = distance(S.pos.lat, S.pos.lon, place.lat, place.lon);
  if (d <= S.settings.geofenceM + Math.min(30, S.pos.acc || 0)) return true;
  const m = modal(`<div class="big">📍</div><h3>Dükkanın yakınında olmalısın</h3>
    <p>Sahte bilgiyi önlemek için ürün ve stok girişi yalnızca dükkanın <b>${S.settings.geofenceM} m</b> yakınında yapılabilir. Şu an <b>${fmtDist(d)}</b> uzaktasın.</p>
    <button class="btn primary block" data-close>Tamam</button>
    <button class="btn block" id="gfOff" style="margin-top:8px">Demo: konum kontrolünü kapat</button>`);
  $('#gfOff', m.el).onclick = async () => {
    await saveSettings({ geofence: false });
    m.close();
    toast('Konum kontrolü kapatıldı (demo)');
  };
  return false;
}

// ---- kendi kendini güncelleyen ürün seçici ----
function productPicker(container, place, initial) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  wrap.innerHTML = `<label>Ürün</label>
    <input id="pp" placeholder="ör. Nivea deodorant, Yacht Türkiye dergisi, 12'lik cıvata" value="${esc(initial ? productOf(initial).name : '')}">
    <div class="hint" id="ppTax"></div>
    <div id="ppList"></div>`;
  container.prepend(wrap);
  const inp = $('#pp', wrap);
  const list = $('#ppList', wrap);
  const taxHint = $('#ppTax', wrap);
  let chosen = initial || null;

  const updateTax = (val) => {
    if (!val || val.trim().length < 2) { taxHint.textContent = ''; return; }
    const tax = analyzeItem(val, { productId: chosen, placeCat: place.cat });
    taxHint.innerHTML = `Kategori: <b>${tax.icon} ${tax.path.map(esc).join(' › ')}</b>`;
  };

  const render = () => {
    const qn = norm(inp.value);
    chosen = null;
    updateTax(inp.value);
    if (!qn) return (list.innerHTML = '');
    const scored = allProducts()
      .map((p) => ({ p, s: Math.max(...[p.name, ...(p.syn || [])].map((t) => matchScore(qn, norm(t)))) + (p.cats.includes(place.cat) ? 0.05 : 0) }))
      .filter((x) => x.s >= 0.58)
      .sort((a, b) => b.s - a.s)
      .slice(0, 5);
    const exact = scored.find((x) => norm(x.p.name) === qn);
    if (exact) chosen = exact.p.id;
    list.innerHTML = `<div class="ac-list">${scored.map((x) => `<button type="button" data-p="${x.p.id}">${esc(x.p.name)}</button>`).join('')}
      ${exact ? '' : `<button type="button" data-new>${ic('plus')} “${esc(inp.value.trim())}” yeni ürün olarak kütüphaneye ekle</button>`}</div>`;
    $$('[data-p]', list).forEach((b) => (b.onclick = () => {
      chosen = b.dataset.p;
      inp.value = productOf(chosen).name;
      list.innerHTML = '';
      updateTax(inp.value);
    }));
    const nb = $('[data-new]', list);
    if (nb) nb.onclick = () => {
      chosen = customProductId(inp.value.trim());
      list.innerHTML = '';
      updateTax(inp.value);
    };
  };
  inp.addEventListener('input', render);
  if (initial) updateTax(productOf(initial).name);

  return {
    get: () => {
      if (chosen) return { id: chosen, name: chosen.startsWith('c_') ? inp.value.trim() : productOf(chosen).name };
      const v = inp.value.trim();
      if (!v) return null;
      const hit = allProducts().find((p) => norm(p.name) === norm(v));
      return hit ? { id: hit.id, name: hit.name } : { id: customProductId(v), name: v };
    },
  };
}

function photoField(el) {
  let data = null;
  const btn = $('[data-photo]', el);
  btn.onclick = async () => {
    const d = await pickPhoto();
    if (!d) return;
    data = d;
    btn.innerHTML = `<img src="${d}" alt=""><span>Değiştirmek için dokun</span>`;
  };
  return () => data;
}

const PHOTO_HTML = (txt) => `<div class="field"><label>Fotoğraf <span class="muted" style="font-weight:400">(+8 XP · Güven artışı)</span></label>
  <button type="button" class="photo-drop" data-photo>${ic('camera')}<b>${txt}</b><span class="muted" style="font-size:12.5px">Raftaki fotoğraf diğer kaşiflere tam güven verir</span></button></div>`;

// ---- Burada var + Canlı Stok Girişi ----
export function openConfirm(placeId, productId) {
  const place = S.placeById.get(placeId);
  if (!place || !nearEnough(place)) return;
  const isMerch = S.merchants.has(placeId);
  const pg = openPage(isMerch ? 'Stok & Ürün Ekle (Esnaf)' : 'Burada var · Stok gir', `
    <div class="muted" style="margin-bottom:12px">${catInfo(place.cat).icon} ${esc(placeLabel(place))}${isMerch ? ' · <b style="color:var(--brand)">Esnaf: +%10 XP</b>' : ''}</div>
    <div id="pf"></div>
    <div class="field">
      <label>Güncel stok adedi <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label>
      <input id="stock" type="number" min="0" inputmode="numeric" placeholder="Kaç tane gördün? ör. 3">
      <div class="seg" style="margin-top:8px">
        ${[[1, '1 adet'], [2, '2 adet'], [3, '3 adet'], [5, '5 adet'], [10, '10+'], [0, 'Tükendi (0)']].map(([n, t]) => `<button type="button" data-qstk="${n}">${t}</button>`).join('')}
      </div>
    </div>
    <div class="field"><label>Not / çeşit <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label><input id="note" placeholder="ör. Kasa yanında 3 tane kalmıştı, Kasım sayısı"></div>
    <div class="field"><label>Fiyat <span class="muted" style="font-weight:400">(isteğe bağlı)</span></label><input id="price" inputmode="decimal" placeholder="ör. 185 TL"></div>
    ${PHOTO_HTML('Rafın / ürünün fotoğrafını çek')}
    <div class="err" id="err" hidden></div>
    <button class="btn primary block" id="go">${ic('check')} Kaydet · Burada var</button>`);
  const picker = productPicker($('#pf', pg), place, productId);
  const getPhoto = photoField(pg);
  $$('[data-qstk]', pg).forEach((b) => (b.onclick = () => ($('#stock', pg).value = b.dataset.qstk)));
  $('#go', pg).onclick = async () => {
    const pr = picker.get();
    if (!pr) {
      $('#err', pg).hidden = false;
      $('#err', pg).textContent = 'Önce ürünü yaz.';
      return;
    }
    const ph = getPhoto();
    const photo = ph ? await savePhoto(ph) : null;
    const stkRaw = $('#stock', pg).value.trim();
    const stock = stkRaw === '' ? null : Math.max(0, Number(stkRaw));
    const res = await addEvent({ type: 'confirm', placeId, productId: pr.id, name: pr.name, stock, note: $('#note', pg).value.trim(), price: $('#price', pg).value.trim(), photo });
    goBack();
    celebrate(res);
    setTimeout(() => App.openOffer(`${placeId}|${pr.id}`), 240);
  };
}

// ---- Hızlı Stok Güncelleme ("2 kalmıştı, 1 aldım -> 1 kaldı") ----
export function openStockUpdate(placeId, productId, currentStock = null) {
  const place = S.placeById.get(placeId);
  if (!place || !nearEnough(place)) return;
  const pr = productOf(productId);
  const suggested = currentStock != null && currentStock > 0 ? currentStock - 1 : 1;
  const m = modal(`<div class="big">📦</div>
    <h3>Stok Güncelle</h3>
    <p><b>${esc(pr.name)}</b> @ ${esc(placeLabel(place))}${currentStock != null ? `<br>Son kayıt: <b>${currentStock} adet</b>` : ''}</p>
    <div class="field" style="text-align:left">
      <label>Şu an kaç adet kaldı?</label>
      <input id="newStk" type="number" min="0" inputmode="numeric" value="${suggested}" />
      <div class="seg" style="margin-top:8px;justify-content:center">
        ${[0, 1, 2, 3, 5, 10].map((n) => `<button type="button" data-sn="${n}">${n === 0 ? 'Bitti (0)' : n === 10 ? '10+' : n}</button>`).join('')}
      </div>
    </div>
    <div class="field" style="text-align:left">
      <input id="stkNote" placeholder="ör. 2 kalmıştı 1 tanesini ben aldım" />
    </div>
    <button class="btn primary block" id="saveStk">Stoku Kaydet (+6 XP)</button>
    <button class="btn ghost block" data-close style="margin-top:8px">Vazgeç</button>`);
  $$('[data-sn]', m.el).forEach((b) => (b.onclick = () => ($('#newStk', m.el).value = b.dataset.sn)));
  $('#saveStk', m.el).onclick = async () => {
    const cnt = Math.max(0, Number($('#newStk', m.el).value || 0));
    const note = $('#stkNote', m.el).value.trim() || (currentStock != null && cnt < currentStock ? `${currentStock} kalmıştı, ${cnt} kaldı` : `${cnt} adet stokta`);
    m.close();
    const res = await addEvent({ type: 'stock', placeId, productId, name: pr.name, count: cnt, delta: currentStock != null ? cnt - currentStock : null, note });
    celebrate(res);
    toast(cnt === 0 ? 'Stok tükendi olarak güncellendi' : `Güncel stok: ${cnt} adet`);
    App.openOffer(`${placeId}|${productId}`);
  };
}

// ---- Puanla ----
export function openRate(placeId, productId) {
  const place = S.placeById.get(placeId);
  if (!place || !nearEnough(place)) return;
  const existing = productId ? S.offers.get(`${placeId}|${productId}`)?.ratings.find((r) => r.u === 'me') : null;
  let val = existing?.r || 0;
  const pg = openPage('Puanla', `<div class="muted" style="margin-bottom:12px">${catInfo(place.cat).icon} ${esc(placeLabel(place))}</div>
    <div id="pf"></div>
    <div class="field"><label>Puanın</label><div class="rate-stars" id="rs">${[1, 2, 3, 4, 5].map(() => '<span>★<span class="f">★</span></span>').join('')}</div>
      <div class="rate-val" id="rv"></div><div class="hint" style="text-align:center">Yarım puan için yıldızın soluna dokun</div></div>
    <div class="field"><label>Yorum</label><textarea id="txt" rows="3" placeholder="Nasıldı? Kalite, tazelik, stok çeşitliliği, fiyat…">${esc(existing?.text || '')}</textarea></div>
    ${PHOTO_HTML('Fotoğraf ekle')}
    <div class="err" id="err" hidden></div>
    <button class="btn primary block" id="go">${ic('star')} Puanı kaydet</button>`);
  const picker = productPicker($('#pf', pg), place, productId);
  const getPhoto = photoField(pg);
  const rs = $('#rs', pg);
  const paint = () => {
    $$('#rs > span', pg).forEach((s, i) => {
      const f = Math.max(0, Math.min(1, val - i));
      s.querySelector('.f').style.width = `${f * 100}%`;
    });
    $('#rv', pg).textContent = val ? `${fmtNum(val)} / 5` : 'Dokunarak puan ver';
  };
  const setFrom = (x) => {
    const r = rs.getBoundingClientRect();
    const v = Math.ceil(((x - r.left) / r.width) * 10) / 2;
    val = Math.max(0.5, Math.min(5, v));
    paint();
  };
  rs.addEventListener('pointerdown', (e) => { setFrom(e.clientX); rs.setPointerCapture(e.pointerId); });
  rs.addEventListener('pointermove', (e) => e.buttons && setFrom(e.clientX));
  paint();
  $('#go', pg).onclick = async () => {
    const pr = picker.get();
    const err = $('#err', pg);
    err.hidden = false;
    if (!pr) return (err.textContent = 'Önce ürünü yaz.');
    if (!val) return (err.textContent = 'Yıldızlara dokunarak puan ver.');
    const ph = getPhoto();
    const photo = ph ? await savePhoto(ph) : null;
    const res = await addEvent({ type: 'rate', placeId, productId: pr.id, name: pr.name, r: val, text: $('#txt', pg).value.trim(), photo });
    goBack();
    celebrate(res);
    setTimeout(() => App.openOffer(`${placeId}|${pr.id}`), 240);
  };
}

// ---- Bildirimler (5-6 şikayetle dükkan kapatma) ----
export async function reportOffer(key) {
  const o = S.offers.get(key);
  if (!o) return;
  if (o.reports.some((r) => r.u === 'me' && r.t > Date.now() - 86400000)) return toast('Bunu zaten bildirdin');
  if (!(await confirmBox(`${productOf(o.productId).name} artık burada yok mu? 3 kişi bildirince pin kapatılır.`, 'Evet, yok'))) return;
  const res = await addEvent({ type: 'reportOffer', key });
  celebrate(res);
  App.openOffer(key);
}

export function reportPlace(pid) {
  const m = modal(`<h3>Ne oldu?</h3>
    <p>${PLACE_CLOSE_REPORTS} farklı kullanıcı bildirince incelemeye düşer, ${PLACE_AUTOCLOSE_REPORTS} bildirimde dükkan otomatik kapanır.</p>
    ${[['kapandi', 'Dükkan kapandı'], ['tasindi', 'Başka yere taşındı'], ['yok', 'Burada böyle bir dükkan yok']].map(([k, t]) => `<button class="btn block" data-k="${k}" style="margin-top:8px">${t}</button>`).join('')}
    <button class="btn ghost block" data-close style="margin-top:8px">Vazgeç</button>`);
  $$('[data-k]', m.el).forEach((b) => (b.onclick = async () => {
    m.close();
    const res = await addEvent({ type: 'reportPlace', placeId: pid, kind: b.dataset.k });
    celebrate(res);
    refreshPlaces();
    toast(S.closedPlaces.has(pid) ? 'Yeterli bildirime ulaşıldı; dükkan kapatıldı.' : 'Bildirimin alındı, teşekkürler');
    if (!S.closedPlaces.has(pid)) App.openPlace(pid);
    else setSheet('hidden');
  }));
}

export async function markEntrance(pid) {
  const p = S.placeById.get(pid);
  App.setTab('explore', true);
  App.map.flyTo({ center: [p.lon, p.lat], zoom: 19 });
  const loc = await pickLocation('Haritayı kaydırıp 📍 işaretini dükkanın giriş kapısına getir', 'Giriş burası');
  if (!loc) return App.openPlace(pid);
  if (distance(loc.lat, loc.lon, p.lat, p.lon) > 120) {
    toast('Giriş noktası dükkana çok uzak');
    return App.openPlace(pid);
  }
  const res = await addEvent({ type: 'entrance', placeId: pid, lat: loc.lat, lon: loc.lon });
  celebrate(res);
  App.openPlace(pid);
}

// ---- Dükkan ekle (Seviye 5 + Güven Skoru >= 60 kilidi!) ----
export async function addPlace() {
  const p = myProgress();
  const lvOk = p.level.n >= ADD_PLACE_LEVEL;
  const trOk = p.trust >= ADD_PLACE_TRUST;
  if (!lvOk || !trOk) {
    const need = LEVELS.find((l) => l.n === ADD_PLACE_LEVEL);
    modal(`<div class="big">🔒</div><h3>Dükkan ekleme kilitli</h3>
      <p>Sahte mekanları önlemek için yeni dükkan eklerken <b>hem seviye hem güvenilirlik skoru</b> şartı aranır:</p>
      <div class="gate-list">
        <div class="${lvOk ? 'ok' : ''}">${lvOk ? '✅' : '⏳'} Seviye ${ADD_PLACE_LEVEL} (${need.xp} XP) — <b>Şu an Sv.${p.level.n}</b></div>
        <div class="${trOk ? 'ok' : ''}">${trOk ? '✅' : '⏳'} Güven Skoru ${ADD_PLACE_TRUST}+ — <b>Şu an ${p.trust}/100</b></div>
      </div>
      <p style="font-size:12.5px">Çağrı çözerek, fotoğraflı teyit ve doğru stok girerek güven skorunu yükseltebilirsin.</p>
      <button class="btn primary block" data-close>Tamam</button>`);
    return;
  }
  App.setTab('explore', true);
  setHelpMarkers([], () => {});
  setExtraMarkers([]);
  setSheet('hidden');
  const loc = await pickLocation('Haritayı kaydırıp 📍 işaretini yeni dükkanın üstüne getir', 'Konum bu');
  if (!loc) return;
  const opts = Object.entries(CATEGORIES).sort((a, b) => a[1].name.localeCompare(b[1].name, 'tr')).map(([k, c]) => `<option value="${k}">${c.icon} ${esc(c.name)}</option>`).join('');
  const pg = openPage('Yeni Dükkan Ekle', `<div class="field"><label>Dükkanın adı</label><input id="nm" placeholder="ör. Yıldız Kırtasiye"></div>
    <div class="field"><label>Türü</label><select id="cat">${opts}</select></div>
    <div class="err" id="err" hidden></div><button class="btn primary block" id="go">${ic('plus')} Dükkanı ekle (+30 XP)</button>
    <p class="muted" style="font-size:12.5px">Yeni dükkan eklendiğinde haritada canlı görünür; 5-6 olumsuz bildirim alırsa kapanır.</p>`);
  $('#go', pg).onclick = async () => {
    const name = $('#nm', pg).value.trim();
    if (name.length < 2) {
      $('#err', pg).hidden = false;
      $('#err', pg).textContent = 'Dükkanın adını yaz.';
      return;
    }
    const place = { id: newId('u'), name, cat: $('#cat', pg).value, lat: +loc.lat.toFixed(6), lon: +loc.lon.toFixed(6), mah: nearestMah(loc.lat, loc.lon), addr: '', hours: '', src: 4 };
    const res = await addEvent({ type: 'addPlace', place });
    goBack();
    refreshPlaces();
    celebrate(res);
    setTimeout(() => App.openPlace(place.id), 280);
  };
}

export { PRODUCT_BY_ID };
