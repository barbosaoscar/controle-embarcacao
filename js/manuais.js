// Revisões de procedimentos (Unisea): importa o resumo de manuais da empresa e mostra o que foi revisado desde a última importação.
let C = null;
const V = { aba: 'emb', busca: '', so: false };
export function initManuais(ctx) { C = ctx; }

// Formulários que o app gera (ou vai gerar): acompanhados por padrão para avisar quando o modelo mudar.
const PADRAO = ['1791', '4425', '6302', '2085', '2231', '2043', '2071', '1763'];
export const pt = s => String(s || '').split(/\s*\|\|\s*/)[0].trim();

function dataISO(v, XLSX) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);  // o sistema exporta MM/DD/AAAA
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

export function lerManuais(XLSX, buf) {
  const wb = XLSX.read(buf, { type: 'array' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  const cab = (rows[0] || []).map(x => String(x || '').trim().toLowerCase());
  const c = n => cab.indexOf(n);
  const ci = { nome: c('name'), status: c('status'), dono: c('owner'), no: c('document no.'), aplica: c('applies to'), rev: c('rev. no.'), data: c('revision date'), tipo: c('document type') };
  if (ci.no < 0 || ci.rev < 0) throw new Error('Não parece o resumo de manuais do sistema (faltam as colunas Document no. / Rev. no.)');
  const out = new Map(); let secao = null;
  for (const r of rows.slice(1)) {
    const a = r[0] == null ? '' : String(r[0]);
    if (a.trim().startsWith('->')) { const p = a.split('->').map(x => x.trim()).filter(Boolean); secao = p[p.length - 1] || null; continue; }
    const no = r[ci.no] ? String(r[ci.no]).trim() : '';
    if (!no) continue;
    const st = String(r[ci.status] || '');
    out.set(no, {
      doc_no: no, nome: String(r[ci.nome] || '').trim(), secao,
      tipo: r[ci.tipo] ? String(r[ci.tipo]).trim() : null,
      rev: r[ci.rev] != null ? String(r[ci.rev]).trim() : null,
      data_rev: dataISO(r[ci.data], XLSX),
      dono: r[ci.dono] ? String(r[ci.dono]).trim() : null,
      aplica: r[ci.aplica] ? String(r[ci.aplica]).trim().slice(0, 300) : null,
      status: /ForRevision/i.test(st) ? 'Em revisão' : /Retired/i.test(st) ? 'Retirado' : null,
    });
  }
  return [...out.values()];
}

export async function todos() {
  const lista = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await C.sb.from('manuais').select('*').order('doc_no').range(i, i + 999);
    if (error) throw error;
    lista.push(...data); if (data.length < 1000) break;
  }
  return lista;
}

export async function importar(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const novos = lerManuais(XLSX, await file.arrayBuffer());
  if (!novos.length) throw new Error('Nenhum documento encontrado');
  const antigos = new Map((await todos()).map(m => [m.doc_no, m]));
  const primeira = antigos.size === 0;
  const hoje = C.R.iso(C.R.hoje());
  let mud = 0, inc = 0;
  const linhas = novos.map(n => {
    const o = antigos.get(n.doc_no);
    const fim = n.doc_no.split('/').pop();
    if (!o) {
      if (!primeira) inc++;
      return { ...n, acompanhar: PADRAO.includes(fim), novo: !primeira, mudou_em: primeira ? null : hoje, rev_ant: null, data_ant: null };
    }
    const mudou = (o.rev || '') !== (n.rev || '') || (o.data_rev || '') !== (n.data_rev || '');
    if (mudou) mud++;
    return { ...n, acompanhar: o.acompanhar, novo: mudou ? false : o.novo, mudou_em: mudou ? hoje : o.mudou_em, rev_ant: mudou ? o.rev : o.rev_ant, data_ant: mudou ? o.data_rev : o.data_ant };
  });
  const sumiram = [...antigos.keys()].filter(k => !novos.some(n => n.doc_no === k));
  if (!confirm(`${novos.length} documentos na planilha.\n${primeira ? 'Primeira importação: ela vira a referência.' : `${mud} revisados e ${inc} novos desde a última importação.`}\nImportar?`)) return null;
  for (let i = 0; i < linhas.length; i += 300) { const { error } = await C.sb.from('manuais').upsert(linhas.slice(i, i + 300)); if (error) throw error; }
  if (sumiram.length) await C.sb.from('manuais').update({ status: 'Fora da lista' }).in('doc_no', sumiram);
  await C.sb.from('config').upsert({ chave: 'manuais_import', valor: { em: new Date().toISOString(), data: hoje, arquivo: file.name, total: novos.length, mudaram: mud, novos: inc, primeira }, atualizado_em: new Date().toISOString() });
  return primeira ? `${novos.length} documentos importados (referência)` : `${mud} revisados e ${inc} novos`;
}

export async function telaManuais() {
  const { R, esc } = C;
  const imp = (C.cfg() || {}).manuais_import;
  let lista = [];
  try { lista = await todos(); } catch (e) { C.toast(e.message); }
  const h = R.hoje(), lim30 = R.iso(R.addDias(h, -30));
  const ult = imp?.data;
  const novas = lista.filter(m => ult && m.mudou_em === ult);
  const recentes = lista.filter(m => m.data_rev && m.data_rev >= lim30).sort((a, b) => b.data_rev.localeCompare(a.data_rev));
  const acomp = lista.filter(m => m.acompanhar);
  const emb = C.embarque?.(), iniEmb = emb ? R.iso(emb.inicio) : null, hojeISO = R.iso(h);
  const noEmb = iniEmb ? lista.filter(m => m.data_rev && m.data_rev >= iniEmb && m.data_rev <= hojeISO).sort((a, b) => b.data_rev.localeCompare(a.data_rev)) : [];
  const b = V.busca.toLowerCase();
  if (V.aba === 'emb' && !iniEmb) V.aba = 'novas';
  let ver = V.aba === 'novas' ? novas : V.aba === 'emb' ? noEmb : V.aba === '30' ? recentes : V.aba === 'acomp' ? acomp : lista;
  if (V.so && V.aba !== 'acomp') ver = ver.filter(m => m.acompanhar);
  if (b) ver = ver.filter(m => `${m.nome} ${m.doc_no} ${m.tipo || ''}`.toLowerCase().includes(b));
  const total = ver.length, todosVer = ver; ver = ver.slice(0, 150);
  const novAcomp = novas.filter(m => m.acompanhar).length;
  const linha = m => `<div class="item"><button class="link" data-st="${esc(m.doc_no)}" style="font-size:20px;padding:0 4px;color:${m.acompanhar ? '#E0A100' : '#C3CCD6'}" title="Acompanhar">${m.acompanhar ? '★' : '☆'}</button>
    <div class="tx"><div class="a">${esc(pt(m.nome))}</div><div class="b">${esc(m.doc_no)} · ${esc((m.tipo || '').trim())}${m.secao ? ' · ' + esc(m.secao.replace(/^Seção\/Section\s*/, 'Seção ')) : ''}${m.status ? ` · <b style="color:var(--red2)">${esc(m.status)}</b>` : ''}</div></div>
    <div style="text-align:right;font-size:12px;white-space:nowrap"><span class="pill ${m.mudou_em === ult && ult ? 'a' : 'n'}">${m.novo && m.mudou_em === ult ? 'novo' : (m.mudou_em === ult && m.rev_ant != null ? `rev ${esc(m.rev_ant)} → ${esc(m.rev)}` : 'rev ' + esc(m.rev ?? '–'))}</span><div class="muted" style="margin-top:3px">${m.data_rev ? R.br(R.d(m.data_rev)) : ''}</div></div></div>`;
  const chip = (k, t) => `<button class="${V.aba === k ? 'on' : ''}" data-ab="${k}">${t}</button>`;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">Revisões de procedimentos</div>
    <div class="t2">${imp ? `${imp.total} documentos · importado em ${R.br(new Date(imp.em))}${imp.primeira ? ' (referência)' : ` · ${imp.mudaram} revisados, ${imp.novos} novos`}` : 'Nenhum resumo importado ainda'}</div>
    ${novAcomp ? `<div class="t2" style="margin-top:6px;color:#FFC93C">★ ${novAcomp} documento(s) que você acompanha mudaram na última importação</div>` : ''}
    <label class="btn sm" style="background:#fff;color:var(--navy);margin-top:12px;display:inline-flex;cursor:pointer">Importar resumo de manuais (.xlsx)<input type="file" id="mn-arq" accept=".xlsx,.xls" style="display:none"></label>
    <div class="t2" style="margin-top:8px">Faça no começo do embarque. O app compara com a importação anterior e mostra só o que mudou.</div></header>
  <div class="seg">${iniEmb ? chip('emb', `No embarque (${noEmb.length})`) : ''}${chip('novas', `Mudaram (${novas.length})`)}${chip('30', `Revisados em 30 dias (${recentes.length})`)}${chip('acomp', `★ Acompanho (${acomp.length})`)}${chip('todos', 'Todos')}</div>
  <div style="padding:8px 14px;display:flex;gap:10px;align-items:center"><input id="mn-busca" placeholder="Buscar por nome ou número" value="${esc(V.busca)}" style="flex:1;height:40px;border:1px solid #D5DAE0;border-radius:10px;padding:0 12px">
    ${V.aba !== 'acomp' ? `<label style="font-size:13px;display:flex;gap:5px;align-items:center;white-space:nowrap"><input type="checkbox" id="mn-so" ${V.so ? 'checked' : ''} style="width:auto;height:auto"> só ★</label>` : ''}</div>
  ${total ? `<div style="padding:0 14px 8px"><button class="btn ghost sm" id="mn-copiar" style="width:100%">📋 Copiar esta lista (${total}) para e-mail</button></div>` : ''}
  ${V.aba === 'emb' ? `<div class="muted" style="padding:0 16px 8px">Revisados de ${R.br(emb.inicio)} até hoje (data da revisão no sistema).</div>${total ? `<div style="padding:0 14px 8px"><button class="btn sm" id="mn-tbt" style="width:100%">📝 Copiar texto do TBT (procedimentos do embarque)</button></div>` : ''}` : ''}
  <div class="card">${ver.map(linha).join('') || `<div class="vazio">${!imp ? 'Importe o resumo de manuais exportado do sistema da empresa.' : V.aba === 'novas' && imp.primeira ? 'A primeira importação é a referência. Na próxima, aparece aqui tudo o que for revisado.' : 'Nada por aqui.'}</div>`}</div>
  ${total > 150 ? `<div class="muted" style="padding:8px 16px">Mostrando 150 de ${total}. Use a busca para achar os outros.</div>` : ''}
  <div class="muted" style="padding:8px 16px">Toque na ★ para acompanhar um documento. Os formulários que o app preenche já vêm marcados.</div>
  <div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-ab]').forEach(x => x.onclick = () => { V.aba = x.dataset.ab; telaManuais(); });
  const so = document.getElementById('mn-so'); if (so) so.onchange = () => { V.so = so.checked; telaManuais(); };
  C.app.querySelectorAll('[data-st]').forEach(x => x.onclick = async () => {
    const m = lista.find(y => y.doc_no === x.dataset.st);
    const { error } = await C.sb.from('manuais').update({ acompanhar: !m.acompanhar }).eq('doc_no', m.doc_no);
    if (error) return C.toast(error.message); telaManuais();
  });
  const cp = document.getElementById('mn-copiar');
  const titulos = { emb: `revisados durante o embarque (${R.br(emb?.inicio || h)} a ${R.br(h)})`, novas: 'revisados na última atualização do sistema', '30': 'revisados nos últimos 30 dias', acomp: 'que acompanho', todos: 'da empresa' };
  if (cp) cp.onclick = () => copiarLista(todosVer, R, titulos[V.aba] || '');
  const bt = document.getElementById('mn-tbt');
  if (bt) bt.onclick = () => copiarTexto(textoTBT(todosVer, R, emb, h), 'Texto do TBT copiado — cole no sistema de TBT');
  const bs = document.getElementById('mn-busca');
  bs.oninput = () => { V.busca = bs.value; clearTimeout(V.t); V.t = setTimeout(() => telaManuais().then(() => { const e = document.getElementById('mn-busca'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); }), 350); };
  document.getElementById('mn-arq').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    C.toast('Lendo a planilha…');
    try { const r = await importar(f); if (r) { C.toast(r); await C.recarregarCfg(); V.aba = 'novas'; telaManuais(); } }
    catch (e) { C.toast(e.message || String(e)); }
  };
}

