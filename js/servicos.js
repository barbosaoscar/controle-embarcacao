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
const CATEGORIAS = ['Limpeza interna', 'Baldeação', 'Tratamento e pintura', 'Manutenção', 'Inspeção', 'Movimentação de carga', 'Abastecimento', 'Certificação', 'Outro'];
const SIT = { fora: 'Fora de barra', Fundeio: 'Fundeado', Porto: 'Atracado' };
const V = { dia: null, estadias: [], servicos: [], empresas: [] };

const pill = s => `<span class="pill" style="background:${ST[s].bg};color:${ST[s].cor}">${ST[s].nome}</span>`;
const quem = s => s.executor === 'BRAM' ? 'BRAM' : (s.empresa || 'Terceirizada');

async function carregarEstadias() {
  const { data } = await C.sb.from('estadias').select('*').order('inicio', { ascending: false }).limit(30);
  V.estadias = data || [];
}
function estadiaDoDia(iso) {
  return V.estadias.find(e => e.inicio <= iso && (!e.fim || e.fim >= iso));
}
function situacao(iso) { const e = estadiaDoDia(iso); return e ? e.tipo : 'fora'; }
async function garantirAutos(dias) {
  const { R } = C;
  const hoje = R.iso(R.hoje());
  const novos = [], tirar = [];
  for (const iso of dias) {
    if (iso < hoje || !C.aBordo(iso)) continue;
    novos.push({ data: iso, auto: 'limpeza', titulo: 'Limpeza interna', categoria: 'Limpeza interna', executor: 'BRAM', status: 'programado' });
    if (situacao(iso) !== 'fora') novos.push({ data: iso, auto: 'carga', titulo: 'Movimentação de carga', categoria: 'Movimentação de carga', executor: 'BRAM', status: 'programado' });
    else tirar.push(iso);
  }
  if (novos.length) await C.sb.from('servicos').upsert(novos, { onConflict: 'data,auto', ignoreDuplicates: true });
  for (const iso of tirar) await C.sb.from('servicos').delete().eq('data', iso).eq('auto', 'carga').eq('status', 'programado');
}
async function mudarSituacao(nova) {
  const { R, sb } = C;
  const hoje = R.iso(R.hoje());
  const atual = estadiaDoDia(hoje);
  if (nova === situacao(hoje)) return;
  let local = null;
  if (nova !== 'fora') { local = prompt(`${SIT[nova]} onde? (opcional)`, atual?.local || ''); if (local === null) return; }
  if (atual) {
    if (atual.inicio >= hoje) await sb.from('estadias').delete().eq('id', atual.id);
    else await sb.from('estadias').update({ fim: R.iso(R.addDias(R.hoje(), -1)) }).eq('id', atual.id);
  }
  if (nova !== 'fora') await sb.from('estadias').insert({ tipo: nova, local: local.trim() || null, inicio: hoje });
  else await sb.from('servicos').delete().gte('data', hoje).eq('auto', 'carga').eq('status', 'programado');
  telaServicos();
}
async function servicosEntre(de, ate) {
  const { data } = await C.sb.from('servicos').select('*, servico_fotos(id,caminho)').gte('data', de).lte('data', ate).order('data').order('id');
  return data || [];
}

