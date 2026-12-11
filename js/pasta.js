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
export const urlPasta = token => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}pasta.html?t=${encodeURIComponent(token)}`;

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
      <div class="qr-pin noprint"><b>Documentos pessoais</b> (RG, CPF, passaporte…): <span id="qr-pin-st">…</span><br><button class="btn sm" id="qr-pin" style="margin-top:8px">Definir PIN</button></div>
      <button class="link noprint" id="qr-novo" style="margin-top:10px;font-size:12px;color:#8A95A3">Gerar QR novo (o antigo para de funcionar)</button>`;
    const pinSt = async () => { const { data } = await C.sb.rpc('tem_pin', { p_trip: t.id }); ov.querySelector('#qr-pin-st').textContent = data ? 'protegidos por PIN ✓' : 'sem PIN (ninguém vê pelo QR)'; ov.querySelector('#qr-pin').textContent = data ? 'Trocar PIN' : 'Definir PIN'; };
    pinSt();
    ov.querySelector('#qr-pin').onclick = async () => {
      const p1 = prompt(`PIN de ${TC.nomeCurto(t)} para os documentos pessoais (4 a 6 números). Combine com o tripulante:`);
      if (p1 === null) return;
      if (!/^\d{4,6}$/.test(p1.trim())) return toast('O PIN deve ter de 4 a 6 números');
      if (prompt('Repita o PIN:') !== p1) return toast('Os PINs não conferem');
      const { error } = await C.sb.rpc('definir_pin', { p_trip: t.id, p_pin: p1.trim() });
      if (error) return toast(error.message);
      toast('PIN salvo'); pinSt();
    };
    ov.querySelector('#qr-copiar').onclick = async () => { const txt = `Certificados - ${TC.nomeCurto(t)}\n${url}`; try { await navigator.clipboard.writeText(txt); toast('Link copiado com o nome'); } catch { prompt('Copie o link:', txt); } };
    const en = ov.querySelector('#qr-enviar'); if (en) en.onclick = () => navigator.share({ title: `Certificados - ${TC.nomeCurto(t)}`, text: `Certificados - ${TC.nomeCurto(t)}`, url }).catch(() => {});
    ov.querySelector('#qr-imprimir').onclick = () => { document.body.classList.add('imprimindo-qr'); window.print(); setTimeout(() => document.body.classList.remove('imprimindo-qr'), 500); };
    ov.querySelector('#qr-novo').onclick = async () => { if (confirm('Gerar um QR novo? O QR antigo (impresso ou enviado) deixa de funcionar.')) { await desenhar(true); toast('QR novo gerado'); } };
  };
  try { await desenhar(false); } catch (e) { ov.querySelector('#qr-cartao').innerHTML = `<div class="visor-msg" style="color:#900">Não gerou: ${esc(e.message || e)}</div>`; }
}

// ---------- página pública (sem login) ----------
function status(c, col, todos) {
  const { R } = C;
  const v = (c?.valor || '').trim();
  const pd0 = s => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  const vale = x => { const y = x.validade ? R.d(x.validade) : pd0(x.valor); return y && y >= R.hoje(); };
  // estanqueidade inicial 24 h (BU-I): ok enquanto a reciclagem de 8 h (BU) estiver válida
  const recBU = c?.coluna === 'BU-I' && todos.some(x => x.coluna === 'BU' && vale(x));
  if (!v) return { cls: 'n', txt: '' };
  if (v === '-') return recBU ? { cls: 'o', txt: 'ok (reciclagem)' } : { cls: 'n', txt: '' };
  if (c.ignorar) return { cls: 'i', txt: 'não precisa renovar' };   // o Imediato marcou para não acompanhar
  if (/indeter/i.test(v)) return { cls: 'o', txt: 'Indeterminado' };
  const pd = s => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  const dt = c.validade ? R.d(c.validade) : pd(v);
  if (!dt) return { cls: 'n', txt: v };
  if (col?.sem_validade) return { cls: 'n', txt: R.br(dt) };
  const d = R.difDias(R.hoje(), dt);
  const coberto = (c.coluna === 'BQ' || c.coluna === 'BM' || /admissional/i.test(c.certificado || '') || (/NR-?\s?30/i.test(c.certificado || '') && !/34/.test(c.certificado || '') && /inicial/i.test(c.certificado || ''))) && todos.some(x => x.coluna !== 'BU' && /peri[oó]dico/i.test(x.certificado || '') && /30|34/.test(x.certificado || '') && (() => { const y = x.validade ? R.d(x.validade) : pd(x.valor); return y && y >= R.hoje(); })());
  if (coberto || recBU) return { cls: 'o', txt: d < 0 ? 'ok (reciclagem)' : 'val. ' + R.br(dt) };
  return { cls: d < 0 ? 'v' : d <= 90 ? 'a' : 'o', txt: (d < 0 ? 'vencido ' : 'val. ') + R.br(dt) };
}

