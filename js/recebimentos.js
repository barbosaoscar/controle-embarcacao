// 📦 Recebimentos do embarque (só o admin) — rotina de começo de embarque.
// • DTM (PDF da empresa com o material que veio na troca de turma): lida sem IA; dá para remover item ou ajustar quantidade.
// • Planilha de pedidos (Controle de Requisições .xlsx): guardada no bucket privado "compras"; também aceita foto (IA lê, Oscar confere).
// • Liga cada item recebido a um pedido: mesmo código Fluig, pedido feito até a data da DTM (até 12 meses antes) e ainda sem
//   recebimento na planilha. Se a DTM traz o nº da solicitação, usa ele; senão prefere a mesma quantidade e, empatando, o mais recente.
//   Quantidade menor que a pedida = PARCIALMENTE RECEBIDO. Data de recebimento = data da DTM (a turma às vezes recebe na véspera).
// • Baixa a planilha atualizada escrevendo só "Condição de Recebimento" e "Data de recebimento" (o resto do arquivo fica igual).
// • A Enfermaria usa estes dados (pedidos repetidos e o que já chegou).
let C;
export function initRecebimentos(ctx) { C = ctx; }

const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const JSZIP = 'https://esm.sh/jszip@3.10.1';
const ARQ_REQ = 'requisicoes/atual.xlsx';
const PASTA_FOTO = 'oscar-barbosa-dos-santos-neto/recebimentos';
let aba = 'dtm';

export const codigoFluig = v => { const d = String(v ?? '').replace(/\D/g, ''); return d.length === 8 ? d.slice(0, 2) + '.' + d.slice(2) : (String(v ?? '').trim() || null); };
const brD = iso => iso ? iso.split('-').reverse().join('/') : '';
const numDe = t => { const m = String(t ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/); return m ? +m[0] : null; };
const isoMenosMeses = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setMonth(d.getMonth() - n); return d.toISOString().slice(0, 10); };

// ---------- DTM (PDF) ----------
export async function lerDtmPdf(doc) {
  let numero = null, data = null;
  const itens = [];
  let cols = null;
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const its = tc.items.filter(i => i.str.trim()).map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5] }));
    if (p === 1) {
      const n = its.find(i => /^Nº$/.test(i.s)); if (n) numero = its.filter(i => /^\d{3,6}$/.test(i.s) && Math.abs(i.y - n.y) < 6 && i.x > n.x).sort((a, b) => a.x - b.x)[0]?.s || null;
      const dt = its.find(i => /^\d\d\/\d\d\/\d{4}$/.test(i.s)); if (dt) { const [d, m, a] = dt.s.split('/'); data = `${a}-${m}-${d}`; }
    }
    const cp = its.find(i => i.s.startsWith('COD PROD'));
    const h = k => its.filter(i => i.s.startsWith(k) && (!cp || Math.abs(i.y - cp.y) < 15)).sort((a, b) => Math.abs(a.y - (cp?.y || 0)) - Math.abs(b.y - (cp?.y || 0)))[0];
    if (h('COD PROD')) cols = { cod: h('COD PROD').x - 4, desc: h('DESCRIÇÃO') ? Math.min(h('DESCRIÇÃO').x, h('COD PROD').x + 45) : h('COD PROD').x + 45, qtd: h('QUANT.').x - 6, un: h('UNID.').x - 3, vu: h('VALOR UNIT.').x - 3, vt: h('VALOR TOTAL').x - 6, obs: h('OBS DO ITEM')?.x - 3, bag: h('BAG / PALLET')?.x - 3, req: (h('PKS / CSE /') || h('REQ / NF'))?.x - 4 };
    if (!cols) continue;
    const cab = (h('COD PROD') || { y: 9999 }).y;
    const corpo = its.filter(i => i.y < cab - 8 && i.x < cols.bag && !/^Página \d+ de \d+$/.test(i.s));
    const anc = corpo.filter(i => i.x >= cols.vt && i.x < (cols.obs || cols.bag) && /^R\$/.test(i.s)).sort((a, b) => b.y - a.y);
    // "R$" e o número podem vir separados; junta por y
    const ancY = []; for (const a of anc) if (!ancY.length || Math.abs(ancY[ancY.length - 1] - a.y) > 3) ancY.push(a.y);
    ancY.forEach((y, k) => {
      const topo = k ? (ancY[k - 1] + y) / 2 : y + 8, base = k < ancY.length - 1 ? (y + ancY[k + 1]) / 2 : y - 8;
      const banda = corpo.filter(i => i.y <= topo && i.y > base).sort((a, b) => b.y - a.y || a.x - b.x);
      const col = (a, b) => banda.filter(i => i.x >= a && i.x < b).map(i => i.s).join(' ').trim();
      let desc = col(cols.desc, cols.qtd), cod = col(cols.cod, cols.desc).replace(/[^\d.]/g, '');
      const req = col(cols.req, cols.cod), po = col(0, cols.req);
      let qtd = col(cols.qtd, cols.un), un = col(cols.un, cols.vu);
      const m = desc.match(/^(\d\d\.\d{6})\s+-?\s*(.*)$/); if (!/^\d\d\.\d{6}$/.test(cod) && m) { cod = m[1]; desc = m[2]; }
      // às vezes a quantidade gruda no fim da descrição ("...COMPRIMIDOS3 UN")
      const g = desc.match(/^(.*?)(\d+(?:,\d+)?)\s*(UN|PAR|M|KG|L|RL|CX|PC|JG)?$/); if (!qtd && g) { desc = g[1].trim(); qtd = g[2]; un = un || g[3] || ''; }
      const um = qtd.match(/^(\d+(?:[.,]\d+)?)\s*([A-Z]+)?$/); if (um && um[2] && !un) { qtd = um[1]; un = um[2]; }
      const uq = un.match(/^(\d+)([A-Z]+)$/); if (uq) un = uq[2];
      if (!/^\d\d\.\d{6}$/.test(cod)) return;
      itens.push({ po: po.replace(/^-+$/, '') || null, req: req.replace(/[^\d]/g, '') || null, codigo: cod, descricao: desc.replace(/\s+/g, ' '), quant: Number(String(qtd).replace('.', '').replace(',', '.')) || null, unid: un || null });
    });
  }
  return { numero, data, itens };
}

