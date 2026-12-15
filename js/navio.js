// Certificados da embarcação: importação da planilha exportada do sistema da empresa e lista de vencimentos.
import { entregarArquivo } from './recebimentos.js';
let C = null;
const V = { filtro: 'resumo', busca: '' };
export function initNavio(ctx) { C = ctx; }

export const nomeCurto = s => String(s || '').split(/\s+\/{1,2}\s+|\s*\|\|\s*/)[0].trim();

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
  // compara com a lista anterior para saber o que foi renovado
  const { data: velhos } = await C.sb.from('itens_seguranca').select('item,local,emissor,numero,emissao,validade').eq('origem', 'embarcacao').order('id');
  const em = new Date().toISOString().slice(0, 10), porItem = {};
  (velhos || []).forEach(v => (porItem[v.item] ||= []).push(v));
  const vistos = {}, mud = [];
  for (const n of itens) {
    const k = vistos[n.item] = (vistos[n.item] ?? -1) + 1, v = (porItem[n.item] || [])[k];
    if (!velhos?.length) break;
    if (!v) { if (n.validade || n.emissao) mud.push({ item: n.item, emissor: n.emissor, numero: n.numero, emissao: n.emissao, validade: n.validade, ant: null, novo: true, em }); continue; }
    if ((v.validade || '') !== (n.validade || '') || (v.emissao || '') !== (n.emissao || '') || (v.numero || '') !== (n.numero || ''))
      mud.push({ item: n.item, emissor: n.emissor, numero: n.numero, emissao: n.emissao, validade: n.validade, ant: v.validade, em });
  }
  const lim = new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10);
  const hist = (((C.cfg() || {}).navio_mudancas) || []).filter(x => x.em >= lim).concat(mud);
  let r = await C.sb.from('config').upsert({ chave: 'navio_mudancas', valor: hist, atualizado_em: new Date().toISOString() }); if (r.error) throw r.error;
  r = await C.sb.from('itens_seguranca').delete().eq('origem', 'embarcacao');
  if (r.error) throw r.error;
  for (let i = 0; i < itens.length; i += 200) { r = await C.sb.from('itens_seguranca').insert(itens.slice(i, i + 200)); if (r.error) throw r.error; }
  await C.sb.from('config').upsert({ chave: 'navio_import', valor: { em: new Date().toISOString(), arquivo: file.name, total: itens.length }, atualizado_em: new Date().toISOString() });
  return itens.length;
}

const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const brI = iso => iso ? iso.split('-').reverse().join('/') : '';
const assin = i => [i.item, i.emissor || '', i.numero || '', i.validade || ''].join('|');
function semDup(l) { const v = new Set(); return l.filter(i => { const k = assin(i) + '|' + (i.obs || ''); if (v.has(k)) return false; v.add(k); return true; }); }

