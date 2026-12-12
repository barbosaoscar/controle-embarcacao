// 📍 Distância até terra (para o GRB / descarte de orgânico ao mar). A empresa mede da terra (costa ou ilha).
// Base: Natural Earth 1:10m (costa + ilhas menores) + máscara de terra GLOBE 1 km + algumas ilhas pequenas aproximadas.
// Conta no próprio celular (sem IA); a IA só lê a posição na foto (GPS ou bandalho).
import { recortar } from './fluig.js';
let C;
export function initDistancia(ctx) { C = ctx; }

let COSTA = null;
async function costa() {
  if (COSTA) return COSTA;
  const j = await (await fetch('dados/costa-br.json')).json();
  const k = j.escala;
  const segs = []; for (const l of j.linhas) for (let i = 0; i + 3 < l.length; i += 2) segs.push([l[i] / k, l[i + 1] / k, l[i + 2] / k, l[i + 3] / k]);
  const pts = []; for (let i = 0; i < j.pontos.length; i += 2) pts.push([j.pontos[i] / k, j.pontos[i + 1] / k]);
  let extra = []; try { const { data } = await C.sb.from('config').select('valor').eq('chave', 'ilhas_extra').maybeSingle(); extra = data?.valor || []; } catch { }
  return (COSTA = { segs, pts, ilhas: [...j.ilhas, ...extra] });
}

// ---------- posição ----------
export const decimal = p => (p.lat_graus + p.lat_min / 60) * (p.lat_hem === 'N' ? 1 : -1);
export const decimalLon = p => (p.lon_graus + p.lon_min / 60) * (p.lon_hem === 'E' ? 1 : -1);
const fmtMin = m => m.toFixed(2).replace('.', ',').padStart(5, '0');
export const fmtLat = v => { const a = Math.abs(v); let g = Math.floor(a), m = (a - g) * 60; if (m >= 59.995) { g++; m = 0; } return `${String(g).padStart(2, '0')}°${fmtMin(m)}' ${v < 0 ? 'S' : 'N'}`; };
export const fmtLon = v => { const a = Math.abs(v); let g = Math.floor(a), m = (a - g) * 60; if (m >= 59.995) { g++; m = 0; } return `${String(g).padStart(3, '0')}°${fmtMin(m)}' ${v < 0 ? 'W' : 'E'}`; };
// Texto livre: "22°30,25' S 040°15,10' W", "22 30.25 S 40 15.1 W", "-22.504 -40.25"
export function lerTexto(t) {
  const s = String(t || '').toUpperCase().replace(/,/g, '.');
  const m = s.match(/(\d{1,2})\D+(\d{1,2}(?:\.\d+)?)\D*?([NS])[^0-9]*?(\d{1,3})\D+(\d{1,2}(?:\.\d+)?)\D*?([EWOL])/);
  if (m) return { lat: (+m[1] + +m[2] / 60) * (m[3] === 'N' ? 1 : -1), lon: (+m[4] + +m[5] / 60) * (/[EL]/.test(m[6]) ? 1 : -1) };
  const d = s.match(/(-?\d{1,2}\.\d+)\D+(-?\d{1,3}\.\d+)/);
  if (d) return { lat: +d[1], lon: +d[2] };
  return null;
}

// ---------- conta ----------
const R_NM = 3440.065;
function haversine(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, dla = (la2 - la1) * r, dlo = (lo2 - lo1) * r;
  const h = Math.sin(dla / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dlo / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.sqrt(h));
}
function rumo(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r), x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
// Menor distância da posição até a terra (NM), o ponto de terra mais próximo e a marcação dele.
export async function distanciaTerra(lat, lon) {
  const c = await costa();
  const kx = 60 * Math.cos(lat * Math.PI / 180), ky = 60;   // projeção local em NM (boa para dezenas de milhas)
  let best = { d: Infinity, la: 0, lo: 0, nome: null };
  for (const [x1, y1, x2, y2] of c.segs) {
    const ax = (x1 - lon) * kx, ay = (y1 - lat) * ky, bx = (x2 - lon) * kx, by = (y2 - lat) * ky;
    if (Math.min(Math.abs(ax), Math.abs(bx)) > best.d && (ax > 0) === (bx > 0)) continue;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px, py);
    if (d < best.d) best = { d, lo: lon + px / kx, la: lat + py / ky, nome: null };
  }
  for (const [x, y] of c.pts) { const d = Math.hypot((x - lon) * kx, (y - lat) * ky); if (d < best.d) best = { d, lo: x, la: y, nome: null }; }
  for (const i of c.ilhas) { const d = Math.hypot((i.lon - lon) * kx, (i.lat - lat) * ky); if (d < best.d) best = { d, lo: i.lon, la: i.lat, nome: i.nome + ' (posição aproximada)' }; }
  return { nm: haversine(lat, lon, best.la, best.lo), lat: best.la, lon: best.lo, marcacao: rumo(lat, lon, best.la, best.lo), nome: best.nome };
}

