// 🩺 Enfermaria (só o admin): inventário de medicamentos (PDF do sistema) × mínimo/prot → pedido no modelo do Fluig.
// Regras do Oscar (11/12/2026):
// • O medicamento é a linha "Med NN" (Ordem): a quantidade real é a soma de todos os lotes dela.
// • Conta por MÊS: no mês do desembarque ele já tirou o que vence naquele mês; pede o que vence até o 3º mês seguinte
//   (desembarque em dezembro → vence até março).
// • Abaixo do mínimo (depois de tirar o que vence) = pedido obrigatório até chegar na quantidade prot.
// • Entre o mínimo e a prot = opcional (ele decide).
// • Controle em comprimido, pedido em caixa: arredonda para cima. Tamanho da caixa tirado do nome no Fluig (ajustável).
// • Avisa se o mesmo código foi pedido nos últimos 3 meses (planilha de requisições), recebido ou não.
// • Planilha final: Produto, Descricao, Quantidade, Data Necessidade (+35 dias), Obs Item ("Reposição de estoque").
let C;
export function initEnfermaria(ctx) { C = ctx; }
import { lancarPedidos, entregarArquivo } from './recebimentos.js';

const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PASTA = 'oscar-barbosa-dos-santos-neto/enfermaria';
let aba = 'resumo';
let marcados = null;   // Set de chaves marcadas para o pedido
let qtdManual = {};    // chave -> caixas digitadas

export const codigoFluig = v => { const d = String(v ?? '').replace(/\D/g, ''); return d.length === 8 ? d.slice(0, 2) + '.' + d.slice(2) : (String(v ?? '').trim() || null); };

// ---------- leitura do PDF do inventário (pelas colunas do cabeçalho, sem IA) ----------
export async function lerInventarioPdf(doc) {
  const COLS = [['Ordem', 'ordem'], ['Código', 'ident'], ['Interno', 'codigo'], ['Produto', 'produto'], ['Categoria', 'categoria'], ['Qtd Mín', 'min'], ['Qtd Prot', 'prot'], ['Qtd', 'qtd'], ['Vencimento', 'venc'], ['Lote', 'lote'], ['Posição', 'pos']];
  const linhas = []; let secao = '', dataRel = null;
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const its = tc.items.filter(i => i.str.trim()).map(i => ({ s: i.str.trim(), x: i.transform[4], y: Math.round(i.transform[5]) }));
    const porY = new Map(); its.forEach(i => (porY.get(i.y) || porY.set(i.y, []).get(i.y)).push(i));
    const ys = [...porY.keys()].sort((a, b) => b - a);
    let cab = null;
    for (const y of ys) {
      const row = porY.get(y).sort((a, b) => a.x - b.x);
      const txt = row.map(i => i.s).join(' ');
      if (!dataRel && !cab) { const m = row.map(i => i.s.match(/^(\d\d)\/(\d\d)\/(\d\d)$/)).find(Boolean); if (m) dataRel = `20${m[3]}-${m[2]}-${m[1]}`; }
      if (/Responsável de revisão|^\d+ de \w+ de \d{4}$/.test(txt)) { cab = null; continue; }
      const rg = txt.match(/^Regulamento:\s*(.+)$/); if (rg) { secao = rg[1].trim(); continue; }
      if (row.some(i => i.s === 'Ordem') && row.some(i => i.s === 'Vencimento')) {
        cab = COLS.map(([rot, k]) => ({ k, x: (row.find(i => i.s === rot) || {}).x })).filter(c => c.x != null).sort((a, b) => a.x - b.x);
        continue;
      }
      if (!cab) continue;
      const o = {};
      for (const i of row) { let c = cab[0]; for (const h of cab) if (h.x <= i.x + 3) c = h; o[c.k] = o[c.k] ? o[c.k] + ' ' + i.s : i.s; }
      if (o.ordem && /^\d+$/.test(o.ordem) && o.ident) {
        const n = v => (v == null || v === '' || v === '-') ? null : Number(String(v).replace(/\./g, '').replace(',', '.'));
        const vm = (o.venc || '').match(/(\d\d)\/(\d\d)\/(\d{4})/);
        let cod = (o.codigo || '').replace(/\D/g, '');
        cod = cod.length === 8 ? cod.slice(0, 2) + '.' + cod.slice(2) : (o.codigo || null);
        linhas.push({ secao, ordem: +o.ordem, ident: o.ident.trim(), codigo: cod, produto: o.produto || '', categoria: o.categoria || '', min: n(o.min), prot: n(o.prot), qtd: n(o.qtd) ?? 0, venc: vm ? `${vm[3]}-${vm[2]}-${vm[1]}` : null, lote: o.lote || null });
      } else if (linhas.length && !o.ordem) {   // 2ª linha do nome do produto
        const u = linhas[linhas.length - 1];
        if (o.produto) u.produto += ' ' + o.produto;
        if (o.categoria) u.categoria += ' ' + o.categoria;
      }
    }
  }
  return { dataRel, linhas };
}

