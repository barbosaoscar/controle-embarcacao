// Encerrar embarque: e-mails de fim de embarque (procedimentos revisados e certificados do barco a vencer), prontos para copiar.
import * as MN from './manuais.js';
import * as NV from './navio.js';

let C = null;

// embarque em andamento; na folga, o último que terminou
function embarqueRef() {
  const { R } = C, h = R.hoje(), lista = C.lista();
  const atual = lista.find(e => h >= R.addDias(e.inicio, -1) && h <= e.fim);
  if (atual) return atual;
  return [...lista].reverse().find(e => e.fim < h) || null;
}

const br = (R, iso) => iso ? R.br(R.d(iso)) : '';

export function textoProcedimentos(R, lista, e) {
  const ini = R.iso(e.inicio), fim = R.iso(e.fim);
  const sel = lista.filter(m => m.status !== 'Fora da lista' && ((m.data_rev && m.data_rev >= ini && m.data_rev <= fim) || (m.mudou_em && m.mudou_em >= ini && m.mudou_em <= fim)))
    .sort((a, b) => (a.tipo || '').localeCompare(b.tipo || '') || (a.data_rev || '').localeCompare(b.data_rev || '') || a.doc_no.localeCompare(b.doc_no));
  const grupos = {};
  sel.forEach(m => (grupos[(m.tipo || 'Outros').trim()] ||= []).push(m));
  const corpo = Object.entries(grupos).map(([g, ms]) => `${g} (${ms.length})\n` + ms.map(m => `• ${m.doc_no} – ${MN.pt(m.nome)} – Rev. ${m.rev ?? '–'}${m.data_rev ? ' de ' + br(R, m.data_rev) : ''}${m.novo ? ' (novo)' : ''}`).join('\n')).join('\n\n');
  const texto = sel.length
    ? `Prezados,\n\nSegue a relação dos procedimentos revisados durante o embarque de ${R.br(e.inicio)} a ${R.br(e.fim)} (${sel.length} documentos):\n\n${corpo}\n\nAtenciosamente,\nIMT Oscar Barbosa\nStim Star Brasil`
    : '';
  return { qtd: sel.length, texto };
}

