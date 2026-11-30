// Lazım — Liderlik Panosu & Çevrenin Meşhurları
// Kapsamlar: Mahallem · Semtim (yakın mahalle kümesi) · İlim · Türkiye Geneli
// Çift kulvar: Ürün Avı / Lezzet Avı + Çevrenin Meşhur Yiyecekleri + Popüler Ürün & Mekânlar.
import { App } from '../app.js';
import { S, progressOf, userOf, nearestMah, mahName, districtOfMah, offerInfo, storeScore, productOf, GLOBAL_LEGENDS } from '../lib/state.js';
import { BADGES } from '../lib/game.js';
import { catInfo, CATEGORIES, isFoodProduct } from '../data/catalog.js';
import { distance } from '../lib/geo.js';
import { esc, daDe, fmtNum, fmtDist } from '../lib/text.js';
import { $, $$, ic, icons, openPage, avatar, modal, goBack } from './dom.js';
import { placeLabel } from './views.js';

const B = {
  scope: 'mah', // 'mah' | 'semt' | 'il' | 'global'
  track: 'all', // 'all' | 'product' | 'food'
};

function here() {
  return S.pos ? [S.pos.lat, S.pos.lon] : S.center;
}

function areaContext() {
  const [lat, lon] = here();
  const mah = nearestMah(lat, lon);
  const mahLabel = mah >= 0 ? mahName(mah) : S.liveArea?.mah || 'Yakın Çevren';
  const distIdx = mah >= 0 ? S.mahalle[mah]?.[3] ?? -1 : -1;
  const distName = distIdx >= 0 ? S.districts[distIdx] : S.liveArea?.district || 'Semtin';
  const province = S.liveArea?.province || 'Kocaeli';

  // Semt: bulunduğun mahallenin ~3.5 km çevresindeki komşu mahalleler kümesi
  const semtMahs = new Set();
  if (mah >= 0) semtMahs.add(mah);
  S.mahalle.forEach((m, i) => {
    if (distance(lat, lon, m[1], m[2]) <= 3500 || (distIdx >= 0 && m[3] === distIdx)) semtMahs.add(i);
  });

  return { lat, lon, mah, mahLabel, distIdx, distName, province, semtMahs };
}

function rankedUsers(ctx) {
  const pickXp = (p) => (B.track === 'food' ? p.stats.foodXp || p.foodLevel.xp : B.track === 'product' ? p.stats.productXp || p.productLevel.xp : p.xp);

  if (B.scope === 'global') {
    const ids = new Set([...GLOBAL_LEGENDS.map((g) => g.id), 'me']);
    for (const [u] of S.stats) ids.add(u);
    return [...ids]
      .map((u) => {
        const p = progressOf(u);
        const g = GLOBAL_LEGENDS.find((x) => x.id === u);
        const xp = B.track === 'food' ? (g?.foodXp ?? p.stats.foodXp) : B.track === 'product' ? (g?.productXp ?? p.stats.productXp) : p.xp;
        return { u, xp, p, sub: g ? `${g.city} · ${g.district}` : ctx.province };
      })
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 15);
  }

  const out = [];
  for (const [u, st] of S.stats) {
    let localAct = 0;
    if (B.scope === 'mah') {
      localAct = ctx.mah >= 0 ? (st.perMah.get(ctx.mah) || 0) : st.confirms + st.rates;
    } else if (B.scope === 'semt') {
      for (const m of ctx.semtMahs) localAct += st.perMah.get(m) || 0;
    } else {
      // il geneli: tüm bölge
      for (const c of st.perMah.values()) localAct += c;
      if (u === 'me') localAct = Math.max(localAct, 1);
    }
    if (localAct <= 0 && u !== 'me') continue;
    const p = progressOf(u);
    const xp = pickXp(p);
    const rankScore = B.scope === 'il' ? xp : localAct * 25 + Math.round(xp * 0.08);
    out.push({ u, xp, rankScore, p, sub: B.scope === 'il' ? ctx.province : ctx.distName });
  }
  out.sort((a, b) => b.rankScore - a.rankScore || b.xp - a.xp);
  return out.slice(0, 15);
}