// ---------- regras ----------
export function caixaPeloNome(nome) {
  const m = String(nome || '').toUpperCase().match(/(\d+)\s*(COMPRIMIDOS|CPDS|CAPSULAS|CÁPSULAS|DRAGEAS|DRÁGEAS|PASTILHAS|ENVELOPES|SACHES|SACHÊS|UNIDADES|AMPOLAS|TIRAS)/);
  return m ? +m[1] : 1;
}
const fimDoMes = (a, m) => new Date(a, m + 1, 0);   // m: 0-11, aceita estouro
const isoD = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

// Pedido recente já chegou? Procura no inventário lote(s) "novos" (vencimento 6 meses ou mais depois do pedido)
// cuja quantidade bate com o pedido (nº de caixas × tamanho da caixa): um lote sozinho, dois somados ou todos os novos.
export function chegou(p, lotes, caixa) {
  const n = parseFloat(String(p.quantidade || '').replace(',', '.').match(/[\d.]+/)?.[0]);
  if (!n || !p.data_envio) return { chegou: null };
  const esperado = Math.round(n * caixa);
  const dc = new Date(p.data_envio + 'T12:00:00'); dc.setMonth(dc.getMonth() + 6); const corte = isoD(dc);
  const novos = lotes.filter(l => l.venc && l.venc >= corte && l.qtd > 0).sort((a, b) => b.venc.localeCompare(a.venc));
  const fmt = ls => ls.map(l => `${l.qtd} venc. ${l.venc.slice(5, 7)}/${l.venc.slice(0, 4)}`).join(' + ');
  const um = novos.find(l => l.qtd === esperado); if (um) return { chegou: true, esperado, prova: fmt([um]) };
  for (let i = 0; i < novos.length; i++) for (let j = i + 1; j < novos.length; j++) if (novos[i].qtd + novos[j].qtd === esperado) return { chegou: true, esperado, prova: fmt([novos[i], novos[j]]) };
  if (novos.length > 2 && novos.reduce((a, l) => a + l.qtd, 0) === esperado) return { chegou: true, esperado, prova: fmt(novos) };
  return { chegou: false, esperado };
}

