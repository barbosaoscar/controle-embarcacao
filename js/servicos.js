import * as DS from './distancia.js';
import * as SC from './scanner.js';
// Serviços de bordo: programação diária, estadias (porto/fundeio), fotos, ata e relatório
let C; // { sb, R, esc, toast, app, cfg }
export function initServicos(ctx) { C = ctx; }

const ST = {
  programado: { nome: 'Programado', cor: '#5B6878', bg: '#E8EDF3' },
  andamento: { nome: 'Em andamento', cor: '#8A5A00', bg: '#FFF1D6' },
  concluido: { nome: 'Concluído', cor: '#2F6B12', bg: '#E3F1DA' },
  cancelado: { nome: 'Cancelado', cor: '#7A1414', bg: '#FDECEC' },
};
const ORDEM = { andamento: 0, programado: 1, concluido: 2, cancelado: 3 };
const CATEGORIAS = ['Limpeza interna', 'Descarte de resíduos', 'Baldeação', 'Tratamento e pintura', 'Manutenção', 'Inspeção', 'Movimentação de carga', 'Abastecimento', 'Certificação', 'Outro'];
const SIT = { fora: 'Fora de barra', Fundeio: 'Fundeado', Porto: 'Atracado', Docagem: 'Docagem' };
const V = { dia: null, estadias: [], servicos: [], empresas: [] };

const pill = s => `<span class="pill" style="background:${ST[s].bg};color:${ST[s].cor}">${ST[s].nome}</span>`;
const quem = s => s.executor === 'BRAM' ? 'BRAM' : (s.empresa || 'Terceirizada');

const COR_SIT = { fora: { bg: '#D6E8FA', fg: '#1F5A8B', nome: 'Fora de barra' }, Fundeio: { bg: '#A9784E', fg: '#FFFFFF', nome: 'Fundeado' }, Porto: { bg: '#E8D3BD', fg: '#6B3E17', nome: 'Atracado' }, Docagem: { bg: '#F6CFCF', fg: '#8B1A1A', nome: 'Docagem' } };
const NEUTRO = { indef: { bg: '#FFFFFF', fg: '#9AA8B8', nome: 'A definir' }, folga: { bg: '#F1F2F4', fg: '#B0B8C3', nome: 'Folga' } };
const ICS = {
  fora: c => `<svg class="ics" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"><path d="M2 9c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/><path d="M2 15c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/></svg>`,
  Fundeio: c => `<svg class="ics" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V21"/><path d="M8 11h8"/><path d="M4.5 14a7.5 7.5 0 0 0 15 0"/></svg>`,
  Docagem: c => `<svg class="ics" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18l-2.5 5h-13z"/><path d="M9 10V6h5v4"/><path d="M7 15v3M12 15v3M17 15v3"/><path d="M3 20.5h18"/></svg>`,
  indef: c => `<svg class="ics" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/></svg>`,
  folga: c => `<svg class="ics" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="4"/></svg>`,
  Porto: c => `<svg class="ics" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="9" width="6" height="3" rx="1.2"/><path d="M6.5 12v7M9.5 12v7"/><path d="M3.5 19.5h9"/><path d="M8 9V7"/><path d="M9.5 14.5c4 0 6-4 11-4"/><path d="M9.5 17c4 0 7-3 11-2"/></svg>`,
};
async function carregarEstadias() {
  const { data } = await C.sb.from('situacoes').select('*').order('data');
  V.sits = data || [];
}
function sitDia(iso) {
  const hoje = C.R.iso(C.R.hoje());
  let r = null;
  for (const x of V.sits) { if (x.data <= iso) r = x; else break; }
  if (iso > hoje && !(r && r.data === iso)) return { tipo: 'indef', local: null };  // dia futuro: só vale o que foi marcado nele mesmo
  return r ? { tipo: r.tipo, local: r.local } : { tipo: 'fora', local: null };
}
function visual(iso) { return !C.aBordo(iso) ? 'folga' : situacao(iso); }
function corDe(k) { return COR_SIT[k] || NEUTRO[k]; }
// cor e ícone da situação de cada dia (fora de barra, fundeado, atracado, docagem, folga), para o calendário do Início
export async function situacoesDias(isos) {
  await carregarEstadias();
  return Object.fromEntries(isos.map(i => { const k = visual(i), c = corDe(k); return [i, { ...c, k, ic: ICS[k](c.fg) }]; }));
}
export const legendaSituacoes = () => Object.entries({ ...COR_SIT, folga: NEUTRO.folga }).map(([k, c]) => ({ k, ...c, ic: ICS[k](c.fg) }));
function inicioRun(iso) {
  const { R } = C; const a = sitDia(iso); let d = R.d(iso);
  for (let i = 0; i < 400; i++) { const p = R.addDias(d, -1), b = sitDia(R.iso(p)); if (b.tipo !== a.tipo || (b.local || '') !== (a.local || '') || R.iso(p) < (V.sits[0]?.data || '0')) break; d = p; }
  return R.iso(d);
}
function estadiaDoDia(iso) {
  const a = sitDia(iso);
  return a.tipo === 'fora' || a.tipo === 'indef' ? null : { tipo: a.tipo, local: a.local, inicio: inicioRun(iso) };
}
function situacao(iso) { return sitDia(iso).tipo; }
// Os serviços fixos do dia (limpeza interna; movimentação de carga quando fundeado/atracado) só são criados
// quando o dia é aberto em "Abrir serviços do dia": assim só cobra o que foi realmente iniciado.
function fixosDoDia(iso) {
  const f = [{ data: iso, auto: 'limpeza', titulo: 'Limpeza interna', categoria: 'Limpeza interna', executor: 'BRAM', status: 'programado' }];
  if (situacao(iso) === 'Fundeio' || situacao(iso) === 'Porto') f.push({ data: iso, auto: 'carga', titulo: 'Movimentação de carga', categoria: 'Movimentação de carga', executor: 'BRAM', status: 'programado' });
  return f;
}
async function abrirDia(iso) {
  const { error } = await C.sb.from('servicos').upsert(fixosDoDia(iso), { onConflict: 'data,auto', ignoreDuplicates: true });
  if (error) return C.toast(error.message);
  C.toast('Serviços do dia abertos'); telaServicos();
}
async function mudarSituacao(nova) {
  const { R, sb } = C;
  const dia = V.dia, atual = sitDia(dia);
  let local = null;
  if (nova !== 'fora') {
    local = prompt(`${SIT[nova]} onde? (opcional)`, atual.tipo === nova ? (atual.local || '') : '');
    if (local === null) return;
    local = local.trim() || null;
  }
  const antes = sitDia(R.iso(R.addDias(R.d(dia), -1)));
  if (dia <= R.iso(R.hoje()) && antes.tipo === nova && (antes.local || null) === local) await sb.from('situacoes').delete().eq('data', dia);   // igual ao dia anterior: só herda
  else { const { error } = await sb.from('situacoes').upsert({ data: dia, tipo: nova, local }); if (error) return C.toast(error.message); }
  await carregarEstadias();
  if (nova === 'fora') await sb.from('servicos').delete().gte('data', R.iso(R.hoje())).gte('data', dia).eq('auto', 'carga').eq('status', 'programado');
  else if (nova === 'Fundeio' || nova === 'Porto') {   // dia já aberto: entra a movimentação de carga
    const { data: aberto } = await sb.from('servicos').select('id').eq('data', dia).eq('auto', 'limpeza').limit(1);
    if (aberto?.length) await sb.from('servicos').upsert(fixosDoDia(dia), { onConflict: 'data,auto', ignoreDuplicates: true });
  }
  C.toast(dia > R.iso(R.hoje()) ? `${SIT[nova]} em ${R.br(R.d(dia), false)}` : `${SIT[nova]} a partir de ${R.br(R.d(dia), false)}`);
  telaServicos();
}
async function servicosEntre(de, ate) {
  const { data } = await C.sb.from('servicos').select('*, servico_fotos(id,caminho)').gte('data', de).lte('data', ate).order('data').order('id');
  return data || [];
}

