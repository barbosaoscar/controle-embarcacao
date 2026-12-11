// Livro de Segurança e Salvatagem (planilha mantida pelos OQNs): o Imediato importa o Excel e o app
// junta todas as validades (EEBD, extintores, roupas de bombeiro, coletes, boias, balsas, EPIRB/SART…)
// para programar trocas de material e certificações com antecedência.
import { lerObs, editarObs } from './passagem.js';
let C;   // { sb, R, esc, toast, app, S }
export function initSalvatagem(ctx) { C = ctx; }

const MES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const txt = v => v == null ? '' : String(v).replace(/\s+/g, ' ').trim();

// valor da célula → 'aaaa-mm-dd' (ou null). Aceita data do Excel, "30.10.2028", "30/10/2028", "mai/2029" e ano sozinho ("2029") em coluna de T.H.
function dataDe(v, XLSX, anoSozinho) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  if (typeof v === 'number') {
    if (anoSozinho && v >= 2000 && v <= 2100) return `${v}-12-31`;
    if (v > 30000 && v < 80000) { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
    return null;
  }
  const s = txt(v).toLowerCase();
  let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*[./ -]*(\d{4})$/);
  if (m) return `${m[2]}-${String(MES[m[1]]).padStart(2, '0')}-01`;
  if (anoSozinho && /^20\d\d$/.test(s)) return `${s}-12-31`;
  return null;
}

// Lê todas as abas e devolve [{aba, item, tipo, validade, ref}] — uma linha por data encontrada.
export function lerLivro(XLSX, buf) {
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const out = [];
  for (const aba of wb.SheetNames) {
    if (/indice|índice|estoque|certificados/i.test(aba)) continue;   // certificados do barco vêm da planilha da empresa (aba Certificados do livro fica desatualizada)
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[aba], { header: 1, raw: true, defval: null });
    const titulo = aba.replace(/^\s*\d+[A-Z]?\.\s*/i, '').trim();
    // cabeçalho de coluna = célula de texto mais próxima acima (que não seja data)
    // cabeçalho da coluna: a célula acima que tem cara de título de validade; senão, o texto mais próximo acima
    const RX_CAB = /valid|venc|pr[oó]x(imo|ima|\.)?\s*(insp|serv|troca|teste|t\.?\s*h)|inspe[cç][aã]o|bateria|servi[cç]o|service|troca|teste|t\.\s*h|calibra|certifica/i;
    const cabCol = (r, c) => {
      let perto = '';
      for (let i = r - 1; i >= 0 && i >= r - 400; i--) {
        const v = rows[i]?.[c];
        if (v == null || !txt(v)) continue;
        if (dataDe(v, XLSX) || typeof v === 'number') { if (i === 0 || rows[i - 1]?.[c] == null) return perto || '#data'; continue; }   // coluna cujo título é uma data
        const t = txt(v);
        if (RX_CAB.test(t) && t.length < 45 && !/^val\.?\s|substitu/i.test(t)) return t;
        if (!perto && !/^(n\/a|x|ok|n ok|sim|não)$/i.test(t) && t.length < 60) perto = t;
      }
      return perto;
    };
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        const cab = cabCol(r, c);
        const th = /t\.?\s*h\.?|teste hidr/i.test(cab);
        const d = dataDe(row[c], XLSX, th);
        if (!d) continue;
        if (row.some(v => /^n[º˚°o]\.?$/i.test(txt(v)))) continue;   // linha de cabeçalho
        const rotLinha = txt(row.slice(0, c).filter(v => v != null && txt(v) && !dataDe(v, XLSX)).map(txt).find(t => /[a-zà-ú]{3}/i.test(t)) || '');
        // tabela "deitada" (ex.: balsas, roupas): o rótulo da linha diz o que é a data e o cabeçalho da coluna diz qual item
        const deitada = RX_CAB.test(rotLinha) && rotLinha.length < 45 && !RX_CAB.test(cab);
        let tipo, item;
        if (deitada) { tipo = rotLinha; item = [cab, txt(rows.slice(0, r).map(x => x?.[c]).filter(v => v != null && txt(v)).slice(-6).find(v => /\d|[A-Z]{3}/.test(txt(v))) || '')].filter(Boolean).join(' · '); }
        else {
          tipo = cab;
          // tabela lado a lado (ex.: extintores e reservas): começa na coluna "Nº" mais próxima à esquerda
          let ini = 0;
          for (let k = c - 1; k >= 0; k--) if (/^(n[º˚°o.]*|item|equipamento)$/i.test(cabCol(r, k))) { ini = k; break; }
          const partes = row.slice(ini, c).map(txt).filter(t => t && !dataDe(t, XLSX) && t !== 'OK' && !(/^\d{5}$/.test(t)));
          item = partes.slice(0, 3).join(' · ');
        }
        if (!tipo || tipo === '#data' || /^\d{4}-\d{2}-\d{2}$/.test(tipo) || !item) continue;   // coluna cujo título é uma data (ex.: dia da última verificação)
        if (/realiza|feito|última|ultima|verificad|emiss|data da insp/i.test(tipo)) continue;   // data de quando foi feito, não vencimento
        out.push({ aba: titulo, item: item.slice(0, 160), tipo: tipo.slice(0, 80), validade: d, ref: `${aba}!${XLSX.utils.encode_cell({ r, c })}` });
      }
    }
  }
  return out;
}

// ---------- tela ----------
const mesAno = iso => { const [a, m] = iso.split('-'); return `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+m - 1]}/${a}`; };
let aberto = null;

