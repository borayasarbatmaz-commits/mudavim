import { CATEGORIES, inSeason, isFoodProduct } from '../data/catalog.js';
import { S, offerInfo, storeScore, productOf, allProducts } from './state.js';
import { analyzeItem } from './taxonomy.js';
import { norm, matchScore, isOpenNow } from './text.js';
import { distance } from './geo.js';

const syn = (p) => [p.name, ...(p.syn || [])].map(norm);

export function matchProducts(q) {
  const qn = norm(q);
  if (qn.length < 2) return [];
  const all = allProducts();
  const scored = [];
  for (const p of all) {
    let best = 0;
    for (const t of syn(p)) best = Math.max(best, matchScore(qn, t));
    if (best >= 0.68) scored.push({ p, s: best });
  }
  scored.sort((a, b) => b.s - a.s);
  if (!scored.length) return [];
  const top = scored[0].s;
  return scored.filter((x) => x.s >= top - 0.1).slice(0, 4);
}

export function matchCategories(q) {
  const qn = norm(q);
  const out = [];
  for (const [k, c] of Object.entries(CATEGORIES)) {
    const s = Math.max(matchScore(qn, norm(c.name)), matchScore(qn, norm(c.name.split(' ')[0])));
    if (s >= 0.78) out.push({ k, s });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, 2);
}

function variantTokens(qn, prods) {
  const words = new Set(prods.flatMap((x) => syn(x.p).flatMap((t) => t.split(' '))));
  return qn.split(' ').filter((w) => w.length >= 2 && !words.has(w));
}

export function search(q, from, { sort = 'onerilen', openNow = false, track = 'all' } = {}) {
  const qn = norm(q);
  const prods = matchProducts(q);
  const cats = prods.length ? [] : matchCategories(q);
  const tax = analyzeItem(q, { productId: prods[0]?.p.id || null });
  const [lat, lon] = from;
  const results = [];
  const vt = variantTokens(qn, prods);
  const month = new Date().getMonth() + 1;

  const placeOk = (pl) => pl && !S.closedPlaces.has(pl.id);
  const openState = (pl) => isOpenNow(pl.hours);

  for (const { p, s: ms } of prods) {
    const rel = (ms - prods[0].s) * 12; // aranan şeye daha az benzeyen ürün aşağıda
    if (track === 'food' && !isFoodProduct(p)) continue;
    if (track === 'product' && isFoodProduct(p)) continue;
    const have = new Set();
    for (const o of S.offers.values()) {
      if (o.productId !== p.id || o.closed) continue;
      const pl = S.placeById.get(o.placeId);
      if (!placeOk(pl)) continue;
      const d = distance(lat, lon, pl.lat, pl.lon);
      if (d > 25000) continue;
      have.add(pl.id);
      const ci = p.cats.indexOf(pl.cat);
      const catFit = ci < 0 ? -0.6 : -ci * 0.3; // ürünün asıl satıldığı dükkan türü önde
      const inf = offerInfo(o);
      const fresh = { fresh: 1, aging: 0.6, stale: 0.2, none: 0.5 }[inf.fresh.cls];
      const sc = inf.score?.score;
      const notes = o.confirms.map((c) => c.note).filter(Boolean);
      const vHit = vt.length ? notes.find((n) => vt.every((w) => norm(n).includes(w))) : null;
      const stockBoost = inf.stock?.count > 0 ? 0.55 : inf.stock?.count === 0 ? -0.9 : 0;
      const rank = inf.level.lv * 1.2 * fresh + (sc ? (sc - 3.6) * 0.9 : 0) + 1.5 + stockBoost + (vHit ? 1 : 0) + rel + catFit - 1.6 * Math.log(1 + d / 1000);
      results.push({ kind: 'offer', place: pl, product: p, offer: o, inf, score: sc, d, rank, note: vHit || notes[notes.length - 1] || '', open: openState(pl) });
    }
    const season = inSeason(p, month);
    for (const pl of S.places) {
      if (!placeOk(pl) || have.has(pl.id) || !p.cats.includes(pl.cat)) continue;
      const d = distance(lat, lon, pl.lat, pl.lon);
      if (d > 6500) continue;
      const ss = storeScore(pl.id)?.score;
      const rank = 0.3 + (ss ? (ss - 3.6) * 0.4 : 0) - 1.6 * Math.log(1 + d / 1000) - (season ? 0 : 1.2) - p.cats.indexOf(pl.cat) * 0.15 + rel;
      results.push({ kind: 'infer', place: pl, product: p, score: null, storeScore: ss, d, rank, season, open: openState(pl) });
    }
  }

  // Kütüphanede birebir ürün yoksa bile otomatik taksonomi kategorisinden tahmin üret
  if (!prods.length && !cats.length && tax.cats?.length && qn.length >= 3) {
    const inferredProd = { id: null, name: q.trim(), cats: tax.cats, track: tax.track };
    for (const pl of S.places) {
      if (!placeOk(pl) || !tax.cats.includes(pl.cat)) continue;
      if (track === 'food' && !CATEGORIES[pl.cat]?.food) continue;
      if (track === 'product' && CATEGORIES[pl.cat]?.food) continue;
      const d = distance(lat, lon, pl.lat, pl.lon);
      if (d > 5000) continue;
      const ss = storeScore(pl.id)?.score;
      results.push({ kind: 'infer', place: pl, product: inferredProd, score: null, storeScore: ss, d, rank: 0.15 - 1.6 * Math.log(1 + d / 1000) - tax.cats.indexOf(pl.cat) * 0.15, season: true, open: openState(pl) });
    }
  }

  for (const { k } of cats) {
    for (const pl of S.places) {
      if (!placeOk(pl) || pl.cat !== k) continue;
      const d = distance(lat, lon, pl.lat, pl.lon);
      if (d > 15000) continue;
      const ss = storeScore(pl.id)?.score;
      results.push({ kind: 'place', place: pl, d, score: ss, rank: (ss ? (ss - 3.6) * 0.5 : 0) - 0.9 * Math.log(1 + d / 1000), open: openState(pl) });
    }
  }

  if (qn.length >= 3) {
    const seenIds = new Set(results.map((r) => r.place.id));
    const minS = prods.length || cats.length ? 0.88 : 0.75;
    for (const pl of S.places) {
      if (!placeOk(pl) || !pl.name || seenIds.has(pl.id)) continue;
      const s = matchScore(qn, norm(pl.name));
      if (s < minS) continue;
      const d = distance(lat, lon, pl.lat, pl.lon);
      seenIds.add(pl.id);
      results.push({ kind: 'place', place: pl, d, score: storeScore(pl.id)?.score, rank: s * 2 - 0.9 * Math.log(1 + d / 1000), open: openState(pl) });
    }
  }

  let list = results;
  if (openNow) list = list.filter((r) => r.open !== false);
  if (sort === 'yakin') list.sort((a, b) => a.d - b.d);
  else if (sort === 'puan') list.sort((a, b) => (b.score ?? b.storeScore ?? 0) - (a.score ?? a.storeScore ?? 0) || a.d - b.d);
  else list.sort((a, b) => b.rank - a.rank);

  let inferN = 0;
  list = list.filter((r) => r.kind !== 'infer' || inferN++ < 25).slice(0, 80);
  return { products: prods.map((x) => x.p), cats: cats.map((c) => c.k), taxonomy: tax, results: list, variant: vt };
}

export function productName(id) {
  return productOf(id).name;
}