function htmlMes(sel, lista) {
  const { R } = C;
  const m0 = new Date(sel.getFullYear(), sel.getMonth(), 1), nd = new Date(sel.getFullYear(), sel.getMonth() + 1, 0).getDate();
  const cel = []; for (let i = 0; i < m0.getDay(); i++) cel.push('<div></div>');
  for (let d = 1; d <= nd; d++) {
    const dt = new Date(sel.getFullYear(), sel.getMonth(), d), i = R.iso(dt), kk = visual(i), c = corDe(kk);
    const ss = lista.filter(x => x.data === i && x.status !== 'cancelado'), ok = ss.filter(x => x.status === 'concluido').length;
    cel.push(`<button class="mdia ${i === V.dia ? 'on' : ''}" data-mdia="${i}" style="background:${c.bg};color:${c.fg};${kk === 'indef' ? 'border:1.5px dashed #D5DAE0' : ''}">${ICS[kk](c.fg)}<b>${d}</b><span>${ss.length ? ok + '/' + ss.length : ''}</span></button>`);
  }
  return `<div class="mes-t">${R.MESES[sel.getMonth()]} ${sel.getFullYear()}</div><div class="mesg">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => `<div class="h">${x}</div>`).join('')}${cel.join('')}</div>`;
}

// ---------- tela principal ----------
export async function telaServicos() {
  const { R, esc } = C;
  V.dia ||= R.iso(R.hoje());
  const sel = R.d(V.dia);
  const ini = R.addDias(sel, -3), fim = R.addDias(sel, 3);
  await carregarEstadias();
  const todos = await servicosEntre(R.iso(R.addDias(sel, -1)), R.iso(fim));
  let doMes = [];
  if (V.mesAberto) { const m0 = new Date(sel.getFullYear(), sel.getMonth(), 1), m1 = new Date(sel.getFullYear(), sel.getMonth() + 1, 0); doMes = await servicosEntre(R.iso(m0), R.iso(m1)); }
  const indicados = await C.indicados().catch(() => []);
  const { data: progr } = await C.sb.from('servicos').select('titulo,data').like('titulo', 'Renovação:%');
  const jaProg = Object.fromEntries((progr || []).map(p => [p.titulo, p.data]));
  const { data: segs } = await C.sb.from('itens_seguranca').select('id').limit(1);
  const temSeg = !!(segs && segs.length);
  const doIntervalo = todos.filter(s => s.data >= R.iso(ini));
  V.servicos = todos.filter(s => s.data === V.dia).sort((a, b) => ORDEM[a.status] - ORDEM[b.status]);
  const ontem = R.iso(R.addDias(sel, -1));
  const pendOntem = todos.filter(s => s.data === ontem && (s.status === 'programado' || s.status === 'andamento'));
  const hojeIso = R.iso(R.hoje());
  const est = estadiaDoDia(V.dia);
  const sitSel = situacao(V.dia);
  const dias = Array.from({ length: 7 }, (_, i) => R.addDias(ini, i));
  const podeAbrir = C.aBordo(V.dia) && V.dia <= hojeIso && sitSel !== 'indef' && !V.servicos.some(s => s.auto === 'limpeza');

  C.app.innerHTML = `<div class="wrap">
  <header class="hdr"><div class="row"><div style="flex:1"><div class="t1">Serviços de bordo</div><div class="t2">Programação diária · BRAM e terceirizadas</div></div>
    <a class="btn sm" style="background:#fff;color:var(--navy)" href="#relatorio">Relatório</a></div>
    <div class="t2" style="margin-top:10px">Situação em ${V.dia === hojeIso ? 'hoje' : R.SEMANA[sel.getDay()] + ' ' + R.br(sel, false)} · vale até a próxima mudança</div>
    ${!C.aBordo(V.dia) ? '<div class="t2" style="margin-top:8px;color:#FFC93C">Dia de folga: sem status nem programação obrigatória.</div>' : ''}
    <div class="sit ${!C.aBordo(V.dia) ? 'hidden' : ''}">${Object.entries(SIT).map(([k, v]) => `<button data-sit="${k}" class="${sitSel === k ? 'on' : ''}" style="${sitSel === k ? `background:${COR_SIT[k].bg};color:${COR_SIT[k].fg}` : ''}">${ICS[k](sitSel === k ? COR_SIT[k].fg : '#B9C6D6')} ${v}</button>`).join('')}</div>
    <div class="t2 ${!C.aBordo(V.dia) ? 'hidden' : ''}" style="margin-top:6px">${sitSel === 'indef' ? 'Dia futuro: a situação é definida quando o dia chegar (ou marque agora, se já souber).' : est ? `${SIT[est.tipo]}${est.local ? ' · ' + esc(est.local) : ''} desde ${R.br(R.d(est.inicio), false)} (dia ${R.difDias(R.d(est.inicio), sel) + 1})${est.tipo === 'Docagem' ? ' · ao abrir o dia: limpeza interna' : ' · ao abrir o dia: limpeza interna e movimentação de carga'}` : 'Fora de barra · ao abrir o dia: limpeza interna'}</div>
  </header>
  <div class="card" style="padding:10px 6px">
    <div style="display:flex;align-items:center;justify-content:space-between;padding:0 6px 6px"><button class="link" id="sem-ant">‹ semana</button>
      <input type="date" id="ir-dia" value="${V.dia}" style="border:1px solid #D5DAE0;border-radius:9px;height:34px;padding:0 6px;max-width:150px"><button class="link" id="sem-prox">semana ›</button></div>
    <div class="dias">${dias.map(dt => {
      const i = R.iso(dt), ss = doIntervalo.filter(s => s.data === i);
      const n = ss.filter(s => s.status !== 'cancelado').length, ok = ss.filter(s => s.status === 'concluido').length;
      const k = visual(i), cs = corDe(k);
      return `<button class="dia sitd ${i === V.dia ? 'on' : ''} ${i === hojeIso ? 'hj' : ''}" data-dia="${i}" style="background:${cs.bg};color:${cs.fg}"><span class="w">${R.SEMANA[dt.getDay()]}</span>${ICS[k](cs.fg)}<span class="n">${dt.getDate()}</span>
        <span class="c">${n ? `${ok}/${n}` : '·'}</span></button>`;
    }).join('')}</div>
    <div class="legenda-sit">${Object.entries({ ...COR_SIT, ...NEUTRO }).map(([k, c]) => `<span><i style="background:${c.bg};${k === 'indef' ? 'border:1px dashed #C8CED6' : ''}">${ICS[k](c.fg)}</i>${c.nome}</span>`).join('')}<button class="link" id="ver-mes" style="padding:0">Ver mês ›</button></div>
    <div id="mes" class="${V.mesAberto ? '' : 'hidden'}">${V.mesAberto ? htmlMes(sel, doMes) : ''}</div>
  </div>
  <div class="sec"><h2>${V.dia === hojeIso ? 'Hoje' : R.SEMANA[sel.getDay()] + ' ' + R.br(sel, false)}</h2><span>${V.servicos.length} serviço(s)</span></div>
  <div class="card">
    ${V.servicos.length ? '' : `<div class="vazio">${podeAbrir ? 'Dia ainda não aberto. Toque em “Abrir serviços do dia” para criar a limpeza interna' + (sitSel === 'Fundeio' || sitSel === 'Porto' ? ' e a movimentação de carga' : '') + '.' : 'Nenhum serviço neste dia.'}</div>`}${V.servicos.map(s => `<a class="item" style="text-decoration:none;color:inherit" href="#servico/${s.id}">
      <span class="dot" style="background:${ST[s.status].cor}"></span>
      <div class="tx"><div class="a" style="${s.status === 'cancelado' ? 'text-decoration:line-through;color:#8A95A3' : ''}">${esc(s.titulo)}</div>
      <div class="b">${esc(s.categoria || '')}${s.categoria ? ' · ' : ''}${esc(quem(s))}${s.servico_fotos?.length ? ' · 📷 ' + s.servico_fotos.length : ''}</div></div>${pill(s.status)}${s.status !== 'cancelado' ? `<button class="ok-btn ${s.status === 'concluido' ? 'on' : ''}" data-ok="${s.id}" title="${s.status === 'concluido' ? 'Desfazer conclusão' : 'Marcar como concluído'}" aria-label="Concluir">✓</button>` : ''}</a>`).join('')}
    <div class="item" style="gap:8px;flex-wrap:wrap">${podeAbrir ? `<button class="btn sm" id="abrir-dia">Abrir serviços do dia</button>` : ''}<a class="btn red sm" href="#servico/novo">+ Serviço</a>${C.aBordo(V.dia) && sitSel !== 'indef' ? `<button class="btn ghost sm" id="residuo">♻️ Descarte de resíduo</button>` : ''}
      ${pendOntem.length ? `<button class="btn ghost sm" id="trazer">Trazer ${pendOntem.length} pendente(s) do dia anterior</button>` : ''}
      <a class="btn ghost sm" href="#ata">Ata do dia</a></div>
  </div>
  <div class="sec"><h2>Serviços indicados</h2><span>vencem em até 3 meses</span></div>
  <div class="card">
    ${indicados.length ? indicados.map((x, i) => i >= 8 && !V.verTodosInd ? '' : (() => { const t = 'Renovação: ' + x.titulo; const pd = jaProg[t]; return `<div class="item"><span class="pill ${x.dias < 0 ? 'v' : 'a'}">${x.dias < 0 ? 'venceu' : 'vence'} ${R.br(x.validade, false)}</span>
      <div class="tx"><div class="a" style="font-size:13px">${esc(x.titulo)}</div><div class="b">${esc(x.origem)}${x.detalhe ? ' · ' + esc(x.detalhe) : ''}</div></div>
      ${pd ? `<span class="muted">programado ${R.br(R.d(pd), false)}</span>` : `<button class="btn sm ghost" data-ind="${i}">Programar</button>`}</div>`; })()).join('') + (indicados.length > 8 && !V.verTodosInd ? `<button class="link" style="padding:10px 14px" id="ver-ind">Ver todos (${indicados.length})</button>` : '') : '<div class="vazio">Nada vencendo nos próximos 3 meses.</div>'}
    <div class="muted" style="padding:8px 14px 12px">Fontes: certificados da embarcação (resumo geral) e planilha de segurança e salvatagem${temSeg ? '' : ' · aguardando as planilhas'}.</div>
  </div>
  <div style="height:16px"></div></div>`;

  const ir = i => { V.dia = i; telaServicos(); };
  C.app.querySelectorAll('[data-dia]').forEach(b => b.onclick = () => ir(b.dataset.dia));
  document.getElementById('ir-dia').onchange = e => e.target.value && ir(e.target.value);
  document.getElementById('sem-ant').onclick = () => ir(R.iso(R.addDias(sel, -7)));
  document.getElementById('sem-prox').onclick = () => ir(R.iso(R.addDias(sel, 7)));
  const rz = document.getElementById('residuo');
  if (rz) rz.onclick = async () => {   // fora de barra: orgânico ao mar (foto do bandalho); fundeado/atracado: para terra (MRM em foto ou PDF)
    const mar = sitSel === 'fora';
    const { data, error } = await C.sb.from('servicos').insert({ data: V.dia, titulo: mar ? 'Descarte de resíduo orgânico ao mar' : 'Descarte de resíduos para estação em terra (MRM)', categoria: 'Descarte de resíduos', executor: 'BRAM', status: 'concluido', obs: mar ? 'Posições GPS e quantidade na foto do bandalho' : 'MRMs anexados' }).select('id').single();
    if (error) return C.toast(error.message);
    C.toast(mar ? 'Anexe a foto do bandalho' : 'Anexe os MRMs (foto ou PDF)'); location.hash = 'servico/' + data.id;
  };
  const ab = document.getElementById('abrir-dia'); if (ab) ab.onclick = () => { ab.disabled = true; abrirDia(V.dia); };
  const t = document.getElementById('trazer');
  if (t) t.onclick = async () => {
    const novos = pendOntem.map(s => ({ data: V.dia, titulo: s.titulo, categoria: s.categoria, executor: s.executor, empresa: s.empresa, status: s.status, obs: s.obs, grupo: s.grupo }));
    const { error } = await C.sb.from('servicos').insert(novos);
    if (error) return C.toast(error.message);
    C.toast(`${novos.length} serviço(s) trazido(s) para este dia`); telaServicos();
  };
  document.getElementById('ver-mes').onclick = () => { V.mesAberto = !V.mesAberto; telaServicos(); };
  C.app.querySelectorAll('[data-mdia]').forEach(b => b.onclick = () => { V.dia = b.dataset.mdia; telaServicos(); });
  const vi = document.getElementById('ver-ind'); if (vi) vi.onclick = () => { V.verTodosInd = true; telaServicos(); };
  C.app.querySelectorAll('[data-ok]').forEach(b => b.onclick = async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const sv = V.servicos.find(x => String(x.id) === b.dataset.ok);
    const novo = sv.status === 'concluido' ? 'programado' : 'concluido';
    b.disabled = true;
    const { error } = await C.sb.from('servicos').update({ status: novo }).eq('id', sv.id);
    if (error) { b.disabled = false; return C.toast(error.message); }
    C.toast(novo === 'concluido' ? 'Concluído ✓' : 'Voltou para programado'); telaServicos();
  });
  C.app.querySelectorAll('[data-sit]').forEach(b => b.onclick = () => mudarSituacao(b.dataset.sit));
  C.app.querySelectorAll('[data-ind]').forEach(b => b.onclick = async () => {
    const x = indicados[+b.dataset.ind];
    const { error } = await C.sb.from('servicos').insert({ data: V.dia, titulo: 'Renovação: ' + x.titulo, categoria: 'Certificação', executor: x.executor || 'BRAM', status: 'programado', obs: `${x.origem} · vence ${R.br(x.validade)}${x.detalhe ? ' · ' + x.detalhe : ''}` });
    if (error) return C.toast(error.message);
    C.toast('Programado para ' + R.br(sel, false)); telaServicos();
  });
}