export const nm1 = v => v.toFixed(1).replace('.', ',');
// Linha de texto para o registro (serviço, GRB)
export const textoResultado = (p, r) => `${fmtLat(p.lat)} ${fmtLon(p.lon)} — ${nm1(r.nm)} NM da terra mais próxima (${fmtLat(r.lat)} ${fmtLon(r.lon)}, marcação ${Math.round(r.marcacao).toString().padStart(3, '0')}°)`;

// Foto → recorte → IA lê as posições. bucket/caminho: onde a foto recortada fica guardada.
export async function lerPosicoesDaFoto(file, bucket, pasta, log = () => { }) {
  const recorte = await recortar(file);
  if (!recorte) return null;
  log('Enviando o recorte…');
  const cam = `${pasta}/gps-${Date.now().toString(36)}.jpg`;
  const up = await C.sb.storage.from(bucket).upload(cam, recorte, { contentType: 'image/jpeg' });
  if (up.error) throw up.error;
  log('Lendo a posição… (uns 10–20 s)');
  const { data, error } = await C.sb.functions.invoke('ler-gps', { body: { bucket, caminho: cam } });
  if (error || data?.erro) { let m = data?.erro; try { m ||= (await error.context.json()).erro; } catch { } throw new Error(m || error.message); }
  return { caminho: cam, posicoes: (data.posicoes || []).filter(p => p && p.lat_graus != null && p.lon_graus != null).map(p => ({ ...p, lat: decimal(p), lon: decimalLon(p) })) };
}

// ---------- tela ----------
let ultimos = [];   // [{p, r, rotulo}]
const MARPOL = d => d >= 12 ? { cor: '#1B7F3B', txt: '≥ 12 NM' } : d >= 3 ? { cor: '#E09A00', txt: 'entre 3 e 12 NM' } : { cor: 'var(--red2)', txt: 'menos de 3 NM' };