// ---------- tela principal ----------
export async function telaServicos() {
  const { R, esc } = C;
  V.dia ||= R.iso(R.hoje());
  const sel = R.d(V.dia);
  const ini = R.addDias(sel, -3), fim = R.addDias(sel, 3);
  await carregarEstadias();
  await garantirAutos(Array.from({ length: 7 }, (_, i) => R.iso(R.addDias(ini, i))));
  const todos = await servicosEntre(R.iso(R.addDias(sel, -1)), R.iso(fim));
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
  const est = estadiaDoDia(hojeIso);
  const dias = Array.from({ length: 7 }, (_, i) => R.addDias(ini, i));

  C.app.innerHTML = `<div class="wrap">
  <header class="hdr"><div class="row"><div style="flex:1"><div class="t1">Serviços de bordo</div><div class="t2">Programação diária · BRAM e terceirizadas</div></div>
    <a class="btn sm" style="background:#fff;color:var(--navy)" href="#relatorio">Relatório</a></div>
    <div class="sit">${Object.entries(SIT).map(([k, v]) => `<button data-sit="${k}" class="${situacao(hojeIso) === k ? 'on' : ''}">${k === 'fora' ? '🌊' : '⚓'} ${v}</button>`).join('')}</div>
    <div class="t2" style="margin-top:6px">${est ? `${SIT[est.tipo]}${est.local ? ' · ' + esc(est.local) : ''} desde ${R.br(R.d(est.inicio), false)} (dia ${R.difDias(R.d(est.inicio), R.hoje()) + 1}) · todo dia: limpeza interna e movimentação de carga` : 'Fora de barra · todo dia: limpeza interna'}</div>
  </header>
  <div class="card" style="padding:10px 6px">
    <div style="display:flex;align-items:center;justify-content:space-between;padding:0 6px 6px"><button class="link" id="sem-ant">‹ semana</button>
      <input type="date" id="ir-dia" value="${V.dia}" style="border:1px solid #D5DAE0;border-radius:9px;height:34px;padding:0 6px"><button class="link" id="sem-prox">semana ›</button></div>
    <div class="dias">${dias.map(dt => {
      const i = R.iso(dt), ss = doIntervalo.filter(s => s.data === i);
      const n = ss.filter(s => s.status !== 'cancelado').length, ok = ss.filter(s => s.status === 'concluido').length;
      return `<button class="dia ${i === V.dia ? 'on' : ''} ${i === hojeIso ? 'hj' : ''}" data-dia="${i}"><span class="w">${R.SEMANA[dt.getDay()]}</span><span class="n">${dt.getDate()}</span>
        <span class="c">${n ? `${ok}/${n}` : '·'}</span>${estadiaDoDia(i) ? '<span class="a">⚓</span>' : ''}</button>`;
    }).join('')}</div>
  </div>
  <div class="sec"><h2>${V.dia === hojeIso ? 'Hoje' : R.SEMANA[sel.getDay()] + ' ' + R.br(sel, false)}</h2><span>${V.servicos.length} serviço(s)</span></div>
  <div class="card">
    ${V.servicos.map(s => `<a class="item" style="text-decoration:none;color:inherit" href="#servico/${s.id}">
      <span class="dot" style="background:${ST[s.status].cor}"></span>
      <div class="tx"><div class="a" style="${s.status === 'cancelado' ? 'text-decoration:line-through;color:#8A95A3' : ''}">${esc(s.titulo)}</div>
      <div class="b">${esc(s.categoria || '')}${s.categoria ? ' · ' : ''}${esc(quem(s))}${s.servico_fotos?.length ? ' · 📷 ' + s.servico_fotos.length : ''}</div></div>${pill(s.status)}</a>`).join('') || '<div class="vazio">Nenhum serviço neste dia.</div>'}
    <div class="item" style="gap:8px;flex-wrap:wrap"><a class="btn red sm" href="#servico/novo">+ Serviço</a>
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
  const t = document.getElementById('trazer');
  if (t) t.onclick = async () => {
    const novos = pendOntem.map(s => ({ data: V.dia, titulo: s.titulo, categoria: s.categoria, executor: s.executor, empresa: s.empresa, status: s.status, obs: s.obs, grupo: s.grupo }));
    const { error } = await C.sb.from('servicos').insert(novos);
    if (error) return C.toast(error.message);
    C.toast(`${novos.length} serviço(s) trazido(s) para este dia`); telaServicos();
  };
  const vi = document.getElementById('ver-ind'); if (vi) vi.onclick = () => { V.verTodosInd = true; telaServicos(); };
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
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise(r => cv.toBlob(r, 'image/jpeg', 0.72));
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
    ${novo ? '' : `<label>Fotos</label><div class="fotos">${(s.servico_fotos || []).map(f => `<div class="ft"><img src="${urls[f.id] || ''}" alt=""><button data-delfoto="${f.id}" data-cam="${esc(f.caminho)}">✕</button></div>`).join('')}
      <label class="ft add">📷<span>Adicionar</span><input type="file" accept="image/*" id="s-foto" multiple hidden></label></div>`}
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
  const inp = document.getElementById('s-foto');
  if (inp) inp.onchange = async () => {
    C.toast('Enviando foto(s)…');
    for (const f of inp.files) {
      const blob = await reduzirFoto(f);
      const cam = `${s.id}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
      const up = await sb.storage.from('servicos').upload(cam, blob, { contentType: 'image/jpeg' });
      if (up.error) { C.toast(up.error.message); return; }
      await sb.from('servico_fotos').insert({ servico_id: s.id, caminho: cam });
    }
    telaServico(s.id);
  };
  C.app.querySelectorAll('[data-delfoto]').forEach(b => b.onclick = async () => {
    if (!confirm('Apagar esta foto?')) return;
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
  await carregarEstadias();
  let ss = await servicosEntre(V.relDe, V.relAte);
  if (V.relEx !== 'todos') ss = ss.filter(s => s.executor === V.relEx);
  const fotos = ss.flatMap(s => s.servico_fotos || []);
  const urls = await urlsFotos(fotos);
  const cont = k => ss.filter(s => s.status === k).length;
  const dias = [...new Set(ss.map(s => s.data))];
  const ests = V.estadias.filter(e => e.inicio <= V.relAte && (!e.fim || e.fim >= V.relDe));
  C.app.innerHTML = `<div class="wrap rel"><header class="hdr noprint"><a class="link" style="color:#fff;padding:0" href="#servicos">‹ Serviços</a><div class="t1" style="margin-top:6px">Relatório de serviços</div></header>
  <div class="card noprint"><div class="form">
    <div style="display:flex;gap:8px"><div style="flex:1"><label>De</label><input type="date" id="r-de" value="${V.relDe}"></div><div style="flex:1"><label>Até</label><input type="date" id="r-ate" value="${V.relAte}"></div></div>
    <div class="seg" style="margin:0">${['todos', 'BRAM', 'Terceirizada'].map(x => `<button data-rex="${x}" class="${V.relEx === x ? 'on' : ''}">${x === 'todos' ? 'Todos' : x}</button>`).join('')}</div>
    <button class="btn" id="r-print">Imprimir / salvar em PDF</button></div></div>
  <div class="card pad relcorpo">
    <h2 style="font-size:18px">Relatório de serviços – ${esc(C.cfg().embarcacao?.nome || 'Stim Star Brasil')}</h2>
    <div class="muted" style="margin:4px 0 10px">${R.br(R.d(V.relDe))} a ${R.br(R.d(V.relAte))}${V.relEx !== 'todos' ? ' · ' + V.relEx : ''}</div>
    ${ests.map(e => `<div class="muted">⚓ ${e.tipo}${e.local ? ' · ' + esc(e.local) : ''}: ${R.br(R.d(e.inicio))}${e.fim ? ' a ' + R.br(R.d(e.fim)) : ' (em andamento)'}</div>`).join('')}
    <div class="resumo">${Object.entries(ST).map(([k, v]) => `<div style="background:${v.bg};color:${v.cor}"><b>${cont(k)}</b><span>${v.nome}</span></div>`).join('')}</div>
    ${dias.map(dd => `<h3 class="rel-dia">${R.SEMANA[R.d(dd).getDay()]} ${R.br(R.d(dd))}</h3>
      ${ss.filter(s => s.data === dd).sort((a, b) => ORDEM[a.status] - ORDEM[b.status]).map(s => `<div class="rel-item"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(s.titulo)}</b>${pill(s.status)}</div>
        <div class="muted">${esc(s.categoria || '')}${s.categoria ? ' · ' : ''}${esc(quem(s))}${s.obs ? ' · ' + esc(s.obs) : ''}</div>
        ${s.servico_fotos?.length ? `<div class="rel-fotos">${s.servico_fotos.map(f => `<img src="${urls[f.id] || ''}" alt="">`).join('')}</div>` : ''}</div>`).join('')}`).join('') || '<div class="vazio">Nenhum serviço no período.</div>'}
  </div><div style="height:16px"></div></div>`;
  document.getElementById('r-de').onchange = e => { V.relDe = e.target.value; telaRelatorio(); };
  document.getElementById('r-ate').onchange = e => { V.relAte = e.target.value; telaRelatorio(); };
  C.app.querySelectorAll('[data-rex]').forEach(b => b.onclick = () => { V.relEx = b.dataset.rex; telaRelatorio(); });
  document.getElementById('r-print').onclick = () => window.print();
}

// resumo para a tela Início
export async function resumoHoje(R) {
  const h = R.iso(R.hoje());
  const { data } = await C.sb.from('servicos').select('status').eq('data', h);
  const l = data || [];
  return { total: l.filter(s => s.status !== 'cancelado').length, feitos: l.filter(s => s.status === 'concluido').length, andamento: l.filter(s => s.status === 'andamento').length };
}