// Atualizados no embarque e vencimentos do mês atual e dos 2 seguintes
export function montarResumo(todos, mudancas, emb, hojeISO) {
  const ini = emb?.inicio ? C.R.iso(emb.inicio) : null, fim = hojeISO;
  const lista = semDup(todos);
  const atu = new Map();
  if (ini) {
    lista.filter(i => i.emissao && i.emissao >= ini && i.emissao <= fim).forEach(i => atu.set(assin(i), { ...i }));
    (mudancas || []).filter(m => m.em >= ini && m.validade).forEach(m => { const k = assin(m); atu.set(k, { ...(atu.get(k) || m), ant: m.ant, novo: m.novo }); });
  }
  const [a, m] = hojeISO.split('-').map(Number), meses = [];
  for (let k = 0; k < 3; k++) {
    const mm = (m - 1 + k) % 12, aa = a + Math.floor((m - 1 + k) / 12), pref = `${aa}-${String(mm + 1).padStart(2, '0')}`;
    meses.push({ nome: `${MES[mm]}/${aa}`, itens: lista.filter(i => i.validade && i.validade.startsWith(pref)).sort((x, y) => x.validade.localeCompare(y.validade)) });
  }
  const vencidos = lista.filter(i => i.validade && i.validade < hojeISO.slice(0, 8) + '01').sort((x, y) => x.validade.localeCompare(y.validade));
  return { ini, fim, atualizados: [...atu.values()].sort((x, y) => (x.item).localeCompare(y.item, 'pt', { numeric: true })), meses, vencidos };
}
export function textoEmail(rs, navio, importadoEm) {
  const lin = i => `- ${nomeCurto(i.item)}${i.emissor ? ` (${i.emissor})` : ''}`;
  const sec = (t, l, f) => `${t} (${l.length}):\n${l.length ? l.map(f).join('\n') : '- Nenhum.'}`;
  const partes = [`Prezados,`, `Segue a situação dos certificados da embarcação:`];
  let n = 1;
  if (rs.ini) partes.push(sec(`${n++}) Certificados atualizados durante o embarque (${brI(rs.ini)} a ${brI(rs.fim)})`, rs.atualizados,
    i => `${lin(i)}${i.emissao ? ` — emitido em ${brI(i.emissao)}` : ''}${i.validade ? `, válido até ${brI(i.validade)}` : ''}${i.ant && i.ant !== i.validade ? ` (antes: ${brI(i.ant)})` : ''}`));
  if (rs.vencidos.length) partes.push(sec(`${n++}) Vencidos`, rs.vencidos, i => `${lin(i)} — venceu em ${brI(i.validade)}`));
  rs.meses.forEach(mm => partes.push(sec(`${n++}) A vencer em ${mm.nome}`, mm.itens, i => `${lin(i)} — vence em ${brI(i.validade)}`)));
  partes.push('Atenciosamente,\nOscar Barbosa\nIMT');
  return partes.join('\n\n');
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
  const navio = ((C.cfg() || {}).embarcacao || {}).nome || 'Stim Star Brasil';
  const rs = montarResumo(todos, (C.cfg() || {}).navio_mudancas, C.embarque?.(), R.iso(h));
  const impBr = cfgImp ? R.br(new Date(cfgImp.em)) : '';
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
    <div class="t2" style="margin-top:8px">Faça no começo e no fim do embarque. A lista nova substitui a anterior.</div>
    ${todos.length ? `<div style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn sm" id="nv-ctrl" style="background:#fff;color:var(--navy)">🖨️ Gerar Índice da Pasta de Certificados</button>
      <label class="link" style="color:#fff;font-size:12px;cursor:pointer">enviar/trocar modelo<input type="file" id="nv-modelo" accept=".xlsx" style="display:none"></label></div>` : ''}</header>
  <div class="seg">${chip('resumo', 'Resumo')}${chip('todos', 'Todos')}${chip('venc', `Vencidos (${n.venc})`)}${chip('90', `Até 90 dias (${n.n90})`)}${chip('sem', `Sem validade (${n.sem})`)}</div>
  <div style="padding:0 14px 6px"><input id="nv-busca" placeholder="Buscar por nome, emissor ou número" value="${esc(V.busca)}" style="width:100%;height:40px;border:1px solid #D5DAE0;border-radius:10px;padding:0 12px"></div>
  ${htmlRelatorio()}
  ${V.filtro === 'resumo' ? htmlResumo(rs, todos.length) : Object.entries(grupos).map(([g, its]) => `<div class="cap">${esc(g)}</div><div class="card">${its.map(i => `<div class="item"><div class="tx"><div class="a">${esc(nomeCurto(i.item))}</div><div class="b">${[i.emissor, i.numero && i.numero !== 'S/N' ? 'nº ' + i.numero : '', i.pasta, i.local && i.local !== 'Stim Star Brasil' ? i.local : ''].filter(Boolean).map(esc).join(' · ')}${i.obs ? `<br><span style="color:var(--red2)">${esc(i.obs.slice(0, 160))}</span>` : ''}</div></div>${pill(i)}</div>`).join('')}</div>`).join('') || `<div class="vazio">${todos.length ? 'Nada nesse filtro.' : 'Importe a planilha exportada do sistema de gestão da empresa.'}</div>`}
  <div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { V.filtro = x.dataset.f; telaNavio(); });
  const txt = () => textoEmail(rs, navio, impBr);
  const bctl = document.getElementById('nv-ctrl');
  if (bctl) bctl.onclick = async () => { bctl.disabled = true; C.toast('Preenchendo a planilha…'); try { await gerarControle(todos, R.iso(h)); } catch (e) { C.toast(e.message || String(e)); } bctl.disabled = false; };
  const bmod = document.getElementById('nv-modelo');
  if (bmod) bmod.onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; C.toast('Preenchendo a planilha…'); try { await gerarControle(todos, R.iso(h), new Uint8Array(await f.arrayBuffer())); } catch (e) { C.toast(e.message || String(e)); } };
  const bc = document.getElementById('nv-copiar');
  if (bc) bc.onclick = async () => {
    const t = txt(), e = x => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px">${e(t).replace(/\nOscar Barbosa\nIMT$/, '\n<b>Oscar Barbosa</b>\n<b>IMT</b>').replace(/\n/g, '<br>')}</div>`;
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([t], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      else await navigator.clipboard.writeText(t);
    } catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }
    C.toast('Texto copiado — cole no e-mail');
  };
  const bv = document.getElementById('nv-ver'); if (bv) bv.onclick = () => { const p = document.getElementById('nv-txt'); p.hidden = !p.hidden; if (!p.hidden) p.textContent = txt(); };
  const bs = document.getElementById('nv-busca');
  bs.oninput = () => { V.busca = bs.value; clearTimeout(V.t); V.t = setTimeout(() => { telaNavio().then(() => { const e = document.getElementById('nv-busca'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); }); }, 350); };
  document.getElementById('nv-arq').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try { const q = await importar(f); if (q) { C.toast(`${q} certificados importados`); await C.recarregarCfg(); V.filtro = 'resumo'; telaNavio(); } }
    catch (e) { C.toast(e.message || String(e)); }
  };
}

