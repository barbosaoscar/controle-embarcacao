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

// ---------- leitura da planilha de requisições (todas as abas com "Numero Fluig") ----------
export function lerRequisicoes(XLSX, buf) {
  const wb = XLSX.read(buf, { type: 'array', cellDates: true, dense: true });
  const out = [];
  const dataDe = v => {
    if (v instanceof Date && !isNaN(v)) { const t = new Date(v.getTime() + 12 * 3600e3); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`; }
    if (typeof v === 'number' && v > 30000 && v < 80000) { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
    const m = String(v ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return null;
  };
  for (const nome of wb.SheetNames) {
    const ws = wb.Sheets[nome];
    let ult = 0;
    if (ws['!data']) { const dados = ws['!data']; ult = dados.length; while (ult > 0 && !(dados[ult - 1] || []).some(c => c && c.v != null && c.v !== '')) ult--; }
    else if (Array.isArray(ws[0])) { for (const k of Object.keys(ws)) if (/^\d+$/.test(k) && (ws[k] || []).some(c => c && c.v != null && c.v !== '')) ult = Math.max(ult, +k + 1); }
    else for (const k of Object.keys(ws)) { if (k[0] === '!' || ws[k]?.v == null || ws[k].v === '') continue; const r = XLSX.utils.decode_cell(k).r + 1; if (r > ult) ult = r; }
    if (!ult) continue;
    const rg = XLSX.utils.decode_range(ws['!ref'] || 'A1'); rg.e.r = ult - 1; rg.e.c = Math.min(rg.e.c, 15); ws['!ref'] = XLSX.utils.encode_range(rg);
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
    const ih = rows.findIndex(r => r.some(c => /numero\s*fluig/i.test(String(c || ''))));
    if (ih < 0) continue;
    const h = rows[ih].map(c => String(c || '').toLowerCase());
    const col = rx => h.findIndex(c => rx.test(c));
    const cS = col(/solicita[çc][ãa]o/), cC = col(/numero\s*fluig/), cI = col(/^itens?/), cQ = col(/quantidade/), cD = col(/data de envio/), cP = col(/solicitante/), cO = col(/origem/);
    let sol = null;
    for (const r of rows.slice(ih + 1)) {
      if (cS >= 0 && r[cS] != null && String(r[cS]).trim()) sol = String(r[cS]).replace(/ /g, ' ').trim();
      const cod = codigoFluig(r[cC]); if (!cod || !/^\d\d\.\d{6}$/.test(cod)) continue;
      out.push({ aba: nome, solicitacao: sol, codigo: cod, item: r[cI] != null ? String(r[cI]).trim() : null, quantidade: r[cQ] != null ? String(r[cQ]).trim() : null, data_envio: dataDe(r[cD]), solicitante: r[cP] != null ? String(r[cP]).trim() : null, origem: r[cO] != null ? String(r[cO]).trim() : null });
    }
  }
  return out;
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
export function calcular(linhas, { nomes = {}, caixas = {}, pedidos = [], desemb, hoje }) {
  const limite = isoD(fimDoMes(desemb.getFullYear(), desemb.getMonth() + 3));
  const g = new Map();
  for (const l of linhas) {
    if (!l.codigo) continue;
    const k = `${l.secao}|${l.ordem}`;
    const it = g.get(k) || g.set(k, { chave: k, secao: l.secao, ordem: l.ordem, ident: l.ident, codigo: l.codigo, produto: l.produto, min: +l.qmin || 0, prot: +l.qprot || 0, total: 0, vence: 0, lotes: [] }).get(k);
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
    const ped = pedidos.filter(p => p.codigo === it.codigo).sort((a, b) => (b.data_envio || '').localeCompare(a.data_envio || ''))
      .map(p => ({ ...p, dias: p.data_envio ? Math.round((new Date(hojeIso) - new Date(p.data_envio)) / 864e5) : null, ...chegou(p, it.lotes, caixa) }));
    let tipo = null, motivo = '';
    if (efetivo < it.min) { tipo = 'obrig'; motivo = it.total < it.min ? 'abaixo do mínimo' : 'vence e fica abaixo do mínimo'; }
    else if (efetivo < it.prot) { tipo = 'opc'; motivo = 'entre o mínimo e a prot'; }
    return { ...it, efetivo, falta, caixa, caixas: falta ? Math.ceil(falta / caixa) : 0, tipo, motivo, fluigNome: fl.produto || null, bloqueado: !!fl.bloqueado, pedidos: ped };
  });
  const vencendo = itens.filter(i => i.vence > 0);
  return {
    limite, itens,
    obrig: itens.filter(i => i.tipo === 'obrig'), opc: itens.filter(i => i.tipo === 'opc'),
    abaixoMin: itens.filter(i => i.total < i.min), vencendo,
    lotesVencendo: vencendo.flatMap(i => i.lotes.filter(l => l.venc && l.venc <= limite).map(l => ({ ...l, ident: i.ident, produto: i.produto, secao: i.secao }))).sort((a, b) => a.venc.localeCompare(b.venc)),
  };
}

// ---------- tela ----------
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesAno = iso => { const [a, m] = iso.split('-'); return `${MESES[+m - 1]}/${a}`; };
const brD = iso => iso ? iso.split('-').reverse().join('/') : '';
const curto = s => String(s || '').replace(/\s+-\s*cpds.*$/i, '').slice(0, 70);

async function carregar() {
  const { sb, R } = C;
  const [{ data: inv }, { data: cfgs }] = await Promise.all([
    sb.from('enf_inventario').select('*').order('id').limit(2000),
    sb.from('config').select('chave,valor').in('chave', ['enf_inv_import', 'enf_req_import', 'enf_caixas']),
  ]);
  const cfg = Object.fromEntries((cfgs || []).map(c => [c.chave, c.valor]));
  const linhas = inv || [];
  const codigos = [...new Set(linhas.map(l => l.codigo).filter(Boolean))];
  const tres = R.iso(R.addMeses(R.hoje(), -3));
  const [{ data: fl }, { data: ped }] = codigos.length ? await Promise.all([
    sb.from('fluig_produtos').select('codigo,produto,bloqueado').in('codigo', codigos),
    sb.from('req_pedidos').select('codigo,solicitacao,quantidade,data_envio,item').in('codigo', codigos).gte('data_envio', tres),
  ]) : [{ data: [] }, { data: [] }];
  const atual = C.ocorrencias?.().atual;
  const desemb = atual ? new Date(atual.fim) : R.hoje();
  const r = calcular(linhas, { nomes: Object.fromEntries((fl || []).map(f => [f.codigo, f])), caixas: cfg.enf_caixas || {}, pedidos: ped || [], desemb, hoje: R.hoje() });
  return { ...r, cfg, linhas, desemb };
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
    ${d.lotesVencendo.length ? `<div class="cap">VENCEM ATÉ ${mesAno(d.limite).toUpperCase()}</div><div class="card">${d.lotesVencendo.map(l => `<div class="item"><div class="tx"><div class="a">${esc(l.ident)} · ${esc(curto(l.produto))}</div><div class="b">${l.qtd} un · vence ${brD(l.venc)}${l.lote ? ' · lote ' + esc(l.lote) : ''}</div></div></div>`).join('')}</div>` : ''}`;
}

function pedido(corpo, d) {
  const { esc, sb, toast } = C;
  const linha = i => {
    const cx = qtdManual[i.chave] ?? i.caixas, p = i.pedidos[0];
    return `<div class="item" style="align-items:flex-start">
      <button class="ck ${marcados.has(i.chave) ? 'on' : ''}" data-mk="${esc(i.chave)}" style="flex:none">${marcados.has(i.chave) ? '✓' : ''}</button>
      <div class="tx" style="min-width:0"><div class="a">${esc(i.ident)} · ${esc(curto(i.produto))}</div>
        <div class="b">tem ${i.total}${i.vence ? ` (vencem ${i.vence})` : ''} · mín ${i.min} · prot ${i.prot} → faltam <b>${i.falta}</b></div>
        <div class="b">Fluig <b>${esc(i.codigo)}</b> · cx c/ ${i.caixa} <button class="link" data-cx="${esc(i.codigo)}" style="font-size:12px;padding:0 4px">alterar</button></div>
        ${i.pedidos.map(p => `<div class="b" style="color:${p.chegou ? 'var(--navy)' : 'var(--red2)'}">🔁 pedido há ${p.dias} dias (${brD(p.data_envio)}${p.quantidade ? ' · ' + esc(p.quantidade) : ''}${p.solicitacao ? ' · sol. ' + esc(p.solicitacao) : ''})<br>${p.chegou ? `✅ parece que já chegou: ${esc(p.prova)}` : p.chegou === false ? `⏳ não achei no inventário lote novo que bata com ${p.esperado} — pode estar a caminho` : ''}</div>`).join('')}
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
  if (navigator.canShare?.({ files: [arq] })) { try { await navigator.share({ files: [arq], title: nome }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click();
  toast(`${porCod.size} itens na planilha`);
}

function arquivos(corpo, d) {
  const { esc, sb, toast } = C;
  const inv = d.cfg.enf_inv_import, req = d.cfg.enf_req_import;
  corpo.innerHTML = `<div class="cap">INVENTÁRIO DA ENFERMARIA (PDF)</div><div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted" style="margin-bottom:8px">${inv ? `Atual: relatório de ${brD(inv.data_rel)} · ${inv.linhas} linhas · enviado ${new Date(inv.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Nenhum enviado ainda.'}<br>Mande depois de conferir a enfermaria (vencidos do mês retirados e reposição guardada). Substitui o anterior.</div>
      <label class="btn" style="text-align:center;color:#fff">📄 Enviar relatório do inventário<input type="file" id="enf-pdf" accept="application/pdf,.pdf" style="display:none"></label>
      <div id="enf-log1" class="muted" style="margin-top:6px"></div></div></div>
    <div class="cap">PLANILHA DE REQUISIÇÕES</div><div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted" style="margin-bottom:8px">${req ? `Atual: ${esc(req.arquivo || '')} · ${req.linhas} pedidos · enviado ${new Date(req.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${req.fotos ? ` · +${req.fotos} por foto` : ''}` : 'Nenhuma enviada ainda.'}<br>Usada para avisar pedido repetido nos últimos 3 meses.</div>
      <label class="btn" style="text-align:center;color:#fff">📊 Enviar planilha (.xlsx)<input type="file" id="enf-xlsx" accept=".xlsx,.xlsm,.xls" style="display:none"></label>
      <label class="btn ghost" style="text-align:center;margin-top:8px">📷 Foto da planilha de pedidos<input type="file" id="enf-foto" accept="image/*" style="display:none"></label>
      <div id="enf-log2" class="muted" style="margin-top:6px"></div><div id="enf-prev"></div></div></div>`;
  const log1 = m => { document.getElementById('enf-log1').textContent = m; }, log2 = m => { document.getElementById('enf-log2').textContent = m; };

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

  document.getElementById('enf-xlsx').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log2('Lendo a planilha…');
      const XLSX = await import(SHEETJS);
      const linhas = lerRequisicoes(XLSX, new Uint8Array(await f.arrayBuffer()));
      if (!linhas.length) return log2('Não achei a coluna "Numero Fluig".');
      const datas = linhas.map(l => l.data_envio).filter(Boolean).sort();
      if (!confirm(`${linhas.length} pedidos (${datas[0] ? brD(datas[0]) : '?'} a ${brD(datas[datas.length - 1]) || '?'}). Substituir a planilha anterior?`)) return log2('');
      log2('Salvando…');
      let r = await sb.from('req_pedidos').delete().neq('aba', 'foto'); if (r.error) throw r.error;
      for (let i = 0; i < linhas.length; i += 500) { r = await sb.from('req_pedidos').insert(linhas.slice(i, i + 500)); if (r.error) throw r.error; log2(`Salvando… ${Math.min(i + 500, linhas.length)}/${linhas.length}`); }
      // pedidos lidos por foto que já estão na planilha nova saem (evita contar duas vezes)
      const { data: fotos } = await sb.from('req_pedidos').select('id,codigo,data_envio').eq('aba', 'foto');
      const ja = new Set(linhas.map(l => l.codigo + '|' + l.data_envio));
      const dup = (fotos || []).filter(p => ja.has(p.codigo + '|' + p.data_envio)).map(p => p.id);
      if (dup.length) await sb.from('req_pedidos').delete().in('id', dup);
      await sb.from('config').upsert({ chave: 'enf_req_import', valor: { em: new Date().toISOString(), arquivo: f.name, linhas: linhas.length, fotos: (fotos || []).length - dup.length } });
      toast('Planilha de requisições atualizada'); telaEnfermaria();
    } catch (e) { log2('Erro: ' + (e.message || e)); }
  };

  document.getElementById('enf-foto').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log2('Enviando a foto…');
      const bmp = await new Promise((ok, erro) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => erro(new Error('não consegui abrir a foto')); im.src = URL.createObjectURL(f); });
      const k = Math.min(1, 2400 / Math.max(bmp.naturalWidth, bmp.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.naturalWidth * k); cv.height = Math.round(bmp.naturalHeight * k);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.88));
      const cam = `${PASTA}/req-${Date.now().toString(36)}.jpg`;
      const up = await sb.storage.from('certificados').upload(cam, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error;
      log2('A IA está lendo a planilha… (uns 20–40 s)');
      const { data, error } = await sb.functions.invoke('ler-requisicao', { body: { foto: cam } });
      if (error || data?.erro) { let m = data?.erro; try { m ||= (await error.context.json()).erro; } catch { } throw new Error(m || error.message); }
      const lidas = (data.linhas || []).map(l => ({ ...l, codigo: codigoFluig(l.codigo) })).filter(l => /^\d\d\.\d{6}$/.test(l.codigo || ''));
      if (!lidas.length) return log2('Não consegui ler pedidos nesta foto.');
      log2('');
      const prev = document.getElementById('enf-prev');
      prev.innerHTML = `<div class="cap" style="margin-left:0">CONFIRA O QUE A IA LEU (${lidas.length})</div>${lidas.map((l, i) => `<label class="item" style="align-items:flex-start"><input type="checkbox" data-li="${i}" checked style="margin-top:4px"><div class="tx"><div class="a">${esc(l.codigo)} · ${esc(l.item || '')}</div><div class="b">${esc(l.quantidade || '')} · ${brD(l.data) || 'sem data'}${l.solicitacao ? ' · sol. ' + esc(l.solicitacao) : ''}</div></div></label>`).join('')}
        <button class="btn" id="enf-salvar-foto" style="margin-top:8px;width:100%">Adicionar aos pedidos</button>`;
      document.getElementById('enf-salvar-foto').onclick = async () => {
        const ok = [...prev.querySelectorAll('[data-li]')].filter(c => c.checked).map(c => lidas[+c.dataset.li]);
        if (!ok.length) return toast('Nada marcado');
        const r = await sb.from('req_pedidos').insert(ok.map(l => ({ aba: 'foto', solicitacao: l.solicitacao || null, codigo: l.codigo, item: l.item || null, quantidade: l.quantidade || null, data_envio: /^\d{4}-\d\d-\d\d$/.test(l.data || '') ? l.data : new Date().toISOString().slice(0, 10) })));
        if (r.error) return toast(r.error.message);
        await sb.from('config').upsert({ chave: 'enf_req_import', valor: { ...(req || { linhas: 0, arquivo: 'só fotos' }), em: req?.em || new Date().toISOString(), fotos: (req?.fotos || 0) + ok.length } });
        toast(`${ok.length} pedido(s) adicionados`); telaEnfermaria();
      };
    } catch (e) { log2('Erro: ' + (e.message || e)); }
  };
}