// ---------- editor ----------
async function reduzirFoto(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));   // dá para ler as posições do bandalho
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise(r => cv.toBlob(r, 'image/jpeg', 0.8));
}
async function urlsFotos(fotos) {
  if (!fotos?.length) return {};
  const { data } = await C.sb.storage.from('servicos').createSignedUrls(fotos.map(f => f.caminho), 3600);
  return Object.fromEntries((data || []).map((d, i) => [fotos[i].id, d.signedUrl]));
}

export async function telaServico(id) {
  const { R, esc, sb } = C;
  let s = { data: V.dia || R.iso(R.hoje()), titulo: '', categoria: '', executor: 'BRAM', empresa: '', status: 'programado', obs: '', servico_fotos: [] };
  if (id !== 'novo') {
    const { data } = await sb.from('servicos').select('*, servico_fotos(id,caminho)').eq('id', id).maybeSingle();
    if (!data) { location.hash = 'servicos'; return; }
    s = data;
  }
  const { data: emp } = await sb.from('servicos').select('empresa').not('empresa', 'is', null).limit(300);
  const empresas = [...new Set((emp || []).map(e => e.empresa).filter(Boolean))];
  const urls = await urlsFotos(s.servico_fotos);
  const novo = id === 'novo';

  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#servicos">‹ Serviços</a><div class="t1" style="margin-top:6px">${novo ? 'Novo serviço' : 'Serviço'}</div></header>
  <div class="card"><div class="form">
    <label>Serviço</label><input id="s-tit" value="${esc(s.titulo)}" placeholder="Ex.: Pintura do convés de popa">
    <label>Categoria</label><div class="chips">${CATEGORIAS.map(c => `<button class="chip ${s.categoria === c ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('')}</div>
    <label>Quem executa</label><div class="seg" style="margin:0"><button data-ex="BRAM" class="${s.executor === 'BRAM' ? 'on' : ''}">BRAM (próprio barco)</button><button data-ex="Terceirizada" class="${s.executor === 'Terceirizada' ? 'on' : ''}">Terceirizada</button></div>
    <div id="emp-box" class="${s.executor === 'Terceirizada' ? '' : 'hidden'}"><label>Nome da terceirizada</label><input id="s-emp" list="emps" value="${esc(s.empresa || '')}"><datalist id="emps">${empresas.map(e => `<option value="${esc(e)}">`).join('')}</datalist></div>
    <label>Status</label><div class="stbtn">${Object.entries(ST).map(([k, v]) => `<button data-st="${k}" class="${s.status === k ? 'on' : ''}" style="--c:${v.cor};--b:${v.bg}">${v.nome}</button>`).join('')}</div>
    <label>Data</label><input type="date" id="s-data" value="${s.data}">
    ${novo ? `<label>Repetir</label><select id="s-rep"><option value="0">Não repetir</option><option value="1">Todo dia</option><option value="7">Toda semana</option></select>
      <div id="rep-box" class="hidden"><label>Até</label><input type="date" id="s-ate"></div>` : ''}
    <label>Observações</label><textarea id="s-obs" placeholder="Opcional">${esc(s.obs || '')}</textarea>
    ${novo ? '' : `<label>Fotos e arquivos</label><div class="fotos">${(s.servico_fotos || []).map(f => `<div class="ft">${/\.pdf$/i.test(f.caminho) ? `<a href="${urls[f.id] || '#'}" target="_blank" rel="noopener" class="ft-pdf">📄<span>PDF</span></a>` : `<a href="${urls[f.id] || '#'}" target="_blank" rel="noopener"><img src="${urls[f.id] || ''}" alt=""></a>`}<button data-delfoto="${f.id}" data-cam="${esc(f.caminho)}">✕</button></div>`).join('')}
      <label class="ft add">📷<span>Câmera</span><input type="file" accept="image/*" capture="environment" id="s-cam" hidden></label>
      <button type="button" class="ft add" id="s-scan">🧾<span>Escanear</span></button>
      <label class="ft add">🖼️<span>Galeria</span><input type="file" accept="image/*" id="s-foto" multiple hidden></label>
      <label class="ft add">📄<span>PDF</span><input type="file" accept="application/pdf" id="s-pdf" multiple hidden></label></div>
      ${s.categoria === 'Descarte de resíduos' ? (/mar/i.test(s.titulo) ? `<label class="btn" style="text-align:center;color:#fff;margin-top:10px">📍 Foto do bandalho → posição e distância<input type="file" accept="image/*" capture="environment" id="s-gps" hidden></label>
        <div class="muted" style="margin-top:6px">A foto fica anexada; depois corte para enquadrar só as coordenadas. A distância até a terra entra nas observações.</div><div id="s-gpsmsg" class="muted"></div>` : `<div class="muted" style="margin-top:6px">Descarte para terra: use <b>Escanear</b> para os MRMs (vira um PDF).</div>`) : ''}`}
    <button class="btn red" id="s-salvar">${novo ? 'Adicionar' : 'Salvar'}</button>
    ${novo ? '<div class="muted">Depois de adicionar, abra o serviço para anexar fotos.</div>' : '<button class="btn ghost" id="s-apagar">Apagar serviço</button>'}
  </div></div><div style="height:16px"></div></div>`;

  let categoria = s.categoria, executor = s.executor, status = s.status;
  C.app.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { categoria = categoria === b.dataset.cat ? '' : b.dataset.cat; C.app.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('on', x.dataset.cat === categoria)); });
  C.app.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => { executor = b.dataset.ex; C.app.querySelectorAll('[data-ex]').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('emp-box').classList.toggle('hidden', executor !== 'Terceirizada'); });
  C.app.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { status = b.dataset.st; C.app.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x === b)); });
  const rep = document.getElementById('s-rep');
  if (rep) rep.onchange = () => document.getElementById('rep-box').classList.toggle('hidden', rep.value === '0');

  document.getElementById('s-salvar').onclick = async () => {
    const reg = { titulo: document.getElementById('s-tit').value.trim(), categoria: categoria || null, executor, empresa: executor === 'Terceirizada' ? (document.getElementById('s-emp').value.trim() || null) : null, status, obs: document.getElementById('s-obs').value.trim() || null, data: document.getElementById('s-data').value, atualizado_em: new Date().toISOString() };
    if (!reg.titulo) return C.toast('Escreva o serviço');
    if (!reg.data) return C.toast('Escolha a data');
    if (novo) {
      const passo = +(rep?.value || 0), ate = document.getElementById('s-ate')?.value;
      const linhas = [{ ...reg }];
      if (passo && ate) {
        const grupo = crypto.randomUUID(); linhas[0].grupo = grupo;
        for (let d = R.addDias(R.d(reg.data), passo); d <= R.d(ate) && linhas.length < 120; d = R.addDias(d, passo)) linhas.push({ ...reg, data: R.iso(d), status: 'programado', grupo });
      }
      const { error } = await sb.from('servicos').insert(linhas);
      if (error) return C.toast(error.message);
      C.toast(linhas.length > 1 ? `${linhas.length} dias programados` : 'Serviço adicionado');
    } else {
      const { error } = await sb.from('servicos').update(reg).eq('id', s.id);
      if (error) return C.toast(error.message);
      C.toast('Salvo');
    }
    V.dia = reg.data; location.hash = 'servicos';
  };
  const ap = document.getElementById('s-apagar');
  if (ap) ap.onclick = async () => {
    if (!confirm('Apagar este serviço e as fotos dele?')) return;
    if (s.servico_fotos?.length) await sb.storage.from('servicos').remove(s.servico_fotos.map(f => f.caminho));
    await sb.from('servicos').delete().eq('id', s.id);
    location.hash = 'servicos';
  };
  const enviarPdf = async f => {
    const cam = `${s.id}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.pdf`;
    const up = await sb.storage.from('servicos').upload(cam, f, { contentType: 'application/pdf' });
    if (up.error) { C.toast(up.error.message); return false; }
    await sb.from('servico_fotos').insert({ servico_id: s.id, caminho: cam }); return true;
  };
  const sc = document.getElementById('s-scan');
  if (sc) sc.onclick = () => SC.abrirScanner(async arq => { C.toast('Enviando…'); if (await enviarPdf(arq)) telaServico(s.id); }, { esc: C.esc, toast: C.toast });
  const inp = document.getElementById('s-foto'), icam = document.getElementById('s-cam');
  if (icam) icam.onchange = () => { inp.onchange.call(null, icam.files); };
  if (inp) inp.onchange = async (lista) => {
    C.toast('Enviando foto(s)…');
    for (const f of (lista instanceof FileList ? lista : inp.files)) {
      const blob = await reduzirFoto(f);
      const cam = `${s.id}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
      const up = await sb.storage.from('servicos').upload(cam, blob, { contentType: 'image/jpeg' });
      if (up.error) { C.toast(up.error.message); return; }
      await sb.from('servico_fotos').insert({ servico_id: s.id, caminho: cam });
    }
    telaServico(s.id);
  };
  const igps = document.getElementById('s-gps');
  if (igps) igps.onchange = async () => {   // descarte ao mar: anexa a foto do bandalho, lê a posição no recorte e calcula a distância
    const f = igps.files[0]; if (!f) return;
    const msg = t => { const el = document.getElementById('s-gpsmsg'); if (el) el.textContent = t; };
    try {
      msg('Anexando a foto…');
      const blob = await reduzirFoto(f);
      const cam = `${s.id}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
      const up = await sb.storage.from('servicos').upload(cam, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error;
      await sb.from('servico_fotos').insert({ servico_id: s.id, caminho: cam });
      const r = await DS.lerPosicoesDaFoto(f, 'servicos', `${s.id}/gps`, msg);
      if (!r) return telaServico(s.id);
      if (!r.posicoes.length) { C.toast('Não consegui ler a posição — a foto ficou anexada'); return telaServico(s.id); }
      const linhas = [];
      for (const p of r.posicoes) { const d = await DS.distanciaTerra(p.lat, p.lon); linhas.push(`📍 ${p.rotulo ? p.rotulo + ': ' : ''}${DS.textoResultado(p, d)}`); }
      const obsAtual = document.getElementById('s-obs')?.value.trim() || s.obs || '';
      const obs = [obsAtual, ...linhas].filter(Boolean).join('\n');
      const { error } = await sb.from('servicos').update({ obs, atualizado_em: new Date().toISOString() }).eq('id', s.id); if (error) throw error;
      C.toast(linhas.length > 1 ? `${linhas.length} posições — confira com a foto` : 'Posição e distância nas observações — confira com a foto');
      telaServico(s.id);
    } catch (e) { msg('Erro: ' + (e.message || e)); }
  };
  const ipdf = document.getElementById('s-pdf');
  if (ipdf) ipdf.onchange = async () => {   // PDF vai como está (ex.: MRM digital)
    C.toast('Enviando PDF(s)…');
    for (const f of ipdf.files) {
      if (f.size > 15 * 1024 * 1024) { C.toast('PDF maior que 15 MB'); continue; }
      if (!await enviarPdf(f)) return;
    }
    telaServico(s.id);
  };
  C.app.querySelectorAll('[data-delfoto]').forEach(b => b.onclick = async () => {
    if (!confirm('Apagar este anexo?')) return;
    await sb.storage.from('servicos').remove([b.dataset.cam]);
    await sb.from('servico_fotos').delete().eq('id', b.dataset.delfoto);
    telaServico(s.id);
  });
}