export async function telaPasta(token, pin = null) {
  const { sb, esc, app } = C;
  document.title = 'Meus certificados';
  if (!pin) app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Meus certificados</div><div class="t2">Carregando…</div></header><div class="vazio"><span class="spin"></span></div></div>`;
  let d;
  try {
    const r = await sb.functions.invoke('pasta-tripulante', { body: { token, pin } });
    if (r.error) {
      let j = {}; try { j = await r.error.context.json(); } catch {}
      if (j.erro_pin) { const m = document.getElementById('pz-pin-msg'); if (m) { m.textContent = j.erro_pin; m.style.color = '#B3261E'; } const b = document.getElementById('pz-pin-ok'); if (b) b.disabled = false; return; }
      throw new Error(j.erro || r.error.message);
    }
    d = r.data;
  } catch (e) {
    app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Meus certificados</div></header><div class="vazio">${esc(e.message || e)}</div></div>`;
    return;
  }
  const t = d.tripulante;
  if (!C.S.cols.length) C.S.cols = d.colunas;
  const porCol = Object.fromEntries(d.certificados.map(c => [c.coluna, c]));
  const monta = a => {
    const p = TC.caminhoPadrao(a, t);
    const col = d.colunas.find(c => c.coluna === a.coluna);
    return { a, pasta: a.pessoal ? '🔓 Documentos pessoais' : p.pasta.split('/').pop(), nome: p.nome, titulo: p.nome.replace(/\.\w+$/, ''), st: col && !a.pessoal ? status(porCol[a.coluna], col, d.certificados) : { cls: 'n', txt: '' } };
  };
  const itens = d.arquivos.map(monta).sort((x, y) => (x.a.pessoal ? 1 : 0) - (y.a.pessoal ? 1 : 0) || x.pasta.localeCompare(y.pasta) || x.nome.localeCompare(y.nome));
  const grupos = {};
  itens.forEach(x => (grupos[x.pasta] ||= []).push(x));
  const comArq = new Set(d.arquivos.map(a => a.coluna));
  const semArq = d.certificados.filter(c => !c.pessoal && !comArq.has(c.coluna) && c.valor && c.valor.trim() !== '-' && d.colunas.some(k => k.coluna === c.coluna && k.certificado && k.certificado.trim() && k.coluna !== 'CT'));
  const pref = TC.nomeCurto(t) + ' - ';
  const limpaTit = x => x.titulo.replace(pref, '').replace(/\s*-\s*Val\.\s*[\d.]+$/, '');
  const cadeado = !d.liberado && d.qtd_pessoais > 0
    ? `<div class="cap">🔒 Documentos pessoais (${d.qtd_pessoais})</div><div class="card"><div class="form">${d.tem_pin
        ? `<div class="muted">RG, CPF, título, passaporte e outros documentos pessoais. Só você pode abrir, com o seu PIN.</div>
           <div style="display:flex;gap:8px"><input id="pz-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="PIN (4 a 6 números)" style="flex:1"><button class="btn" id="pz-pin-ok" style="flex:none">Abrir</button></div>
           <div id="pz-pin-msg" class="muted"></div>`
        : '<div class="muted">Seus documentos pessoais ficam protegidos por um PIN. Peça ao Imediato para cadastrar o seu.</div>'}</div></div>`
    : '';
  app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t2">Stim Star Brasil · somente leitura</div><div class="t1" style="margin-top:4px">${esc(TC.nomeCurto(t))}</div>
    <div class="t2">${esc(t.nome)} · ${itens.length} documento(s)${d.liberado ? ' · pessoais liberados' : ''}</div>
    ${itens.length ? '<div style="margin-top:12px"><button class="btn sm" style="background:#fff;color:var(--navy)" id="pz-zip">Baixar tudo (.zip)</button></div>' : ''}<div id="pz-log" class="t2" style="margin-top:6px"></div></header>
  ${Object.entries(grupos).map(([g, xs]) => `<div class="cap">${esc(g.replace(/^[A-Z]\) /, ""))}</div><div class="card">${xs.map(x => `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(limpaTit(x))}</div></div>${x.st.txt ? `<span class="pill ${x.st.cls}">${esc(x.st.txt)}</span>` : ''}<button class="link" data-ver="${esc(x.a.caminho)}" style="font-size:18px;padding:0 6px" title="Ver">📄</button></div>`).join('')}</div>`).join('') || '<div class="vazio">Nenhum documento guardado ainda.</div>'}
  ${semArq.length ? `<div class="cap">Registrados sem PDF guardado (${semArq.length})</div><div class="card">${semArq.map(c => { const s = status(c, d.colunas.find(k => k.coluna === c.coluna), d.certificados); return `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(c.certificado)}</div></div>${s.txt ? `<span class="pill ${s.cls}">${esc(s.txt)}</span>` : ''}</div>`; }).join('')}</div>` : ''}
  ${cadeado}
  <div class="muted" style="padding:10px 18px">Toque no 📄 para ver, baixar ou enviar (WhatsApp, e-mail). Os links valem por 1 hora: se algo não abrir, atualize a página. Para corrigir ou incluir um documento, fale com o Imediato.</div>
  <div style="height:16px"></div></div>`;
  app.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => {
    const x = itens.find(y => y.a.caminho === b.dataset.ver);
    // com o PIN, o próprio tripulante pode girar páginas de PDF de lado ou de cabeça para baixo
    const salvarGiro = d.liberado && pin ? async rotacoes => {
      const r = await sb.functions.invoke('pasta-tripulante', { body: { token, pin, girar: { caminho: x.a.caminho, rotacoes } } });
      if (r.error) { let j = {}; try { j = await r.error.context.json(); } catch { } return { error: { message: j.erro || j.erro_pin || r.error.message } }; }
      setTimeout(() => telaPasta(token, pin), 0);   // links novos: a pasta já mostra o arquivo girado
      return { error: null };
    } : null;
    TC.verArquivo(x.a.caminho, x.titulo, { url: x.a.url, salvarGiro });
  });
  const ok = document.getElementById('pz-pin-ok');
  if (ok) {
    const inp = document.getElementById('pz-pin');
    const enviar = () => { const v = inp.value.trim(); if (!/^\d{4,6}$/.test(v)) { document.getElementById('pz-pin-msg').textContent = 'O PIN tem de 4 a 6 números.'; return; } ok.disabled = true; document.getElementById('pz-pin-msg').textContent = 'Conferindo…'; telaPasta(token, v); };
    ok.onclick = enviar; inp.onkeydown = e => { if (e.key === 'Enter') enviar(); };
  }
  const z = document.getElementById('pz-zip');
  if (z) z.onclick = async () => {
    const lg = document.getElementById('pz-log');
    const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
    const zip = new JSZip();
    let n = 0;
    for (const x of itens) {
      if (!x.a.url) continue;
      const pasta = x.a.pessoal ? 'Documentos pessoais' : x.pasta;
      try { zip.file(`${pasta}/${x.nome}`, await (await fetch(x.a.url)).blob()); } catch {}
      lg.textContent = `${++n}/${itens.length}`;
    }
    lg.textContent = 'Compactando…';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await zip.generateAsync({ type: 'blob' }));
    a.download = `${TC.nomeCurto(t)} - Certificados - ${C.R.br(C.R.hoje()).replace(/\//g, '.')}.zip`;
    a.click(); lg.textContent = '';
  };
}
