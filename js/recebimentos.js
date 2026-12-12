// 📦 Recebimentos do embarque (só o admin) — rotina de começo de embarque.
// • DTM (PDF da empresa com o material que veio na troca de turma): lida sem IA; dá para remover item ou ajustar quantidade.
// • Planilha de pedidos (Controle de Requisições .xlsx): guardada no bucket privado "compras"; também aceita foto (IA lê, Oscar confere).
// • Liga cada item recebido a um pedido: mesmo código Fluig, pedido feito até a data da DTM (até 12 meses antes) e ainda sem
//   recebimento na planilha. Se a DTM traz o nº da solicitação, usa ele; senão prefere a mesma quantidade e, empatando, o mais recente.
//   Quantidade menor que a pedida = PARCIALMENTE RECEBIDO. Data de recebimento = data da DTM (a turma às vezes recebe na véspera).
// • Baixa a planilha atualizada escrevendo só "Condição de Recebimento" e "Data de recebimento" (o resto do arquivo fica igual).
// • A Enfermaria usa estes dados (pedidos repetidos e o que já chegou).
import { abrirScanner } from './scanner.js';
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
// data digitada à mão: aceita 04.05.2022, 09//07/2022, 31/10/20023, 13/03/204, 15/070/24; inválida = vazio
export function dataTexto(v) {
  const m = String(v ?? '').match(/(\d{1,2})\D{1,3}(\d{1,3})\D{1,3}(\d{2,5})/); if (!m) return null;
  const d = +m[1], mes = +m[2], y = m[3], a = y.length === 4 ? +y : y.length === 3 && y.startsWith('20') ? 2020 + +y[2] : 2000 + +y.slice(-2);
  if (!(d >= 1 && d <= 31 && mes >= 1 && mes <= 12 && a >= 2000 && a <= 2100)) return null;
  const dt = new Date(Date.UTC(a, mes - 1, d)); if (dt.getUTCMonth() !== mes - 1) return null;
  return `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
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
    return dataTexto(v);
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
    const L = c => c >= 0 ? XLSX.utils.encode_col(c) : null;
    colunas[nome] = { cond: L(cR), data: L(cDR), sol: L(cS), cod: L(cC), item: L(cI), qtd: L(cQ), envio: L(cD), solicitante: L(cP), origem: L(cO), cab: rg.s.r + ih + 1 };
    // nº da solicitação: o da própria linha ou o do topo da célula mesclada (itens do mesmo pedido ficam "juntos")
    const topoMescla = {};
    for (const m of ws['!merges'] || []) if (m.s.c === cS && m.e.c === cS) for (let rr = m.s.r + 1; rr <= m.e.r; rr++) topoMescla[rr] = m.s.r;
    const solDe = i => { const v = rows[i]?.[cS]; return v != null && String(v).trim() ? String(v).replace(/\u00a0/g, ' ').trim() : null; };
    rows.forEach((r, i) => {
      if (i <= ih) return;
      const abs = rg.s.r + i, topo = topoMescla[abs];
      let sol = cS < 0 ? null : solDe(i) || (topo != null ? solDe(topo - rg.s.r) : null), inferida = false;
      const cod = codigoFluig(r[cC]); if (!cod || !/^\d\d\.\d{6}$/.test(cod)) return;
      // SOLICITAÇÃO vazia (esqueceu de mesclar): se a linha logo acima é da mesma data, é o mesmo pedido
      const ant = out[out.length - 1];
      if (!sol && cS >= 0 && ant && ant.aba === nome && ant.linha === rg.s.r + i && ant.solicitacao && ant.data_envio && ant.data_envio === dataDe(r[cD])) { sol = ant.solicitacao; inferida = true; }
      out.push({ aba: nome, linha: rg.s.r + i + 1, solicitacao: sol, sol_inferida: inferida, codigo: cod, item: r[cI] != null ? String(r[cI]).trim() : null, quantidade: r[cQ] != null ? String(r[cQ]).trim() : null, data_envio: dataDe(r[cD]), solicitante: r[cP] != null ? String(r[cP]).trim() : null, origem: r[cO] != null ? String(r[cO]).trim() : null, condicao: cR >= 0 && r[cR] != null && String(r[cR]).trim() ? String(r[cR]).trim() : null, data_receb: cDR >= 0 ? dataDe(r[cDR]) : null });
    });
  }
  // aba principal = a que tem mais pedidos (é nela que entram os lançamentos do app)
  const cont = {}; out.forEach(l => { cont[l.aba] = (cont[l.aba] || 0) + 1; });
  const principal = Object.entries(cont).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return { linhas: out, colunas, principal };
}

// ---------- ligação recebido → pedido ----------
// itens: dtm_itens (com .data e .numero da DTM); pedidos: req_pedidos. Devolve um mapa id do item → { pedido, condicao, auto }.
// grupos: código → Set de códigos do mesmo remédio (equivalentes confirmados na Enfermaria)
const palavras = t => new Set(String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  .replace(/(\d)([A-Z])/g, '$1 $2').replace(/([A-Z])(\d)/g, '$1 $2').split(/[^A-Z0-9]+/)
  .map(w => /^(N|NO|NUM|NUMERO|NR|TAM|TAMANHO)$/.test(w) ? '' : w).filter(w => w.length > 1 || /\d/.test(w)));
// fração das palavras da DTM que aparecem no pedido; número diferente (ex.: tamanho 40 × 45) derruba
function parecido(a, b) {
  if (!a.size || !b.size) return 0;
  const nA = [...a].filter(w => /^\d+$/.test(w)), nB = [...b].filter(w => /^\d+$/.test(w));
  if (nA.length && nB.length && !nA.some(n => b.has(n))) return 0;
  return [...a].filter(w => b.has(w)).length / a.size;
}
function montarLig(it, p, auto) { const qp = numDe(p.quantidade), similar = !!it.codigo && p.codigo !== it.codigo; return { pedido: p, auto, similar, condicao: !similar && qp && +it.quant < qp ? 'PARCIALMENTE RECEBIDO' : 'RECEBIDO' }; }
export function melhorPedido(it, pedidos, min = 0.3) {
  const pal = palavras(it.descricao);
  const c = pedidos.map(x => ({ x, n: parecido(pal, palavras(x.item)) })).filter(c => c.n >= min);
  const q = c.filter(z => numDe(z.x.quantidade) === +it.quant);
  return (q.length ? q : c).sort((a, b) => b.n - a.n)[0]?.x || null;
}
export function vincular(itens, pedidos, grupos = {}) {
  const porId = new Map(pedidos.map(p => [p.id, p]));
  const usados = new Set(itens.filter(i => i.req_id).map(i => i.req_id));
  const res = new Map();
  for (const it of [...itens].sort((a, b) => (a.data || '').localeCompare(b.data || '') || a.id - b.id)) {
    if (it.removido) continue;
    let p = it.req_id ? porId.get(it.req_id) : null, auto = false;
    if (!p && !it.sem_vinculo && !it.confirmada && it.data && !it.codigo) {   // DTM sem COD PROD: liga pela requisição + descrição
      const ini = isoMenosMeses(it.data, 12), pal = palavras(it.descricao);
      let cands = pedidos.filter(x => !usados.has(x.id) && !x.condicao && !x.data_receb && x.data_envio && x.data_envio <= it.data && x.data_envio >= ini)
        .map(x => ({ x, n: parecido(pal, palavras(x.item)) })).filter(c => c.n >= 0.4);
      const r = it.req ? cands.filter(c => String(c.x.solicitacao || '').includes(it.req)) : [];
      cands = r.length ? r : cands.filter(c => c.n >= 0.6);   // mesma requisição: basta parecer; sem ela, tem que parecer bem
      const q = cands.filter(c => numDe(c.x.quantidade) === +it.quant); if (q.length) cands = q;
      p = cands.sort((a, b) => b.n - a.n || b.x.data_envio.localeCompare(a.x.data_envio))[0]?.x || null;
      if (p) { usados.add(p.id); auto = true; }
    }
    if (!p && !it.sem_vinculo && !it.confirmada && it.data && it.codigo) {
      const ini = isoMenosMeses(it.data, 12);
      const mesmo = grupos[it.codigo] || new Set([it.codigo]);
      let cands = pedidos.filter(x => mesmo.has(x.codigo) && !usados.has(x.id) && !x.condicao && !x.data_receb && x.data_envio && x.data_envio <= it.data && x.data_envio >= ini);
      const exatos = cands.filter(x => x.codigo === it.codigo); if (exatos.length) cands = exatos;
      if (it.req) { const r = cands.filter(x => String(x.solicitacao || '').includes(it.req)); if (r.length) cands = r; }
      const q = cands.filter(x => numDe(x.quantidade) === +it.quant); if (q.length) cands = q;
      p = cands.sort((a, b) => b.data_envio.localeCompare(a.data_envio) || b.linha - a.linha)[0] || null;
      if (p) { usados.add(p.id); auto = true; }
    }
    if (p) res.set(it.id, montarLig(it, p, auto));
  }
  // Itens sem código ainda soltos: se um irmão da mesma DTM e mesma REQ já foi ligado, procura na mesma solicitação da planilha
  const sols = {};
  for (const it of itens) { const l = res.get(it.id); if (l && it.req && l.pedido.solicitacao) (sols[`${it.dtm_id}|${it.req}`] ||= new Set()).add(l.pedido.solicitacao); }
  for (const it of itens) {
    if (it.removido || res.has(it.id) || it.codigo || it.sem_vinculo || it.confirmada || !it.req) continue;
    const ss = sols[`${it.dtm_id}|${it.req}`]; if (!ss) continue;
    const pal = palavras(it.descricao);
    const c = pedidos.filter(x => ss.has(x.solicitacao) && !usados.has(x.id) && !x.condicao && !x.data_receb).map(x => ({ x, n: parecido(pal, palavras(x.item)) })).filter(c => c.n >= 0.4).sort((a, b) => b.n - a.n)[0];
    if (c) { usados.add(c.x.id); res.set(it.id, montarLig(it, c.x, true)); }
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
const UNID = { UN: 'unid', M: 'm', KG: 'kg', PAR: 'par', L: 'L', M2: 'm²', M3: 'm³', CX: 'cx', PAC: 'pct', CM: 'cm', T: 't', FT: 'ft', FT2: 'ft²', CJ: 'cj' };
export const unidadeTexto = u => UNID[String(u || 'UN').toUpperCase()] || (/^M\d+$|^UN\d+$/.test(String(u)) ? 'unid' : String(u || 'unid'));
export const quantidadeTexto = (q, u) => /^\s*\d+(?:[.,]\d+)?\s*$/.test(String(q ?? '')) ? `${String(q).trim().replace('.', ',')} ${unidadeTexto(u)}` : String(q ?? '');
const serialDe = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5);

// Desloca para baixo (k linhas) tudo da linha "de" em diante: linhas, células e referências (mesclagens, links, formatação condicional…).
function deslocar(xml, de, k) {
  const cel = t => t.replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)/g, (m, a, c, b, n) => +n >= de ? `${a}${c}${b}${+n + k}` : m);
  const i = xml.indexOf('<sheetData'), j = xml.indexOf('</sheetData>');
  const fora = t => t.replace(/\b(ref|sqref|activeCell|topLeftCell)="([^"]*)"/g, (m, at, v) => `${at}="${cel(v)}"`).replace(/<xm:sqref>([^<]*)<\/xm:sqref>/g, (m, v) => `<xm:sqref>${cel(v)}</xm:sqref>`);
  const dentro = xml.slice(i, j).replace(/<row r="(\d+)"([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g, (m, n, at, fim, corpo) => {
    if (+n < de) return m;
    return `<row r="${+n + k}"${at}${corpo === undefined ? '/>' : '>' + corpo.replace(/ r="([A-Z]{1,3})(\d+)"/g, (x, c, r) => ` r="${c}${+r + k}"`) + '</row>'}`;
  });
  return fora(xml.slice(0, i)) + dentro + fora(xml.slice(j));
}
function linhaNova(n, l, cols, estilos, pular = {}) {
  const cel = (col, conteudo) => col ? `<c r="${col}${n}"${estilos[col] ? ` s="${estilos[col]}"` : ''}${conteudo}</c>` : '';
  const txt = v => ` t="inlineStr"><is><t>${esc(v)}</t></is>`;
  const num = v => `><v>${v}</v>`;
  const qv = v => /^\d+(?:[.,]\d+)?$/.test(String(v ?? '').trim()) ? num(String(v).trim().replace(',', '.')) : txt(v);
  const partes = [
    [cols.sol, l.solicitacao && !pular.sol ? qv(l.solicitacao) : null], [cols.cod, l.codigo ? txt(l.codigo) : null], [cols.item, l.item ? txt(l.item) : null],
    [cols.qtd, l.quantidade ? qv(l.quantidade) : null], [cols.envio, l.data_envio ? num(serialDe(l.data_envio)) : null],
    [cols.solicitante, l.solicitante && !pular.solicitante ? txt(l.solicitante) : null], [cols.origem, l.origem && !pular.origem ? txt(l.origem) : null],
    [cols.cond, l.condicao ? txt(l.condicao) : null], [cols.data, l.data_receb ? num(serialDe(l.data_receb)) : null],
  ].map(([c, v]) => [c, v || (c && estilos[c] && [cols.sol, cols.solicitante, cols.origem].includes(c) ? '/>' : null)])
    .filter(([c, v]) => c && v).sort((a, b) => colNum(a[0]) - colNum(b[0]));
  return `<row r="${n}">${partes.map(([c, v]) => v === '/>' ? `<c r="${c}${n}" s="${estilos[c]}"/>` : cel(c, v)).join('')}</row>`;
}
async function abrirZip(JSZip, buf) {
  const zip = await JSZip.loadAsync(buf);
  const wbx = await zip.file('xl/workbook.xml').async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const desc = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const caminho = {};
  for (const m of wbx.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const t = rels.match(new RegExp(`Id="${m[2]}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${m[2]}"`));
    if (t) caminho[desc(m[1])] = 'xl/' + t[1].replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  return { zip, caminho };
}
// Planilha finalizada: marca os recebidos (Condição + Data de recebimento) e encaixa os lançamentos do app na aba principal,
// em ordem de data de envio (depois do último pedido com data igual ou anterior). O resto do arquivo fica como estava.
// ordem: [{linha, data_envio}] das linhas da aba principal; novas: lançamentos do app.
// Estende a mescla da coluna SOLICITAÇÃO da linha de cima até esta linha (ou cria a mescla das duas)
export function juntarSol(xml, col, linha) {
  const rx = new RegExp(`<mergeCell ref="${col}(\\d+):${col}(\\d+)"\\s*/>`, 'g');
  for (const m of xml.matchAll(rx)) { if (+m[1] <= linha && +m[2] >= linha) return xml; }   // já está mesclada
  const acima = [...xml.matchAll(rx)].find(m => +m[2] === linha - 1);
  if (acima) return xml.replace(acima[0], `<mergeCell ref="${col}${acima[1]}:${col}${linha}"/>`);
  const add = `<mergeCell ref="${col}${linha - 1}:${col}${linha}"/>`;
  if (/<mergeCells count="\d+">/.test(xml)) return xml.replace(/<mergeCells count="(\d+)">/, (m, n) => `<mergeCells count="${+n + 1}">${add}`);
  if (/<mergeCells\/>/.test(xml)) return xml.replace('<mergeCells/>', `<mergeCells count="1">${add}</mergeCells>`);
  return xml.replace('</sheetData>', `</sheetData><mergeCells count="1">${add}</mergeCells>`);
}
export async function finalizarXlsx(JSZip, buf, { colunas, principal, ordem = [], marcas = [], novas = [], juntar = [] }) {
  const { zip, caminho } = await abrirZip(JSZip, buf);
  const abas = new Set([...marcas.map(m => m.aba), ...juntar.map(m => m.aba), ...(novas.length ? [principal] : [])]);
  for (const nome of abas) {
    const path = caminho[nome], cols = colunas[nome]; if (!path || !cols) continue;
    let xml = await zip.file(path).async('string');
    const sCond = cols.cond && estiloComum(xml, cols.cond, false), sData = cols.data && estiloComum(xml, cols.data, true);
    if (cols.sol) for (const j of juntar.filter(x => x.aba === nome).sort((a, b) => a.linha - b.linha)) xml = juntarSol(xml, cols.sol, j.linha);
    for (const m of marcas.filter(x => x.aba === nome)) {
      if (cols.cond) xml = porCelula(xml, cols.cond + m.linha, s => `<c r="${cols.cond}${m.linha}"${(s || sCond) ? ` s="${s || sCond}"` : ''} t="inlineStr"><is><t>${esc(m.condicao)}</t></is></c>`);
      if (cols.data) xml = porCelula(xml, cols.data + m.linha, s => `<c r="${cols.data}${m.linha}"${(sData || s) ? ` s="${sData || s}"` : ''}><v>${serialDe(m.data)}</v></c>`);
    }
    if (nome === principal && novas.length) {
      const mescl = [...xml.matchAll(/<mergeCell ref="[A-Z]+(\d+):[A-Z]+(\d+)"/g)].map(m => [+m[1], +m[2]]);
      const linhas = [...ordem].sort((a, b) => a.linha - b.linha);
      const ultima = linhas.length ? linhas[linhas.length - 1].linha : cols.cab;
      const ancora = l => {
        let a = linhas.length ? ultima : cols.cab;
        for (let i = linhas.length - 1; i >= 0; i--) if (linhas[i].data_envio && l.data_envio && linhas[i].data_envio <= l.data_envio) { a = linhas[i].linha; break; }
        if (!l.data_envio) a = ultima;
        for (const [r1, r2] of mescl) if (a >= r1 && a < r2) a = r2;   // não corta um grupo mesclado
        return a;
      };
      const grupos = new Map();
      [...novas].sort((a, b) => (a.data_envio || '9').localeCompare(b.data_envio || '9')).forEach(l => { const a = ancora(l); (grupos.get(a) || grupos.set(a, []).get(a)).push(l); });
      // estilo de cada coluna: o mais comum na coluna (para a data, o de célula com valor)
      const estilos = {};
      for (const k of ['sol', 'cod', 'item', 'qtd', 'envio', 'solicitante', 'origem', 'cond', 'data']) if (cols[k]) estilos[cols[k]] = estiloComum(xml, cols[k], k === 'envio' || k === 'data');
      const chaveG = l => l.solicitacao ? 'S' + l.solicitacao : `D${l.data_envio}|${l.origem || ''}|${l.solicitante || ''}`;
      for (const a of [...grupos.keys()].sort((x, y) => y - x)) {
        const ls = grupos.get(a);
        // mesmo pedido fica junto (ordem estável de data)
        const ordemG = [...new Set(ls.map(chaveG))];
        ls.sort((p, q) => ordemG.indexOf(chaveG(p)) - ordemG.indexOf(chaveG(q)));
        xml = deslocar(xml, a + 1, ls.length);
        const mescl2 = [];
        let i0 = 0;
        const novoP = [];
        while (i0 < ls.length) {
          let i1 = i0; while (i1 + 1 < ls.length && chaveG(ls[i1 + 1]) === chaveG(ls[i0])) i1++;
          const g = ls.slice(i0, i1 + 1), r1 = a + 1 + i0, r2 = a + 1 + i1;
          const igual = k => g.every(x => (x[k] || '') === (g[0][k] || ''));
          const mF = g.length > 1 && igual('solicitante') && g[0].solicitante, mG = g.length > 1 && igual('origem') && g[0].origem;
          g.forEach((l, j) => novoP.push(linhaNova(r1 + j, l, cols, estilos, j ? { sol: true, solicitante: !!mF, origem: !!mG } : {})));
          if (g.length > 1) { if (cols.sol) mescl2.push(`${cols.sol}${r1}:${cols.sol}${r2}`); if (mF && cols.solicitante) mescl2.push(`${cols.solicitante}${r1}:${cols.solicitante}${r2}`); if (mG && cols.origem) mescl2.push(`${cols.origem}${r1}:${cols.origem}${r2}`); }
          i0 = i1 + 1;
        }
        const novo = novoP.join('');
        if (mescl2.length) {
          const add = mescl2.map(r => `<mergeCell ref="${r}"/>`).join('');
          if (/<mergeCells count="\d+">/.test(xml)) xml = xml.replace(/<mergeCells count="(\d+)">/, (m, n) => `<mergeCells count="${+n + mescl2.length}">${add}`);
          else xml = xml.replace('</sheetData>', `</sheetData><mergeCells count="${mescl2.length}">${add}</mergeCells>`);
        }
        const rx = new RegExp(`<row r="${a}"(?:[^>]*/>|[^>]*>[\\s\\S]*?</row>)`);
        const m = xml.match(rx);
        if (m) xml = xml.replace(m[0], m[0] + novo);
        else { let pos = xml.indexOf('</sheetData>'); const rr = /<row r="(\d+)"/g; let x; while ((x = rr.exec(xml))) if (+x[1] > a) { pos = x.index; break; } xml = xml.slice(0, pos) + novo + xml.slice(pos); }
      }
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

async function gruposEquivalentes() {
  const { sb } = C;
  const [{ data: cf }, { data: inv }] = await Promise.all([sb.from('config').select('valor').eq('chave', 'enf_equiv').maybeSingle(), sb.from('enf_inventario').select('codigo,secao,ordem')]);
  const equiv = cf?.valor || {}; if (!Object.keys(equiv).length) return {};
  const porChave = {};
  (inv || []).forEach(l => { if (l.codigo) (porChave[`${l.secao}|${l.ordem}`] ||= new Set()).add(l.codigo); });
  Object.entries(equiv).forEach(([c, k]) => (porChave[k] ||= new Set()).add(c));
  const g = {}; Object.values(porChave).forEach(set => { if (set.size > 1) set.forEach(c => { g[c] = set; }); });
  return g;
}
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
  itens.forEach(i => { i.data = porDtm[i.dtm_id]?.data; i.numero = porDtm[i.dtm_id]?.numero; i.confirmada = !!porDtm[i.dtm_id]?.confirmada_em; });
  const cods = [...new Set(itens.map(i => i.codigo).filter(Boolean))];
  const desde = isoMenosMeses((dtms || []).map(d => d.data).filter(Boolean).sort()[0] || new Date().toISOString().slice(0, 10), 12);
  const grupos = await gruposEquivalentes();
  const codsBusca = [...new Set(cods.flatMap(c => [...(grupos[c] || [c])]))];
  let pedidos = cods.length ? await todasPaginas(() => sb.from('req_pedidos').select('id,aba,linha,solicitacao,codigo,item,quantidade,data_envio,condicao,data_receb').in('codigo', codsBusca).gte('data_envio', desde).order('id')) : [];
  if (itens.some(i => !i.codigo && !i.removido && !i.req_id)) {
    const abertos = await todasPaginas(() => sb.from('req_pedidos').select('id,aba,linha,solicitacao,codigo,item,quantidade,data_envio,condicao,data_receb').is('condicao', null).is('data_receb', null).gte('data_envio', desde).order('id'));
    const tem = new Set(pedidos.map(p => p.id)); abertos.forEach(p => { if (!tem.has(p.id)) pedidos.push(p); });
  }
  const extra = itens.filter(i => i.req_id && !pedidos.some(p => p.id === i.req_id)).map(i => i.req_id);
  if (extra.length) pedidos.push(...((await sb.from('req_pedidos').select('id,aba,linha,solicitacao,codigo,item,quantidade,data_envio,condicao,data_receb').in('id', extra)).data || []));
  const nomes = cods.length ? Object.fromEntries(((await sb.from('fluig_produtos').select('codigo,produto').in('codigo', cods)).data || []).map(f => [f.codigo, f.produto])) : {};
  return { dtms: dtms || [], itens, pedidos, cfg, nomes, ligacao: vincular(itens, pedidos, grupos) };
}

// ---------- base da planilha de pedidos ----------
const APP = ['app', 'foto'];   // lançamentos feitos pelo app (foto, Enfermaria) que ainda não estão na planilha
const chaveP = p => `${p.codigo}|${p.data_envio || ''}`;
// Troca a base (planilha do PC ou a finalizada): guarda o arquivo, recarrega os pedidos e religa o que já estava ligado.
export async function importarBase(buf, nomeArq, log = () => { }) {
  const { sb } = C;
  const XLSX = await import(SHEETJS);
  const { linhas: todas, colunas, principal } = lerRequisicoes(XLSX, buf);
  if (!todas.length) throw new Error('Não achei a coluna "Numero Fluig" nesta planilha.');
  // o app só precisa dos últimos 12 meses (ligar DTM: até 12 meses; pedido repetido: 3 meses). O arquivo inteiro fica guardado.
  const corte = isoMenosMeses(new Date().toISOString().slice(0, 10), 12);
  const linhas = todas.filter(l => l.data_envio && l.data_envio >= corte);
  log('Guardando o arquivo…');
  const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const up = await sb.storage.from('compras').upload(ARQ_REQ, new Blob([buf], { type: tipo }), { upsert: true, contentType: tipo }); if (up.error) throw up.error;
  const { data: lig } = await sb.from('dtm_itens').select('id,req_id').not('req_id', 'is', null);
  const antigos = lig?.length ? ((await sb.from('req_pedidos').select('id,aba,codigo,solicitacao,data_envio,linha').in('id', lig.map(l => l.req_id))).data || []) : [];
  let r = await sb.from('req_pedidos').delete().not('aba', 'in', '("app","foto")'); if (r.error) throw r.error;
  for (let i = 0; i < linhas.length; i += 500) { r = await sb.from('req_pedidos').insert(linhas.slice(i, i + 500)); if (r.error) throw r.error; log(`Salvando… ${Math.min(i + 500, linhas.length)}/${linhas.length}`); }
  // lançamentos do app que agora já estão na planilha saem da lista "fora da planilha"
  const { data: apps } = await sb.from('req_pedidos').select('id,codigo,data_envio,solicitacao').in('aba', APP);
  const naBase = new Set(linhas.map(chaveP));
  const ja = (apps || []).filter(p => naBase.has(chaveP(p)));
  if (antigos.length) {
    const novos = await todasPaginas(() => sb.from('req_pedidos').select('id,aba,codigo,solicitacao,data_envio,linha').in('codigo', [...new Set(antigos.map(a => a.codigo))]).not('aba', 'in', '("app","foto")').order('id'));
    for (const l of lig) {
      const a = antigos.find(x => x.id === l.req_id); if (!a) continue;
      if (APP.includes(a.aba) && !ja.some(j => j.id === a.id)) continue;   // continua ligado ao lançamento do app
      const n = novos.filter(x => (APP.includes(a.aba) || x.aba === a.aba) && x.codigo === a.codigo && x.data_envio === a.data_envio && (APP.includes(a.aba) || (x.solicitacao || '') === (a.solicitacao || ''))).sort((p, q) => Math.abs(p.linha - (a.linha || 0)) - Math.abs(q.linha - (a.linha || 0)))[0];
      await sb.from('dtm_itens').update({ req_id: n ? n.id : null }).eq('id', l.id);
    }
  }
  if (ja.length) await sb.from('req_pedidos').delete().in('id', ja.map(p => p.id));
  await sb.from('config').upsert({ chave: 'enf_req_import', valor: { em: new Date().toISOString(), arquivo: nomeArq, linhas: todas.length, recentes: linhas.length, desde: corte, colunas, principal } });
  return { linhas: todas.length, recentes: linhas.length, juntados: ja.length };
}
// Lança pedidos feitos pelo app (Enfermaria, foto) — entram na planilha finalizada.
export async function lancarPedidos(itens) {
  const r = await C.sb.from('req_pedidos').insert(itens.map(l => ({ aba: 'app', solicitacao: l.solicitacao || null, codigo: l.codigo, item: l.item || null, quantidade: l.quantidade || null, data_envio: l.data_envio || new Date().toISOString().slice(0, 10), solicitante: l.solicitante || null, origem: l.origem || null })));
  if (r.error) throw r.error;
}

// ---------- entregar arquivo (Salvar/Compartilhar) ----------
// O iPhone só abre o "Compartilhar" logo depois de um toque. Quando o arquivo leva tempo para ficar pronto,
// mostra um botão: o toque nele abre o Compartilhar na hora.
export function entregarArquivo(file, titulo = 'Arquivo pronto') {
  const pc = matchMedia('(hover:hover) and (pointer:fine)').matches;   // computador: baixar é o principal
  const podeComp = !!navigator.canShare?.({ files: [file] });
  const url = URL.createObjectURL(file);
  document.getElementById('entrega-arq')?.remove();
  const ov = document.createElement('div'); ov.id = 'entrega-arq';
  ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center';
  const bBaixar = `<a class="btn${pc || !podeComp ? '' : ' ghost'}" id="entrega-baixar" href="${url}" download="${file.name.replace(/"/g, '')}" style="display:block;width:100%;text-align:center;text-decoration:none;box-sizing:border-box${pc || !podeComp ? ';color:#fff' : ''}">⬇️ Baixar${pc ? ' no computador' : ''}</a>`;
  const bComp = podeComp ? `<button class="btn${pc ? ' ghost' : ''}" id="entrega-ok" style="width:100%">📤 ${pc ? 'Compartilhar (AirDrop, Mail…)' : 'Salvar / compartilhar'}</button>` : '';
  ov.innerHTML = `<div style="background:#fff;border-radius:18px 18px 0 0;padding:18px 16px calc(env(safe-area-inset-bottom) + 18px);width:100%;max-width:560px;display:flex;flex-direction:column;gap:8px">
    <div style="font-weight:800;font-size:17px">✅ ${titulo}</div><div class="muted" style="margin:0 0 4px;word-break:break-word">${file.name}</div>
    ${pc ? bBaixar + bComp : bComp + bBaixar}
    <button class="btn ghost" id="entrega-fechar" style="width:100%">Fechar</button>
    ${pc ? '<div class="muted" style="font-size:12px">O arquivo vai para a pasta Downloads.</div>' : ''}</div>`;
  document.body.appendChild(ov);
  const fechar = () => { ov.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
  ov.querySelector('#entrega-baixar').onclick = () => { setTimeout(fechar, 400); };
  const ok = ov.querySelector('#entrega-ok');
  if (ok) ok.onclick = async () => { try { await navigator.share({ files: [file], title: file.name }); fechar(); } catch (e) { if (e.name === 'AbortError') return; C.toast(e.message || String(e)); } };
  ov.querySelector('#entrega-fechar').onclick = fechar;
}