// linhas: inventário; nomes: {codigo:{produto,bloqueado}}; caixas: {codigo:n}; pedidos: req_pedidos recentes; desemb: Date
export function calcular(linhas, { nomes = {}, caixas = {}, pedidos = [], recebidos = [], equiv = {}, novo = {}, desemb, hoje }) {
  const limite = isoD(fimDoMes(desemb.getFullYear(), desemb.getMonth() + 3));
  const g = new Map();
  for (const l of linhas) {
    if (!l.codigo) continue;
    const k = `${l.secao}|${l.ordem}`;
    const it = g.get(k) || g.set(k, { chave: k, secao: l.secao, ordem: l.ordem, ident: l.ident, codigo: novo[l.codigo] || l.codigo, codigoInv: l.codigo, produto: l.produto, min: +l.qmin || 0, prot: +l.qprot || 0, total: 0, vence: 0, lotes: [] }).get(k);
    it.total += +l.qtd || 0;
    it.lotes.push({ qtd: +l.qtd || 0, venc: l.venc, lote: l.lote });
    if (l.venc && l.venc <= limite) it.vence += +l.qtd || 0;
  }
  const hojeIso = isoD(hoje);
  const itens = [...g.values()].map(it => {
    const efetivo = it.total - it.vence;
    const fl = nomes[it.codigo] || {};
    const caixa = caixas[it.codigo] || caixaPeloNome(fl.produto);
    const falta = Math.max(0, it.prot - efetivo);
    // códigos do mesmo remédio: o do inventário + os que o Oscar confirmou como equivalentes
    const cods = new Set([it.codigo, it.codigoInv, ...Object.entries(equiv).filter(([, k]) => k === it.chave).map(([c]) => c)]);
    const ped = pedidos.filter(p => cods.has(p.codigo)).sort((a, b) => (b.data_envio || '').localeCompare(a.data_envio || ''))
      .map(p => {
        const dias = p.data_envio ? Math.round((new Date(hojeIso) - new Date(p.data_envio)) / 864e5) : null;
        const rec = p.data_envio && recebidos.filter(r => r.codigo === p.codigo && r.data >= p.data_envio).sort((a, b) => a.data.localeCompare(b.data))[0];
        if (rec) return { ...p, dias, chegou: true, fonte: 'dtm', prova: `DTM ${rec.numero || '?'} de ${rec.data.split('-').reverse().join('/')} · ${String(rec.quant ?? '').replace('.', ',')} ${rec.unid || ''}`.trim() };
        return { ...p, dias, ...(p.codigo === it.codigo || p.codigo === it.codigoInv ? chegou(p, it.lotes, caixa) : { chegou: false, esperado: null }) };
      });
    let tipo = null, motivo = '';
    if (efetivo < it.min) { tipo = 'obrig'; motivo = it.total < it.min ? 'abaixo do mínimo' : 'vence e fica abaixo do mínimo'; }
    else if (efetivo < it.prot) { tipo = 'opc'; motivo = 'entre o mínimo e a prot'; }
    return { ...it, efetivo, falta, caixa, caixas: falta ? Math.ceil(falta / caixa) : 0, tipo, motivo, fluigNome: fl.produto || null, pedidos: ped, codigos: [...cods] };
  });
  const vencendo = itens.filter(i => i.vence > 0);
  return {
    limite, itens,
    obrig: itens.filter(i => i.tipo === 'obrig'), opc: itens.filter(i => i.tipo === 'opc'),
    abaixoMin: itens.filter(i => i.total < i.min), vencendo,
    lotesVencendo: vencendo.flatMap(i => i.lotes.filter(l => l.venc && l.venc <= limite).map(l => ({ ...l, ident: i.ident, produto: i.produto, secao: i.secao }))).sort((a, b) => a.venc.localeCompare(b.venc)),
  };
}

// ---------- códigos equivalentes (mesmo remédio com outro código Fluig) ----------
const GENERICAS = new Set(['COMPRIMIDOS', 'COMPRIMIDO', 'CPDS', 'CAIXA', 'FRASCO', 'CAPSULAS', 'ENVELOPES', 'PASTILHAS', 'CREME', 'POMADA', 'XAROPE', 'SABOR', 'LARANJA', 'TOPICO', 'EMBALAGEM', 'UNIDADES', 'SODICO', 'SODICA', 'CLORIDRATO', 'SULFATO', 'ACETATO', 'CITRATO', 'POTASSIO', 'POTASSICA', 'MONOIDRATADA', 'QUIMICA', 'GENERICO', 'DRAGEAS', 'SUBLINGUAIS', 'GOTAS', 'SOLUCAO', 'TAMANHO', 'DESCARTAVEL']);
export const palavras = t => new Set(String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z]+/).filter(w => w.length >= 5 && !GENERICAS.has(w)));
// candidatos: {codigo, nome}; itens: do calcular (com produto e fluigNome). Devolve [{codigo, nome, item, nota}]
export function sugerirEquivalentes(candidatos, itens) {
  const base = itens.map(i => ({ i, w: new Set([...palavras(i.produto), ...palavras(i.fluigNome)]) }));
  const out = [];
  for (const c of candidatos) {
    if (!/\d\s*(MG|ML|MCG|UI|G\/|%)/i.test(String(c.nome || ''))) continue;   // só o que tem cara de remédio (dose)
    const w = palavras(c.nome); if (!w.size) continue;
    let melhor = null;
    for (const b of base) { const com = [...w].filter(x => b.w.has(x)).length; const nota = com / w.size; if (com && (!melhor || nota > melhor.nota)) melhor = { item: b.i, nota, com }; }
    if (melhor && melhor.nota >= 0.5 && (melhor.com >= 2 || w.size === 1)) out.push({ ...c, item: melhor.item, nota: melhor.nota });
  }
  return out.sort((a, b) => b.nota - a.nota);
}

// ---------- tela ----------
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesAno = iso => { const [a, m] = iso.split('-'); return `${MESES[+m - 1]}/${a}`; };
const brD = iso => iso ? iso.split('-').reverse().join('/') : '';
const curto = s => String(s || '').replace(/\s+-\s*cpds.*$/i, '').slice(0, 70);

