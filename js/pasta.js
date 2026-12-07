// Pasta pessoal do tripulante pelo QR code: só ver e baixar os documentos dele, sem login e sem alterar nada.
import * as TC from './tripcerts.js';
let C = null;   // { sb, R, esc, toast, app, S }
export function initPasta(ctx) { C = ctx; }

function carregarScript(src, global) {
  return new Promise((ok, erro) => { if (window[global]) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = erro; document.head.appendChild(s); });
}
export async function qrSvg(texto, cel = 5) {
  await carregarScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', 'qrcode');
  const qr = window.qrcode(0, 'M'); qr.addData(texto); qr.make();
  return qr.createSvgTag({ cellSize: cel, margin: 2, scalable: true });
}
const novoToken = () => { const b = crypto.getRandomValues(new Uint8Array(24)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const urlPasta = token => `${location.origin}${location.pathname}#meu/${token}`;

// Link atual do tripulante (cria se ainda não tiver). novo=true invalida o anterior.
export async function obterLink(tripId, novo = false) {
  const { sb } = C;
  if (!novo) {
    const { data } = await sb.from('tripulante_links').select('token').eq('tripulante_id', tripId).eq('ativo', true).order('criado_em', { ascending: false }).limit(1);
    if (data?.length) return data[0].token;
  } else await sb.from('tripulante_links').update({ ativo: false }).eq('tripulante_id', tripId);
  const token = novoToken();
  const { error } = await sb.from('tripulante_links').insert({ token, tripulante_id: tripId, ativo: true });
  if (error) throw error;
  return token;
}
export async function linksDe(ids) {
  const { data } = await C.sb.from('tripulante_links').select('token, tripulante_id').in('tripulante_id', ids).eq('ativo', true);
  const m = {}; (data || []).forEach(r => { m[r.tripulante_id] = r.token; });
  for (const id of ids) if (!m[id]) m[id] = await obterLink(id);
  return m;
}

// Janela com o QR na tela do tripulante (Imediato e barco)
export async function abrirQr(t) {
  const { esc, toast } = C;
  const ov = document.createElement('div');
  ov.className = 'visor';
  ov.innerHTML = `<div class="visor-topo"><button class="link" id="qr-fechar" style="color:#fff;font-size:16px">‹ Fechar</button><div class="visor-tit">Pasta pessoal · ${esc(TC.nomeCurto(t))}</div></div>
    <div class="visor-corpo" style="justify-content:center"><div class="qr-cartao" id="qr-cartao"><div class="visor-msg" style="color:#555"><span class="spin"></span> Gerando…</div></div></div>`;
  document.body.appendChild(ov);
  const fechar = () => { ov.remove(); window.removeEventListener('hashchange', fechar); };
  ov.querySelector('#qr-fechar').onclick = fechar;
  window.addEventListener('hashchange', fechar);
  const desenhar = async (novo) => {
    const token = await obterLink(t.id, novo);
    const url = urlPasta(token);
    ov.querySelector('#qr-cartao').innerHTML = `<div class="qr-nome">${esc(TC.nomeCurto(t))}</div><div class="qr-sub">Meus certificados · Stim Star Brasil</div>
      <div class="qr-img">${await qrSvg(url, 6)}</div>
      <div class="qr-txt">Aponte a câmera do celular para ver e baixar os seus documentos.</div>
      <div class="qr-botoes noprint"><button class="btn sm" id="qr-copiar">Copiar link</button>${navigator.share ? '<button class="btn sm ghost" id="qr-enviar">Enviar</button>' : ''}<button class="btn sm ghost" id="qr-imprimir">Imprimir</button></div>
      <button class="link noprint" id="qr-novo" style="margin-top:10px;font-size:12px;color:#8A95A3">Gerar QR novo (o antigo para de funcionar)</button>`;
    ov.querySelector('#qr-copiar').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copiado'); } catch { prompt('Copie o link:', url); } };
    const en = ov.querySelector('#qr-enviar'); if (en) en.onclick = () => navigator.share({ title: 'Meus certificados', text: `Pasta de certificados – ${TC.nomeCurto(t)}`, url }).catch(() => {});
    ov.querySelector('#qr-imprimir').onclick = () => { document.body.classList.add('imprimindo-qr'); window.print(); setTimeout(() => document.body.classList.remove('imprimindo-qr'), 500); };
    ov.querySelector('#qr-novo').onclick = async () => { if (confirm('Gerar um QR novo? O QR antigo (impresso ou enviado) deixa de funcionar.')) { await desenhar(true); toast('QR novo gerado'); } };
  };
  try { await desenhar(false); } catch (e) { ov.querySelector('#qr-cartao').innerHTML = `<div class="visor-msg" style="color:#900">Não gerou: ${esc(e.message || e)}</div>`; }
}

// ---------- página pública (sem login) ----------
function status(c, col, todos) {
  const { R } = C;
  const v = (c?.valor || '').trim();
  if (!v || v === '-') return { cls: 'n', txt: '' };
  if (/indeter/i.test(v)) return { cls: 'o', txt: 'Indeterminado' };
  const pd = s => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  const dt = c.validade ? R.d(c.validade) : pd(v);
  if (!dt) return { cls: 'n', txt: v };
  if (col?.sem_validade) return { cls: 'n', txt: R.br(dt) };
  const d = R.difDias(R.hoje(), dt);
  if (d < 0 && /admissional/i.test(c.certificado || '') && todos.some(x => /peri[oó]dico/i.test(x.certificado) && (() => { const y = x.validade ? R.d(x.validade) : pd(x.valor); return y && y >= R.hoje(); })())) return { cls: 'o', txt: 'ok (reciclagem)' };
  return { cls: d < 0 ? 'v' : d <= 90 ? 'a' : 'o', txt: (d < 0 ? 'vencido ' : 'val. ') + R.br(dt) };
}

export async function telaPasta(token) {
  const { sb, esc, app } = C;
  document.title = 'Meus certificados';
  app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Meus certificados</div><div class="t2">Carregando…</div></header><div class="vazio"><span class="spin"></span></div></div>`;
  let d;
  try {
    const r = await sb.functions.invoke('pasta-tripulante', { body: { token } });
    if (r.error) { let m = r.error.message; try { m = (await r.error.context.json()).erro || m; } catch {} throw new Error(m); }
    d = r.data;
  } catch (e) {
    app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Meus certificados</div></header><div class="vazio">${esc(e.message || e)}</div></div>`;
    return;
  }
  const t = d.tripulante;
  if (!C.S.cols.length) C.S.cols = d.colunas;
  const porCol = Object.fromEntries(d.certificados.map(c => [c.coluna, c]));
  const grupos = {};
  const itens = d.arquivos.map(a => {
    const p = TC.caminhoPadrao(a, t);
    const col = d.colunas.find(c => c.coluna === a.coluna);
    return { a, pasta: p.pasta.split('/').pop(), nome: p.nome, titulo: p.nome.replace(/\.\w+$/, ''), st: col ? status(porCol[a.coluna], col, d.certificados) : { cls: 'n', txt: a.validade ? 'val. ' + C.R.br(C.R.d(a.validade)) : '' } };
  }).sort((x, y) => x.pasta.localeCompare(y.pasta) || x.nome.localeCompare(y.nome));
  itens.forEach(x => (grupos[x.pasta] ||= []).push(x));
  const comArq = new Set(d.arquivos.map(a => a.coluna));
  const semArq = d.certificados.filter(c => !comArq.has(c.coluna) && c.valor && c.valor.trim() !== '-' && d.colunas.some(k => k.coluna === c.coluna && k.certificado && k.certificado.trim() && k.coluna !== 'CT'));
  const pref = TC.nomeCurto(t) + ' - ';
  app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t2">Stim Star Brasil · somente leitura</div><div class="t1" style="margin-top:4px">${esc(TC.nomeCurto(t))}</div>
    <div class="t2">${esc(t.nome)} · ${itens.length} documento(s)</div>
    ${itens.length ? '<div style="margin-top:12px"><button class="btn sm" style="background:#fff;color:var(--navy)" id="pz-zip">Baixar tudo (.zip)</button></div>' : ''}<div id="pz-log" class="t2" style="margin-top:6px"></div></header>
  ${Object.entries(grupos).map(([g, xs]) => `<div class="cap">${esc(g)}</div><div class="card">${xs.map((x, i) => `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(x.titulo.replace(pref, '').replace(/\s*-\s*Val\.\s*[\d.]+$/, ''))}</div></div>${x.st.txt ? `<span class="pill ${x.st.cls}">${esc(x.st.txt)}</span>` : ''}<button class="link" data-ver="${esc(x.a.caminho)}" style="font-size:18px;padding:0 6px" title="Ver">📄</button></div>`).join('')}</div>`).join('') || '<div class="vazio">Nenhum documento guardado ainda.</div>'}
  ${semArq.length ? `<div class="cap">Registrados sem PDF guardado (${semArq.length})</div><div class="card">${semArq.map(c => { const s = status(c, d.colunas.find(k => k.coluna === c.coluna), d.certificados); return `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(c.certificado)}</div></div>${s.txt ? `<span class="pill ${s.cls}">${esc(s.txt)}</span>` : ''}</div>`; }).join('')}</div>` : ''}
  <div class="muted" style="padding:10px 18px">Os links valem por 1 hora: se algo não abrir, atualize a página. Para corrigir ou incluir um documento, fale com o Imediato.</div>
  <div style="height:16px"></div></div>`;
  app.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => {
    const x = itens.find(y => y.a.caminho === b.dataset.ver);
    TC.verArquivo(x.a.caminho, x.titulo, { url: x.a.url });
  });
  const z = document.getElementById('pz-zip');
  if (z) z.onclick = async () => {
    const lg = document.getElementById('pz-log');
    const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
    const zip = new JSZip();
    let n = 0;
    for (const x of itens) {
      if (!x.a.url) continue;
      try { zip.file(`${x.pasta}/${x.nome}`, await (await fetch(x.a.url)).blob()); } catch {}
      lg.textContent = `${++n}/${itens.length}`;
    }
    lg.textContent = 'Compactando…';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await zip.generateAsync({ type: 'blob' }));
    a.download = `${TC.nomeCurto(t)} - Certificados - ${C.R.br(C.R.hoje()).replace(/\//g, '.')}.zip`;
    a.click(); lg.textContent = '';
  };
}