// ---------- tela (uma só: planilha de pedidos em cima, DTM embaixo) ----------
let filtro = 'todos', verApp = false;
export async function telaRecebimentos() {
  const { esc, sb } = C;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a><div class="t1" style="margin-top:6px">📦 Recebimentos do embarque</div><div class="t2">Carregando…</div></header></div>`;
  const d = await carregar();
  d.apps = (await sb.from('req_pedidos').select('*').in('aba', APP).order('data_envio')).data || [];
  const emb = embarque();
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">📦 Recebimentos do embarque</div>
    <div class="t2">${emb ? `Embarque ${brD(emb.ini)} – ${brD(emb.fim)}` : 'Fora de embarque'}</div></header>
    <div id="rc-ped"></div><div id="rc-dtm"></div><div style="height:16px"></div></div>`;
  secaoPedidos(document.getElementById('rc-ped'), d, emb);
  secaoDtm(document.getElementById('rc-dtm'), d, emb);
}
const recarregar = () => { const y = C.app.scrollTop; telaRecebimentos().then(() => C.app.scrollTo(0, y)); };

function secaoPedidos(el, d, emb) {
  const { esc, sb, toast } = C;
  const req = d.cfg.enf_req_import;
  const pend = d.itens.filter(i => i.confirmada && !i.removido && i.req_id && !i.aplicado_em && d.ligacao.get(i.id));
  el.innerHTML = `<div class="cap">PLANILHA DE PEDIDOS</div><div class="card"><div class="form" style="padding-bottom:12px">
      <div style="margin-bottom:6px">${req ? `<b>${esc(req.arquivo || 'planilha')}</b> · ${req.linhas} pedidos${req.recentes != null ? ` (o app usa os ${req.recentes} dos últimos 12 meses)` : ''} · enviada ${new Date(req.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })} ${noEmbarque(req.em, emb) ? '✅' : '⚠️ embarque anterior'}` : 'Nenhuma planilha ainda.'}</div>
      ${d.apps.length ? `<div class="muted">+ <b>${d.apps.length}</b> lançamento(s) do app ainda fora da planilha <button class="link" id="rc-verapp" style="font-size:13px">${verApp ? 'esconder' : 'ver'}</button></div>` : ''}
      ${verApp ? `<div style="margin:6px 0">${d.apps.map(p => `<div class="item" style="padding:6px 0"><div class="tx"><div class="a" style="font-size:13px">${esc(p.codigo)} · ${esc(String(p.item || '').slice(0, 60))}</div><div class="b">${esc(p.quantidade || '')} · ${brD(p.data_envio)}${p.origem ? ' · ' + esc(p.origem) : ''}</div></div><button class="link" data-xapp="${p.id}" style="color:var(--red2);font-size:12px">excluir</button></div>`).join('')}</div>` : ''}
      ${pend.length ? `<div class="muted">+ <b>${pend.length}</b> recebido(s) de DTM confirmada para marcar</div>` : ''}
      <label class="btn" style="text-align:center;color:#fff;margin-top:10px">📊 Enviar planilha do PC (.xlsx)<input type="file" id="rc-xlsx" accept=".xlsx,.xlsm" style="display:none"></label>
      <div class="muted" style="font-size:12px;margin-top:4px">Junta com o que o app já tem: lançamentos por foto/Enfermaria que não estiverem nela e os recebidos das DTMs.</div>
      <label class="btn ghost" style="text-align:center;margin-top:8px">📷 Foto de pedidos novos<input type="file" id="rc-foto" accept="image/*" style="display:none"></label>
      ${req ? `<button class="link" id="rc-base" style="margin-top:8px;font-size:13px">⬇️ Baixar de novo a planilha guardada (a última finalizada ou enviada)</button>` : ''}
      ${req ? `<button class="btn ghost" id="rc-final" style="margin-top:8px;width:100%">⬇️ Baixar planilha finalizada${d.apps.length || pend.length ? ` (+${d.apps.length} lançamentos, ${pend.length} recebidos)` : ''}</button><div class="muted" style="font-size:12px;margin-top:4px">Para substituir a planilha do PC do passadiço. Ela passa a ser a base do app.</div>` : ''}
      <div id="rc-log" class="muted" style="margin-top:6px"></div><div id="rc-prev"></div></div></div>`;
  const log = m => { document.getElementById('rc-log').textContent = m; };
  const va = document.getElementById('rc-verapp'); if (va) va.onclick = () => { verApp = !verApp; recarregar(); };
  el.querySelectorAll('[data-xapp]').forEach(b => b.onclick = async () => { if (!confirm('Excluir este lançamento do app?')) return; await sb.from('req_pedidos').delete().eq('id', +b.dataset.xapp); recarregar(); });
  document.getElementById('rc-xlsx').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log('Lendo a planilha…');
      const r = await importarBase(new Uint8Array(await f.arrayBuffer()), f.name, log);
      toast(`${r.linhas} pedidos${r.juntados ? ` · ${r.juntados} lançamento(s) do app já estavam nela` : ''}`); recarregar();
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
      const lidas = (data.linhas || []).map(l => ({ ...l, codigo: codigoFluig(l.codigo), data_envio: /^\d{4}-\d\d-\d\d$/.test(l.data || '') ? l.data : null })).filter(l => /^\d\d\.\d{6}$/.test(l.codigo || ''));
      if (!lidas.length) return log('Não consegui ler pedidos nesta foto.');
      // o que já está na planilha ou já foi lançado fica desmarcado
      const { data: ja } = await sb.from('req_pedidos').select('codigo,data_envio').in('codigo', [...new Set(lidas.map(l => l.codigo))]);
      const tem = new Set((ja || []).map(chaveP));
      log('');
      const prev = document.getElementById('rc-prev');
      prev.innerHTML = `<div class="cap" style="margin-left:0">CONFIRA O QUE A IA LEU (${lidas.length})</div>${lidas.map((l, i) => `<label class="item" style="align-items:flex-start"><input type="checkbox" data-li="${i}" ${tem.has(chaveP(l)) ? '' : 'checked'} style="margin-top:4px"><div class="tx"><div class="a">${esc(l.codigo)} · ${esc(l.item || '')}</div><div class="b">${esc(l.quantidade || '')} · ${brD(l.data_envio) || 'sem data (fica hoje)'}${l.solicitacao ? ' · sol. ' + esc(l.solicitacao) : ''}${tem.has(chaveP(l)) ? ' · <b>já está na planilha</b>' : ''}</div></div></label>`).join('')}
        <button class="btn" id="rc-salvar-foto" style="margin-top:8px;width:100%">Lançar na planilha</button>`;
      document.getElementById('rc-salvar-foto').onclick = async () => {
        const ok = [...prev.querySelectorAll('[data-li]')].filter(c => c.checked).map(c => lidas[+c.dataset.li]);
        if (!ok.length) return toast('Nada marcado');
        try { await lancarPedidos(ok.map(l => ({ ...l, origem: l.origem || null }))); toast(`${ok.length} pedido(s) lançados`); recarregar(); } catch (e) { toast(e.message); }
      };
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  const bb = document.getElementById('rc-base');
  if (bb) bb.onclick = async () => {
    bb.textContent = 'Buscando…';
    const { data: arq, error } = await sb.storage.from('compras').download(ARQ_REQ);
    bb.textContent = '⬇️ Baixar de novo a planilha guardada (a última finalizada ou enviada)';
    if (error || !arq) return toast('Não achei a planilha guardada.');
    const nome = (req?.arquivo || 'Controle de Requisições.xlsx').replace(/^[0-9a-f]{8}-/, '');
    entregarArquivo(new File([arq], nome, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Planilha de pedidos');
  };
  const fin = document.getElementById('rc-final');
  if (fin) fin.onclick = async () => {
    try {
      fin.disabled = true; fin.textContent = 'Montando a planilha…';
      const { data: arq, error } = await sb.storage.from('compras').download(ARQ_REQ);
      if (error || !arq) throw new Error('Não achei a planilha guardada. Envie a do PC de novo.');
      const req = d.cfg.enf_req_import || {};
      const ordem = await todasPaginas(() => sb.from('req_pedidos').select('linha,data_envio').eq('aba', req.principal).order('linha'));
      const ligApp = new Map();
      const marcas = [];
      for (const i of pend) {
        const l = d.ligacao.get(i.id);
        if (APP.includes(l.pedido.aba)) ligApp.set(l.pedido.id, { condicao: l.condicao, data_receb: i.data });
        else marcas.push({ aba: l.pedido.aba, linha: l.pedido.linha, condicao: l.condicao, data: i.data });
      }
      const fl = d.apps.length ? Object.fromEntries(((await sb.from('fluig_produtos').select('codigo,produto,unidade').in('codigo', [...new Set(d.apps.map(p => p.codigo))])).data || []).map(f => [f.codigo, f])) : {};
      const novas = d.apps.map(p => ({ ...p, item: fl[p.codigo]?.produto || p.item, quantidade: quantidadeTexto(p.quantidade, fl[p.codigo]?.unidade), ...(ligApp.get(p.id) || {}) }));
      const JSZip = (await import(JSZIP)).default;
      const { data: inf } = await sb.from('req_pedidos').select('aba,linha').eq('sol_inferida', true);
      const out = await finalizarXlsx(JSZip, new Uint8Array(await arq.arrayBuffer()), { colunas: req.colunas || {}, principal: req.principal, ordem, marcas, novas, juntar: inf || [] });
      const agora = new Date().toISOString();
      for (const i of pend) await sb.from('dtm_itens').update({ req_id: d.ligacao.get(i.id).pedido.id, aplicado_em: agora }).eq('id', i.id);
      const nome = (req.arquivo || 'Controle de Requisições.xlsx').replace(/^[0-9a-f]{8}-/, '');
      await importarBase(out, nome, m => { fin.textContent = m; });
      const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      await recarregar();
      entregarArquivo(new File([out], nome, { type: tipo }), 'Planilha finalizada');
    } catch (e) { toast(e.message || String(e)); fin.disabled = false; fin.textContent = 'Baixar planilha finalizada'; }
  };
}

function secaoDtm(el, d, emb) {
  const { esc, sb, toast } = C;
  const abertas = d.dtms.filter(x => !x.confirmada_em), confirmadas = d.dtms.filter(x => x.confirmada_em);
  const linhaItem = i => {
    const l = d.ligacao.get(i.id), nome = d.nomes[i.codigo] || i.descricao;
    const feito = l && (l.pedido.condicao || l.pedido.data_receb);
    const st = i.removido ? '<span class="muted">removido</span>'
      : l ? `<span style="color:${l.condicao === 'RECEBIDO' ? 'var(--navy)' : '#E09A00'}">→ ${APP.includes(l.pedido.aba) ? 'lançamento do app' : 'sol. ' + esc(l.pedido.solicitacao || '?')} de ${brD(l.pedido.data_envio)} (${esc(l.pedido.quantidade || '?')}) · <b>${l.condicao === 'RECEBIDO' ? 'recebido' : 'parcial'}</b>${l.similar ? ` (similar ao ${esc(l.pedido.codigo)})` : ''}${feito ? ' · ✓ na planilha' : ''}</span>`
      : `<span class="muted">sem pedido na planilha${i.sem_vinculo ? ' (desligado)' : ''}</span>${i.sem_vinculo ? '' : ` · <button class="link" data-req="${i.id}" style="font-size:13px;font-weight:700">qual a REQ?</button>`}`;
    return `<div class="item" style="align-items:flex-start;${i.removido ? 'opacity:.5' : ''}"><div class="tx" style="min-width:0">
      <div class="a" style="font-size:14px">${esc(String(nome).slice(0, 90))}</div>
      <div class="b"><b>${i.codigo ? esc(i.codigo) : 'sem código'}</b> · ${esc(String(i.quant ?? '?').replace('.', ','))} ${esc(i.unid || '')}${i.req ? ` · REQ ${esc(i.req)}` : ''}</div>
      <div class="b">${st}</div>
      <div style="display:flex;gap:14px;margin-top:2px">${i.removido ? `<button class="link" data-vol="${i.id}" style="font-size:12px">voltar</button>` : `<button class="link" data-qt="${i.id}" style="font-size:12px">quantidade</button><button class="link" data-rm="${i.id}" style="font-size:12px;color:var(--red2)">remover</button>${l && !feito ? `<button class="link" data-des="${i.id}" style="font-size:12px">não é este pedido</button>` : ''}${!l && i.sem_vinculo ? `<button class="link" data-lig="${i.id}" style="font-size:12px">procurar pedido de novo</button>` : ''}`}</div></div></div>`;
  };
  const bloco = x => {
    const its = d.itens.filter(i => i.dtm_id === x.id), ok = its.filter(i => !i.removido && d.ligacao.has(i.id)).length;
    const vis = its.filter(i => filtro === 'todos' || (filtro === 'com' ? d.ligacao.has(i.id) && !i.removido : !d.ligacao.has(i.id) && !i.removido));
    const sem = its.filter(i => !i.removido && !d.ligacao.has(i.id)).length;
    return `<div class="cap" style="text-transform:none">DTM ${esc(x.numero || '?')} · ${brD(x.data)} · ${its.length} itens · ${ok} com pedido <button class="link" data-xdtm="${x.id}" style="font-size:12px;color:var(--red2)">excluir</button></div><div class="card">${vis.map(linhaItem).join('') || '<div class="muted" style="padding:10px 16px">Nada neste filtro.</div>'}</div>
      <div style="margin:10px 16px"><button class="btn" data-conf="${x.id}" style="width:100%">✅ Confirmar DTM nos pedidos (${ok} recebido${ok === 1 ? '' : 's'})</button><div class="muted" style="font-size:12px;margin-top:4px">${sem ? `${sem} sem pedido seu serão ignorados. ` : ''}Depois de confirmar, a lista fecha.</div>
        <button class="btn ghost" data-xdtm="${x.id}" style="width:100%;margin-top:8px;color:var(--red2);border-color:var(--red2)">🗑 Excluir esta DTM inteira</button></div>`;
  };
  el.innerHTML = `<div class="cap">DTM · MATERIAL RECEBIDO NA TROCA DE TURMA</div><div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted" style="margin-bottom:8px">Pode enviar mais de uma. Cada item é ligado a um pedido da planilha (mesmo código, pedido feito até a data da DTM e ainda sem recebimento).</div>
      <label class="btn" style="text-align:center;color:#fff">📄 Enviar DTM (PDF)<input type="file" id="rc-pdf" accept="application/pdf,.pdf" style="display:none"></label>
      <button class="btn ghost" id="rc-scan" style="margin-top:8px;width:100%">🧾 Escanear DTM com o celular</button>
      <div class="muted" style="font-size:12px;margin-top:4px">PDF digital é lido na hora, sem IA. Escaneada (ou PDF de foto), a IA lê as páginas — confira os itens.</div>
      <div id="rc-log3" class="muted" style="margin-top:6px"></div></div></div>
    ${abertas.length ? `<div class="chips">${[['todos', 'Todos'], ['com', 'Com pedido'], ['sem', 'Sem pedido']].map(([k, t]) => `<button class="chip ${filtro === k ? 'on' : ''}" data-f="${k}">${t}</button>`).join('')}</div>` : ''}
    ${abertas.map(bloco).join('')}
    ${confirmadas.length ? (() => { const u = confirmadas[0], n = d.itens.filter(i => i.dtm_id === u.id && i.req_id && !i.removido).length; return `<div class="card"><div class="item"><span style="font-size:20px">📄</span><div class="tx"><div class="a">Última DTM: nº ${esc(u.numero || '?')} de ${brD(u.data)} ${noEmbarque(u.data, emb) ? '✅' : ''}</div><div class="b">confirmada ${new Date(u.confirmada_em).toLocaleDateString('pt-BR')} · ${n} recebido(s)${confirmadas.length > 1 ? ` · ${confirmadas.length} DTMs no total` : ''}</div></div><button class="link" data-reab="${u.id}" style="font-size:13px">reabrir</button></div></div>`; })() : (abertas.length ? '' : '<div class="muted" style="margin:12px 16px">Nenhuma DTM enviada ainda.</div>')}`;
  const log = m => { document.getElementById('rc-log3').textContent = m; };
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; recarregar(); });
  const upd = async (id, o) => { const r = await sb.from('dtm_itens').update(o).eq('id', id); if (r.error) toast(r.error.message); recarregar(); };
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => upd(+b.dataset.rm, { removido: true }));
  el.querySelectorAll('[data-vol]').forEach(b => b.onclick = () => upd(+b.dataset.vol, { removido: false }));
  el.querySelectorAll('[data-des]').forEach(b => b.onclick = () => upd(+b.dataset.des, { sem_vinculo: true, req_id: null }));
  el.querySelectorAll('[data-lig]').forEach(b => b.onclick = () => upd(+b.dataset.lig, { sem_vinculo: false }));
  el.querySelectorAll('[data-req]').forEach(b => b.onclick = async () => {
    const i = d.itens.find(x => x.id === +b.dataset.req);
    const v = prompt(`Nº da REQ deste item na planilha (coluna SOLICITAÇÃO):\n${String(i.descricao || i.codigo || '').slice(0, 70)}`, ''); if (!v) return;
    const n = String(v).replace(/\D/g, ''); if (n.length < 4) return toast('Número inválido');
    const { data: ped, error } = await sb.from('req_pedidos').select('id,solicitacao,codigo,item,quantidade,data_envio,condicao,data_receb').ilike('solicitacao', `%${n}%`);
    if (error) return toast(error.message);
    const livres = (ped || []).filter(p => !p.condicao && !p.data_receb && !d.itens.some(x => x.req_id === p.id && x.id !== i.id));
    if (!livres.length) return toast(ped?.length ? `A REQ ${n} já está toda recebida` : `Não achei a REQ ${n} na planilha`);
    // este item e os irmãos soltos da mesma DTM com a mesma REQ da DTM
    const alvo = d.itens.filter(x => x.dtm_id === i.dtm_id && !x.removido && !x.req_id && !d.ligacao.has(x.id) && (x.id === i.id || (i.req && x.req === i.req)));
    let ok = 0, esteOk = false;
    for (const x of alvo) {
      const usaCod = x.codigo ? livres.filter(p => p.codigo === x.codigo) : [];
      const p = usaCod[0] || melhorPedido(x, livres, x.id === i.id && livres.length === 1 ? 0 : 0.3); if (!p) continue;
      livres.splice(livres.indexOf(p), 1);
      const r = await sb.from('dtm_itens').update({ req_id: p.id, sem_vinculo: false }).eq('id', x.id); if (r.error) return toast(r.error.message);
      ok++; if (x.id === i.id) esteOk = true;
    }
    toast(esteOk ? `Ligado à REQ ${n}${ok > 1 ? ` (+${ok - 1} itens da mesma REQ)` : ''}` : ok ? `Liguei ${ok} itens, mas este não está na REQ ${n}` : `Este item não está na REQ ${n}`);
    recarregar();
  });
  el.querySelectorAll('[data-qt]').forEach(b => b.onclick = () => { const i = d.itens.find(x => x.id === +b.dataset.qt); const v = prompt('Quantidade recebida:', String(i.quant ?? '')); if (v === null) return; const n = numDe(v); if (n == null) return toast('Número inválido'); upd(i.id, { quant: n }); });
  el.querySelectorAll('[data-conf]').forEach(b => b.onclick = async () => {
    const x = d.dtms.find(t => t.id === +b.dataset.conf);
    const its = d.itens.filter(i => i.dtm_id === x.id && !i.removido && d.ligacao.has(i.id));
    if (!confirm(`Confirmar a DTM ${x.numero || ''}: ${its.length} item(ns) como recebidos nos pedidos? Os sem pedido serão ignorados.`)) return;
    b.disabled = true;
    for (const i of its) { const r = await sb.from('dtm_itens').update({ req_id: d.ligacao.get(i.id).pedido.id, sem_vinculo: false }).eq('id', i.id); if (r.error) return toast(r.error.message); }
    const r = await sb.from('dtm').update({ confirmada_em: new Date().toISOString() }).eq('id', x.id); if (r.error) return toast(r.error.message);
    toast(`${its.length} recebido(s) — entram na planilha finalizada`); recarregar();
  });
  el.querySelectorAll('[data-reab]').forEach(b => b.onclick = async () => {
    if (!confirm('Reabrir a última DTM para conferir de novo?')) return;
    await sb.from('dtm').update({ confirmada_em: null }).eq('id', +b.dataset.reab); recarregar();
  });
  el.querySelectorAll('[data-xdtm]').forEach(b => b.onclick = async () => { const x = d.dtms.find(t => t.id === +b.dataset.xdtm); if (!confirm(`Excluir a DTM ${x.numero || ''} de ${brD(x.data)} e os itens dela do app?`)) return; await sb.from('dtm').delete().eq('id', x.id); toast('DTM excluída'); recarregar(); });
  // Salva a DTM lida (digital ou pela IA)
  const salvar = async (r, nomeArq) => {
    const ja = d.dtms.find(x => x.numero && x.numero === r.numero);
    if (!confirm(`DTM ${r.numero || '?'} de ${brD(r.data) || '?'}: ${r.itens.length} itens.${r.ia ? ' (lida pela IA — confira os itens na lista)' : ''}${ja ? ' Ela já foi enviada — substituir?' : ''} Salvar?`)) return log('');
    if (!r.data) { const v = prompt('Data da DTM (dd/mm/aaaa):', ''); const m = String(v || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (!m) return log('Sem a data da DTM não dá para ligar aos pedidos.'); r.data = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    if (ja) await sb.from('dtm').delete().eq('id', ja.id);
    const { data: nova, error } = await sb.from('dtm').insert({ numero: r.numero, data: r.data, arquivo: nomeArq }).select('id').single(); if (error) throw error;
    const ins = await sb.from('dtm_itens').insert(r.itens.map(i => ({ po: i.po || null, req: i.req ? String(i.req).replace(/\D/g, '') || null : null, codigo: i.codigo, descricao: i.descricao || null, quant: i.quant ?? null, unid: i.unid || null, dtm_id: nova.id }))); if (ins.error) throw ins.error;
    toast('DTM salva'); recarregar();
  };
  // PDF de foto (escaneado): a IA lê
  const lerComIA = async (blob, nomeArq) => {
    log('Enviando a DTM…');
    const cam = `dtm/${Date.now().toString(36)}.pdf`;
    const up = await sb.storage.from('compras').upload(cam, blob, { contentType: 'application/pdf' }); if (up.error) throw up.error;
    log('A IA está lendo a DTM… (pode levar 1 minuto)');
    const { data, error } = await sb.functions.invoke('ler-dtm', { body: { caminho: cam } });
    if (error || data?.erro) { let m = data?.erro; try { m ||= (await error.context.json()).erro; } catch { } throw new Error(m || error.message); }
    const itens = (data.itens || []).map(i => { const c = codigoFluig(i.codigo); return { ...i, codigo: /^\d\d\.\d{6}$/.test(c || '') ? c : null }; }).filter(i => i.codigo || (i.descricao && i.quant));
    if (!itens.length) return log('A IA não achou itens nesta DTM. Escaneie de novo com mais luz e a folha reta.');
    const semCod = itens.filter(i => !i.codigo).length;
    if (semCod) toast(`${semCod} itens sem COD PROD na DTM: vou ligar pela requisição e descrição`);
    if (data.cortado) toast('DTM muito grande: pode ter faltado item no fim — confira');
    await salvar({ numero: data.numero, data: data.data, itens, ia: true }, nomeArq);
  };
  document.getElementById('rc-pdf').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      log('Lendo a DTM…');
      const pdfjs = await import(PDFJS); pdfjs.GlobalWorkerOptions.workerSrc = PDFJS.replace('pdf.min.mjs', 'pdf.worker.min.mjs');
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      const r = await lerDtmPdf(doc);
      if (!r.itens.length) return await lerComIA(f, f.name);   // sem texto: é escaneada
      await salvar(r, f.name);
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  document.getElementById('rc-scan').onclick = () => abrirScanner(async arq => {
    try { await lerComIA(arq, arq.name || 'DTM escaneada.pdf'); } catch (e) { log('Erro: ' + (e.message || e)); }
  }, { esc: C.esc, toast: C.toast });
}