// ---------- ata do dia ----------
function linhaTxt(s, i) {
  return `${i + 1}. ${s.titulo}${s.categoria ? ` (${s.categoria})` : ''} – ${quem(s)}${s.obs ? ` – ${s.obs}` : ''}`;
}
export async function telaAta() {
  const { R, esc } = C;
  V.ataDia ||= R.iso(R.hoje());
  const d0 = R.d(V.ataDia), d1 = R.addDias(d0, 1);
  await carregarEstadias();
  const ss = await servicosEntre(V.ataDia, R.iso(d1));
  const dia = ss.filter(s => s.data === V.ataDia), amanha = ss.filter(s => s.data === R.iso(d1) && s.status !== 'cancelado');
  const est = estadiaDoDia(V.ataDia);
  const grupo = (t, l) => l.length ? `${t}\n${l.map(linhaTxt).join('\n')}\n` : '';
  const txt = `ATA DE PREVISIBILIDADE – ${R.br(d0)}
Embarcação: ${C.cfg().embarcacao?.nome || 'Stim Star Brasil'}${est ? `\nSituação: ${est.tipo === 'Porto' ? 'atracado' : 'fundeado'}${est.local ? ' em ' + est.local : ''} desde ${R.br(R.d(est.inicio))}` : ''}

SERVIÇOS DE ${R.br(d0, false)}
${grupo('Realizados:', dia.filter(s => s.status === 'concluido'))}${grupo('Em andamento:', dia.filter(s => s.status === 'andamento'))}${grupo('Não iniciados:', dia.filter(s => s.status === 'programado'))}${grupo('Cancelados:', dia.filter(s => s.status === 'cancelado'))}${dia.length ? '' : 'Nenhum serviço registrado.\n'}
PROGRAMAÇÃO PARA ${R.br(d1, false)}
${amanha.length ? amanha.map(linhaTxt).join('\n') : 'Nenhum serviço programado.'}`;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#servicos">‹ Serviços</a><div class="t1" style="margin-top:6px">Ata de previsibilidade</div><div class="t2">Realizados no dia e programação do dia seguinte</div></header>
  <div class="card"><div class="form"><label>Dia da ata</label><input type="date" id="a-dia" value="${V.ataDia}">
  <textarea id="a-txt" style="height:340px;font-size:13px;line-height:1.45">${esc(txt)}</textarea>
  <div style="display:flex;gap:8px"><button class="btn" style="flex:1" id="a-copiar">Copiar</button>${navigator.share ? '<button class="btn ghost" style="flex:1" id="a-enviar">Compartilhar</button>' : ''}</div>
  <div class="muted">Você pode editar o texto antes de copiar.</div></div></div><div style="height:16px"></div></div>`;
  document.getElementById('a-dia').onchange = e => { V.ataDia = e.target.value; telaAta(); };
  document.getElementById('a-copiar').onclick = () => navigator.clipboard.writeText(document.getElementById('a-txt').value).then(() => C.toast('Ata copiada'));
  const en = document.getElementById('a-enviar');
  if (en) en.onclick = () => navigator.share({ text: document.getElementById('a-txt').value }).catch(() => { });
}

// ---------- relatório por período ----------
export async function telaRelatorio() {
  const { R, esc } = C;
  V.relDe ||= R.iso(R.addDias(R.hoje(), -6));
  V.relAte ||= R.iso(R.hoje());
  V.relEx ||= 'todos';
  V.relCat ||= '';
  await carregarEstadias();
  let ss = await servicosEntre(V.relDe, V.relAte);
  if (V.relEx !== 'todos') ss = ss.filter(s => s.executor === V.relEx);
  if (V.relCat) ss = ss.filter(s => (s.categoria || '') === V.relCat);
  const fotos = ss.flatMap(s => s.servico_fotos || []);
  const urls = await urlsFotos(fotos);
  const cont = k => ss.filter(s => s.status === k).length;
  const dias = [...new Set(ss.map(s => s.data))];
  const ests = [];
  for (let d = R.d(V.relDe); d <= R.d(V.relAte); d = R.addDias(d, 1)) {
    const i = R.iso(d), a = C.aBordo(i) ? sitDia(i) : { tipo: 'folga', local: null }, u = ests[ests.length - 1];
    if (a.tipo === 'indef') continue;
    if (u && u.tipo === a.tipo && (u.local || '') === (a.local || '')) u.fim = i; else ests.push({ tipo: a.tipo, local: a.local, inicio: i, fim: i });
  }
  C.app.innerHTML = `<div class="wrap rel"><header class="hdr noprint"><a class="link" style="color:#fff;padding:0" href="#servicos">‹ Serviços</a><div class="t1" style="margin-top:6px">Relatório de serviços</div></header>
  <div class="card noprint"><div class="form">
    <label>De</label><input type="date" id="r-de" value="${V.relDe}">
    <label>Até</label><input type="date" id="r-ate" value="${V.relAte}">
    <div class="seg" style="margin:0">${['todos', 'BRAM', 'Terceirizada'].map(x => `<button data-rex="${x}" class="${V.relEx === x ? 'on' : ''}">${x === 'todos' ? 'Todos' : x}</button>`).join('')}</div>
    <label>Tipo de atividade</label><select id="r-cat"><option value="">Todas</option>${CATEGORIAS.map(c => `<option ${V.relCat === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <button class="btn" id="r-print">Imprimir / salvar em PDF</button></div></div>
  <div class="card pad relcorpo">
    <h2 style="font-size:18px">Relatório de serviços – ${esc(C.cfg().embarcacao?.nome || 'Stim Star Brasil')}</h2>
    <div class="muted" style="margin:4px 0 10px">${R.br(R.d(V.relDe))} a ${R.br(R.d(V.relAte))}${V.relEx !== 'todos' ? ' · ' + V.relEx : ''}${V.relCat ? ' · ' + esc(V.relCat) : ''}</div>
    ${ests.map(e => `<div class="muted"><span class="pill" style="background:${corDe(e.tipo).bg};color:${corDe(e.tipo).fg};display:inline-flex;align-items:center;gap:4px">${ICS[e.tipo](corDe(e.tipo).fg)}${corDe(e.tipo).nome}</span> ${e.local ? esc(e.local) + ' · ' : ''}${R.br(R.d(e.inicio), false)}${e.fim !== e.inicio ? ' a ' + R.br(R.d(e.fim), false) : ''}</div>`).join('')}
    <div class="resumo">${Object.entries(ST).map(([k, v]) => `<div style="background:${v.bg};color:${v.cor}"><b>${cont(k)}</b><span>${v.nome}</span></div>`).join('')}</div>
    ${dias.map(dd => `<h3 class="rel-dia">${R.SEMANA[R.d(dd).getDay()]} ${R.br(R.d(dd))}</h3>
      ${ss.filter(s => s.data === dd).sort((a, b) => ORDEM[a.status] - ORDEM[b.status]).map(s => `<div class="rel-item"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(s.titulo)}</b>${pill(s.status)}</div>
        <div class="muted">${esc(s.categoria || '')}${s.categoria ? ' · ' : ''}${esc(quem(s))}${s.obs ? ' · ' + esc(s.obs) : ''}</div>
        ${s.servico_fotos?.length ? `<div class="rel-fotos">${s.servico_fotos.map(f => `<img src="${urls[f.id] || ''}" alt="">`).join('')}</div>` : ''}</div>`).join('')}`).join('') || '<div class="vazio">Nenhum serviço no período.</div>'}
  </div><div style="height:16px"></div></div>`;
  document.getElementById('r-de').onchange = e => { V.relDe = e.target.value; telaRelatorio(); };
  document.getElementById('r-ate').onchange = e => { V.relAte = e.target.value; telaRelatorio(); };
  C.app.querySelectorAll('[data-rex]').forEach(b => b.onclick = () => { V.relEx = b.dataset.rex; telaRelatorio(); });
  document.getElementById('r-cat').onchange = e => { V.relCat = e.target.value; telaRelatorio(); };
  document.getElementById('r-print').onclick = () => window.print();
}

// resumo para a tela Início
export async function resumoHoje(R) {
  const h = R.iso(R.hoje());
  const { data } = await C.sb.from('servicos').select('status').eq('data', h);
  const l = data || [];
  return { total: l.filter(s => s.status !== 'cancelado').length, feitos: l.filter(s => s.status === 'concluido').length, andamento: l.filter(s => s.status === 'andamento').length };
}
