import { App } from '../app.js';
import { S, myProgress, saveMe, saveSettings, resetAll, adminQueue, addEvent, productOf, userOf, mahName, offerInfo, allProducts, merchantStatus } from '../lib/state.js';
import { BADGES, PRODUCT_TIERS, FOOD_TIERS, xpForLevel, frameOf, ADD_PLACE_LEVEL, ADD_PLACE_TRUST, MAX_LEVEL, XP } from '../lib/game.js';
import { MIN_OTHERS } from '../lib/engine.js';
import { squareAvatar } from '../lib/photo.js';
import { esc, fmtNum } from '../lib/text.js';
import { $, $$, ic, icons, openPage, toast, avatar, confirmBox, modal, goBack } from './dom.js';
import { placeLabel } from './views.js';
import { refreshPlaces } from './map.js';

export function profileHtml() {
  const p = myProgress();
  const st = p.stats;
  const me = S.me;
  const titles = [p.level.name, p.foodLevel.name, ...p.titles];
  const shown = titles.includes(me.title) ? me.title : p.titles[0] || p.level.name;
  const next = p.level.next;
  const merchants = [...S.merchants.entries()];

  return `<div class="prof">${avatar('me', 'lg')}
    <h2>${esc(me.nick || 'Yeni Kaşif')}</h2>
    <div class="title">${esc(shown)}</div>
    <div class="muted" style="margin-top:6px">Seviye <b>${p.level.n}</b> / ${MAX_LEVEL} · ${p.xp.toLocaleString('tr-TR')} XP</div></div>
    <div class="lvbar"><i style="width:${Math.round(p.level.prog * 100)}%"></i></div>
    <div class="muted" style="font-size:12.5px;text-align:center">${next ? `Seviye ${next.n} için <b>${p.level.remaining.toLocaleString('tr-TR')} XP</b> kaldı` : 'Efsanevi maksimum seviye!'}</div>

    <div class="trust-card">
      <div class="tc-top">
        <span>${ic('shield-check')} <b>Güvenilirlik Skoru</b></span>
        <b class="tc-val">${p.trust} / 100</b>
      </div>
      <div class="lvbar" style="height:8px;margin:7px 0 4px"><i style="width:${p.trust}%;background:linear-gradient(90deg,#0d9488,#16a34a)"></i></div>
      <small class="muted">Yeni dükkan eklemek için Sv.${ADD_PLACE_LEVEL} ve ${ADD_PLACE_TRUST}+ Güven gerekir. Fotoğraflı teyit, stok ve doğru çağrı çözümleriyle yükselir.</small>
    </div>

    <div class="dual-tracks">
      <div class="dt-card prod">
        <span class="dt-ic">🧭</span>
        <small>Ürün Avı</small>
        <b>Sv.${p.productLevel.n}</b>
        <span>${esc(p.productLevel.name)}</span>
      </div>
      <div class="dt-card food">
        <span class="dt-ic">🍽️</span>
        <small>Lezzet Avı</small>
        <b>Sv.${p.foodLevel.n}</b>
        <span>${esc(p.foodLevel.name)}</span>
      </div>
    </div>

    ${p.specialties.length ? `<div class="sec-title">Otomatik Uzmanlık Ünvanların</div>
      <div class="legend">${p.specialties.map((s) => `<span class="pill lv3">${s.icon} ${esc(s.title)} · %${s.share}</span>`).join('')}</div>` : ''}

    ${merchants.length ? `<div class="card" style="margin-top:12px">
      <b>🏪 Esnaf / Çalışan Kaydın</b>
      <div class="muted" style="font-size:13px;margin:4px 0 8px">${merchants.map(([, m]) => `${esc(m.placeName)} (${m.role === 'owner' ? 'Sahibi' : 'Çalışanı'})`).join(' · ')}</div>
      <label class="switch" style="border:0;padding:4px 0">
        <span>Profilimde göster<small>İsteğe bağlı: başkaları hangi dükkanda çalıştığını görsün mü?</small></span>
        <input type="checkbox" id="showWork" ${S.settings.showWorkOnProfile ? 'checked' : ''}>
      </label>
    </div>` : ''}

    <div class="stats">
      <div class="stat"><b>${st.helped || 0}</b><span>çözülen av</span></div>
      <div class="stat"><b>${st.confirms}</b><span>ürün teyidi</span></div>
      <div class="stat"><b>${st.stockUpdates || 0}</b><span>stok girişi</span></div>
      <div class="stat"><b>${st.rates}</b><span>puanlama</span></div>
      <div class="stat"><b>${st.places.size}</b><span>dükkan</span></div>
      <div class="stat"><b>${st.newPins}</b><span>ilk bulan</span></div>
    </div>

    <button class="btn block ghost" id="editMe">${ic('pencil')} İsim, fotoğraf ve görünen ünvan</button>

    <div class="sec-title">Rozetler (${p.badges.size}/${BADGES.length})</div>
    <div class="badges">${BADGES.map((b) => `<div class="badge ${p.badges.has(b.id) ? '' : 'locked'}"><span class="e">${b.icon}</span><b>${esc(b.name)}</b>${esc(b.desc)}</div>`).join('')}</div>

    <div class="sec-title">10 Seviyede Bir Açılan Rütbeler (Sv. 1–100)</div>
    <div class="card" style="padding:8px 12px">
      ${PRODUCT_TIERS.map((pt, idx) => {
        const ft = FOOD_TIERS[idx];
        const reqXp = xpForLevel(pt.lv);
        const cur = p.level.n >= pt.lv && (idx === PRODUCT_TIERS.length - 1 || p.level.n < PRODUCT_TIERS[idx + 1].lv);
        return `<div class="row" style="padding:8px 4px;${cur ? 'background:var(--brand-soft);border-radius:12px;padding-left:8px' : ''}">
          <span class="main">
            <div class="t1">Sv.${pt.lv} · 🧭 ${esc(pt.name)} / 🍽️ ${esc(ft.name)}</div>
            ${pt.unlock ? `<div class="t2">${esc(pt.unlock)}</div>` : ''}
          </span>
          <span class="side">${reqXp.toLocaleString('tr-TR')} XP</span>
        </div>`;
      }).join('')}
    </div>

    <div class="sec-title">XP nasıl kazanılır?</div>
    <div class="kv">
      <span>Ürün teyidi + stok</span><b>+${XP.confirm} (+${XP.stockUpdate} stok · +${XP.photo} foto)</b>
      <span>İlk bulan keşif bonusu</span><b>+${XP.newPin}</b>
      <span>Çağrı çözme</span><b>+50 XP → bekleyen × çarpan (100 kişide 240+ XP!)</b>
      <span>Esnaf / çalışan bonusu</span><b>Stoklar doğru oldukça +%10 XP · +15 Güven</b>
      <span>Yeni dükkan (Sv.${ADD_PLACE_LEVEL} + ${ADD_PLACE_TRUST} Güven)</span><b>+${XP.addPlace}</b>
    </div>

    <div style="margin-top:18px;display:grid;gap:8px">
      <button class="btn block" id="addPlace">${ic('plus')} Yeni dükkan ekle ${p.level.n < ADD_PLACE_LEVEL || p.trust < ADD_PLACE_TRUST ? `(Sv.${ADD_PLACE_LEVEL} · Güven ${ADD_PLACE_TRUST}+)` : ''}</button>
      <button class="btn block" id="demo">${ic('settings')} Demo araçları & yönetici</button>
    </div>`;
}