async function carregar() {
  const { sb, R } = C;
  const [{ data: inv }, { data: cfgs }, { data: dtms }] = await Promise.all([
    sb.from('enf_inventario').select('*').order('id').limit(2000),
    sb.from('config').select('chave,valor').in('chave', ['enf_inv_import', 'enf_req_import', 'enf_caixas', 'enf_equiv', 'enf_equiv_nao', 'enf_cod_novo']),
    sb.from('dtm').select('id,numero,data').order('data', { ascending: false }).limit(30),
  ]);
  const cfg = Object.fromEntries((cfgs || []).map(c => [c.chave, c.valor]));
  const equiv = cfg.enf_equiv || {}, nao = new Set(cfg.enf_equiv_nao || []);
  const linhas = inv || [];
  const novo = cfg.enf_cod_novo || {};
  const codigos = [...new Set(linhas.map(l => l.codigo).filter(Boolean).flatMap(c => novo[c] ? [c, novo[c]] : [c]))];
  const todos = [...new Set([...codigos, ...Object.keys(equiv)])];
  const tres = R.iso(R.addMeses(R.hoje(), -3)), seis = R.iso(R.addMeses(R.hoje(), -6));
  const dtmRec = (dtms || []).filter(x => x.data >= seis), porDtm = Object.fromEntries(dtmRec.map(x => [x.id, x]));
  const [{ data: fl }, { data: ped }, { data: dit }, { data: ped6 }] = await Promise.all([
    codigos.length ? sb.from('fluig_produtos').select('codigo,produto').in('codigo', codigos) : { data: [] },
    todos.length ? sb.from('req_pedidos').select('codigo,solicitacao,quantidade,data_envio,item').in('codigo', todos).gte('data_envio', tres) : { data: [] },
    dtmRec.length ? sb.from('dtm_itens').select('dtm_id,codigo,descricao,quant,unid').in('dtm_id', dtmRec.map(x => x.id)).eq('removido', false) : { data: [] },
    sb.from('req_pedidos').select('codigo,item').gte('data_envio', seis).limit(3000),
  ]);
  const recebidos = (dit || []).map(i => ({ ...i, data: porDtm[i.dtm_id]?.data, numero: porDtm[i.dtm_id]?.numero }));
  const atual = C.ocorrencias?.().atual;
  const desemb = atual ? new Date(atual.fim) : R.hoje();
  const r = calcular(linhas, { nomes: Object.fromEntries((fl || []).map(f => [f.codigo, f])), caixas: cfg.enf_caixas || {}, pedidos: ped || [], recebidos, equiv, novo, desemb, hoje: R.hoje() });
  // códigos pedidos/recebidos nos últimos 6 meses que não estão no inventário mas parecem ser um remédio dele
  const cand = new Map();
  [...(ped6 || []).map(p => ({ codigo: p.codigo, nome: p.item })), ...recebidos.map(x => ({ codigo: x.codigo, nome: x.descricao }))]
    .forEach(c => { if (c.codigo && !codigos.includes(c.codigo) && !equiv[c.codigo] && !nao.has(c.codigo) && !cand.has(c.codigo)) cand.set(c.codigo, c); });
  const sugestoes = sugerirEquivalentes([...cand.values()], r.itens);
  return { ...r, cfg, linhas, desemb, atual, sugestoes, ultimaDtm: (dtms || [])[0] || null };
}

