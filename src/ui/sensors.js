// Yüksek doğruluklu GPS filtresi, pusula ve eğim sensörleri.
// Android: deviceorientationabsolute (kuzeye göre), iOS: webkitCompassHeading.
import { App } from '../app.js';
import { compassHeading, distance } from '../lib/geo.js';

let started = false;
let hx = 0;
let hy = 0;
let betaSmooth = 90;
let hasAbs = false;
let lastFix = null;
const subs = new Set();

export function onOrient(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

function screenAngle() {
  return (screen.orientation && screen.orientation.angle) || window.orientation || 0;
}

/**
 * GPS zıplamalarını ve zayıf sinyalleri filtreleyen ters-varyans ağırlıklı konum düzeltici.
 */
export function filterGpsFix(coords, timestamp = Date.now()) {
  const lat = coords.latitude;
  const lon = coords.longitude;
  const acc = Math.max(3, coords.accuracy || 25);
  const speed = coords.speed != null && !Number.isNaN(coords.speed) ? coords.speed : 0;
  const course = coords.heading != null && !Number.isNaN(coords.heading) ? coords.heading : null;

  if (!lastFix) {
    lastFix = { lat, lon, acc, t: timestamp, speed, heading: course, quality: gpsQuality(acc) };
    return lastFix;
  }

  const dt = Math.max(0.2, (timestamp - lastFix.t) / 1000);
  const jump = distance(lastFix.lat, lastFix.lon, lat, lon);

  // Yakın zamanda yüksek doğruluklu bir konum varsa (>65m) kaba sıçramayı reddet
  if (acc > 65 && lastFix.acc <= 25 && dt < 15) {
    return { ...lastFix, t: timestamp };
  }
  // Gerçekçi olmayan ani ışınlanma (ör. >120 m/s ve zayıf sinyal) ise süz
  if (jump / dt > 120 && acc > 30 && dt < 10) {
    return { ...lastFix, t: timestamp };
  }

  // Çok hassas sinyal veya gerçek hareket varsa hızlı yakınsa, dururken yumuşat
  const wNew = acc <= 12 || jump > acc * 1.4 || dt > 12
    ? 0.85
    : Math.max(0.25, Math.min(0.8, (lastFix.acc * lastFix.acc) / (lastFix.acc * lastFix.acc + acc * acc)));

  const fLat = lastFix.lat * (1 - wNew) + lat * wNew;
  const fLon = lastFix.lon * (1 - wNew) + lon * wNew;
  const fAcc = Math.round(lastFix.acc * (1 - wNew) + acc * wNew);

  // Hareket halindeyken pusula yoksa veya zayıfsa GPS yönünü füzyonla
  if (speed > 1.3 && course != null && !App.compassOk) {
    App.heading = course;
  }

  lastFix = { lat: fLat, lon: fLon, acc: fAcc, t: timestamp, speed, heading: course, quality: gpsQuality(fAcc) };
  return lastFix;
}

export function gpsQuality(acc) {
  if (acc <= 15) return { id: 'good', label: 'Yüksek doğruluk', color: '#16a34a' };
  if (acc <= 35) return { id: 'mid', label: 'Orta doğruluk', color: '#f59e0b' };
  return { id: 'weak', label: 'Zayıf GPS', color: '#dc2626' };
}

function handle(e, absolute) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
    h = e.webkitCompassHeading;
    App.compassAcc = typeof e.webkitCompassAccuracy === 'number' ? e.webkitCompassAccuracy : null;
  } else if ((absolute || e.absolute) && e.alpha != null) {
    h = compassHeading(e.alpha, e.beta, e.gamma);
  }
  if (absolute) hasAbs = true;
  if (!absolute && hasAbs && e.webkitCompassHeading == null) return;

  if (typeof e.beta === 'number' && !Number.isNaN(e.beta)) {
    betaSmooth = betaSmooth * 0.78 + e.beta * 0.22;
    App.beta = betaSmooth;
  }
  App.gamma = e.gamma;
  if (h == null || Number.isNaN(h)) return;

  h = (h + screenAngle() + 360) % 360;
  const r = (h * Math.PI) / 180;
  // Adaptif dairesel yumuşatma: hızlı dönüşlerde gecikme yapmaz, sabit dururken titreşimi keser
  const prev = App.heading;
  const diff = prev == null ? 180 : Math.abs(((h - prev + 540) % 360) - 180);
  const alpha = prev == null ? 1 : diff > 25 ? 0.42 : diff > 8 ? 0.24 : 0.14;
  hx = prev == null ? Math.cos(r) : hx * (1 - alpha) + Math.cos(r) * alpha;
  hy = prev == null ? Math.sin(r) : hy * (1 - alpha) + Math.sin(r) * alpha;
  App.heading = ((Math.atan2(hy, hx) * 180) / Math.PI + 360) % 360;
  App.headingRaw = h;
  App.compassOk = true;
  for (const fn of subs) fn();
}

export async function startCompass(fromGesture = false) {
  if (started) return true;
  try {
    if (fromGesture && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const st = await DeviceOrientationEvent.requestPermission();
      if (st !== 'granted') return false;
    }
  } catch {
    return false;
  }
  started = true;
  window.addEventListener('deviceorientationabsolute', (e) => handle(e, true), true);
  window.addEventListener('deviceorientation', (e) => handle(e, false), true);
  return true;
}