export function openProfile() {
  const pg = openPage('Profil', profileHtml(), { cls: 'over-tabs', onClose: () => App.syncTab?.() });
  wireProfile(pg);
  return pg;
}

function wireProfile(pg) {
  const sw = $('#showWork', pg);
  if (sw) sw.onchange = async (e) => {
    await saveSettings({ showWorkOnProfile: e.target.checked });
    toast(e.target.checked ? 'İş yeri bilgisi profilinde görünür' : 'İş yeri bilgisi profilinden gizlendi');
  };
  $('#editMe', pg).onclick = () => editMe(() => {
    $('.page-body', pg).innerHTML = profileHtml();
    icons(pg);
    wireProfile(pg);
  });
  $('#addPlace', pg).onclick = () => App.addPlace();
  $('#demo', pg).onclick = () => openDemoTools();
}

export function editMe(done) {
  const p = myProgress();
  const titles = [...new Set([p.level.name, p.foodLevel.name, ...p.titles])];
  let av = S.me.avatar;
  const pg = openPage('Profilini düzenle', `<div class="prof"><button id="avBtn">${avatar('me', 'lg')}</button><div class="muted" style="font-size:13px">Fotoğrafı değiştirmek için dokun</div></div>
    <div class="field"><label>İsim ya da mahlas</label><input id="nick" maxlength="24" value="${esc(S.me.nick || '')}" placeholder="ör. Şehir Kaşifi"></div>
    <div class="field"><label>Görünen ünvan</label><select id="title">${titles.map((t) => `<option ${t === S.me.title ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <div class="hint">10 seviyede bir ve uzmanlaştığın alanlarda yeni ünvanlar açılır.</div></div>
    <button class="btn primary block" id="save">Kaydet</button>`);
  $('#avBtn', pg).onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = async () => {
      if (!inp.files[0]) return;
      av = await squareAvatar(inp.files[0]);
      $('#avBtn', pg).innerHTML = `<span class="av lg ${frameOf(p.level.n)}"><img src="${av}"></span>`;
    };
    inp.click();
  };
  $('#save', pg).onclick = async () => {
    await saveMe({ nick: $('#nick', pg).value.trim(), title: $('#title', pg).value, avatar: av });
    goBack();
    toast('Profil kaydedildi');
    App.updateMeBtn();
    done?.();
  };
}

export function openDemoTools() {
  const q = adminQueue();
  const meta = S.meta || {};
  const pg = openPage('Demo araçları', `<div class="banner-demo">Bu bölüm test ve geliştirme içindir.</div>
    <label class="switch"><span>Simüle topluluk verisi<small>Gerçek dükkanların üstünde “demo” etiketli topluluk katkıları</small></span><input type="checkbox" id="sim" ${S.settings.sim ? 'checked' : ''}></label>
    <label class="switch"><span>Konum kontrolü (${S.settings.geofenceM} m)<small>Katkı ve stok için dükkanın 50 m yakınında olmak gereksin</small></span><input type="checkbox" id="geo" ${S.settings.geofence ? 'checked' : ''}></label>
    <label class="switch"><span>Sesli yönlendirme<small>Yol tarifinde Türkçe sesli komut</small></span><input type="checkbox" id="voice" ${S.settings.voice ? 'checked' : ''}></label>
    <div style="display:grid;gap:8px;margin:14px 0">
      <button class="btn block" id="lv5">${ic('sparkles')} Seviyemi 5 yap (dükkan eklemeyi test et)</button>
      <button class="btn block" id="admin">${ic('shield-check')} Yönetici onay kuyruğu (${q.length})</button>
      <button class="btn block" id="algo">${ic('eye')} Gizli puan algoritmasını gör</button>
      ${S.merchants.size ? `<button class="btn block" id="simNo">${ic('flag')} Esnaf testi: müşteri “yok” desin</button>` : ''}
      <button class="btn block danger" id="reset">${ic('rotate-ccw')} Bütün verilerimi sıfırla</button></div>
    <div class="sec-title">Canlı Veri & Kütüphane</div>
    <div class="kv">
      <span>Toplam dükkan</span><b>${S.places.length.toLocaleString('tr-TR')} (${S.liveCount} canlı eklendi)</b>
      <span>Ürün kütüphanesi</span><b>${allProducts().length} ürün (${S.learnedCatalog.size} öğrenilen)</b>
      <span>Mahalle</span><b>${S.mahalle.length}</b>
      <span>Veri tarihi</span><b>${esc((meta.generated || '').slice(0, 10))}</b>
    </div>`);
  const sw = (id, key, rebuild) => ($(`#${id}`, pg).onchange = async (e) => {
    await saveSettings({ [key]: e.target.checked }, rebuild);
    if (rebuild) { refreshPlaces(); App.refreshTab?.(); }
  });
  sw('sim', 'sim', true);
  sw('geo', 'geofence', false);
  sw('voice', 'voice', false);
  $('#lv5', pg).onclick = async () => {
    const need = xpForLevel(5);
    const cur = myProgress().xp;
    if (cur >= need) return toast('Zaten seviye 5 ve üstündesin');
    await saveMe({ bonusXp: (S.me.bonusXp || 0) + (need - cur) });
    toast('Demo: Seviye 5 oldun! (Dükkan eklemek için Güven 60+ de gerekir)');
  };
  $('#admin', pg).onclick = () => openAdmin();
  $('#algo', pg).onclick = () => openAlgo();
  const sn = $('#simNo', pg);
  if (sn) sn.onclick = async () => {
    // Esnafın stokta dediği bir ürüne simüle müşteri "yok" der -> %10 bonus durur
    for (const pid of S.merchants.keys()) {
      const o = [...S.offers.values()].find((x) => x.placeId === pid && !x.closed && (x.confirms.some((c) => c.u === 'me') || (x.stockLog || []).some((l) => l.u === 'me' && l.count > 0)));
      if (!o) continue;
      await addEvent({ type: 'simReport', key: o.key, u: 's7' });
      const st = merchantStatus(pid);
      return toast(st && !st.active ? `“${productOf(o.productId).name}” için “yok” geldi: esnaf bonusu durdu` : 'Bildirim eklendi');
    }
    toast('Önce esnafı olduğun dükkanda bir ürünün stoğunu gir');
  };
  $('#reset', pg).onclick = async () => {
    if (!(await confirmBox('Tüm katkıların, fotoğrafların ve profilin silinecek. Emin misin?', 'Sıfırla'))) return;
    await resetAll();
    location.reload();
  };
}

