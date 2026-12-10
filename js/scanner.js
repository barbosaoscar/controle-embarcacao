// Escanear documento com a câmera do celular: tira foto de cada página, recorta o papel, clareia o fundo
// e junta tudo num PDF, que entra na mesma fila de leitura dos certificados.
let esc = s => String(s ?? '');

const MAX = 3000;   // lado maior da página, em pixels (~250 dpi numa folha A4: nítido para ler e imprimir)
const QUALIDADE = 0.9;

// recorte do papel: procura a área clara (folha) contra o fundo mais escuro (mesa)
function caixaDoPapel(cx, w, h) {
  const k = Math.max(1, Math.floor(Math.max(w, h) / 220));
  const W = Math.floor(w / k), H = Math.floor(h / k);
  const d = cx.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(W * H);
  const hist = new Uint32Array(256);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = ((y * k) * w + x * k) * 4, l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    lum[y * W + x] = l; hist[l | 0]++;
  }
  // limiar de Otsu: separa papel claro do fundo
  let tot = W * H, soma = 0; for (let i = 0; i < 256; i++) soma += i * hist[i];
  let sB = 0, wB = 0, melhor = 0, lim = 128;
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = tot - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (soma - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > melhor) { melhor = v; lim = i; } }
  const lin = r => { let n = 0; for (let x = 0; x < W; x++) if (lum[r * W + x] > lim) n++; return n / W; };
  const col = c => { let n = 0; for (let y = 0; y < H; y++) if (lum[y * W + c] > lim) n++; return n / H; };
  let y0 = 0, y1 = H - 1, x0 = 0, x1 = W - 1;
  while (y0 < H - 1 && lin(y0) < 0.45) y0++;
  while (y1 > y0 && lin(y1) < 0.45) y1--;
  while (x0 < W - 1 && col(x0) < 0.45) x0++;
  while (x1 > x0 && col(x1) < 0.45) x1--;
  const area = ((x1 - x0) * (y1 - y0)) / (W * H);
  if (area < 0.35 || area > 0.97) return null;   // não achou a folha com segurança (ou já está enquadrada): usa a foto inteira
  const m = 2;   // pequena margem para dentro, tira a borda da mesa
  return { x: (x0 + m) * k, y: (y0 + m) * k, w: (x1 - x0 - 2 * m) * k, h: (y1 - y0 - 2 * m) * k };
}

// clareia o fundo e escurece o texto (ajuste de níveis), mantendo as cores (carimbos, assinaturas)
function niveis(cx, w, h) {
  const im = cx.getImageData(0, 0, w, h), d = im.data;
  const hs = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0; i < d.length; i += 16) { hs[0][d[i]]++; hs[1][d[i + 1]]++; hs[2][d[i + 2]]++; }
  const n = d.length / 16;
  const pct = (h, p, deCima) => { let acc = 0; if (deCima) { for (let i = 255; i >= 0; i--) { acc += h[i]; if (acc > n * p) return i; } return 255; } for (let i = 0; i < 256; i++) { acc += h[i]; if (acc > n * p) return i; } return 0; };
  // cada cor separada: o papel (a maior parte clara) vira branco, mesmo com luz amarelada
  const ajuste = hs.map(h => { const hi = pct(h, 0.15, true); const lo = Math.min(pct(h, 0.005, false), Math.round(hi * 0.35)); return hi < 60 ? null : [lo, 255 / Math.max(1, hi - lo)]; });
  if (ajuste.some(a => !a)) return;   // foto muito escura: deixa como está
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) { const [lo, f] = ajuste[c]; d[i + c] = Math.max(0, Math.min(255, (d[i + c] - lo) * f)); }
  cx.putImageData(im, 0, 0);
}

async function prepararFoto(arquivo, girar = 0) {
  const img = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  let s = Math.min(1, MAX / Math.max(img.width, img.height));
  let w = Math.round(img.width * s), h = Math.round(img.height * s);
  const a = document.createElement('canvas'); a.width = w; a.height = h;
  const ax = a.getContext('2d', { willReadFrequently: true }); ax.drawImage(img, 0, 0, w, h);
  const cx0 = caixaDoPapel(ax, w, h);
  const b = document.createElement('canvas');
  const cw = cx0 ? cx0.w : w, ch = cx0 ? cx0.h : h, vira = girar % 180 !== 0;
  b.width = vira ? ch : cw; b.height = vira ? cw : ch;
  const bx = b.getContext('2d', { willReadFrequently: true });
  bx.translate(b.width / 2, b.height / 2); bx.rotate(girar * Math.PI / 180);
  bx.drawImage(a, cx0 ? cx0.x : 0, cx0 ? cx0.y : 0, cw, ch, -cw / 2, -ch / 2, cw, ch);
  bx.setTransform(1, 0, 0, 1, 0, 0);
  niveis(bx, b.width, b.height);
  const blob = await new Promise(ok => b.toBlob(ok, 'image/jpeg', QUALIDADE));
  return { blob, w: b.width, h: b.height, url: URL.createObjectURL(blob) };
}