function localHighlights(ctx) {
  const rad = B.scope === 'mah' ? 1800 : B.scope === 'semt' ? 4000 : 14000;
  const foodMap = new Map();
  const prodMap = new Map();
  const placeMap = new Map();

  for (const o of S.offers.values()) {
    if (o.closed) continue;
    const pl = S.placeById.get(o.placeId);
    if (!pl || S.closedPlaces.has(pl.id)) continue;
    const d = distance(ctx.lat, ctx.lon, pl.lat, pl.lon);
    if (B.scope === 'mah' && pl.mah !== ctx.mah && d > rad) continue;
    if (B.scope === 'semt' && !ctx.semtMahs.has(pl.mah) && d > rad) continue;

    const inf = offerInfo(o);
    const pr = productOf(o.productId);
    const sc = inf.score?.score || 0;
    const food = isFoodProduct(pr) || !!CATEGORIES[pl.cat]?.food;
    const w = inf.count + inf.ratings * 2.5 + (sc ? sc * 6 : 0);

    if (food && (sc >= 3.8 || inf.ratings >= 2 || inf.count >= 5)) {
      const cur = foodMap.get(pr.id) || { product: pr, icon: catInfo(pr.cats?.[0] || pl.cat).icon, bestPlace: pl, bestScore: sc, sumScore: 0, nScore: 0, places: 0, confirms: 0, pop: 0 };
      cur.places++;
      cur.confirms += inf.count;
      if (sc) { cur.sumScore += sc; cur.nScore++; }
      if (sc > cur.bestScore) { cur.bestScore = sc; cur.bestPlace = pl; }
      cur.pop += w;
      foodMap.set(pr.id, cur);
    } else if (!food) {
      const cur = prodMap.get(pr.id) || { product: pr, icon: catInfo(pr.cats?.[0] || pl.cat).icon, places: 0, confirms: 0, pop: 0 };
      cur.places++;
      cur.confirms += inf.count;
      cur.pop += w;
      prodMap.set(pr.id, cur);
    }

    const pCur = placeMap.get(pl.id) || { place: pl, d, confirms: 0, offers: [], pop: 0 };
    pCur.confirms += inf.count;
    pCur.offers.push({ name: pr.name, count: inf.count });
    pCur.pop += w;
    placeMap.set(pl.id, pCur);
  }

  const famousFoods = [...foodMap.values()]
    .map((x) => ({ ...x, avgScore: x.nScore ? x.sumScore / x.nScore : x.bestScore || null }))
    .sort((a, b) => (b.avgScore || 0) * 35 + b.pop - ((a.avgScore || 0) * 35 + a.pop))
    .slice(0, 6);

  const popularProducts = [...prodMap.values()].sort((a, b) => b.pop - a.pop).slice(0, 6);

  const popularPlaces = [...placeMap.values()]
    .map((x) => {
      const ss = storeScore(x.place.id);
      return {
        ...x,
        score: ss?.score || null,
        topProducts: x.offers.sort((a, b) => b.count - a.count).slice(0, 2).map((o) => o.name),
        rank: x.pop + (ss ? ss.score * 16 : 0),
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 6);

  return { famousFoods, popularProducts, popularPlaces };
}

const TINTS = ['tint-orange', 'tint-teal', 'tint-violet', 'tint-rose', 'tint-amber', 'tint-sky'];

export function boardHtml() {
  const ctx = areaContext();
  const rows = rankedUsers(ctx);
  const { famousFoods, popularProducts, popularPlaces } = localHighlights(ctx);

  const scopeTitles = {
    mah: ctx.mahLabel,
    semt: `${ctx.distName} Semti`,
    il: `${ctx.province} Geneli`,
    global: 'Türkiye Geneli',
  };

  const levelForTrack = (p) => (B.track === 'food' ? p.foodLevel : B.track === 'product' ? p.productLevel : p.level);

  const podiumCard = (r, rank) => {
    const u = userOf(r.u);
    const lv = levelForTrack(r.p);
    const medal = rank === 1 ? '👑' : rank === 2 ? '🥈' : '🥉';
    const cls = rank === 1 ? 'p1' : rank === 2 ? 'p2' : 'p3';
    const spec = r.p.specialties?.[0]?.title;
    return `<button class="podium-card ${cls} ${r.u === 'me' ? 'is-me' : ''}" data-u="${r.u}">
      <span class="p-medal">${medal}</span>
      ${avatar(r.u, rank === 1 ? 'md' : '')}
      <div class="p-nick">${esc(u.nick)}</div>
      <div class="p-lv">Sv.${lv.n} · ${esc(spec || lv.name)}</div>
      <div class="p-score">${r.xp.toLocaleString('tr-TR')} XP</div>
    </button>`;
  };

  const userRow = (r, i) => {
    const u = userOf(r.u);
    const lv = levelForTrack(r.p);
    const spec = r.p.specialties?.[0];
    const rankCls = i === 0 ? 'rk1' : i === 1 ? 'rk2' : i === 2 ? 'rk3' : '';
    return `<button class="board-row ${r.u === 'me' ? 'is-me' : ''}" data-u="${r.u}">
      <span class="rk ${rankCls}">${i + 1}</span>
      ${avatar(r.u, 'md')}
      <span class="main">
        <div class="t1">${esc(u.nick)} <span class="lv-chip">Sv.${lv.n}</span></div>
        <div class="t2">${esc(lv.name)} · ${r.p.stats.helped || 0} yardım · 🛡️ ${r.p.trust}</div>
        ${spec ? `<div class="crown-tag">${spec.icon || '⭐'} ${esc(spec.title)} · ${esc(r.sub)}</div>` : `<div class="t2">${esc(r.sub)}</div>`}
      </span>
      <span class="board-pts"><b>${r.xp.toLocaleString('tr-TR')}</b><small>XP</small></span>
    </button>`;
  };

  const podiumHtml = rows.length >= 3 ? `<div class="podium">${podiumCard(rows[1], 2)}${podiumCard(rows[0], 1)}${podiumCard(rows[2], 3)}</div>` : '';
  const restRows = rows.length >= 3 ? rows.slice(3, 15) : rows;

  return `<div class="board-hero">
      <div class="bh-top">
        <span class="bh-badge">${ic('trophy')} Lazım Liderlik Panosu</span>
        <span class="bh-dist">${ic('globe')} ${esc(scopeTitles[B.scope])}</span>
      </div>
      <h2>${esc(scopeTitles[B.scope])}</h2>

      <div class="scope-tabs">
        <button class="${B.scope === 'mah' ? 'on' : ''}" data-scope="mah">Mahallem</button>
        <button class="${B.scope === 'semt' ? 'on' : ''}" data-scope="semt">Semtim</button>
        <button class="${B.scope === 'il' ? 'on' : ''}" data-scope="il">İlim</button>
        <button class="${B.scope === 'global' ? 'on' : ''}" data-scope="global">Türkiye</button>
      </div>

      <div class="track-mini">
        <button class="${B.track === 'all' ? 'on' : ''}" data-btrack="all">✨ Genel</button>
        <button class="${B.track === 'product' ? 'on' : ''}" data-btrack="product">🧭 Ürün Avı</button>
        <button class="${B.track === 'food' ? 'on' : ''}" data-btrack="food">🍽️ Lezzet Avı</button>
      </div>
    </div>

    <div class="sec-head">
      <span class="sec-ico amber">${ic('crown')}</span>
      <div>
        <div class="sec-h">Zirvedeki Avcılar</div>
        <div class="sec-sub">${esc(scopeTitles[B.scope])} · En yüksek XP & seviye</div>
      </div>
    </div>
    ${podiumHtml}
    ${restRows.length ? `<div class="board-list">${restRows.map((r, i) => userRow(r, rows.length >= 3 ? i + 3 : i)).join('')}</div>` : '<div class="card muted">Bu bölgede ilk lider sen ol!</div>'}

    <div class="sec-head">
      <span class="sec-ico orange">${ic('flame')}</span>
      <div>
        <div class="sec-h">Çevrenin Meşhurları</div>
        <div class="sec-sub">“Bu semtin nesi meşhur?” — en yüksek puanlı lokal lezzetler</div>
      </div>
    </div>
    ${famousFoods.length
      ? `<div class="pop-prod-grid">${famousFoods.map((x, i) => `
          <button class="pop-prod ${TINTS[i % TINTS.length]}" data-prod="${esc(x.product.name)}">
            <div class="pp-top">
              <span class="pp-ico">${x.icon}</span>
              ${x.avgScore ? `<span class="pp-star">★ ${fmtNum(x.avgScore)}</span>` : `<span class="pp-star soft">${x.confirms} teyit</span>`}
            </div>
            <span class="fame-tag">Semtin Meşhuru</span>
            <div class="pp-name">${esc(x.product.name)}</div>
            <div class="pp-meta">${esc(placeLabel(x.bestPlace))} · ${x.places} yer</div>
          </button>`).join('')}</div>`
      : '<div class="card muted">Bu çevrede puanlanmış lezzetler geldikçe burada öne çıkacak.</div>'}

    ${popularProducts.length ? `
      <div class="sec-head">
        <span class="sec-ico violet">${ic('package')}</span>
        <div>
          <div class="sec-h">En Çok Aranan Ürünler</div>
          <div class="sec-sub">Çevrede en fazla teyit ve stok kaydı alan ürünler</div>
        </div>
      </div>
      <div class="pop-prod-grid">${popularProducts.map((x, i) => `
        <button class="pop-prod ${TINTS[(i + 2) % TINTS.length]}" data-prod="${esc(x.product.name)}">
          <div class="pp-top">
            <span class="pp-ico">${x.icon}</span>
            <span class="pp-star soft">${x.confirms} teyit</span>
          </div>
          <div class="pp-name">${esc(x.product.name)}</div>
          <div class="pp-meta">${x.places} dükkan</div>
        </button>`).join('')}</div>` : ''}

    ${popularPlaces.length ? `
      <div class="sec-head">
        <span class="sec-ico teal">${ic('trending-up')}</span>
        <div>
          <div class="sec-h">Öne Çıkan Mekânlar</div>
          <div class="sec-sub">Yüksek puan ve canlı stok alan yerel yerler</div>
        </div>
      </div>
      <div class="pop-place-list">${popularPlaces.map((x, i) => {
        const c = catInfo(x.place.cat);
        return `<button class="pop-place-card" data-p="${esc(x.place.id)}">
          <span class="ppl-rank">${i + 1}</span>
          <span class="ppl-ico">${c.icon}</span>
          <span class="main">
            <div class="t1">${esc(placeLabel(x.place))}</div>
            <div class="t2">${esc(c.name)} · ${fmtDist(x.d)}</div>
            ${x.topProducts.length ? `<div class="ppl-tags">${x.topProducts.map((n) => `<span>${esc(n)}</span>`).join('')}</div>` : ''}
          </span>
          <span class="ppl-side">
            ${x.score ? `<span class="ppl-score">★ ${fmtNum(x.score)}</span>` : ''}
            <small>${x.confirms} teyit</small>
          </span>
        </button>`;
      }).join('')}</div>` : ''}`;
}

export function openBoard() {
  const pg = openPage('Liderlik', boardHtml(), { cls: 'over-tabs', onClose: () => App.syncTab?.() });
  const wire = () => {
    $$('[data-scope]', pg).forEach((b) => (b.onclick = () => {
      B.scope = b.dataset.scope;
      $('.page-body', pg).innerHTML = boardHtml();
      icons(pg);
      wire();
    }));
    $$('[data-btrack]', pg).forEach((b) => (b.onclick = () => {
      B.track = b.dataset.btrack;
      $('.page-body', pg).innerHTML = boardHtml();
      icons(pg);
      wire();
    }));
    $$('[data-u]', pg).forEach((b) => (b.onclick = () => userCard(b.dataset.u)));
    $$('[data-p]', pg).forEach((b) => (b.onclick = () => {
      const pid = b.dataset.p;
      goBack();
      setTimeout(() => App.openPlace(pid), 180);
    }));
    $$('[data-prod]', pg).forEach((b) => (b.onclick = () => {
      const q = b.dataset.prod;
      goBack();
      setTimeout(() => App.runSearch(q), 180);
    }));
  };
  wire();
  return pg;
}

export function userCard(uid) {
  const u = userOf(uid);
  const p = progressOf(uid);
  const m = modal(`${avatar(uid, 'lg')}<h3 style="margin-top:12px">${esc(u.nick)}</h3>
    <div style="color:var(--brand);font-weight:700">${esc(p.titles[0] || p.level.name)}</div>
    <p>Seviye ${p.level.n} · ${p.xp.toLocaleString('tr-TR')} XP · 🛡️ Güven ${p.trust}<br>
    🧭 Ürün Avı Sv.${p.productLevel.n} (${esc(p.productLevel.name)})<br>
    🍽️ Lezzet Avı Sv.${p.foodLevel.n} (${esc(p.foodLevel.name)})<br>
    ${p.stats.helped || 0} kişiye yardım</p>
    <div style="font-size:26px;letter-spacing:4px">${BADGES.filter((b) => p.badges.has(b.id)).map((b) => b.icon).join('') || '—'}</div>
    ${p.titles.length > 1 ? `<p style="font-size:13px">${p.titles.slice(1, 5).map(esc).join(' · ')}</p>` : ''}
    ${uid !== 'me' ? `<button class="btn primary block" id="ask">${ic('message-circle')} Çağrıyla bir şey sor</button><p class="muted" style="font-size:12px">Özel mesajlaşma yok; sorun açık çağrı olur ve ${esc(u.nick)} ${daDe(u.nick)} görür.</p>` : ''}
    <button class="btn block" data-close>Kapat</button>`);
  const a = $('#ask', m.el);
  if (a) a.onclick = () => {
    m.close();
    App.askHelp(`@${u.nick} `);
  };
}