export function textoCertificados(R, itens, ref) {
  const lim = new Date(ref.getFullYear(), ref.getMonth() + 2, 0);   // último dia do mês seguinte
  const lim1 = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);  // último dia deste mês
  const h = R.iso(R.hoje());
  const sel = itens.filter(i => i.validade && i.validade <= R.iso(lim)).sort((a, b) => a.validade.localeCompare(b.validade));
  const linha = i => `• ${NV.nomeCurto(i.item)}${i.emissor ? ' – ' + i.emissor : ''}${i.numero && i.numero !== 'S/N' ? ' – nº ' + i.numero : ''} – validade ${br(R, i.validade)}`;
  const venc = sel.filter(i => i.validade < h), mes = sel.filter(i => i.validade >= h && i.validade <= R.iso(lim1)), prox = sel.filter(i => i.validade > R.iso(lim1));
  const nomeMes = d => R.MESES[d.getMonth()];
  const blocos = [
    venc.length ? `Vencidos (${venc.length})\n${venc.map(linha).join('\n')}` : '',
    mes.length ? `A vencer até o fim de ${nomeMes(lim1)} (${mes.length})\n${mes.map(linha).join('\n')}` : '',
    prox.length ? `A vencer em ${nomeMes(lim)} (${prox.length})\n${prox.map(linha).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  const texto = sel.length
    ? `Prezados,\n\nSegue a relação dos certificados da embarcação vencidos ou a vencer até ${R.br(lim)}:\n\n${blocos}\n\nAtenciosamente,\nIMT Oscar Barbosa\nStim Star Brasil`
    : '';
  return { qtd: sel.length, venc: venc.length, texto, lim };
}

async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); C.toast('Copiado. É só colar no e-mail.'); }
  catch { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); C.toast('Copiado'); }
}

export async function telaEncerrar(ctx) {
  C = ctx;
  const { R, esc, sb } = C;
  const e = embarqueRef();
  if (!e) { C.app.innerHTML = '<div class="wrap"><div class="vazio">Configure a escala em Ajustes.</div></div>'; return; }
  const cfg = C.cfg() || {};
  const ini = R.iso(e.inicio);
  const impM = cfg.manuais_import, impN = cfg.navio_import;
  const recente = imp => imp && imp.em && new Date(imp.em) >= R.addDias(e.fim, -5);   // importado nos últimos dias do embarque
  let manuais = [], itens = [];
  try { manuais = await MN.todos(); } catch (er) { C.toast(er.message); }
  const r = await sb.from('itens_seguranca').select('*').eq('origem', 'embarcacao'); itens = r.data || [];
  const P = textoProcedimentos(R, manuais, e);
  const K = textoCertificados(R, itens, R.hoje() > e.fim ? e.fim : R.hoje());
  const status = (imp, nome) => imp
    ? `<div class="b">${esc(nome)} importado em ${R.br(new Date(imp.em))}${recente(imp) ? '' : ' · <b style="color:var(--red2)">importe o arquivo atualizado do fim do embarque</b>'}</div>`
    : `<div class="b"><b style="color:var(--red2)">Ainda não importado</b></div>`;
  const bloco = (id, titulo, imp, nomeArq, qtd, texto, vazio) => `
    <div class="cap">${titulo}</div><div class="card">
      <div class="item"><span class="dot" style="background:${recente(imp) ? 'var(--green)' : 'var(--red2)'}"></span><div class="tx"><div class="a">1. Importar ${esc(nomeArq)}</div>${status(imp, nomeArq)}</div>
        <label class="btn sm" style="cursor:pointer;display:inline-flex;align-items:center">Importar<input type="file" id="${id}-arq" accept=".xlsx,.xls" style="display:none"></label></div>
      <div class="item"><span class="dot" style="background:${qtd ? 'var(--green)' : '#C3CCD6'}"></span><div class="tx"><div class="a">2. Copiar o texto do e-mail</div><div class="b">${qtd ? qtd + ' item(ns)' : esc(vazio)}</div></div>
        ${qtd ? `<button class="btn sm" data-copiar="${id}">Copiar</button>` : ''}</div>
      ${qtd ? `<div style="padding:0 14px 14px"><textarea id="${id}-txt" style="width:100%;min-height:220px;border:1px solid #D5DAE0;border-radius:10px;padding:10px;font-size:13px;font-family:inherit">${esc(texto)}</textarea><div class="muted">Pode editar aqui antes de copiar.</div></div>` : ''}
    </div>`;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">Encerrar embarque</div>
    <div class="t2">Embarque ${R.br(e.inicio)} a ${R.br(e.fim)} · e-mails do fim do embarque</div></header>
    ${bloco('mn', 'Procedimentos revisados no embarque', impM, 'resumo de manuais', P.qtd, P.texto, manuais.length ? 'Nenhum procedimento revisado desde ' + R.br(e.inicio) : 'Importe o resumo de manuais')}
    ${bloco('nv', `Certificados do barco a vencer até ${R.br(K.lim)}`, impN, 'planilha de certificados do barco', K.qtd, K.texto, itens.length ? 'Nenhum certificado vencendo até ' + R.br(K.lim) : 'Importe a planilha de certificados')}
    <div class="muted" style="padding:8px 16px">Procedimentos: entram os revisados de ${R.br(e.inicio)} até hoje (pela data de revisão do sistema). Certificados: vencidos e os que vencem até o fim do mês que vem.</div>
    <div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-copiar]').forEach(b => b.onclick = () => copiar(document.getElementById(b.dataset.copiar + '-txt').value));
  const lig = (id, fn) => { document.getElementById(id + '-arq').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    C.toast('Lendo a planilha…');
    try { const res = await fn(f); if (res) { await C.recarregarCfg(); C.toast(typeof res === 'string' ? res : res + ' importados'); telaEncerrar(C); } }
    catch (er) { C.toast(er.message || String(er)); }
  }; };
  lig('mn', MN.importar); lig('nv', NV.importar);
}