function textoTBT(l, R, emb, h) {
  const rev = m => m.rev_ant != null && String(m.rev_ant) !== String(m.rev ?? '') ? `rev ${m.rev_ant} → ${m.rev}` : `rev ${m.rev ?? '–'}`;
  return `TBT – Procedimentos atualizados durante o embarque (${R.br(emb.inicio)} a ${R.br(h)})

Objetivo: divulgar à tripulação os procedimentos revisados no sistema durante o embarque, para leitura e aplicação a bordo.

Procedimentos revisados (${l.length}):
${l.map(m => `- ${m.doc_no} — ${pt(m.nome)} (${rev(m)}${m.data_rev ? `, ${R.br(R.d(m.data_rev))}` : ''})`).join('\n')}

Pontos abordados:
- Principais mudanças de cada procedimento e onde consultá-los (sistema / pasta de bordo).
- Cada tripulante deve ler os procedimentos da sua função e tirar dúvidas com o oficial responsável.

Responsável: IMT Oscar Barbosa`;
}
async function copiarTexto(txt, msg) {
  try { await navigator.clipboard.writeText(txt); }
  catch { const t = document.createElement('textarea'); t.value = txt; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); if (!ok) return C.toast('Não consegui copiar neste navegador'); }
  C.toast(msg);
}
// Copia a lista que está na tela como texto pronto para e-mail
async function copiarLista(l, R, titulo) {
  const rev = m => m.rev_ant != null && String(m.rev_ant) !== String(m.rev ?? '') ? `rev ${m.rev_ant} → ${m.rev}` : `rev ${m.rev ?? '–'}`;
  const linhas = l.map(m => `- ${m.doc_no} — ${pt(m.nome)} (${rev(m)}${m.data_rev ? `, ${R.br(R.d(m.data_rev))}` : ''})${m.status ? ` [${m.status}]` : ''}`);
  const txt = `Prezados,\n\nSegue a lista dos procedimentos ${titulo} — ${l.length} documento${l.length === 1 ? '' : 's'}:\n\n${linhas.join('\n')}\n\nAtenciosamente,\nIMT Oscar Barbosa\n${((C.cfg() || {}).embarcacao || {}).nome || 'Stim Star Brasil'}`;
  try { await navigator.clipboard.writeText(txt); }
  catch {
    const t = document.createElement('textarea'); t.value = txt; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); if (!ok) return C.toast('Não consegui copiar neste navegador');
  }
  C.toast(`Texto com ${l.length} documentos copiado — cole no e-mail`);
}