export async function telaEnfermaria() {
  const { esc } = C;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a><div class="t1" style="margin-top:6px">🩺 Enfermaria</div><div class="t2">Carregando…</div></header></div>`;
  const d = await carregar();
  if (!marcados) marcados = new Set(d.obrig.map(i => i.chave));
  const inv = d.cfg.enf_inv_import, req = d.cfg.enf_req_import;
  const mDes = mesAno(isoD(d.desemb));
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">🩺 Enfermaria</div>
    <div class="t2">${inv ? `Inventário de ${brD(inv.data_rel)} · ` : 'Sem inventário · '}desembarque ${mDes} → pede o que vence até ${mesAno(d.limite)}</div></header>
    <div class="chips"><button class="chip ${aba === 'resumo' ? 'on' : ''}" data-aba="resumo">Resumo</button><button class="chip ${aba === 'pedido' ? 'on' : ''}" data-aba="pedido">Pedido${d.obrig.length ? ` (${d.obrig.length})` : ''}</button><button class="chip ${aba === 'arquivos' ? 'on' : ''}" data-aba="arquivos">Arquivos</button></div>
    <div id="enf-corpo"></div><div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; telaEnfermaria(); });
  const corpo = document.getElementById('enf-corpo');
  if (!d.linhas.length && aba !== 'arquivos') { aba = 'arquivos'; }
  if (aba === 'resumo') return resumo(corpo, d);
  if (aba === 'pedido') return pedido(corpo, d);
  arquivos(corpo, d);
}

function statusArquivos(d) {
  const { esc } = C;
  const emb = d.atual ? { ini: C.R.iso(d.atual.inicio), fim: C.R.iso(d.atual.fim) } : null;
  const no = iso => { if (!iso || !emb) return false; const x = new Date(emb.ini + 'T12:00:00'); x.setDate(x.getDate() - 3); return iso.slice(0, 10) >= x.toISOString().slice(0, 10) && iso.slice(0, 10) <= emb.fim; };
  const inv = d.cfg.enf_inv_import, req = d.cfg.enf_req_import, dtm = d.ultimaDtm;
  const lin = (rot, txt, ok) => `<div class="item"><span style="font-size:18px">${ok ? '✅' : '⚠️'}</span><div class="tx"><div class="a" style="font-size:14px">${rot}</div><div class="b">${txt}</div></div></div>`;
  return `<div class="cap">ARQUIVOS</div><div class="card">
    ${lin('Inventário da enfermaria', inv ? `relatório de ${brD(inv.data_rel)}${no(inv.data_rel) ? ' · neste embarque' : ' · de outro embarque — atualize'}` : 'não enviado', inv && no(inv.data_rel))}
    ${lin('Planilha de pedidos', req ? `enviada ${new Date(req.em).toLocaleDateString('pt-BR')}${no(req.em) ? ' · neste embarque' : ' · de outro embarque — atualize em Recebimentos'}` : 'não enviada — envie em Recebimentos', req && no(req.em))}
    ${lin('DTM (materiais recebidos)', dtm ? `última: nº ${esc(dtm.numero || '?')} de ${brD(dtm.data)}${no(dtm.data) ? ' · neste embarque' : ' · de outro embarque — envie a deste em Recebimentos'}` : 'nenhuma enviada — envie em Recebimentos', dtm && no(dtm.data))}
    <a class="item" href="#recebimentos" style="text-decoration:none;color:inherit"><span style="font-size:18px">📦</span><div class="tx"><div class="a" style="font-size:14px;color:var(--red2)">Abrir Recebimentos do embarque ›</div></div></a></div>`;
}

function sugestoesHtml(d) {
  const { esc } = C;
  if (!d.sugestoes.length) return '';
  return `<div class="cap">MESMO REMÉDIO COM OUTRO CÓDIGO?</div><div class="card">${d.sugestoes.map(x => `<div class="item" style="align-items:flex-start"><div class="tx" style="min-width:0">
      <div class="a" style="font-size:14px">${esc(x.codigo)} · ${esc(String(x.nome || '').slice(0, 80))}</div>
      <div class="b">é o <b>${esc(x.item.ident)}</b> · ${esc(curto(x.item.produto))} (${esc(x.item.codigo)})?</div>
      <div style="display:flex;gap:16px;margin-top:4px"><button class="link" data-eq="${esc(x.codigo)}" data-ch="${esc(x.item.chave)}">Sim, é o mesmo</button><button class="link" data-neq="${esc(x.codigo)}" style="color:var(--mut)">Não</button></div></div></div>`).join('')}
    <div class="muted" style="font-size:12px;padding:0 16px 10px">Confirmando, os pedidos e recebimentos desse código contam para o item. O pedido continua saindo com o código do inventário.</div></div>`;
}
function ligarSugestoes(corpo, d) {
  const { sb, toast } = C;
  corpo.querySelectorAll('[data-eq]').forEach(b => b.onclick = async () => {
    const r = await sb.from('config').upsert({ chave: 'enf_equiv', valor: { ...(d.cfg.enf_equiv || {}), [b.dataset.eq]: b.dataset.ch } }); if (r.error) return toast(r.error.message);
    toast('Ligado'); telaEnfermaria();
  });
  corpo.querySelectorAll('[data-neq]').forEach(b => b.onclick = async () => {
    const r = await sb.from('config').upsert({ chave: 'enf_equiv_nao', valor: [...new Set([...(d.cfg.enf_equiv_nao || []), b.dataset.neq])] }); if (r.error) return toast(r.error.message);
    telaEnfermaria();
  });
}

function resumo(corpo, d) {
  const { esc } = C;
  const recentes = d.itens.filter(i => i.tipo && i.pedidos.length).length, aCaminho = d.itens.filter(i => i.tipo && i.pedidos.some(p => p.chegou === false)).length;
  const n = (v, cor, rot, sub) => `<div style="flex:1;min-width:46%;background:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 1px 2px rgba(0,0,0,.06)"><div style="font-size:30px;font-weight:800;color:${cor}">${v}</div><div style="font-weight:700">${rot}</div><div class="muted" style="font-size:12px">${sub}</div></div>`;
  corpo.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:0 16px">
      ${n(d.abaixoMin.length, d.abaixoMin.length ? 'var(--red2)' : 'var(--navy)', 'Abaixo do mínimo', 'hoje, somando os lotes')}
      ${n(d.vencendo.length, d.vencendo.length ? '#E09A00' : 'var(--navy)', `Vencem até ${mesAno(d.limite)}`, `${d.lotesVencendo.length} lote(s)`)}
      ${n(d.obrig.length, d.obrig.length ? 'var(--red2)' : 'var(--navy)', 'Pedido obrigatório', 'fica abaixo do mínimo')}
      ${n(d.opc.length, 'var(--navy)', 'Opcionais', 'entre o mínimo e a prot')}
    </div>
    ${recentes ? `<div class="card" style="margin-top:10px"><div class="item"><span style="font-size:20px">🔁</span><div class="tx"><div class="a">${recentes} item(ns) a pedir já pedido(s) nos últimos 3 meses</div><div class="b">${aCaminho ? `${aCaminho} parece(m) ainda não ter chegado · ` : ''}detalhes na aba Pedido</div></div></div></div>` : ''}
    ${d.abaixoMin.length ? `<div class="cap">ABAIXO DO MÍNIMO</div><div class="card">${d.abaixoMin.map(i => `<div class="item"><div class="tx"><div class="a">${esc(i.ident)} · ${esc(curto(i.produto))}</div><div class="b">tem ${i.total} · mínimo ${i.min} · prot ${i.prot}</div></div></div>`).join('')}</div>` : ''}
    ${d.lotesVencendo.length ? `<div class="cap">VENCEM ATÉ ${mesAno(d.limite).toUpperCase()}</div><div class="card">${d.lotesVencendo.map(l => `<div class="item"><div class="tx"><div class="a">${esc(l.ident)} · ${esc(curto(l.produto))}</div><div class="b">${l.qtd} un · vence ${brD(l.venc)}${l.lote ? ' · lote ' + esc(l.lote) : ''}</div></div></div>`).join('')}</div>` : ''}
    ${sugestoesHtml(d)}${statusArquivos(d)}`;
  ligarSugestoes(corpo, d);
}

