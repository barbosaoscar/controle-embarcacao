// Listas de tripulantes para a DUV: Crew List padrão ANVISA e Crew List modelo NORMAM (Marinha), DMS e Declaração, em Word e PDF.
// O app só manda o pedido (quem entra, datas e portos); o gerador no GitHub busca nome, nascimento, nacionalidade e CIR no Supabase.
let C;   // { sb, R, esc, toast, app, S, carregarCert, escalaLista, dispararGerador, verArquivo }
export function initListas(ctx) { C = ctx; }

const pd = (d) => { const x = new Date(d); return `${String(x.getDate()).padStart(2, '0')}.${String(x.getMonth() + 1).padStart(2, '0')}.${x.getFullYear()}`; };
let timer = null;

export async function telaListas() {
  const { R, esc, S } = C;
  clearTimeout(timer);
  await C.carregarCert();
  const atual = R.embarqueAtual(C.escalaLista());
  const def = { porto: 'Rio de Janeiro – RJ', procedencia: 'Bacia de Campos – RJ', local: 'Bacia de Campos - RJ', local_normam: 'Rio de Janeiro - RJ', lugar: 'Niterói-RJ', ...(S.cfg.duv || {}) };
  const ativos = S.tripTodos.filter(t => t.ativo !== false);
  const emb = atual ? `${pd(atual.inicio)} – ${def.lugar}` : '';
  const des = atual ? `${pd(atual.fim)} – ${def.lugar}` : '';
  const adm = S.papel === 'admin';
  // conferência dos dados que entram na lista da Marinha (só o admin vê esses dados)
  const falta = t => {
    if (!adm) return '';
    const c = S.cert.find(x => x.tripulante_id === t.id && x.coluna === 'V');
    const f = [];
    if (!t.cir_numero) f.push('sem nº de inscrição (CIR)');
    if (!t.nascimento) f.push('sem data de nascimento');
    if (!c?.validade) f.push('sem validade da CIR');
    else if (c.validade < R.iso(R.hoje())) f.push('CIR vencida');
    return f.join(' · ');
  };
  const { data: hist } = await C.sb.from('listas_tripulantes').select('id,criado_em,status,erro,arquivos,pedido').order('id', { ascending: false }).limit(6);
  const dms = (hist || []).find(h => h.pedido?.dms)?.pedido.dms || {};
  // emissão do Certificado de Controle Sanitário de Bordo (item 8.02 da planilha do barco)
  const { data: ccsI } = await C.sb.from('itens_seguranca').select('item,emissao').eq('origem', 'embarcacao').ilike('item', '%Controle%Sanit%').not('emissao', 'is', null).order('emissao', { ascending: false }).limit(1);
  const ccs = ccsI?.[0]?.emissao || dms.ccs_data;
  const amanha = R.iso(R.addDias(R.hoje(), 1)), hoje = R.iso(R.hoje());
  C.app.innerHTML = `<div class="wrap"><header class="hdr ${S.papel === 'bordo' ? 'red' : ''}"><a class="link" style="color:#fff;padding:0" href="#tripulantes">‹ Tripulantes</a><div class="t1" style="margin-top:6px">Listas de tripulantes (DUV)</div><div class="t2">Crew Lists ANVISA e NORMAM, DMS e Declaração · Word e PDF</div></header>
  <div class="cap">CHEGADA / PARTIDA</div>
  <div class="card"><div class="form">
    <label>Porto de chegada / partida</label><input id="l-porto" value="${esc(def.porto)}">
    <label>Data de chegada / partida</label><input id="l-data" type="date" value="${amanha}">
    <label>Porto de procedência</label><input id="l-proc" value="${esc(def.procedencia)}">
    <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Local (ANVISA)</label><input id="l-local" value="${esc(def.local)}"></div><div style="flex:1;min-width:0"><label>Local (NORMAM)</label><input id="l-localn" value="${esc(def.local_normam)}"></div></div>
    <label>Data do documento</label><input id="l-doc" type="date" value="${hoje}">
  </div></div>
  <div class="cap">DMS E DECLARAÇÃO (ANVISA)</div>
  <div class="card"><div class="form">
    <label style="display:flex;gap:8px;align-items:center;margin-top:0"><input type="checkbox" id="d-on" checked style="width:auto;height:auto"> Gerar também a DMS e a Declaração</label>
    <div id="d-campos">
    <label>Indo para</label><input id="d-para" value="${esc(dms.para || def.porto)}">
    <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Cert. sanitário emitido em</label><input id="d-ccsl" value="${esc(dms.ccs_local || 'Niterói - RJ')}"></div><div style="flex:1;min-width:0"><label>Data de emissão</label><input id="d-ccsd" type="date" value="${esc(ccs || '')}"></div></div>
    <label>Portos de escala (últimos 30 dias, com data de saída)</label><textarea id="d-esc" rows="2" placeholder="05/11/2026 – Porto de Niterói – RJ // 16/11/2026 – Porto de Niterói - RJ">${esc(dms.escalas || '')}</textarea>
    <label>Último atendimento no Livro Médico</label><input id="d-atend" type="date" value="${esc(dms.ult_atend || '')}">
    </div>
  </div></div>
  <div class="muted" style="margin:6px 16px 0">A DMS sai com todas as questões de saúde como “Não” e reinspeção “Sim”, igual ao modelo. Se houver caso a bordo, ajuste no Word.</div>
  <div class="cap">QUEM ENTRA NA LISTA</div>
  <div class="card">${ativos.map(t => { const on = t.a_bordo; const fl = falta(t); return `<div class="item lst-pessoa" data-id="${esc(t.id)}" style="flex-wrap:wrap;align-items:flex-start">
      <label style="display:flex;gap:10px;align-items:center;flex:1;min-width:0"><input type="checkbox" class="l-on" ${on ? 'checked' : ''} style="width:auto;height:auto"><span class="pill n">${esc(t.cargo)}</span><span class="a" style="min-width:0">${esc(t.nome)}</span></label>
      <div class="lst-datas" ${on ? '' : 'hidden'}><input class="l-emb" value="${esc(emb)}" placeholder="Embarque"><input class="l-des" value="${esc(des)}" placeholder="Desembarque"></div>
      ${fl && on ? `<div class="b" style="width:100%;color:var(--red2)">⚠ ${esc(fl)}</div>` : ''}</div>`; }).join('')}</div>
  <div class="muted" style="margin:6px 16px 0">Embarque e desembarque já vêm do embarque atual. Ajuste quem desembarca ou embarca em outra data. Nome, nacionalidade, nascimento e CIR saem do cadastro de cada tripulante${adm ? ' (Mais → Tripulantes → abrir o tripulante)' : ''}.</div>
  <div style="margin:12px 16px"><button class="btn red" id="l-gerar" style="width:100%">Gerar listas (Word e PDF)</button></div>
  <div class="cap">ÚLTIMAS LISTAS</div>
  <div class="card" id="l-hist">${(hist || []).map(h => linhaHist(h)).join('') || '<div class="vazio">Nenhuma lista gerada ainda.</div>'}</div>
  <div style="height:16px"></div></div>`;

  C.app.querySelectorAll('.lst-pessoa .l-on').forEach(cb => cb.onchange = () => { cb.closest('.lst-pessoa').querySelector('.lst-datas').hidden = !cb.checked; });
  ligarHist();
  document.getElementById('d-on').onchange = e => { document.getElementById('d-campos').hidden = !e.target.checked; };
  document.getElementById('l-gerar').onclick = async () => {
    const v = id => document.getElementById(id).value.trim();
    const pessoas = [...C.app.querySelectorAll('.lst-pessoa')].filter(el => el.querySelector('.l-on').checked)
      .map(el => ({ id: el.dataset.id, embarque: el.querySelector('.l-emb').value.trim(), desembarque: el.querySelector('.l-des').value.trim() }));
    if (!pessoas.length) return C.toast('Marque quem entra na lista');
    if (!v('l-data') || !v('l-doc')) return C.toast('Preencha as datas');
    const cab = { porto: v('l-porto'), data: v('l-data'), procedencia: v('l-proc'), local: v('l-local'), local_normam: v('l-localn'), data_doc: v('l-doc') };
    const b = document.getElementById('l-gerar'); b.disabled = true; b.textContent = 'Enviando pedido…';
    const pedido = { cab, pessoas };
    if (document.getElementById('d-on').checked) {
      if (!v('d-ccsd') || !v('d-atend')) return C.toast('Preencha a emissão do certificado sanitário e o último atendimento');
      pedido.dms = { de: cab.procedencia, para: v('d-para'), ccs_local: v('d-ccsl'), ccs_data: v('d-ccsd'), escalas: v('d-esc') || 'N/A', ult_atend: v('d-atend') };
    }
    const { error } = await C.sb.from('listas_tripulantes').insert({ pedido });
    if (error) { b.disabled = false; b.textContent = 'Gerar listas (Word e PDF)'; return C.toast(error.message); }
    if (adm) C.sb.from('config').upsert({ chave: 'duv', valor: { porto: cab.porto, procedencia: cab.procedencia, local: cab.local, local_normam: cab.local_normam, lugar: def.lugar } }).then(() => {});
    await C.dispararGerador().catch(() => {});
    C.toast('Pedido enviado. As listas ficam prontas em 1 a 3 minutos.');
    telaListas();
  };
  if ((hist || []).some(h => h.status === 'pedido' || h.status === 'gerando')) timer = setTimeout(atualizarHist, 10000);
}