export function abrirScanner(aoTerminar, opc = {}) {
  if (opc.esc) esc = opc.esc;
  const toast = opc.toast || (m => alert(m));
  const paginas = [];   // { arquivo, girar, pronta }
  const ov = document.createElement('div');
  ov.className = 'visor';
  ov.innerHTML = `<div class="visor-topo"><button class="link" id="sc-fechar" style="color:#fff;font-size:16px">‹ Cancelar</button>
    <div class="visor-tit">Escanear documento</div><button class="btn sm" id="sc-ok" disabled style="background:#fff;color:var(--navy)">Usar PDF</button></div>
    <div class="visor-corpo" id="sc-corpo" style="align-items:stretch"></div>
    <div class="sc-rodape"><label class="btn" id="sc-mais" style="flex:2;text-align:center;background:#fff;color:var(--navy);font-weight:700">📷 Fotografar página<input type="file" id="sc-foto" accept="image/*" capture="environment" style="display:none"></label>
      <label class="btn ghost" style="flex:1;text-align:center;background:#2B3440;color:#fff;border-color:#4A5668">🖼 Galeria<input type="file" id="sc-gal" accept="image/*" multiple style="display:none"></label></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const fechar = () => { ov.remove(); document.body.style.overflow = ''; window.removeEventListener('popstate', fechar); paginas.forEach(p => p.pronta && URL.revokeObjectURL(p.pronta.url)); };
  ov.querySelector('#sc-fechar').onclick = () => history.back();
  history.pushState({ visor: 1 }, '');
  window.addEventListener('popstate', fechar);
  const corpo = ov.querySelector('#sc-corpo'), ok = ov.querySelector('#sc-ok');

  const desenhar = () => {
    ok.disabled = !paginas.length || paginas.some(p => !p.pronta);
    ok.textContent = paginas.length > 1 ? `Usar PDF (${paginas.length} pág.)` : 'Usar PDF';
    ov.querySelector('#sc-mais').firstChild.textContent = paginas.length ? '📷 + Página' : '📷 Fotografar página';
    corpo.innerHTML = paginas.length ? paginas.map((p, i) => `<div class="sc-pag">
        ${p.pronta ? `<img src="${p.pronta.url}" alt="">` : '<div class="visor-msg"><span class="spin"></span> Ajustando…</div>'}
        <div class="sc-ac"><span>Página ${i + 1}</span><span style="flex:1"></span>
          <button class="btn sm vz-ghost" data-gira="${i}">↻ Girar</button>
          ${i > 0 ? `<button class="btn sm vz-ghost" data-sobe="${i}">↑</button>` : ''}
          <button class="btn sm vz-ghost" data-tira="${i}">🗑</button></div></div>`).join('')
        + `<button class="btn sm vz-ghost" data-mais="1" style="align-self:center;margin:6px 0 14px;padding:12px 18px">📷 Fotografar mais uma página</button>`
      : `<div class="visor-msg" style="flex-direction:column;text-align:center;gap:6px"><div style="font-size:34px">📄</div>
          <div>Coloque o documento sobre uma superfície escura, com boa luz, e fotografe de cima.</div>
          <div style="opacity:.7">O programa recorta a folha e clareia o fundo. Para documentos de várias páginas, fotografe uma por uma.</div></div>`;
  };
  const processar = async p => {
    p.pronta = null; desenhar();
    try { p.pronta = await prepararFoto(p.arquivo, p.girar); } catch (e) { toast('Não deu para ler a foto'); paginas.splice(paginas.indexOf(p), 1); }
    desenhar();
  };
  const adicionar = ev => {
    const fs = [...ev.target.files]; ev.target.value = '';
    if (!fs.length) return;
    for (const f of fs) { const p = { arquivo: f, girar: 0, pronta: null }; paginas.push(p); processar(p); }
    setTimeout(() => corpo.scrollTo({ top: corpo.scrollHeight, behavior: 'smooth' }), 50);
  };
  ov.querySelector('#sc-foto').onchange = adicionar;
  ov.querySelector('#sc-gal').onchange = adicionar;
  corpo.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.mais) return ov.querySelector('#sc-foto').click();
    if (b.dataset.gira) { const p = paginas[+b.dataset.gira]; URL.revokeObjectURL(p.pronta?.url); p.girar = (p.girar + 90) % 360; processar(p); }
    else if (b.dataset.tira) { const [p] = paginas.splice(+b.dataset.tira, 1); URL.revokeObjectURL(p.pronta?.url); desenhar(); }
    else if (b.dataset.sobe) { const i = +b.dataset.sobe; [paginas[i - 1], paginas[i]] = [paginas[i], paginas[i - 1]]; desenhar(); }
  };
  ok.onclick = async () => {
    ok.disabled = true; ok.textContent = 'Montando…';
    try {
      const { PDFDocument } = await import('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm');
      const doc = await PDFDocument.create();
      for (const p of paginas) {
        const jpg = await doc.embedJpg(await p.pronta.blob.arrayBuffer());
        const larg = 595, alt = larg * p.pronta.h / p.pronta.w;   // largura de uma folha A4, altura proporcional
        doc.addPage([larg, alt]).drawImage(jpg, { x: 0, y: 0, width: larg, height: alt });
      }
      const agora = new Date(), dd = n => String(n).padStart(2, '0');
      const nome = `Documento escaneado ${dd(agora.getDate())}-${dd(agora.getMonth() + 1)}-${agora.getFullYear()} ${dd(agora.getHours())}h${dd(agora.getMinutes())}.pdf`;
      const arq = new File([await doc.save()], nome, { type: 'application/pdf' });
      history.back();
      aoTerminar(arq);
    } catch (e) { toast('Não deu para montar o PDF: ' + (e.message || e)); desenhar(); }
  };
  desenhar();
  ov.querySelector('#sc-foto').click();   // já abre a câmera
}