function pedido(corpo, d) {
  const { esc, sb, toast } = C;
  const linha = i => {
    const cx = qtdManual[i.chave] ?? i.caixas, p = i.pedidos[0];
    return `<div class="item" style="align-items:flex-start">
      <button class="ck ${marcados.has(i.chave) ? 'on' : ''}" data-mk="${esc(i.chave)}" style="flex:none">${marcados.has(i.chave) ? '✓' : ''}</button>
      <div class="tx" style="min-width:0"><div class="a">${esc(i.ident)} · ${esc(curto(i.produto))}</div>
        <div class="b">tem ${i.total}${i.vence ? ` (vencem ${i.vence})` : ''} · mín ${i.min} · prot ${i.prot} → faltam <b>${i.falta}</b></div>
        <div class="b">Fluig <b>${esc(i.codigo)}</b>${i.codigoInv !== i.codigo ? ` <span class="muted">(no inventário ${esc(i.codigoInv)})</span>` : ''} <button class="link" data-cn="${esc(i.codigoInv)}" style="font-size:12px;padding:0 4px">trocar código</button> · cx c/ ${i.caixa} <button class="link" data-cx="${esc(i.codigo)}" style="font-size:12px;padding:0 4px">alterar</button></div>
        ${i.pedidos.map(p => `<div class="b" style="color:${p.chegou ? 'var(--navy)' : 'var(--red2)'}">🔁 pedido há ${p.dias} dias (${brD(p.data_envio)}${p.quantidade ? ' · ' + esc(p.quantidade) : ''}${p.solicitacao ? ' · sol. ' + esc(p.solicitacao) : ''}${p.codigo !== i.codigo ? ' · cód. ' + esc(p.codigo) : ''})<br>${p.fonte === 'dtm' ? `✅ chegou: ${esc(p.prova)}` : p.chegou ? `✅ parece que já chegou: ${esc(p.prova)}` : p.esperado ? `⏳ não está em nenhuma DTM e não achei lote novo que bata com ${p.esperado} — pode estar a caminho` : '⏳ não está em nenhuma DTM enviada — pode estar a caminho'}</div>`).join('')}
      </div>
      <div style="flex:none;text-align:center"><input type="number" inputmode="numeric" min="0" data-q="${esc(i.chave)}" value="${cx}" style="width:58px;text-align:center"><div class="muted" style="font-size:11px">caixas</div></div></div>`;
  };
  const sel = [...d.obrig, ...d.opc].filter(i => marcados.has(i.chave));
  corpo.innerHTML = `<div class="cap">OBRIGATÓRIOS · ficam abaixo do mínimo (${d.obrig.length})</div><div class="card">${d.obrig.map(linha).join('') || '<div class="muted" style="padding:12px 16px">Nenhum.</div>'}</div>
    <div class="cap">OPCIONAIS · entre o mínimo e a prot (${d.opc.length})</div><div class="card">${d.opc.map(linha).join('') || '<div class="muted" style="padding:12px 16px">Nenhum.</div>'}</div>
    <div style="margin:12px 16px"><button class="btn" id="enf-gerar" style="width:100%">📄 Gerar planilha Fluig (${sel.length} ${sel.length === 1 ? 'item' : 'itens'})</button>
    <div class="muted" style="font-size:12px;margin-top:6px">Data Necessidade: ${brD(isoD(new Date(Date.now() + 35 * 864e5)))} · Obs: Reposição de estoque</div></div>`;
  const y = () => C.app.scrollTop;
  corpo.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => { const k = b.dataset.mk; marcados.has(k) ? marcados.delete(k) : marcados.add(k); const s = y(); telaEnfermaria().then(() => C.app.scrollTo(0, s)); });
  corpo.querySelectorAll('[data-q]').forEach(inp => inp.onchange = () => { qtdManual[inp.dataset.q] = Math.max(0, Math.round(+inp.value || 0)); });
  corpo.querySelectorAll('[data-cn]').forEach(b => b.onclick = async () => {
    const inv = b.dataset.cn, atual = (d.cfg.enf_cod_novo || {})[inv] || inv;
    const v = prompt(`Código Fluig novo para o item do inventário ${inv} (vazio volta para o do inventário):`, atual); if (v === null) return;
    const c = v.trim(); if (c && !/^\d\d\.\d{6}$/.test(c)) return toast('Use o formato 10.123456');
    const novo = { ...(d.cfg.enf_cod_novo || {}) }; if (!c || c === inv) delete novo[inv]; else novo[inv] = c;
    const r = await sb.from('config').upsert({ chave: 'enf_cod_novo', valor: novo }); if (r.error) return toast(r.error.message);
    const s = y(); telaEnfermaria().then(() => C.app.scrollTo(0, s));
  });
  corpo.querySelectorAll('[data-cx]').forEach(b => b.onclick = async () => {
    const cod = b.dataset.cx, it = d.itens.find(i => i.codigo === cod);
    const v = prompt(`Quantas unidades (comprimidos, envelopes…) vêm em 1 caixa/unidade de compra do Fluig ${cod}?\n${it?.fluigNome || ''}`, String(it?.caixa || 1));
    if (v === null) return; const n = Math.max(1, Math.round(+v.replace(',', '.') || 1));
    const caixas = { ...(d.cfg.enf_caixas || {}), [cod]: n };
    const r = await sb.from('config').upsert({ chave: 'enf_caixas', valor: caixas }); if (r.error) return toast(r.error.message);
    Object.keys(qtdManual).forEach(k => { if (d.itens.find(i => i.chave === k)?.codigo === cod) delete qtdManual[k]; });
    const s = y(); telaEnfermaria().then(() => C.app.scrollTo(0, s));
  });
  document.getElementById('enf-gerar').onclick = () => gerar(sel, d);
}