function linhaHist(h) {
  const { R, esc } = C;
  const quando = new Date(h.criado_em);
  const t = `${R.br(quando, false)} ${String(quando.getHours()).padStart(2, '0')}:${String(quando.getMinutes()).padStart(2, '0')} · ${h.pedido?.pessoas?.length || 0} tripulantes · chegada ${h.pedido?.cab?.data ? R.br(R.d(h.pedido.cab.data), false) : ''}`;
  if (h.status === 'pronto' && h.arquivos) {
    const a = h.arquivos;
    return `<div class="item" style="flex-wrap:wrap"><div class="tx" style="width:100%"><div class="a" style="font-size:13px">${esc(t)}</div></div>
      <div class="lst-arqs"><span>ANVISA</span><button class="btn sm" data-pdf="${esc(a.anvisa.pdf)}" data-tit="Crew List ANVISA">PDF</button><button class="btn sm ghost" data-doc="${esc(a.anvisa.docx)}">Word</button>
      <span>NORMAM</span><button class="btn sm" data-pdf="${esc(a.normam.pdf)}" data-tit="Crew List NORMAM">PDF</button><button class="btn sm ghost" data-doc="${esc(a.normam.docx)}">Word</button>
      ${a.dms ? `<span>DMS</span><button class="btn sm" data-pdf="${esc(a.dms.pdf)}" data-tit="Declaração Marítima de Saúde">PDF</button><button class="btn sm ghost" data-doc="${esc(a.dms.docx)}">Word</button>` : ''}
      ${a.decl ? `<span>Declaração</span><button class="btn sm" data-pdf="${esc(a.decl.pdf)}" data-tit="Declaração">PDF</button><button class="btn sm ghost" data-doc="${esc(a.decl.docx)}">Word</button>` : ''}</div></div>`;
  }
  const st = h.status === 'erro' ? `<span style="color:var(--red2)">não gerou: ${esc(h.erro || '')}</span>` : '<span class="spin"></span> gerando…';
  return `<div class="item"><div class="tx"><div class="a" style="font-size:13px">${esc(t)}</div><div class="b">${st}</div></div></div>`;
}
function ligarHist() {
  C.app.querySelectorAll('#l-hist [data-pdf]').forEach(b => b.onclick = () => C.verArquivo(b.dataset.pdf, b.dataset.tit, { bucket: 'formularios', nome: b.dataset.pdf.split('/').pop().replace(/\.pdf$/, '') }));
  C.app.querySelectorAll('#l-hist [data-doc]').forEach(b => b.onclick = async () => {
    const { data, error } = await C.sb.storage.from('formularios').download(b.dataset.doc);
    if (error) return C.toast(error.message);
    const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = b.dataset.doc.split('/').pop(); a.click();
  });
}
async function atualizarHist() {
  const el = document.getElementById('l-hist'); if (!el) return;
  const { data: hist } = await C.sb.from('listas_tripulantes').select('id,criado_em,status,erro,arquivos,pedido').order('id', { ascending: false }).limit(6);
  el.innerHTML = (hist || []).map(linhaHist).join('');
  ligarHist();
  if ((hist || []).some(h => h.status === 'pedido' || h.status === 'gerando')) timer = setTimeout(atualizarHist, 10000);
}
