// Gelişmiş AR: kamera + filtrelenmiş GPS + adaptif pusula + pürüzsüz pin takibi.
// Pusula sapmasını tek dokunuşla düzeltmek için "Hizala" ve sensörsüz cihazlarda elle döndürme.
import { App } from '../app.js';
import { S } from '../lib/state.js';
import { catInfo } from '../data/catalog.js';
import { distance, bearing, angleDiff } from '../lib/geo.js';
import { esc, fmtDist } from '../lib/text.js';
import { $, ic, icons, toast, expectPop } from './dom.js';
import { startCompass, gpsQuality } from './sensors.js';
import { placeLabel } from './views.js';

let stream = null;
let raf = 0;
let offset = 0;
let aligning = false;
let arAbort = null;

const DIRS = ['Kuzey', 'Kuzeydoğu', 'Doğu', 'Güneydoğu', 'Güney', 'Güneybatı', 'Batı', 'Kuzeybatı'];
const cardinal = (deg) => DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export async function openAR(place) {
  if (!place) return;
  arAbort?.abort();
  arAbort = new AbortController();
  const sig = arAbort.signal;
  const ui = $('#arui');
  ui.hidden = false;
  const c = catInfo(place.cat);
  const ent = S.entrances.get(place.id);
  ui.innerHTML = `<video playsinline muted autoplay></video>
    <div class="ar-layer">
      <div class="ar-pin" id="arPin"><div class="card"><b>${c.icon} ${esc(placeLabel(place))}</b><span id="arDist"></span></div><div class="head"><i>${c.icon}</i></div><div class="stem"></div></div>
      ${ent ? '<div class="ar-pin door" id="arDoor"><div class="card"><b>🚪 Giriş</b></div><div class="head"><i>🚪</i></div><div class="stem"></div></div>' : ''}
      <div class="ar-edge" id="arEdge" hidden></div>
      <div class="ar-radar" id="arRadar"><i id="arDot"></i>${ent ? '<i id="arDotDoor" style="background:#0f766e"></i>' : ''}</div>
    </div>
    <div class="ar-top">
      <div class="ar-info" id="arInfo"><b>${esc(placeLabel(place))}</b><br><span id="arStat">Kamera & yüksek doğruluklu GPS hazırlanıyor…</span></div>
      <button class="ar-btn" id="arClose" aria-label="Kapat">${ic('x')}</button>
    </div>
    <div class="ar-bottom">
      <div class="ar-hint" id="arHint">Telefonu dik tut ve etrafında yavaşça dön.</div>
      <div style="display:flex;gap:8px">
        <button class="btn block" id="arAlign" style="background:rgba(20,27,61,.85);color:#fff">${ic('crosshair')} Hizala</button>
        ${offset ? `<button class="btn" id="arReset" style="background:rgba(20,27,61,.85);color:#fff" aria-label="Hizalamayı sıfırla">${ic('rotate-ccw')}</button>` : ''}
        <button class="btn primary block" id="arFound">${ic('check')} Buldum · Stok gir</button>
      </div>
    </div>`;
  icons(ui);
  const video = ui.querySelector('video');
  $('#arClose').onclick = () => closeAR();
  $('#arFound').onclick = () => {
    closeAR();
    App.openConfirm(place.id, App.focusProduct || null);
  };
  $('#arAlign').onclick = () => {
    aligning = true;
    $('#arHint').textContent = 'Ekranda dükkanın tabelasına veya kapısına dokun — pin anında kilitlenir.';
  };
  const rst = $('#arReset');
  if (rst) rst.onclick = () => {
    offset = 0;
    toast('AR hizalaması sıfırlandı');
  };
  ui.querySelector('.ar-layer').style.pointerEvents = 'none';
  video.addEventListener('click', (e) => alignAt(e.clientX), { signal: sig });
  ui.addEventListener('click', (e) => {
    if (aligning && !e.target.closest('button')) alignAt(e.clientX);
  }, { signal: sig });

  // Pusula sensörü olmayan cihazlar için sürükleyerek yön çevirme
  let manualHeading = null;
  let dragX = null;
  ui.addEventListener('pointerdown', (e) => {
    if (aligning || e.target.closest('button') || App.heading != null || manualHeading == null) return;
    dragX = e.clientX;
  }, { signal: sig });
  ui.addEventListener('pointermove', (e) => {
    if (dragX == null || manualHeading == null) return;
    const dx = e.clientX - dragX;
    dragX = e.clientX;
    manualHeading = (manualHeading - dx * 0.35 + 360) % 360;
  }, { signal: sig });
  const endDrag = () => (dragX = null);
  ui.addEventListener('pointerup', endDrag, { signal: sig });
  ui.addEventListener('pointercancel', endDrag, { signal: sig });

  history.pushState({ ar: 1, page: (history.state && history.state.page) || 0 }, '');
  App.arOpen = true;

  const okCompass = await startCompass(true);
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play().catch(() => {});
  } catch {
    $('#arStat').textContent = 'Kamera izni verilmedi. Pusula ve radar modu aktif.';
  }
  if (!okCompass) toast('Pusula sensörü izni verilmedi');

  const target = [place.lat, place.lon];
  const pin = $('#arPin');
  const door = $('#arDoor');
  const edge = $('#arEdge');
  const dot = $('#arDot');
  const dotDoor = $('#arDotDoor');
  const openedAt = performance.now();
  let lastStat = 0;
  const smoothPos = new Map();

  const place1 = (el, key, lat, lon, W, H, hfov, heading, horizonY) => {
    const d = distance(S.pos.lat, S.pos.lon, lat, lon);
    const rel = angleDiff(bearing(S.pos.lat, S.pos.lon, lat, lon), heading);
    const vis = Math.abs(rel) < hfov / 2 + 10;
    const tx = W / 2 + (rel / hfov) * W;
    const scale = Math.max(0.46, Math.min(1.38, 1.55 - Math.log10(Math.max(4, d)) * 0.42));
    const depress = Math.min(H * 0.24, ((Math.atan(1.45 / Math.max(3, d)) * 180) / Math.PI / (hfov * (H / W))) * H);
    const ty = horizonY + depress;

    const prev = smoothPos.get(key);
    const x = prev ? prev.x + (tx - prev.x) * 0.32 : tx;
    const y = prev ? prev.y + (ty - prev.y) * 0.25 : ty;
    smoothPos.set(key, { x, y });

    el.style.opacity = vis ? '1' : '0';
    el.style.transform = `translate(${x - el.offsetWidth / 2}px, ${y - el.offsetHeight}px) scale(${scale})`;
    return { d, rel };
  };

  const loop = () => {
    raf = requestAnimationFrame(loop);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const now = performance.now();
    if (!S.pos) {
      $('#arStat').textContent = 'Yüksek doğruluklu GPS sinyali bekleniyor…';
      pin.style.opacity = '0';
      return;
    }
    const rawBrg = bearing(S.pos.lat, S.pos.lon, target[0], target[1]);
    if (App.heading != null) {
      manualHeading = null;
    } else if (manualHeading == null) {
      if (now - openedAt < 2800) {
        if (now - lastStat > 350) {
          lastStat = now;
          const d0 = distance(S.pos.lat, S.pos.lon, target[0], target[1]);
          $('#arStat').textContent = `${fmtDist(d0)} · ${cardinal(rawBrg)} yönünde · Pusula kalibre ediliyor…`;
        }
        pin.style.opacity = '0';
        return;
      }
      manualHeading = rawBrg;
    }
    const isManual = App.heading == null;
    const baseHeading = isManual ? manualHeading : App.heading;
    const landscape = W > H;
    const hfov = landscape ? 64 : 50;
    const heading = (baseHeading + offset + 360) % 360;
    const tilt = landscape || isManual ? 0 : Math.max(-45, Math.min(45, (App.beta || 90) - 90));
    const vfov = hfov * (H / W);
    const horizonY = H / 2 + (tilt / vfov) * H;
    const main = place1(pin, 'main', target[0], target[1], W, H, hfov, heading, horizonY);
    if (door && ent) place1(door, 'door', ent.lat, ent.lon, W, H, hfov, heading, horizonY);
    pin.querySelector('#arDist').textContent = fmtDist(main.d);

    if (Math.abs(main.rel) > hfov / 2) {
      edge.hidden = false;
      edge.className = `ar-edge ${main.rel > 0 ? 'r' : 'l'}`;
      edge.innerHTML = main.rel > 0 ? `Sağa dön ${Math.round(main.rel)}° →` : `← Sola dön ${Math.round(-main.rel)}°`;
    } else edge.hidden = true;

    const rr = 40 * Math.min(1, main.d / 250);
    const a = (main.rel * Math.PI) / 180;
    dot.style.left = `${48 + Math.sin(a) * rr}px`;
    dot.style.top = `${48 - Math.cos(a) * rr}px`;
    if (dotDoor && ent) {
      const d2 = distance(S.pos.lat, S.pos.lon, ent.lat, ent.lon);
      const a2 = (angleDiff(bearing(S.pos.lat, S.pos.lon, ent.lat, ent.lon), heading) * Math.PI) / 180;
      const r2 = 40 * Math.min(1, d2 / 250);
      dotDoor.style.left = `${48 + Math.sin(a2) * r2}px`;
      dotDoor.style.top = `${48 - Math.cos(a2) * r2}px`;
    }
    if (now - lastStat > 450) {
      lastStat = now;
      const acc = Math.round(S.pos.acc || 0);
      const q = gpsQuality(acc);
      if (isManual) {
        $('#arStat').innerHTML = `${fmtDist(main.d)} (${cardinal(rawBrg)}) · Elle yön modu · GPS ±${acc} m`;
        if (!aligning) $('#arHint').textContent = 'Pusula sensörü bulunamadı. Ekranda sürükleyerek yönü çevirebilirsin.';
      } else {
        $('#arStat').innerHTML = `${fmtDist(main.d)} · <span style="color:${q.color};font-weight:700">●</span> GPS ±${acc} m${offset ? ` · Hizalı (${Math.round(offset)}°)` : ''}${acc > 30 ? '<br>Kapalı alandaysan GPS birkaç metre kayabilir; “Hizala” ile sabitle.' : ''}`;
        if (!aligning) $('#arHint').textContent = main.d < 25 ? 'Hedefin önündesin! Stok ve teyit için “Buldum”a dokun.' : Math.abs(main.rel) > hfov / 2 ? 'Okun gösterdiği yöne yavaşça dön.' : 'Pin dükkanın üzerinde. Kayma varsa “Hizala”ya dokun.';
      }
    }
    App._arRel = main.rel;
    App._arHfov = hfov;
  };
  loop();
}

function alignAt(x) {
  if (!aligning || App._arRel == null) return;
  const W = window.innerWidth;
  const tapRel = ((x - W / 2) / W) * App._arHfov;
  offset += App._arRel - tapRel;
  aligning = false;
  $('#arHint').textContent = 'Hizalandı! Pin artık dükkanın tam üzerinde.';
  toast('AR pusulası hizalandı');
}

export function closeAR(fromPop = false) {
  if (!App.arOpen) return;
  App.arOpen = false;
  cancelAnimationFrame(raf);
  arAbort?.abort();
  arAbort = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  const ui = $('#arui');
  ui.hidden = true;
  ui.innerHTML = '';
  aligning = false;
  if (!fromPop) {
    expectPop();
    history.back();
  }
}