async function gerar(sel, d) {
  const { toast } = C;
  if (!sel.length) return toast('Marque algum item');
  const XLSX = await import(SHEETJS);
  const porCod = new Map();
  for (const i of sel) {
    const q = qtdManual[i.chave] ?? i.caixas; if (!q) continue;
    const o = porCod.get(i.codigo) || porCod.set(i.codigo, { cod: i.codigo, desc: i.fluigNome || i.produto.toUpperCase(), q: 0 }).get(i.codigo);
    o.q += q;
  }
  if (!porCod.size) return toast('Quantidades zeradas');
  const nec = new Date(); nec.setHours(0, 0, 0, 0); nec.setDate(nec.getDate() + 35);
  const aoa = [['Produto', 'Descricao', 'Quantidade', 'Data Necessidade', 'Obs Item'], ...[...porCod.values()].map(o => [o.cod, o.desc, o.q, nec, 'Reposição de estoque'])];
  const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: 'dd/mm/yyyy' });
  ws['!cols'] = [{ wch: 12 }, { wch: 70 }, { wch: 11 }, { wch: 16 }, { wch: 22 }];
  for (let r = 1; r < aoa.length; r++) { const c = ws[XLSX.utils.encode_cell({ r, c: 3 })]; if (c) c.z = 'dd/mm/yyyy'; }
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Planilha1');
  const blob = new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const hoje = new Date(), nome = `Pedido Fluig Enfermaria ${String(hoje.getDate()).padStart(2, '0')}.${String(hoje.getMonth() + 1).padStart(2, '0')}.${hoje.getFullYear()}.xlsx`;
  const arq = new File([blob], nome, { type: blob.type });
  entregarArquivo(arq, `Planilha Fluig (${porCod.size} itens)`);
  // também entra na planilha de pedidos do app (Recebimentos), para a planilha finalizada e o aviso de pedido repetido
  if (confirm(`Lançar estes ${porCod.size} itens na planilha de pedidos (Recebimentos) como enviados hoje?`)) {
    const sol = prompt('Nº da solicitação no Fluig (se já tiver; pode deixar vazio):', '') || null;
    try {
      await lancarPedidos([...porCod.values()].map(o => ({ solicitacao: sol, codigo: o.cod, item: o.desc, quantidade: String(o.q), data_envio: isoD(new Date()), solicitante: 'IMT Oscar Barbosa', origem: 'ENFERMARIA' })));
      toast('Lançado na planilha de pedidos'); telaEnfermaria();
    } catch (e) { toast(e.message || String(e)); }
  }
}

