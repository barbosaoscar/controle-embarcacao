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
    return `<a class="tp" href="#previsao/${l.id}"><div class="tp-n" title="${l.nome}">${l.curto || l.nome}</div>
      <div class="tp-r"><span class="tp-i">${ic}</span><span class="tp-t">${l.temp != null ? Math.round(l.temp) + '°' : '–'}</span></div>
      <div class="tp-s">${txt}${l.max != null ? ` · ${Math.round(l.min)}°/${Math.round(l.max)}°` : ''}</div>
      <div class="tp-d">💨 ${l.vento != null ? Math.round(l.vento) + ' nós ' + dir(l.dirv) : '–'}${l.rajada != null ? ` <span>(raj. ${Math.round(l.rajada)})</span>` : ''}</div>
      <div class="tp-d">🌊 ${l.onda != null ? l.onda.toFixed(1).replace('.', ',') + ' m ' + dir(l.dironda) : '–'}${l.periodo ? ` <span>${Math.round(l.periodo)}s</span>` : ''}</div>
      ${l.chuva != null ? `<div class="tp-d">☔ ${l.chuva}%</div>` : ''}<div class="tp-mais">próximos dias ›</div></a>`;
  }).join('')}</div>`;
}


// ================== Maré: série de 8 dias (ontem + 7) ==================
const num = (v, c = 2) => v == null ? '–' : v.toFixed(c).replace('.', ',');
const pDate = s => { const [d, h] = s.split('T'); const [y, m, dd] = d.split('-').map(Number); const [hh, mm] = h.split(':').map(Number); return new Date(y, m - 1, dd, hh, mm); };
const isoD = dt => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
const addD = (dt, n) => { const x = new Date(dt); x.setDate(x.getDate() + n); return x; };
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const hm = dt => String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0');

export function buscarMareSerie(hoje) {
  const ini = isoD(addD(hoje, -1)), fim = isoD(addD(hoje, 6));
  return cache('mare-v2-' + ini, 3 * 60 * 60 * 1000, async () => {
    const lat = MARES.map(l => l.lat).join(','), lon = MARES.map(l => l.lon).join(',');
    const m = await getJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lon}&hourly=sea_level_height_msl&timezone=${TZ}&start_date=${ini}&end_date=${fim}&cell_selection=sea`);
    return [].concat(m).map((x, i) => ({ ...MARES[i], inicio: ini, nivel: x.hourly?.sea_level_height_msl || [] }));
  });
}
function t0(s) { const [y, m, d] = s.inicio.split('-').map(Number); return new Date(y, m - 1, d); }
function eventos(s) {
  const base = t0(s);
  return extremos(s.nivel).map(e => ({ ...e, quando: new Date(base.getTime() + e.hora * 3600e3) }));
}
function nivelEm(s, dt) { return interpolar(s.nivel, (dt - t0(s)) / 3600e3); }
function svgDia(s, dia, marca, alto = 64) {
  const W = 300, H = alto, P = 6, base = (dia - t0(s)) / 3600e3;
  const pts = []; for (let h = 0; h <= 24; h += 0.25) { const v = interpolar(s.nivel, base + Math.min(h, 23.99)); if (v != null) pts.push([h, v]); }
  if (!pts.length) return '';
  const vals = s.nivel.filter(v => v != null), mn = Math.min(...vals), mx = Math.max(...vals);
  const x = h => P + h / 24 * (W - 2 * P), y = v => H - P - (v - mn) / ((mx - mn) || 1) * (H - 2 * P);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join('');
  const evs = eventos(s).filter(e => isoD(e.quando) === isoD(dia));
  let mk = '';
  if (marca && isoD(marca) === isoD(dia)) { const hh = marca.getHours() + marca.getMinutes() / 60, v = nivelEm(s, marca); if (v != null) mk = `<line x1="${x(hh)}" x2="${x(hh)}" y1="0" y2="${H}" stroke="#C8102E" stroke-dasharray="3 3"/><circle cx="${x(hh)}" cy="${y(v)}" r="4" fill="#C8102E"/>`; }
  const tic = [6, 12, 18].map(h => `<line x1="${x(h)}" x2="${x(h)}" y1="${H - 4}" y2="${H}" stroke="#9AA8B8"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="mr-g" style="height:${alto}px" preserveAspectRatio="none"><path d="${d} L${x(24)} ${H} L${x(0)} ${H}Z" fill="#DCEAF7"/><path d="${d}" fill="none" stroke="#1F6F8B" stroke-width="2"/>${tic}
    ${evs.map(e => `<circle cx="${x(e.quando.getHours() + e.quando.getMinutes() / 60)}" cy="${y(e.nivel)}" r="3.5" fill="${e.tipo === 'alta' ? '#13283F' : '#8A95A3'}"/>`).join('')}${mk}</svg>`;
}
function tabelaEventos(evs) {
  if (!evs.length) return '<div class="muted">Sem dados.</div>';
  return `<div class="mares">${evs.map(e => `<div class="me ${e.tipo}"><span class="me-t">${e.tipo === 'alta' ? '▲ Preamar' : '▼ Baixa-mar'}</span><span class="me-h"><b>${hm(e.quando)}</b><span>${num(e.nivel)} m</span></span></div>`).join('')}</div>`;
}
function estadoAgora(s, agora) {
  const v = nivelEm(s, agora), v2 = nivelEm(s, new Date(agora.getTime() + 20 * 60e3));
  const prox = eventos(s).find(e => e.quando > agora);
  return { v, sub: v != null && v2 != null ? (v2 > v ? 'enchendo' : 'vazando') : '', prox };
}
export function htmlMareResumo(lista, agora) {
  return lista.map(s => {
    if (!s.nivel.length || s.nivel.every(v => v == null)) return `<div class="mr"><div class="mr-n">${s.nome}</div><div class="muted">Sem dados agora.</div></div>`;
    const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
    const st = estadoAgora(s, agora);
    return `<a class="mr" href="#mare/${s.id}" style="display:block;text-decoration:none;color:inherit">
      <div class="mr-n">${s.nome}<span>agora ${num(st.v)} m · ${st.sub}</span></div>
      ${tabelaEventos(eventos(s).filter(e => isoD(e.quando) === isoD(hoje)))}
      ${svgDia(s, hoje, agora)}
      <div class="mr-p"><div>${st.prox ? `Próxima ${st.prox.tipo === 'alta' ? 'preamar' : 'baixa-mar'}: <b>${hm(st.prox.quando)}</b>` : ''}</div><span>próximos dias ›</span></div></a>`;
  }).join('');
}

// ---------- telas de detalhe ----------
let K; export function initTempo(ctx) { K = ctx; }
const abas = (lista, atual, rota) => `<div class="seg">${lista.map(l => `<button class="${l.id === atual ? 'on' : ''}" onclick="location.hash='${rota}/${l.id}'">${l.curto || l.nome}</button>`).join('')}</div>`;

export async function telaMare(id) {
  const agora = new Date(), hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  id = MARES.some(m => m.id === id) ? id : 'rio';
  K.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#tempo">‹ Tempo e maré</a><div class="t1" style="margin-top:6px">Maré · próximos 7 dias</div><div class="t2">Modelo oceânico Open-Meteo · horário de Brasília</div></header>
    ${abas(MARES, id, 'mare')}<div id="md"><div class="vazio">Carregando…</div></div></div>`;
  let L; try { L = await buscarMareSerie(hoje); } catch { document.getElementById('md').innerHTML = '<div class="vazio">Sem conexão.</div>'; return; }
  const s = L.find(x => x.id === id);
  const st = estadoAgora(s, agora);
  const dias = Array.from({ length: 7 }, (_, i) => addD(hoje, i));
  document.getElementById('md').innerHTML = `
    <div class="card pad"><div style="display:flex;justify-content:space-between;align-items:baseline"><b>Consultar um horário</b><span class="muted" id="hv"></span></div>
      <div style="display:flex;gap:8px;margin-top:8px"><select id="hd" style="flex:1;height:40px;border:1px solid #D5DAE0;border-radius:10px;padding:0 8px">${dias.map(d => `<option value="${isoD(d)}">${SEM[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}</option>`).join('')}</select>
      <input type="time" id="hh" value="${hm(agora)}" style="height:40px;border:1px solid #D5DAE0;border-radius:10px;padding:0 8px"></div>
      <div class="mr-agora" id="hr"></div></div>
    ${dias.map(d => `<div class="sec"><h2 style="text-transform:capitalize">${isoD(d) === isoD(hoje) ? 'Hoje' : SEM[d.getDay()] + ' ' + String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0')}</h2>${isoD(d) === isoD(hoje) ? `<span>agora ${num(st.v)} m · ${st.sub}</span>` : ''}</div>
      <div class="card pad">${tabelaEventos(eventos(s).filter(e => isoD(e.quando) === isoD(d)))}${svgDia(s, d, agora, 80)}<div class="eixo"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div></div>`).join('')}
    <div class="muted" style="margin:12px 18px 24px">Para manobra e atracação, use a tábua oficial da Marinha (DHN).</div>`;
  const calc = () => {
    const [y, m, d] = document.getElementById('hd').value.split('-').map(Number); const [hh, mi] = (document.getElementById('hh').value || '00:00').split(':').map(Number);
    const dt = new Date(y, m - 1, d, hh, mi), v = nivelEm(s, dt), v2 = nivelEm(s, new Date(dt.getTime() + 20 * 60e3));
    document.getElementById('hr').innerHTML = v == null ? 'Fora do período' : `<b>${num(v)} m</b> às ${hm(dt)} · ${v2 > v ? 'enchendo ↑' : 'vazando ↓'}`;
  };
  document.getElementById('hd').onchange = calc; document.getElementById('hh').oninput = calc; calc();
}

const cachePrev = {};
async function buscarPrev(l) {
  return cache('prev-v1-' + l.id, 60 * 60 * 1000, async () => {
    const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${l.lat}&longitude=${l.lon}&hourly=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant&wind_speed_unit=kn&timezone=${TZ}&forecast_days=7`);
    let m = null;
    try { m = await getJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=${l.mar.lat}&longitude=${l.mar.lon}&hourly=wave_height,wave_direction,wave_period&daily=wave_height_max,wave_direction_dominant,wave_period_max&timezone=${TZ}&forecast_days=7`); } catch { }
    return { w, m };
  });
}
export async function telaPrevisao(id) {
  const l = LOCAIS.find(x => x.id === id) || LOCAIS[0];
  K.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#tempo">‹ Tempo e maré</a><div class="t1" style="margin-top:6px">${l.nome}</div><div class="t2">Previsão de 7 dias · vento em nós · Open-Meteo</div></header>
    ${abas(LOCAIS, l.id, 'previsao')}<div id="pv"><div class="vazio">Carregando…</div></div></div>`;
  let D; try { D = await buscarPrev(l); } catch { document.getElementById('pv').innerHTML = '<div class="vazio">Sem conexão.</div>'; return; }
  const { w, m } = D, dl = w.daily, hl = w.hourly, md = m?.daily, mh = m?.hourly;
  const agora = new Date();
  const i0 = Math.max(0, hl.time.findIndex(t => pDate(t) >= new Date(agora.getTime() - 3600e3)));
  const horas = Array.from({ length: 24 }, (_, k) => i0 + k).filter(i => i < hl.time.length);
  const ic = c => (WMO[c] || ['🌡️', ''])[0], tx = c => (WMO[c] || ['', ''])[1];
  document.getElementById('pv').innerHTML = `
    <div class="sec"><h2>Próximas 24 horas</h2><span>arraste ›</span></div>
    <div class="card"><div class="horas">${horas.map(i => { const j = mh ? mh.time.indexOf(hl.time[i]) : -1; return `<div class="hr"><span class="h">${hl.time[i].slice(11, 13)}h</span><span class="i">${ic(hl.weather_code[i])}</span><b>${Math.round(hl.temperature_2m[i])}°</b>
      <span>💨 ${Math.round(hl.wind_speed_10m[i])}<small>${dir(hl.wind_direction_10m[i])}</small></span><span class="g">raj ${Math.round(hl.wind_gusts_10m[i])}</span>
      ${j >= 0 && mh.wave_height[j] != null ? `<span>🌊 ${num(mh.wave_height[j], 1)}</span>` : ''}<span class="g">☔ ${hl.precipitation_probability[i] ?? 0}%</span></div>`; }).join('')}</div></div>
    <div class="sec"><h2>Próximos 7 dias</h2></div>
    <div class="card">${dl.time.map((d, i) => { const dt = pDate(d + 'T00:00'); return `<div class="dd"><div class="dd-d"><b>${i === 0 ? 'Hoje' : SEM[dt.getDay()]}</b><span>${d.slice(8, 10)}/${d.slice(5, 7)}</span></div>
      <span class="dd-i">${ic(dl.weather_code[i])}</span>
      <div class="dd-x"><div><b>${Math.round(dl.temperature_2m_min[i])}° / ${Math.round(dl.temperature_2m_max[i])}°</b> · ${tx(dl.weather_code[i])}</div>
      <div class="muted">💨 ${Math.round(dl.wind_speed_10m_max[i])} nós ${dir(dl.wind_direction_10m_dominant[i])} (raj. ${Math.round(dl.wind_gusts_10m_max[i])}) · ☔ ${dl.precipitation_probability_max[i] ?? 0}%${dl.precipitation_sum[i] ? ' · ' + num(dl.precipitation_sum[i], 1) + ' mm' : ''}</div>
      ${md && md.wave_height_max[i] != null ? `<div class="muted">🌊 até ${num(md.wave_height_max[i], 1)} m ${dir(md.wave_direction_dominant[i])} · período ${Math.round(md.wave_period_max[i])} s</div>` : ''}</div></div>`; }).join('')}</div>
    <div style="height:20px"></div>`;
}