function openAdmin() {
  const render = () => {
    const q = adminQueue();
    if (!q.length) return `<div class="empty"><div class="big">✅</div>Onay bekleyen bildirim yok.<br><span class="muted" style="font-size:13px">Bir dükkana 5 “burada yok” bildirimi gelince buraya düşer, 6 bildirimde otomatik kapanır.</span></div>`;
    return q.map((x) => {
      if (x.kind === 'offer') {
        const p = S.placeById.get(x.o.placeId);
        return `<div class="card"><b>${esc(productOf(x.o.productId).name)}</b> @ ${esc(placeLabel(p))}<div class="muted" style="font-size:13px;margin:4px 0 10px">${x.inf.reportsOpen} “burada yok” bildirimi</div>
          <div style="display:flex;gap:8px"><button class="btn small primary" data-close="${esc(x.id)}" data-kind="offer">Pini kapat</button><button class="btn small" data-keep="${esc(x.id)}" data-kind="offer">Kalsın</button></div></div>`;
      }
      const p = S.placeById.get(x.id);
      return `<div class="card"><b>${esc(placeLabel(p))}</b> (dükkan${x.autoClosed ? ' · otomatik kapatıldı' : ''})<div class="muted" style="font-size:13px;margin:4px 0 10px">${x.reps.length} bildirim: ${x.reps.map((r) => r.kind).join(', ')}</div>
        <div style="display:flex;gap:8px"><button class="btn small primary" data-close="${esc(x.id)}" data-kind="place">Kapalı kalsın</button><button class="btn small" data-keep="${esc(x.id)}" data-kind="place">Yeniden aç</button></div></div>`;
    }).join('');
  };
  const pg = openPage('Onay kuyruğu', render());
  const wire = () => {
    $$('[data-close],[data-keep]', pg).forEach((b) => (b.onclick = async () => {
      await addEvent({ type: 'admin', kind: b.dataset.kind, id: b.dataset.close || b.dataset.keep, decision: b.dataset.close ? 'close' : 'keep' });
      refreshPlaces();
      $('.page-body', pg).innerHTML = render();
      wire();
      toast(b.dataset.close ? 'Kapatıldı' : 'Yeniden açıldı');
    }));
  };
  wire();
}