function arquivos(corpo, d) {
  const { esc, sb, toast } = C;
  const inv = d.cfg.enf_inv_import, req = d.cfg.enf_req_import;
  corpo.innerHTML = `<div class="cap">INVENTÁRIO DA ENFERMARIA (PDF)</div><div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted" style="margin-bottom:8px">${inv ? `Atual: relatório de ${brD(inv.data_rel)} · ${inv.linhas} linhas · enviado ${new Date(inv.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Nenhum enviado ainda.'}<br>Mande depois de conferir a enfermaria (vencidos do mês retirados e reposição guardada). Substitui o anterior.</div>
      <label class="btn" style="text-align:center;color:#fff">📄 Enviar relatório do inventário<input type="file" id="enf-pdf" accept="application/pdf,.pdf" style="display:none"></label>
      <div id="enf-log1" class="muted" style="margin-top:6px"></div></div></div>
    ${statusArquivos(d)}`;
  const log1 = m => { document.getElementById('enf-log1').textContent = m; };

  document.getElementById('enf-pdf').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log1('Lendo o PDF…');
      const pdfjs = await import(PDFJS); pdfjs.GlobalWorkerOptions.workerSrc = PDFJS.replace('pdf.min.mjs', 'pdf.worker.min.mjs');
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      const { dataRel, linhas } = await lerInventarioPdf(doc);
      if (!linhas.length) return log1('Não achei linhas de inventário neste PDF.');
      if (!confirm(`Relatório de ${brD(dataRel) || '?'}: ${linhas.length} linhas (${new Set(linhas.map(l => l.secao + l.ordem)).size} itens). Substituir o inventário atual?`)) return log1('');
      log1('Salvando…');
      let r = await sb.from('enf_inventario').delete().gt('id', 0); if (r.error) throw r.error;
      r = await sb.from('enf_inventario').insert(linhas.map(l => ({ secao: l.secao, ordem: l.ordem, ident: l.ident, codigo: l.codigo, produto: l.produto, categoria: l.categoria, qmin: l.min, qprot: l.prot, qtd: l.qtd, venc: l.venc, lote: l.lote }))); if (r.error) throw r.error;
      await sb.from('config').upsert({ chave: 'enf_inv_import', valor: { em: new Date().toISOString(), data_rel: dataRel, arquivo: f.name, linhas: linhas.length } });
      marcados = null; qtdManual = {}; aba = 'resumo'; toast('Inventário atualizado'); telaEnfermaria();
    } catch (e) { log1('Erro: ' + (e.message || e)); }
  };

}
