// Tempo e maré (Open-Meteo, grátis e sem chave)
const LOCAIS = [
  { id: 'rio', nome: 'Rio de Janeiro', curto: 'Rio', lat: -22.91, lon: -43.17, mar: { lat: -22.98, lon: -43.15 } },
  { id: 'campos', nome: 'Bacia de Campos', curto: 'B. Campos', lat: -22.40, lon: -40.10, mar: { lat: -22.40, lon: -40.10 } },
  { id: 'santos', nome: 'Bacia de Santos', curto: 'B. Santos', lat: -25.30, lon: -44.50, mar: { lat: -25.30, lon: -44.50 } },
];
const MARES = [
  { id: 'rio', nome: 'Rio de Janeiro', lat: -22.93, lon: -43.14 },
  { id: 'acu', nome: 'Porto do Açu', lat: -21.85, lon: -40.95 },
];
const WMO = {
  0: ['☀️', 'Céu limpo'], 1: ['🌤️', 'Poucas nuvens'], 2: ['⛅', 'Parcialmente nublado'], 3: ['☁️', 'Nublado'],
  45: ['🌫️', 'Nevoeiro'], 48: ['🌫️', 'Nevoeiro'], 51: ['🌦️', 'Garoa fraca'], 53: ['🌦️', 'Garoa'], 55: ['🌧️', 'Garoa forte'],
  61: ['🌦️', 'Chuva fraca'], 63: ['🌧️', 'Chuva'], 65: ['🌧️', 'Chuva forte'], 80: ['🌦️', 'Pancadas'], 81: ['🌧️', 'Pancadas'],
  82: ['⛈️', 'Pancadas fortes'], 95: ['⛈️', 'Trovoadas'], 96: ['⛈️', 'Trovoadas'], 99: ['⛈️', 'Trovoadas'],
};
const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const dir = g => g == null ? '' : DIRS[Math.round(g / 22.5) % 16];
const TZ = 'America%2FSao_Paulo';

async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return r.json(); }
function cache(chave, ms, fn) {
  try { const c = JSON.parse(localStorage.getItem(chave) || 'null'); if (c && Date.now() - c.t < ms) return Promise.resolve(c.v); } catch { }
  return fn().then(v => { try { localStorage.setItem(chave, JSON.stringify({ t: Date.now(), v })); } catch { } return v; });
}

export function buscarTempo() {
  return cache('tempo-v1', 60 * 60 * 1000, async () => {
    const lat = LOCAIS.map(l => l.lat).join(','), lon = LOCAIS.map(l => l.lon).join(',');
    const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&wind_speed_unit=kn&timezone=${TZ}&forecast_days=1`);
    const mlat = LOCAIS.map(l => l.mar.lat).join(','), mlon = LOCAIS.map(l => l.mar.lon).join(',');
    let m = null;
    try { m = await getJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=${mlat}&longitude=${mlon}&current=wave_height,wave_direction,wave_period&timezone=${TZ}&forecast_days=1`); } catch { }
    const W = [].concat(w), M = m ? [].concat(m) : [];
    return LOCAIS.map((l, i) => ({
      ...l,
      temp: W[i]?.current?.temperature_2m, cod: W[i]?.current?.weather_code ?? W[i]?.daily?.weather_code?.[0],
      vento: W[i]?.current?.wind_speed_10m, rajada: W[i]?.current?.wind_gusts_10m, dirv: W[i]?.current?.wind_direction_10m,
      max: W[i]?.daily?.temperature_2m_max?.[0], min: W[i]?.daily?.temperature_2m_min?.[0], chuva: W[i]?.daily?.precipitation_probability_max?.[0],
      onda: M[i]?.current?.wave_height, dironda: M[i]?.current?.wave_direction, periodo: M[i]?.current?.wave_period,
    }));
  });
}