export async function telaSalvatagem() {
  const { sb, R, esc, toast } = C;
  const [{ data, error }, cfg, obs] = await Promise.all([
    sb.from('seg_validades').select('id,aba,item,tipo,validade').order('validade').limit(5000),
    sb.from('config').select('valor').eq('chave', 'livro_seg_import').maybeSingle(),
    lerObs().catch(() => ({})),
  ]);
  const hoje = R.iso(R.hoje()), lim = R.iso(R.addDias(R.hoje(), 120));
  const l = data || [];
  // grupos para programar: mesma aba + mesmo tipo + mesmo mês
  const grupos = {};
  l.forEach(x => { const k = `${x.aba}|${x.tipo}|${x.validade.slice(0, 7)}`; (grupos[k] ||= { aba: x.aba, tipo: x.tipo, mes: x.validade.slice(0, 7), val: x.validade, itens: [] }).itens.push(x); });
  const gs = Object.values(grupos).sort((a, b) => a.val.localeCompare(b.val));
  const venc = gs.filter(g => g.val < hoje), prox = gs.filter(g => g.val >= hoje && g.val <= lim), depois = gs.filter(g => g.val > lim);
  const linha = (g, cor) => { const k = `${g.aba}|${g.tipo}|${g.mes}`; return `<button class="item" data-g="${esc(k)}" style="width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--line);align-items:flex-start">
      <div style="min-width:64px;font-weight:700;color:${cor}">${mesAno(g.val)}</div><div class="tx"><div class="a">${esc(g.aba)} — ${g.itens.length} ${g.itens.length > 1 ? 'itens' : 'item'}</div><div class="b">${esc(g.tipo)}</div>
      ${obs['seg:' + k] ? `<div class="not-nota" style="margin-top:4px">📝 ${esc(obs['seg:' + k])}</div>` : ''}
      ${aberto === k ? `<div style="margin-top:6px"><span class="link" data-obs="${esc(k)}" style="font-size:13px">📝 ${obs['seg:' + k] ? 'editar observação' : 'pôr observação (vai para a passagem de serviço)'}</span></div><div class="b" style="margin-top:6px;white-space:normal">${g.itens.map(i => `• ${esc(i.item)} <span class="muted">(${R.br(R.d(i.validade))})</span>`).join('<br>')}</div>` : ''}</div></button>`; };
  const bloco = (tit, arr, cor, vazio) => `<div class="cap">${tit}</div><div class="card">${arr.length ? arr.map(g => linha(g, cor)).join('') : `<div class="muted" style="padding:12px 16px">${vazio}</div>`}</div>`;
  const imp = cfg.data?.valor;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">🛟 Segurança e Salvatagem</div><div class="t2">Validades do livro dos OQNs — para programar troca de material e certificação</div></header>
    <div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted">${imp ? `Última importação: ${R.br(new Date(imp.em))} · ${imp.total} datas lidas de ${esc(imp.arquivo)}` : 'Ainda não importado.'}</div>
      <label class="btn" style="text-align:center;margin-top:8px">📥 Importar o Livro de Segurança e Salvatagem (.xlsx)<input type="file" id="ls-arq" accept=".xlsx,.xlsm" style="display:none"></label>
      <div class="muted" style="font-size:12px">Os OQNs atualizam o Excel; você importa a versão nova e o app recalcula tudo.</div>
    </div></div>
    ${error ? `<div class="vazio">${esc(error.message)}</div>` : `
    ${bloco('🔴 VENCIDOS', venc, 'var(--red2)', 'Nada vencido. 👍')}
    ${bloco('🟠 VENCEM NOS PRÓXIMOS 4 MESES — PROGRAMAR', prox, '#E09A00', 'Nada vencendo nos próximos 4 meses.')}
    ${bloco('PRÓXIMOS', depois.slice(0, 40), 'var(--mut)', '—')}`}
    <div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-obs]').forEach(b => b.onclick = async ev => {
    ev.stopPropagation();
    const r = await editarObs('seg:' + b.dataset.obs, b.dataset.obs.replace(/\|/g, ' — '), obs['seg:' + b.dataset.obs]);
    if (r !== null) { const y = C.app.scrollTop; await telaSalvatagem(); C.app.scrollTo(0, y); }
  });
  C.app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { aberto = aberto === b.dataset.g ? null : b.dataset.g; const y = C.app.scrollTop; telaSalvatagem().then(() => C.app.scrollTo(0, y)); });
  document.getElementById('ls-arq').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
      const itens = lerLivro(XLSX, await f.arrayBuffer());
      if (!itens.length) return toast('Não achei datas de validade nessa planilha');
      const del = await sb.from('seg_validades').delete().gte('id', 0); if (del.error) throw del.error;
      for (let i = 0; i < itens.length; i += 500) { const r = await sb.from('seg_validades').insert(itens.slice(i, i + 500)); if (r.error) throw r.error; }
      await sb.from('config').upsert({ chave: 'livro_seg_import', valor: { em: new Date().toISOString(), arquivo: f.name, total: itens.length } });
      toast(`${itens.length} validades importadas`); telaSalvatagem();
    } catch (err) { toast('Erro: ' + (err.message || err)); }
  };
}

// para o Início: grupos vencidos ou vencendo em 60 dias
export async function alertasSalvatagem(R) {
  const lim = R.iso(R.addDias(R.hoje(), 60));
  const { data } = await C.sb.from('seg_validades').select('aba,tipo,validade').lte('validade', lim);
  const g = {}; (data || []).forEach(x => { const k = `${x.aba} — ${x.tipo}`; g[k] = g[k] && g[k] < x.validade ? g[k] : x.validade; });
  return Object.entries(g).map(([nome, val]) => ({ nome, val })).sort((a, b) => a.val.localeCompare(b.val));
}