export async function telaDistancia() {
  const { esc } = C;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">📍 Distância até terra</div><div class="t2">Da posição até a costa ou ilha mais próxima, em milhas náuticas</div></header>
    <div class="card"><div class="form" style="padding-bottom:12px">
      <label style="margin-top:0">Latitude</label>
      <div style="display:flex;gap:6px;align-items:center"><input id="d-lag" type="number" inputmode="numeric" placeholder="00" style="width:64px">°<input id="d-lam" inputmode="decimal" placeholder="00,00" style="width:96px">'<select id="d-lah" style="width:70px"><option>S</option><option>N</option></select></div>
      <label>Longitude</label>
      <div style="display:flex;gap:6px;align-items:center"><input id="d-log" type="number" inputmode="numeric" placeholder="000" style="width:64px">°<input id="d-lom" inputmode="decimal" placeholder="00,00" style="width:96px">'<select id="d-loh" style="width:70px"><option>W</option><option>E</option></select></div>
      <button class="btn" id="d-calc" style="margin-top:10px;width:100%">Calcular distância</button>
      <div style="display:flex;gap:8px;margin-top:8px"><label class="btn ghost" style="flex:1;text-align:center">📷 Foto do GPS<input type="file" id="d-cam" accept="image/*" capture="environment" style="display:none"></label><label class="btn ghost" style="flex:1;text-align:center">🖼 Galeria<input type="file" id="d-gal" accept="image/*" style="display:none"></label></div>
      <div class="muted" style="font-size:12px;margin-top:4px">Na foto, depois corte para enquadrar só as coordenadas.</div>
      <div id="d-msg" class="muted" style="margin-top:6px"></div></div></div>
    <div id="d-res"></div>
    <div class="muted" style="font-size:12px;margin:10px 16px">Base: costa e ilhas do Brasil (Natural Earth 1:10m + máscara de terra de ~1 km). Ilhas muito pequenas podem não constar — confira na carta quando estiver perto do limite. Referência MARPOL Anexo V: alimento triturado a partir de 3 NM, não triturado a partir de 12 NM da terra mais próxima.</div>
    <div style="height:16px"></div></div>`;
  const log = m => { document.getElementById("d-msg").textContent = m; };
  const preencher = p => {
    document.getElementById('d-lag').value = p.lat_graus; document.getElementById('d-lam').value = String(p.lat_min).replace('.', ',');
    document.getElementById('d-lah').value = p.lat_hem; document.getElementById('d-log').value = p.lon_graus;
    document.getElementById('d-lom').value = String(p.lon_min).replace('.', ','); document.getElementById('d-loh').value = p.lon_hem;
  };
  const mostrar = () => {
    document.getElementById('d-res').innerHTML = ultimos.length ? `<div class="cap">RESULTADO</div><div class="card">${ultimos.map(({ p, r, rotulo }) => { const m = MARPOL(r.nm); return `<div class="item" style="align-items:flex-start"><div class="tx">
      ${rotulo ? `<div class="b"><b>${esc(rotulo)}</b></div>` : ''}<div class="a" style="font-size:15px">${fmtLat(p.lat)} · ${fmtLon(p.lon)}</div>
      <div style="font-size:30px;font-weight:800;color:${m.cor};line-height:1.2">${nm1(r.nm)} NM <span style="font-size:14px;font-weight:600">(${(r.nm * 1.852).toFixed(1).replace('.', ',')} km)</span></div>
      <div class="b">terra mais próxima: ${fmtLat(r.lat)} · ${fmtLon(r.lon)}${r.nome ? ' — ' + esc(r.nome) : ''} · marcação ${Math.round(r.marcacao).toString().padStart(3, '0')}°</div>
      <div class="b" style="color:${m.cor}">${m.txt}</div>
      <button class="link" data-cp="${esc(textoResultado(p, r))}" style="font-size:13px;margin-top:4px">copiar</button></div></div>`; }).join('')}</div>` : '';
    document.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.cp).then(() => C.toast('Copiado')));
  };
  mostrar();
  document.getElementById('d-calc').onclick = async () => {
    const n = id => Number(String(document.getElementById(id).value).replace(',', '.'));
    const p = { lat_graus: n('d-lag'), lat_min: n('d-lam'), lat_hem: document.getElementById('d-lah').value, lon_graus: n('d-log'), lon_min: n('d-lom'), lon_hem: document.getElementById('d-loh').value };
    if (!(p.lat_graus >= 0 && p.lat_graus <= 90 && p.lat_min >= 0 && p.lat_min < 60 && p.lon_graus >= 0 && p.lon_graus <= 180 && p.lon_min >= 0 && p.lon_min < 60)) return C.toast('Confira a posição');
    log('Calculando…');
    const pos = { lat: decimal(p), lon: decimalLon(p) };
    ultimos = [{ p: pos, r: await distanciaTerra(pos.lat, pos.lon) }]; log(''); mostrar();
  };
  const foto = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      log('Abrindo a foto…');
      const r = await lerPosicoesDaFoto(f, 'certificados', 'oscar-barbosa-dos-santos-neto/distancia', log);
      ev.target.value = '';
      if (!r) return log('');
      if (!r.posicoes.length) return log('Não consegui ler a posição. Tente cortar mais perto das coordenadas, ou digite.');
      preencher(r.posicoes[0]);
      ultimos = [];
      for (const p of r.posicoes) ultimos.push({ p, r: await distanciaTerra(p.lat, p.lon), rotulo: p.rotulo || (r.posicoes.length > 1 ? p.texto : '') });
      log(r.posicoes.length > 1 ? `${r.posicoes.length} posições lidas — confira com a foto.` : 'Confira se a posição lida bate com a foto.'); mostrar();
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  document.getElementById('d-cam').onchange = foto;
  document.getElementById('d-gal').onchange = foto;
}