function openAlgo() {
  const sc = S.scores;
  const rows = [...sc.user.entries()].map(([u, v]) => ({ u, ...v, persona: userOf(u).persona || (u === 'me' ? 'sen' : '') })).sort((a, b) => b.weight - a.weight);
  const PN = { dengeli: 'dengeli', comert: 'cömert (+)', sert: 'sert (−)', rastgele: 'rastgele', hep5: 'hep 5 veren', sen: 'SEN' };
  const meRow = sc.user.get('me');
  const pg = openPage('Gizli puan algoritması', `<div class="banner-demo">Kullanıcılar bu ekranı görmez ve ağırlıklarının nasıl hesaplandığını bilmez.</div>
    <p style="line-height:1.5;font-size:14px">Her kullanıcının puanı, aynı ürünü puanlayan <b>diğerlerinin</b> ortalamasıyla karşılaştırılır (en az ${MIN_OTHERS} başka puan almış ürünlerde). Sapma düşülür ve tutarlı puan verenler daha yüksek ağırlık alır.</p>
    <div class="kv" style="margin-bottom:12px"><span>Genel ortalama</span><b>${fmtNum(sc.global, 2)}</b><span>Senin ağırlığın</span><b>${meRow ? `${fmtNum(meRow.weight, 2)} (${meRow.n} karşılaştırma)` : `henüz ölçülmedi`}</b></div>
    <table class="algo"><tr><th>Kullanıcı</th><th>Tip</th><th>Sapma</th><th>Ağırlık</th><th>n</th></tr>
    ${rows.map((r) => `<tr style="${r.u === 'me' ? 'background:var(--brand-soft)' : ''}"><td>${esc(userOf(r.u).nick)}</td><td>${PN[r.persona] || ''}</td><td>${r.bias >= 0 ? '+' : ''}${fmtNum(r.bias, 2)}</td><td><b>${fmtNum(r.weight, 2)}</b></td><td>${r.n}</td></tr>`).join('')}</table>`);
  return pg;
}

export { openAdmin, openAlgo, modal, mahName, offerInfo };