// ---------- planilha de pedidos (todas as abas com "Numero Fluig") ----------
// Devolve as linhas (com o nº da linha no Excel) e, por aba, as colunas de "Condição de Recebimento" e "Data de recebimento".
export function lerRequisicoes(XLSX, buf) {
  const wb = XLSX.read(buf, { type: 'array', cellDates: true, dense: true });
  const out = [], colunas = {};
  const dataDe = v => {
    if (v instanceof Date && !isNaN(v)) { const t = new Date(v.getTime() + 12 * 3600e3); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`; }
    if (typeof v === 'number' && v > 30000 && v < 80000) { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
    const m = String(v ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) { const a = m[3].length === 4 ? m[3] : '20' + m[3].slice(-2); return `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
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
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
    const ih = rows.findIndex(r => r.some(c => /numero\s*fluig/i.test(String(c || ''))));
    if (ih < 0) continue;
    const h = rows[ih].map(c => String(c || '').toLowerCase());
    const col = rx => h.findIndex(c => rx.test(c));
    const cS = col(/solicita[çc][ãa]o/), cC = col(/numero\s*fluig/), cI = col(/^itens?/), cQ = col(/quantidade/), cD = col(/data de envio/), cP = col(/solicitante/), cO = col(/origem/), cR = col(/condi[çc][ãa]o/), cDR = col(/data de recebimento/);
    if (cR >= 0 && cDR >= 0) colunas[nome] = { cond: XLSX.utils.encode_col(cR), data: XLSX.utils.encode_col(cDR) };
    let sol = null;
    rows.forEach((r, i) => {
      if (i <= ih) return;
      if (cS >= 0 && r[cS] != null && String(r[cS]).trim()) sol = String(r[cS]).replace(/ /g, ' ').trim();
      const cod = codigoFluig(r[cC]); if (!cod || !/^\d\d\.\d{6}$/.test(cod)) return;
      out.push({ aba: nome, linha: rg.s.r + i + 1, solicitacao: sol, codigo: cod, item: r[cI] != null ? String(r[cI]).trim() : null, quantidade: r[cQ] != null ? String(r[cQ]).trim() : null, data_envio: dataDe(r[cD]), solicitante: r[cP] != null ? String(r[cP]).trim() : null, origem: r[cO] != null ? String(r[cO]).trim() : null, condicao: cR >= 0 && r[cR] != null && String(r[cR]).trim() ? String(r[cR]).trim() : null, data_receb: cDR >= 0 ? dataDe(r[cDR]) : null });
    });
  }
  return { linhas: out, colunas };
}

// ---------- ligação recebido → pedido ----------
// itens: dtm_itens (com .data e .numero da DTM); pedidos: req_pedidos. Devolve um mapa id do item → { pedido, condicao, auto }.
export function vincular(itens, pedidos) {
  const porId = new Map(pedidos.map(p => [p.id, p]));
  const usados = new Set(itens.filter(i => i.req_id).map(i => i.req_id));
  const res = new Map();
  for (const it of [...itens].sort((a, b) => (a.data || '').localeCompare(b.data || '') || a.id - b.id)) {
    if (it.removido) continue;
    let p = it.req_id ? porId.get(it.req_id) : null, auto = false;
    if (!p && !it.sem_vinculo && it.data) {
      const ini = isoMenosMeses(it.data, 12);
      let cands = pedidos.filter(x => x.codigo === it.codigo && !usados.has(x.id) && !x.condicao && !x.data_receb && x.data_envio && x.data_envio <= it.data && x.data_envio >= ini);
      if (it.req) { const r = cands.filter(x => String(x.solicitacao || '').includes(it.req)); if (r.length) cands = r; }
      const q = cands.filter(x => numDe(x.quantidade) === +it.quant); if (q.length) cands = q;
      p = cands.sort((a, b) => b.data_envio.localeCompare(a.data_envio) || b.linha - a.linha)[0] || null;
      if (p) { usados.add(p.id); auto = true; }
    }
    if (p) { const qp = numDe(p.quantidade); res.set(it.id, { pedido: p, auto, condicao: qp && +it.quant < qp ? 'PARCIALMENTE RECEBIDO' : 'RECEBIDO' }); }
  }
  return res;
}

// ---------- escrever na planilha original (só as duas colunas) ----------
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colNum = l => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
function estiloComum(xml, col, comValor) {
  const cont = {}; const rx = new RegExp(`<c r="${col}\\d+" s="(\\d+)"${comValor ? '[^>]*><v>' : ''}`, 'g'); let m, n = 0;
  while ((m = rx.exec(xml)) && n < 5000) { cont[m[1]] = (cont[m[1]] || 0) + 1; n++; }
  return Object.entries(cont).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
function porCelula(xml, ref, montar) {
  const n = ref.match(/\d+/)[0], col = ref.match(/[A-Z]+/)[0];
  const rRe = new RegExp(`<row r="${n}"(?:[^>]*/>|[^>]*>[\\s\\S]*?</row>)`);
  const m = xml.match(rRe); if (!m) return xml;
  let row = m[0];
  if (/\/>$/.test(row)) row = row.replace(/\/>$/, '></row>');
  row = row.replace(/ spans="[^"]*"/, '');
  const cRe = new RegExp(`<c r="${ref}"(?=[ >/])(?:[^>]*/>|[^>]*>[\\s\\S]*?</c>)`);
  const atual = row.match(cRe);
  const sAtual = atual?.[0].match(/ s="(\d+)"/)?.[1];
  const novo = montar(sAtual);
  if (atual) row = row.replace(cRe, novo);
  else {
    const alvo = colNum(col); let pos = row.indexOf('</row>');
    const crx = /<c r="([A-Z]+)\d+"/g; let c;
    while ((c = crx.exec(row))) if (colNum(c[1]) > alvo) { pos = c.index; break; }
    row = row.slice(0, pos) + novo + row.slice(pos);
  }
  return xml.replace(m[0], row);
}
export async function marcarXlsx(JSZip, buf, marcas, colunas) {
  const zip = await JSZip.loadAsync(buf);
  const wbx = await zip.file('xl/workbook.xml').async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const desc = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const caminho = {};
  for (const m of wbx.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const t = rels.match(new RegExp(`Id="${m[2]}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${m[2]}"`));
    if (t) caminho[desc(m[1])] = 'xl/' + t[1].replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const porAba = {};
  marcas.forEach(m => (porAba[m.aba] ||= []).push(m));
  for (const [nome, ms] of Object.entries(porAba)) {
    const path = caminho[nome], cols = colunas[nome]; if (!path || !cols) continue;
    let xml = await zip.file(path).async('string');
    const sCond = estiloComum(xml, cols.cond, false), sData = estiloComum(xml, cols.data, true);
    for (const m of ms) {
      xml = porCelula(xml, cols.cond + m.linha, s => `<c r="${cols.cond}${m.linha}"${(s || sCond) ? ` s="${s || sCond}"` : ''} t="inlineStr"><is><t>${esc(m.condicao)}</t></is></c>`);
      const serial = Math.round((Date.UTC(+m.data.slice(0, 4), +m.data.slice(5, 7) - 1, +m.data.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5);
      xml = porCelula(xml, cols.data + m.linha, s => `<c r="${cols.data}${m.linha}"${(sData || s) ? ` s="${sData || s}"` : ''}><v>${serial}</v></c>`);
    }
    zip.file(path, xml);
  }
  if (zip.file('xl/calcChain.xml')) zip.remove('xl/calcChain.xml');
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------- dados ----------
function embarque() {
  const at = C.ocorrencias?.().atual;
  return at ? { ini: C.R.iso(at.inicio), fim: C.R.iso(at.fim) } : null;
}
export function noEmbarque(iso, emb = embarque(), folga = 3) {
  if (!iso || !emb) return false;
  const d = new Date(emb.ini + 'T12:00:00'); d.setDate(d.getDate() - folga);
  return iso.slice(0, 10) >= d.toISOString().slice(0, 10) && iso.slice(0, 10) <= emb.fim;
}
async function todasPaginas(q) { const out = []; for (let i = 0; ; i += 1000) { const { data, error } = await q().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; } return out; }

async function carregar() {
  const { sb } = C;
  const [{ data: dtms }, { data: cfgs }] = await Promise.all([
    sb.from('dtm').select('*').order('data', { ascending: false }).limit(30),
    sb.from('config').select('chave,valor').in('chave', ['enf_req_import']),
  ]);
  const cfg = Object.fromEntries((cfgs || []).map(c => [c.chave, c.valor]));
  const ids = (dtms || []).map(d => d.id);
  const itens = ids.length ? (await sb.from('dtm_itens').select('*').in('dtm_id', ids).order('id')).data || [] : [];
  const porDtm = Object.fromEntries((dtms || []).map(d => [d.id, d]));
  itens.forEach(i => { i.data = porDtm[i.dtm_id]?.data; i.numero = porDtm[i.dtm_id]?.numero; });
  const cods = [...new Set(itens.map(i => i.codigo))];
  const desde = isoMenosMeses((dtms || []).map(d => d.data).filter(Boolean).sort()[0] || new Date().toISOString().slice(0, 10), 12);
  const pedidos = cods.length ? await todasPaginas(() => sb.from('req_pedidos').select('id,aba,linha,solicitacao,codigo,item,quantidade,data_envio,condicao,data_receb').in('codigo', cods).gte('data_envio', desde).order('id')) : [];
  const extra = itens.filter(i => i.req_id && !pedidos.some(p => p.id === i.req_id)).map(i => i.req_id);
  if (extra.length) pedidos.push(...((await sb.from('req_pedidos').select('id,aba,linha,solicitacao,codigo,item,quantidade,data_envio,condicao,data_receb').in('id', extra)).data || []));
  const nomes = cods.length ? Object.fromEntries(((await sb.from('fluig_produtos').select('codigo,produto').in('codigo', cods)).data || []).map(f => [f.codigo, f.produto])) : {};
  return { dtms: dtms || [], itens, pedidos, cfg, nomes, ligacao: vincular(itens, pedidos) };
}

// ---------- tela ----------
let filtro = 'todos';
export async function telaRecebimentos() {
  const { esc } = C;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a><div class="t1" style="margin-top:6px">📦 Recebimentos do embarque</div><div class="t2">Carregando…</div></header></div>`;
  const d = await carregar();
  const emb = embarque();
  const req = d.cfg.enf_req_import;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">📦 Recebimentos do embarque</div>
    <div class="t2">${emb ? `Embarque ${brD(emb.ini)} – ${brD(emb.fim)}` : 'Fora de embarque'} · planilha de pedidos ${req ? `de ${new Date(req.em).toLocaleDateString('pt-BR')}${noEmbarque(req.em, emb) ? ' ✓' : ' ⚠️ (embarque anterior)'}` : 'não enviada'}</div></header>
    <div class="chips"><button class="chip ${aba === 'dtm' ? 'on' : ''}" data-aba="dtm">DTM (recebidos)</button><button class="chip ${aba === 'pedidos' ? 'on' : ''}" data-aba="pedidos">Planilha de pedidos</button></div>
    <div id="rc-corpo"></div><div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; telaRecebimentos(); });
  const corpo = document.getElementById('rc-corpo');
  if (aba === 'pedidos') return telaPedidos(corpo, d);
  telaDtm(corpo, d, emb);
}

function telaDtm(corpo, d, emb) {
  const { esc, sb, toast } = C;
  const deste = d.dtms.filter(x => noEmbarque(x.data, emb)), antigas = d.dtms.filter(x => !noEmbarque(x.data, emb));
  const pend = d.itens.filter(i => !i.removido && d.ligacao.has(i.id) && !i.aplicado_em);
  const linhaItem = i => {
    const l = d.ligacao.get(i.id), nome = d.nomes[i.codigo] || i.descricao;
    const st = i.removido ? '<span class="muted">removido</span>'
      : l ? `<span style="color:${l.condicao === 'RECEBIDO' ? 'var(--navy)' : '#E09A00'}">→ sol. ${esc(l.pedido.solicitacao || '?')} de ${brD(l.pedido.data_envio)} (${esc(l.pedido.quantidade || '?')}) · <b>${l.condicao === 'RECEBIDO' ? 'recebido' : 'parcial'}</b>${i.aplicado_em ? ' · ✓ na planilha' : ''}</span>`
      : `<span class="muted">sem pedido na planilha${i.sem_vinculo ? ' (desligado)' : ' (máquina?)'}</span>`;
    return `<div class="item" style="align-items:flex-start;${i.removido ? 'opacity:.5' : ''}"><div class="tx" style="min-width:0">
      <div class="a" style="font-size:14px">${esc(String(nome).slice(0, 90))}</div>
      <div class="b"><b>${esc(i.codigo)}</b> · ${esc(String(i.quant ?? '?').replace('.', ','))} ${esc(i.unid || '')}${i.req ? ` · REQ ${esc(i.req)}` : ''}</div>
      <div class="b">${st}</div>
      <div style="display:flex;gap:14px;margin-top:2px">${i.removido ? `<button class="link" data-vol="${i.id}" style="font-size:12px">voltar</button>` : `<button class="link" data-qt="${i.id}" style="font-size:12px">quantidade</button><button class="link" data-rm="${i.id}" style="font-size:12px;color:var(--red2)">remover</button>${l && !i.aplicado_em ? `<button class="link" data-des="${i.id}" style="font-size:12px">não é este pedido</button>` : ''}${!l && i.sem_vinculo ? `<button class="link" data-lig="${i.id}" style="font-size:12px">procurar pedido de novo</button>` : ''}`}</div></div></div>`;
  };
  const bloco = x => {
    const its = d.itens.filter(i => i.dtm_id === x.id), ok = its.filter(i => !i.removido && d.ligacao.has(i.id)).length;
    const vis = its.filter(i => filtro === 'todos' || (filtro === 'com' ? d.ligacao.has(i.id) && !i.removido : !d.ligacao.has(i.id) && !i.removido));
    return `<div class="cap">DTM ${esc(x.numero || '?')} · ${brD(x.data)} · ${its.length} itens · ${ok} com pedido <button class="link" data-xdtm="${x.id}" style="font-size:12px;color:var(--red2)">excluir</button></div><div class="card">${vis.map(linhaItem).join('') || '<div class="muted" style="padding:10px 16px">Nada neste filtro.</div>'}</div>`;
  };
  corpo.innerHTML = `<div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted" style="margin-bottom:8px">Envie a DTM da troca de turma (pode ser mais de uma). O app liga cada item a um pedido da planilha: mesmo código, pedido feito até a data da DTM e ainda sem recebimento.</div>
      <label class="btn" style="text-align:center;color:#fff">📄 Enviar DTM (PDF)<input type="file" id="rc-pdf" accept="application/pdf,.pdf" style="display:none"></label>
      <div id="rc-log" class="muted" style="margin-top:6px"></div></div></div>
    ${d.itens.length ? `<div class="chips">${[['todos', 'Todos'], ['com', 'Com pedido'], ['sem', 'Sem pedido']].map(([k, t]) => `<button class="chip ${filtro === k ? 'on' : ''}" data-f="${k}">${t}</button>`).join('')}</div>` : ''}
    ${deste.map(bloco).join('') || (emb ? '<div class="muted" style="margin:12px 16px">Nenhuma DTM deste embarque ainda.</div>' : '')}
    ${pend.length ? `<div style="margin:12px 16px"><button class="btn" id="rc-baixar" style="width:100%">⬇️ Baixar planilha de pedidos atualizada (${pend.length} recebido${pend.length > 1 ? 's' : ''})</button><div class="muted" style="font-size:12px;margin-top:6px">Escreve só "Condição de Recebimento" e "Data de recebimento" (data da DTM). Depois é só colocar o arquivo no lugar do antigo.</div></div>` : ''}
    ${antigas.length ? `<div class="cap">DTMs ANTERIORES</div><div class="card">${antigas.map(x => `<div class="item"><div class="tx"><div class="a">DTM ${esc(x.numero || '?')} · ${brD(x.data)}</div><div class="b">${d.itens.filter(i => i.dtm_id === x.id).length} itens</div></div><button class="link" data-xdtm="${x.id}" style="color:var(--red2)">excluir</button></div>`).join('')}</div>` : ''}`;
  const log = m => { document.getElementById('rc-log').textContent = m; };
  const re = () => { const y = C.app.scrollTop; telaRecebimentos().then(() => C.app.scrollTo(0, y)); };
  corpo.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; re(); });
  const upd = async (id, o) => { const r = await sb.from('dtm_itens').update(o).eq('id', id); if (r.error) toast(r.error.message); re(); };
  corpo.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => upd(+b.dataset.rm, { removido: true }));
  corpo.querySelectorAll('[data-vol]').forEach(b => b.onclick = () => upd(+b.dataset.vol, { removido: false }));
  corpo.querySelectorAll('[data-des]').forEach(b => b.onclick = () => upd(+b.dataset.des, { sem_vinculo: true, req_id: null }));
  corpo.querySelectorAll('[data-lig]').forEach(b => b.onclick = () => upd(+b.dataset.lig, { sem_vinculo: false }));
  corpo.querySelectorAll('[data-qt]').forEach(b => b.onclick = () => { const i = d.itens.find(x => x.id === +b.dataset.qt); const v = prompt('Quantidade recebida:', String(i.quant ?? '')); if (v === null) return; const n = numDe(v); if (n == null) return toast('Número inválido'); upd(i.id, { quant: n }); });
  corpo.querySelectorAll('[data-xdtm]').forEach(b => b.onclick = async () => { const x = d.dtms.find(t => t.id === +b.dataset.xdtm); if (!confirm(`Excluir a DTM ${x.numero || ''} de ${brD(x.data)} e os itens dela do app?`)) return; await sb.from('dtm').delete().eq('id', x.id); toast('DTM excluída'); re(); });
  document.getElementById('rc-pdf').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log('Lendo a DTM…');
      const pdfjs = await import(PDFJS); pdfjs.GlobalWorkerOptions.workerSrc = PDFJS.replace('pdf.min.mjs', 'pdf.worker.min.mjs');
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      const r = await lerDtmPdf(doc);
      if (!r.itens.length) return log('Não achei itens com código Fluig neste PDF.');
      const ja = d.dtms.find(x => x.numero && x.numero === r.numero);
      if (!confirm(`DTM ${r.numero || '?'} de ${brD(r.data) || '?'}: ${r.itens.length} itens.${ja ? ' Ela já foi enviada — substituir?' : ''} Salvar?`)) return log('');
      if (ja) await sb.from('dtm').delete().eq('id', ja.id);
      const { data: nova, error } = await sb.from('dtm').insert({ numero: r.numero, data: r.data, arquivo: f.name }).select('id').single(); if (error) throw error;
      const ins = await sb.from('dtm_itens').insert(r.itens.map(i => ({ ...i, dtm_id: nova.id }))); if (ins.error) throw ins.error;
      toast('DTM salva'); aba = 'dtm'; re();
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  const bx = document.getElementById('rc-baixar');
  if (bx) bx.onclick = async () => {
    try {
      bx.disabled = true; bx.textContent = 'Preparando…';
      const { data: arq, error } = await sb.storage.from('compras').download(ARQ_REQ);
      if (error || !arq) throw new Error('Envie antes a planilha de pedidos (aba "Planilha de pedidos").');
      const req = d.cfg.enf_req_import || {};
      const marcas = pend.map(i => { const l = d.ligacao.get(i.id); return { aba: l.pedido.aba, linha: l.pedido.linha, condicao: l.condicao, data: i.data, item: i, pedido: l.pedido }; }).filter(m => m.linha && m.data);
      const JSZip = (await import(JSZIP)).default;
      const out = await marcarXlsx(JSZip, new Uint8Array(await arq.arrayBuffer()), marcas, req.colunas || {});
      // guarda: o app passa a saber que esses pedidos já estão marcados, e a cópia guardada fica igual à baixada
      const agora = new Date().toISOString();
      for (const m of marcas) {
        await sb.from('dtm_itens').update({ req_id: m.pedido.id, aplicado_em: agora }).eq('id', m.item.id);
        await sb.from('req_pedidos').update({ condicao: m.condicao, data_receb: m.data }).eq('id', m.pedido.id);
      }
      const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      await sb.storage.from('compras').upload(ARQ_REQ, new Blob([out], { type: tipo }), { upsert: true, contentType: tipo });
      const nome = req.arquivo || 'Controle de Requisições.xlsx';
      const file = new File([out], nome, { type: tipo });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: nome }); } catch (e) { if (e.name !== 'AbortError') throw e; } }
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = nome; a.click(); }
      toast(`${marcas.length} pedido(s) marcados como recebidos`); re();
    } catch (e) { toast(e.message || String(e)); bx.disabled = false; bx.textContent = 'Baixar planilha de pedidos atualizada'; }
  };
}

function telaPedidos(corpo, d) {
  const { esc, sb, toast } = C;
  const req = d.cfg.enf_req_import;
  corpo.innerHTML = `<div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted" style="margin-bottom:8px">${req ? `Atual: ${esc(req.arquivo || '')} · ${req.linhas} pedidos · enviada ${new Date(req.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}${req.fotos ? ` · +${req.fotos} lidos por foto` : ''}` : 'Nenhuma enviada ainda.'}<br>Usada aqui (marcar recebidos) e na Enfermaria (pedido repetido nos últimos 3 meses).</div>
      <label class="btn" style="text-align:center;color:#fff">📊 Enviar planilha de pedidos (.xlsx)<input type="file" id="rc-xlsx" accept=".xlsx,.xlsm" style="display:none"></label>
      <label class="btn ghost" style="text-align:center;margin-top:8px">📷 Foto da planilha de pedidos<input type="file" id="rc-foto" accept="image/*" style="display:none"></label>
      <div id="rc-log2" class="muted" style="margin-top:6px"></div><div id="rc-prev"></div></div></div>`;
  const log = m => { document.getElementById('rc-log2').textContent = m; };
  document.getElementById('rc-xlsx').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log('Lendo a planilha…');
      const buf = new Uint8Array(await f.arrayBuffer());
      const XLSX = await import(SHEETJS);
      const { linhas, colunas } = lerRequisicoes(XLSX, buf);
      if (!linhas.length) return log('Não achei a coluna "Numero Fluig".');
      const datas = linhas.map(l => l.data_envio).filter(Boolean).sort();
      if (!confirm(`${linhas.length} pedidos (${brD(datas[0]) || '?'} a ${brD(datas[datas.length - 1]) || '?'}). Substituir a planilha anterior?`)) return log('');
      log('Guardando o arquivo…');
      const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const up = await sb.storage.from('compras').upload(ARQ_REQ, new Blob([buf], { type: tipo }), { upsert: true, contentType: tipo }); if (up.error) throw up.error;
      // ligações já aplicadas: guarda a "chave" do pedido para religar depois da troca
      const { data: lig } = await sb.from('dtm_itens').select('id,req_id').not('req_id', 'is', null);
      const antigos = lig?.length ? ((await sb.from('req_pedidos').select('id,aba,codigo,solicitacao,data_envio,linha').in('id', lig.map(l => l.req_id))).data || []) : [];
      let r = await sb.from('req_pedidos').delete().neq('aba', 'foto'); if (r.error) throw r.error;
      for (let i = 0; i < linhas.length; i += 500) { r = await sb.from('req_pedidos').insert(linhas.slice(i, i + 500)); if (r.error) throw r.error; log(`Salvando… ${Math.min(i + 500, linhas.length)}/${linhas.length}`); }
      if (antigos.length) {
        const novos = await todasPaginas(() => sb.from('req_pedidos').select('id,aba,codigo,solicitacao,data_envio,linha').in('codigo', [...new Set(antigos.map(a => a.codigo))]).neq('aba', 'foto').order('id'));
        for (const l of lig) {
          const a = antigos.find(x => x.id === l.req_id); if (!a) continue;
          const n = novos.filter(x => x.aba === a.aba && x.codigo === a.codigo && x.data_envio === a.data_envio && (x.solicitacao || '') === (a.solicitacao || '')).sort((p, q) => Math.abs(p.linha - a.linha) - Math.abs(q.linha - a.linha))[0];
          await sb.from('dtm_itens').update({ req_id: n ? n.id : null }).eq('id', l.id);
        }
      }
      const { data: fotos } = await sb.from('req_pedidos').select('id,codigo,data_envio').eq('aba', 'foto');
      const ja = new Set(linhas.map(l => l.codigo + '|' + l.data_envio));
      const dup = (fotos || []).filter(p => ja.has(p.codigo + '|' + p.data_envio)).map(p => p.id);
      if (dup.length) await sb.from('req_pedidos').delete().in('id', dup);
      await sb.from('config').upsert({ chave: 'enf_req_import', valor: { em: new Date().toISOString(), arquivo: f.name, linhas: linhas.length, colunas, fotos: (fotos || []).length - dup.length } });
      toast('Planilha de pedidos atualizada'); telaRecebimentos();
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  document.getElementById('rc-foto').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log('Enviando a foto…');
      const im = await new Promise((ok, erro) => { const x = new Image(); x.onload = () => ok(x); x.onerror = () => erro(new Error('não consegui abrir a foto')); x.src = URL.createObjectURL(f); });
      const k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.88));
      const cam = `${PASTA_FOTO}/req-${Date.now().toString(36)}.jpg`;
      const up = await sb.storage.from('certificados').upload(cam, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error;
      log('A IA está lendo a planilha… (uns 20–40 s)');
      const { data, error } = await sb.functions.invoke('ler-requisicao', { body: { foto: cam } });
      if (error || data?.erro) { let m = data?.erro; try { m ||= (await error.context.json()).erro; } catch { } throw new Error(m || error.message); }
      const lidas = (data.linhas || []).map(l => ({ ...l, codigo: codigoFluig(l.codigo) })).filter(l => /^\d\d\.\d{6}$/.test(l.codigo || ''));
      if (!lidas.length) return log('Não consegui ler pedidos nesta foto.');
      log('');
      const prev = document.getElementById('rc-prev');
      prev.innerHTML = `<div class="cap" style="margin-left:0">CONFIRA O QUE A IA LEU (${lidas.length})</div>${lidas.map((l, i) => `<label class="item" style="align-items:flex-start"><input type="checkbox" data-li="${i}" checked style="margin-top:4px"><div class="tx"><div class="a">${esc(l.codigo)} · ${esc(l.item || '')}</div><div class="b">${esc(l.quantidade || '')} · ${brD(l.data) || 'sem data'}${l.solicitacao ? ' · sol. ' + esc(l.solicitacao) : ''}</div></div></label>`).join('')}
        <button class="btn" id="rc-salvar-foto" style="margin-top:8px;width:100%">Adicionar aos pedidos</button>`;
      document.getElementById('rc-salvar-foto').onclick = async () => {
        const ok = [...prev.querySelectorAll('[data-li]')].filter(c => c.checked).map(c => lidas[+c.dataset.li]);
        if (!ok.length) return toast('Nada marcado');
        const r = await sb.from('req_pedidos').insert(ok.map(l => ({ aba: 'foto', solicitacao: l.solicitacao || null, codigo: l.codigo, item: l.item || null, quantidade: l.quantidade || null, data_envio: /^\d{4}-\d\d-\d\d$/.test(l.data || '') ? l.data : new Date().toISOString().slice(0, 10) })));
        if (r.error) return toast(r.error.message);
        await sb.from('config').upsert({ chave: 'enf_req_import', valor: { ...(req || { linhas: 0, arquivo: 'só fotos', colunas: {} }), em: req?.em || new Date().toISOString(), fotos: (req?.fotos || 0) + ok.length } });
        toast(`${ok.length} pedido(s) adicionados`); telaRecebimentos();
      };
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
}