export function buscarMare(diaIso) {
  return cache('mare-v1-' + diaIso, 3 * 60 * 60 * 1000, async () => {
    const lat = MARES.map(l => l.lat).join(','), lon = MARES.map(l => l.lon).join(',');
    const m = await getJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lon}&hourly=sea_level_height_msl&timezone=${TZ}&start_date=${diaIso}&end_date=${diaIso}&cell_selection=sea`);
    return [].concat(m).map((x, i) => ({ ...MARES[i], horas: x.hourly?.time || [], nivel: x.hourly?.sea_level_height_msl || [] }));
  });
}

// pré-mar e baixa-mar por interpolação parabólica entre as horas
export function extremos(nivel) {
  const out = [];
  for (let i = 1; i < nivel.length - 1; i++) {
    const a = nivel[i - 1], b = nivel[i], c = nivel[i + 1];
    if (a == null || b == null || c == null) continue;
    const max = b > a && b >= c, min = b < a && b <= c;
    if (!max && !min) continue;
    const den = a - 2 * b + c;
    const off = den ? 0.5 * (a - c) / den : 0;
    const h = i + off;
    const v = b - 0.25 * (a - c) * off;
    out.push({ tipo: max ? 'alta' : 'baixa', hora: h, nivel: v });
  }
  return out;
}
export function interpolar(nivel, h) {
  const i = Math.floor(h), f = h - i;
  if (nivel[i] == null) return null;
  if (nivel[i + 1] == null) return nivel[i];
  // cosseno entre as horas (curva suave)
  const t = (1 - Math.cos(Math.PI * f)) / 2;
  return nivel[i] * (1 - t) + nivel[i + 1] * t;
}
export const hhmm = h => { const m = Math.round(h * 60); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

export function htmlTempo(lista) {
  return `<div class="tempo">${lista.map(l => {
    const [ic, txt] = WMO[l.cod] || ['🌡️', ''];
    return `<div class="tp"><div class="tp-n" title="${l.nome}">${l.curto || l.nome}</div>
      <div class="tp-r"><span class="tp-i">${ic}</span><span class="tp-t">${l.temp != null ? Math.round(l.temp) + '°' : '–'}</span></div>
      <div class="tp-s">${txt}${l.max != null ? ` · ${Math.round(l.min)}°/${Math.round(l.max)}°` : ''}</div>
      <div class="tp-d">💨 ${l.vento != null ? Math.round(l.vento) + ' nós ' + dir(l.dirv) : '–'}${l.rajada != null ? ` <span>(raj. ${Math.round(l.rajada)})</span>` : ''}</div>
      <div class="tp-d">🌊 ${l.onda != null ? l.onda.toFixed(1).replace('.', ',') + ' m ' + dir(l.dironda) : '–'}${l.periodo ? ` <span>${Math.round(l.periodo)}s</span>` : ''}</div>
      ${l.chuva != null ? `<div class="tp-d">☔ ${l.chuva}%</div>` : ''}</div>`;
  }).join('')}</div>`;
}

export function htmlMare(lista, agoraH) {
  return lista.map(l => {
    const n = l.nivel;
    if (!n.length || n.every(v => v == null)) return `<div class="mr"><div class="mr-n">${l.nome}</div><div class="muted">Sem dados agora.</div></div>`;
    const vals = n.filter(v => v != null);
    const mn = Math.min(...vals), mx = Math.max(...vals), W = 300, H = 64, P = 6;
    const x = h => P + h / 23 * (W - 2 * P), y = v => H - P - (v - mn) / ((mx - mn) || 1) * (H - 2 * P);
    let d = '';
    for (let h = 0; h <= 23; h += 0.25) { const v = interpolar(n, Math.min(h, 23)); if (v != null) d += (d ? 'L' : 'M') + x(h).toFixed(1) + ' ' + y(v).toFixed(1); }
    const ext = extremos(n);
    const vAgora = agoraH != null ? interpolar(n, Math.min(agoraH, 23)) : null;
    return `<div class="mr"><div class="mr-n">${l.nome}${vAgora != null ? `<span>agora ${vAgora.toFixed(2).replace('.', ',')} m</span>` : ''}</div>
      <svg viewBox="0 0 ${W} ${H}" class="mr-g" preserveAspectRatio="none"><path d="${d} L${x(23)} ${H} L${x(0)} ${H}Z" fill="#DCEAF7"/><path d="${d}" fill="none" stroke="#1F6F8B" stroke-width="2"/>
      ${ext.map(e => `<circle cx="${x(e.hora)}" cy="${y(e.nivel)}" r="3" fill="${e.tipo === 'alta' ? '#13283F' : '#8A95A3'}"/>`).join('')}
      ${vAgora != null ? `<line x1="${x(agoraH)}" x2="${x(agoraH)}" y1="0" y2="${H}" stroke="#C8102E" stroke-dasharray="3 3"/><circle cx="${x(agoraH)}" cy="${y(vAgora)}" r="4" fill="#C8102E"/>` : ''}</svg>
      <div class="mr-e">${ext.map(e => `<span>${e.tipo === 'alta' ? '▲' : '▼'} ${hhmm(e.hora)} <b>${e.nivel.toFixed(2).replace('.', ',')} m</b></span>`).join('')}</div></div>`;
  }).join('');
}
