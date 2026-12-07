// Assinaturas para os formulários (só o Imediato). Foto da assinatura em papel branco → PNG transparente e recortado.
let C = null;   // { sb, esc, toast }
export function initAssinaturas(ctx) { C = ctx; }

const TIPOS = { assinatura: 'Assinatura', rubrica: 'Rubrica', assinatura_carimbo: 'Assinatura com carimbo', rubrica_carimbo: 'Rubrica com carimbo' };

// Fundo claro vira transparente, a tinta fica escura, recorta nas bordas da assinatura
export async function limparAssinatura(arquivo) {
  const bmp = await createImageBitmap(arquivo);
  const f = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * f), h = Math.round(bmp.height * f);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);   // PNG já sem fundo: transparente vira papel branco
  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  // fundo local (a foto quase nunca tem luz por igual): clareza máxima em blocos, suavizada
  const lum = new Float32Array(w * h);
  const lum0 = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum0[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {   // desfoque leve: some granulado e moiré de tela
    let sm = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const yy = y + j, xx = x + k; if (yy >= 0 && yy < h && xx >= 0 && xx < w) { sm += lum0[yy * w + xx]; n++; } }
    lum[y * w + x] = sm / n;
  }
  const B = 24, bw = Math.ceil(w / B), bh = Math.ceil(h / B), blk = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const v = [];
    for (let y = by * B; y < Math.min(h, by * B + B); y += 2) for (let x = bx * B; x < Math.min(w, bx * B + B); x += 2) v.push(lum[y * w + x]);
    v.sort((p, q) => p - q); blk[by * bw + bx] = v[Math.floor(v.length * 0.9)] || 255;
  }
  const suav = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let mx = 0;   // máximo na vizinhança: um bloco todo de tinta herda o papel do lado
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const yy = by + j, xx = bx + k; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) mx = Math.max(mx, blk[yy * bw + xx]); }
    suav[by * bw + bx] = mx;
  }
  const fundoEm = (x, y) => {
    const fx = Math.min(bw - 1, Math.max(0, x / B - 0.5)), fy = Math.min(bh - 1, Math.max(0, y / B - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(bw - 1, x0 + 1), y1 = Math.min(bh - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    return (suav[y0 * bw + x0] * (1 - tx) + suav[y0 * bw + x1] * tx) * (1 - ty) + (suav[y1 * bw + x0] * (1 - tx) + suav[y1 * bw + x1] * tx) * ty;
  };
  let x0 = w, y0 = h, x1 = 0, y1 = 0; const lin = new Uint32Array(h), col = new Uint32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, r = lum[i] / Math.max(40, fundoEm(x, y));   // 1 = papel, menor = tinta
    const a = r >= 0.6 ? 0 : Math.min(255, Math.round((0.6 - r) / 0.25 * 255));
    const cor = d[i * 4 + 2] > d[i * 4] + 25 ? [20, 40, 120] : [20, 24, 45];     // mantém azul se a caneta for azul
    d[i * 4] = cor[0]; d[i * 4 + 1] = cor[1]; d[i * 4 + 2] = cor[2]; d[i * 4 + 3] = a;
    if (a > 160) { lin[y]++; col[x]++; }
  }
  for (let y = 0; y < h; y++) if (lin[y] >= 3) { if (y < y0) y0 = y; y1 = y; }
  for (let x = 0; x < w; x++) if (col[x] >= 3) { if (x < x0) x0 = x; x1 = x; }
  if (x1 <= x0) throw new Error('Não achei a assinatura na foto');
  ctx.putImageData(im, 0, 0);
  const m = 8, cw = Math.min(w, x1 - x0 + 2 * m), ch = Math.min(h, y1 - y0 + 2 * m);
  const out = document.createElement('canvas'); out.width = cw; out.height = ch;
  out.getContext('2d').drawImage(cv, Math.max(0, x0 - m), Math.max(0, y0 - m), cw, ch, 0, 0, cw, ch);
  return new Promise(ok => out.toBlob(ok, 'image/png'));
}

export async function htmlAssinaturas(t) {
  const { sb, esc } = C;
  const { data } = await sb.from('assinaturas').select('*').eq('tripulante_id', t.id);
  const imgs = [];
  for (const a of data || []) {
    const r = await sb.storage.from('assinaturas').download(a.caminho);
    if (!r.error) imgs.push({ a, url: URL.createObjectURL(r.data) });
  }
  return `<div class="cap">Assinatura para formulários</div><div class="card"><div class="form">
    ${imgs.length ? `<div style="display:flex;gap:10px;flex-wrap:wrap">${imgs.map(x => `<div class="ass-box"><img src="${x.url}" alt=""><div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span class="muted">${esc(TIPOS[x.a.tipo] || x.a.tipo)}</span><button class="link" data-ass-apagar="${esc(x.a.caminho)}" style="font-size:15px;padding:0 2px;color:#B0B8C3" title="Apagar">🗑</button></div></div>`).join('')}</div>` : '<div class="muted">Sem assinatura cadastrada.</div>'}
    <div class="muted">Para trocar uma assinatura, envie outra do mesmo tipo (ela substitui a antiga) ou apague no 🗑.</div>
    <div class="muted">Foto da assinatura em <b>papel branco sem linha</b>, bem iluminada e de perto. O app tira o fundo e recorta.</div>
    <div style="display:flex;gap:8px"><select id="ass-tipo" style="flex:1">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    <label class="btn sm" style="display:inline-flex;align-items:center;cursor:pointer">Escolher foto<input type="file" id="ass-arq" accept="image/*" style="display:none"></label></div>
    <div id="ass-prev"></div></div></div>`;
}

export function ligarAssinaturas(t, depois) {
  const { sb, toast } = C;
  document.querySelectorAll('[data-ass-apagar]').forEach(b => b.onclick = async () => {
    const caminho = b.dataset.assApagar;
    if (!confirm('Apagar esta assinatura? Os formulários deixam de usá-la.')) return;
    await sb.storage.from('assinaturas').remove([caminho]);
    const r = await sb.from('assinaturas').delete().eq('tripulante_id', t.id).eq('caminho', caminho);
    if (r.error) return toast(r.error.message);
    const { count } = await sb.from('assinaturas').select('caminho', { count: 'exact', head: true }).eq('tripulante_id', t.id);
    if (!count) await sb.from('tripulantes').update({ pendencias: 'Sem assinatura cadastrada' }).eq('id', t.id).is('pendencias', null);
    toast('Assinatura apagada'); depois && depois();
  });
  const inp = document.getElementById('ass-arq'); if (!inp) return;
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    const prev = document.getElementById('ass-prev');
    prev.innerHTML = '<div class="muted"><span class="spin"></span> Limpando o fundo…</div>';
    try {
      const png = await limparAssinatura(f);
      const url = URL.createObjectURL(png);
      prev.innerHTML = `<div class="ass-box grande"><img src="${url}" alt=""></div><div class="muted">Ficou boa? Se aparecer sujeira ou linha, tire outra foto em papel branco.</div>
        <div style="display:flex;gap:8px"><button class="btn" id="ass-salvar" style="flex:2">Salvar assinatura</button><button class="btn ghost" id="ass-cancelar" style="flex:1">Cancelar</button></div>`;
      document.getElementById('ass-cancelar').onclick = () => { prev.innerHTML = ''; inp.value = ''; };
      document.getElementById('ass-salvar').onclick = async () => {
        const tipo = document.getElementById('ass-tipo').value;
        const caminho = `${t.id}/${tipo}.png`;
        let r = await sb.storage.from('assinaturas').upload(caminho, png, { contentType: 'image/png', upsert: true });
        if (r.error) return toast(r.error.message);
        r = await sb.from('assinaturas').upsert({ tripulante_id: t.id, tipo, caminho }, { onConflict: 'tripulante_id,caminho' });
        if (r.error) return toast(r.error.message);
        await sb.from('tripulantes').update({ pendencias: null }).eq('id', t.id).eq('pendencias', 'Sem assinatura cadastrada');
        toast('Assinatura salva'); depois && depois();
      };
    } catch (e) { prev.innerHTML = `<div class="aviso">${C.esc(e.message || e)}</div>`; }
  };
}
