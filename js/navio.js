// Certificados da embarcação: importação da planilha exportada do sistema da empresa e lista de vencimentos.
let C = null;
const V = { filtro: 'todos', busca: '' };
export function initNavio(ctx) { C = ctx; }

export const nomeCurto = s => String(s || '').split(/\s+\/\s+|\s*\|\|\s*/)[0].trim();

function dataISO(v, XLSX) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isNaN(v) ? null : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);   // o sistema exporta MM/DD/AAAA
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

export function lerPlanilha(XLSX, buf) {
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  const cab = (rows[0] || []).map(x => String(x || '').trim().toLowerCase());
  const col = n => cab.indexOf(n);
  const ci = { loc: col('location'), emissor: col('issuer'), val: col('expire date'), num: col('cert. no.'), pasta: col('binder/file no.'), emis: col('issue date'), obs: col('comments') };
  if (ci.loc < 0 || ci.val < 0) throw new Error('Não parece a planilha de certificados do sistema (faltam as colunas Location / Expire date)');
  const out = []; let cat = null, item = null;
  for (const r of rows.slice(1)) {
    const loc = r[ci.loc] == null ? '' : String(r[ci.loc]);
    if (loc.trim().startsWith('->')) {
      const p = loc.split('->').map(x => x.trim()).filter(Boolean);
      cat = p[0] || null; item = p.length >= 2 ? p[p.length - 1] : null;
      continue;
    }
    if (!item) continue;
    const g = k => ci[k] >= 0 ? r[ci[k]] : null;
    if (![g('emissor'), g('val'), g('num'), g('pasta'), g('emis')].some(x => x != null && x !== '')) continue;
    out.push({
      origem: 'embarcacao', categoria: cat, item, local: loc.trim() || null,
      emissor: g('emissor') ? String(g('emissor')).trim() : null,
      validade: dataISO(g('val'), XLSX), emissao: dataISO(g('emis'), XLSX),
      numero: g('num') != null ? String(g('num')).trim() : null,
      pasta: g('pasta') ? String(g('pasta')).trim() : null,
      obs: g('obs') ? String(g('obs')).replace(/_x000D_/g, '').replace(/\r/g, '').trim() || null : null,
      tipo: g('emissor') ? String(g('emissor')).trim() : null,
    });
  }
  return out;
}

export async function importar(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const itens = lerPlanilha(XLSX, await file.arrayBuffer());
  if (!itens.length) throw new Error('Nenhum certificado encontrado na planilha');
  const comVal = itens.filter(i => i.validade).length;
  if (!confirm(`${itens.length} certificados encontrados (${comVal} com validade).\nSubstituir a lista atual de certificados da embarcação?`)) return null;
  let r = await C.sb.from('itens_seguranca').delete().eq('origem', 'embarcacao');
  if (r.error) throw r.error;
  for (let i = 0; i < itens.length; i += 200) { r = await C.sb.from('itens_seguranca').insert(itens.slice(i, i + 200)); if (r.error) throw r.error; }
  await C.sb.from('config').upsert({ chave: 'navio_import', valor: { em: new Date().toISOString(), arquivo: file.name, total: itens.length }, atualizado_em: new Date().toISOString() });
  return itens.length;
}

function pill(i) {
  const { R } = C;
  if (!i.validade) return '<span class="pill n">sem validade</span>';
  const d = R.difDias(R.hoje(), R.d(i.validade));
  const cls = d <= 30 ? 'v' : d <= 90 ? 'a' : 'o';
  return `<span class="pill ${cls}" title="${d} dias">${d < 0 ? 'vencido ' : ''}${R.br(R.d(i.validade))}</span>`;
}