function htmlResumo(rs, total) {
  const { esc } = C;
  if (!total) return '<div class="vazio">Importe a planilha de certificados do sistema.</div>';
  const it = (i, extra) => `<div class="item"><div class="tx"><div class="a">${esc(nomeCurto(i.item))}</div><div class="b">${[i.emissor, i.numero && i.numero !== 'S/N' ? 'nº ' + i.numero : ''].filter(Boolean).map(esc).join(' · ')}</div></div><div style="text-align:right;font-size:12px;white-space:nowrap">${extra}</div></div>`;
  const bloco = (t, l, f, cor) => `<div class="cap"${cor ? ` style="color:${cor}"` : ''}>${esc(t)} (${l.length})</div><div class="card">${l.length ? l.map(f).join('') : '<div class="vazio" style="padding:12px">Nenhum.</div>'}</div>`;
  return `<div style="padding:4px 14px 6px;display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <button class="btn" id="nv-copiar" style="grid-column:1/-1">📋 Copiar texto do e-mail</button></div>
    <div style="padding:0 14px 6px"><button class="link" id="nv-ver" style="font-size:13px">Ver o texto</button><pre id="nv-txt" hidden style="white-space:pre-wrap;font:13px/1.45 inherit;background:#fff;border:1px solid #D5DAE0;border-radius:10px;padding:12px;margin-top:6px"></pre></div>
    ${rs.ini ? bloco(`Atualizados no embarque · desde ${brI(rs.ini)}`, rs.atualizados, i => it(i, `<span class="pill o">${brI(i.validade) || 'sem validade'}</span>${i.ant && i.ant !== i.validade ? `<div class="muted" style="margin-top:3px">antes ${brI(i.ant)}</div>` : i.emissao ? `<div class="muted" style="margin-top:3px">emitido ${brI(i.emissao)}</div>` : ''}`)) : '<div class="muted" style="padding:8px 16px">Configure a escala para saber o período do embarque.</div>'}
    ${rs.vencidos.length ? bloco('Vencidos', rs.vencidos, i => it(i, `<span class="pill v">${brI(i.validade)}</span>`), 'var(--red2)') : ''}
    ${rs.meses.map((mm, k) => bloco(`A vencer em ${mm.nome}`, mm.itens, i => it(i, `<span class="pill ${k === 0 ? 'v' : 'a'}">${brI(i.validade)}</span>`))).join('')}
    <div class="muted" style="padding:8px 16px">“Atualizados” = emitidos durante o embarque ou com validade/número diferente da importação anterior.</div>`;
}

// ---------- Planilha "Controle de Certificados" do Oscar, preenchida com os dados novos ----------
const MODELO = 'controle-certificados/modelo.xlsx';
async function pegarModelo() {
  const { data, error } = await C.sb.storage.from('compras').download(MODELO);
  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}
export async function gerarControle(todos, hojeISO, bufModelo) {
  const buf = bufModelo || await pegarModelo();
  if (!buf) return C.toast('Primeiro toque em “enviar/trocar modelo” e escolha a sua planilha Controle de Certificados (só uma vez)');
  const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
  const { preencherModelo } = await import('./controlecert.js');
  const r = await preencherModelo(JSZip, buf, todos, hojeISO);
  // a planilha preenchida vira o modelo da próxima vez (mantém o que você acrescentou nela)
  await C.sb.storage.from('compras').upload(MODELO, new Blob([r.bytes]), { upsert: true, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  V.rel = { em: hojeISO, ...r, bytes: null };
  telaNavio();
  entregarArquivo(new File([r.bytes], `Controle de Certificados ${hojeISO.split('-').reverse().join('.')}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Controle de Certificados · ${r.mudancas.length} atualizados`);
}
function htmlRelatorio() {
  const r = V.rel; if (!r) return '';
  const { esc } = C, b = i => brI(i) || '—';
  const li = (x, extra) => `<div class="item"><div class="tx"><div class="a">${esc(x.num)} ${esc(x.nome)}</div><div class="b">${x.coment && x.coment !== '-' ? esc(x.coment.slice(0, 60)) + ' · ' : ''}${extra}</div></div></div>`;
  return `<div class="cap">Planilha gerada · ${r.mudancas.length} certificados atualizados</div><div class="card">${r.mudancas.map(x => li(x, `emissão ${b(x.emisAntes)} → <b>${b(x.emis)}</b> · validade ${b(x.valAntes)} → <b>${b(x.val)}</b>${x.formula ? ' (fórmula da planilha)' : ''}`)).join('') || '<div class="vazio" style="padding:12px">Nada mais novo no sistema.</div>'}</div>
  ${r.conferir.length ? `<div class="cap" style="color:#B26A00">Conferir na mão (${r.conferir.length}) — não alterei</div><div class="card">${r.conferir.map(x => li(x, `${esc(x.motivo)} · planilha ${b(x.valAntes)} × sistema ${b(x.val)}${x.emis !== x.emisAntes ? ` (emissão ${b(x.emis)})` : ''}`)).join('')}</div>` : ''}
  ${r.fora.length ? `<div class="cap">No sistema, mas não estão na sua planilha (${r.fora.length})</div><div class="card">${r.fora.map(x => `<div class="item"><div class="tx"><div class="a">${esc(nomeCurto(x.item))}</div><div class="b">${[x.emissor, x.emissao ? 'emissão ' + brI(x.emissao) : '', x.validade ? 'validade ' + brI(x.validade) : ''].filter(Boolean).map(esc).join(' · ')}</div></div></div>`).join('')}</div>` : ''}`;
}