export async function telaNavio() {
  const { R, esc, sb } = C;
  const [{ data }, cfgImp] = [await sb.from('itens_seguranca').select('*').eq('origem', 'embarcacao').order('categoria').order('item'), (C.cfg() || {}).navio_import];
  const todos = data || [];
  const h = R.hoje();
  const dias = i => i.validade ? R.difDias(h, R.d(i.validade)) : null;
  const n = { venc: todos.filter(i => dias(i) !== null && dias(i) < 0).length, n90: todos.filter(i => dias(i) !== null && dias(i) >= 0 && dias(i) <= 90).length, sem: todos.filter(i => !i.validade).length };
  const b = V.busca.toLowerCase();
  const lista = todos.filter(i => (V.filtro === 'todos' || (V.filtro === 'venc' && dias(i) !== null && dias(i) < 0) || (V.filtro === '90' && dias(i) !== null && dias(i) <= 90) || (V.filtro === 'sem' && !i.validade))
    && (!b || `${i.item} ${i.emissor || ''} ${i.numero || ''}`.toLowerCase().includes(b)));
  const ordenar = V.filtro === '90' || V.filtro === 'venc';
  const grupos = {};
  (ordenar ? [...lista].sort((a, c) => a.validade.localeCompare(c.validade)) : lista).forEach(i => { const k = ordenar ? 'Por vencimento' : (i.categoria || 'Outros'); (grupos[k] ||= []).push(i); });
  const chip = (k, t) => `<button class="${V.filtro === k ? 'on' : ''}" data-f="${k}">${t}</button>`;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">Certificados da embarcação</div>
    <div class="t2">${todos.length ? `${todos.length} certificados · ${cfgImp ? 'importado em ' + R.br(new Date(cfgImp.em)) : ''}` : 'Nenhuma planilha importada ainda'}</div>
    <label class="btn sm" style="background:#fff;color:var(--navy);margin-top:12px;display:inline-flex;align-items:center;cursor:pointer">Importar planilha do sistema (.xlsx)<input type="file" id="nv-arq" accept=".xlsx,.xls" style="display:none"></label>
    <div class="t2" style="margin-top:8px">Faça no começo e no fim do embarque. A lista nova substitui a anterior.</div></header>
  <div class="seg">${chip('todos', 'Todos')}${chip('venc', `Vencidos (${n.venc})`)}${chip('90', `Até 90 dias (${n.n90})`)}${chip('sem', `Sem validade (${n.sem})`)}</div>
  <div style="padding:0 14px 6px"><input id="nv-busca" placeholder="Buscar por nome, emissor ou número" value="${esc(V.busca)}" style="width:100%;height:40px;border:1px solid #D5DAE0;border-radius:10px;padding:0 12px"></div>
  ${Object.entries(grupos).map(([g, its]) => `<div class="cap">${esc(g)}</div><div class="card">${its.map(i => `<div class="item"><div class="tx"><div class="a">${esc(nomeCurto(i.item))}</div><div class="b">${[i.emissor, i.numero && i.numero !== 'S/N' ? 'nº ' + i.numero : '', i.pasta, i.local && i.local !== 'Stim Star Brasil' ? i.local : ''].filter(Boolean).map(esc).join(' · ')}${i.obs ? `<br><span style="color:var(--red2)">${esc(i.obs.slice(0, 160))}</span>` : ''}</div></div>${pill(i)}</div>`).join('')}</div>`).join('') || `<div class="vazio">${todos.length ? 'Nada nesse filtro.' : 'Importe a planilha exportada do sistema de gestão da empresa.'}</div>`}
  <div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { V.filtro = x.dataset.f; telaNavio(); });
  const bs = document.getElementById('nv-busca');
  bs.oninput = () => { V.busca = bs.value; clearTimeout(V.t); V.t = setTimeout(() => { telaNavio().then(() => { const e = document.getElementById('nv-busca'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); }); }, 350); };
  document.getElementById('nv-arq').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try { const q = await importar(f); if (q) { C.toast(`${q} certificados importados`); await C.recarregarCfg(); telaNavio(); } }
    catch (e) { C.toast(e.message || String(e)); }
  };
}
