// Notícias offshore: IMCA Safety Flashes, IMO (SOLAS/MSC), Marinha do Brasil (DPC/NORMAM) e Nautical Institute (MARS).
// Coletadas todo dia pelo GitHub e classificadas pela IA para a realidade do navio (relevância, resumo, ação a bordo).
let C;   // { sb, R, esc, toast, app }
export function initNoticias(ctx) { C = ctx; }

const REL = { 3: { nome: 'Ação a bordo', cor: 'var(--red2)', ic: '🔴' }, 2: { nome: 'Avaliar', cor: '#E09A00', ic: '🟠' }, 1: { nome: 'Informativo', cor: '#2F7FD8', ic: '🔵' }, 0: { nome: 'Não se aplica', cor: '#8A94A3', ic: '⚪' } };
let filtro = 'importantes';

// para o aviso do Início: importantes ainda não avaliadas
export async function pendentesImportantes() {
  const { count } = await C.sb.from('noticias').select('id', { count: 'exact', head: true }).eq('status', 'novo').gte('relevancia', 2);
  return count || 0;
}

export async function telaNoticias() {
  const { sb, R, esc, toast } = C;
  let q = sb.from('noticias').select('id,fonte,url,titulo,publicado,classificado,relevancia,categoria,titulo_pt,resumo,acao,vigencia,status,nota,avaliado_em,criado_em')
    .order('publicado', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(150);
  if (filtro === 'importantes') q = q.eq('status', 'novo').gte('relevancia', 2);
  else if (filtro === 'novas') q = q.eq('status', 'novo');
  else if (filtro === 'avaliadas') q = q.eq('status', 'avaliado');
  else if (filtro === 'arquivadas') q = q.eq('status', 'arquivado');
  const { data, error } = await q;
  const lista = data || [];
  const chip = (id, nm) => `<button class="chip ${filtro === id ? 'on' : ''}" data-f="${id}">${nm}</button>`;
  const card = n => {
    const r = REL[n.classificado ? n.relevancia ?? 1 : 1];
    return `<div class="card not-card" style="border-left:4px solid ${n.classificado ? r.cor : '#ccd'}">
      <div class="not-top"><span class="pill n">${esc(n.fonte)}</span>${n.categoria ? `<span class="pill">${esc(n.categoria)}</span>` : ''}<span class="muted" style="margin-left:auto;font-size:12px">${n.publicado ? R.br(R.d(n.publicado)) : ''}</span></div>
      <div class="not-tit">${esc(n.titulo_pt || n.titulo)}</div>
      ${n.titulo_pt ? `<div class="muted" style="font-size:12px">${esc(n.titulo)}</div>` : ''}
      ${n.classificado ? `<div class="not-rel" style="color:${r.cor}">${r.ic} ${r.nome}</div>` : '<div class="muted">⏳ aguardando a IA classificar</div>'}
      ${n.resumo ? `<div class="not-res">${esc(n.resumo)}</div>` : ''}
      ${n.acao ? `<div class="not-acao"><b>A bordo:</b> ${esc(n.acao)}</div>` : ''}
      ${n.vigencia ? `<div class="muted" style="font-size:13px">📆 ${esc(n.vigencia)}</div>` : ''}
      ${n.nota ? `<div class="not-nota">📝 ${esc(n.nota)}${n.avaliado_em ? ` <span class="muted">· ${R.br(new Date(n.avaliado_em))}</span>` : ''}</div>` : ''}
      <div class="not-bts"><a class="btn sm ghost" href="${esc(n.url)}" target="_blank" rel="noopener">Abrir original ↗</a>
        ${n.status !== 'avaliado' ? `<button class="btn sm" data-av="${n.id}">✓ Avaliado</button>` : `<button class="btn sm ghost" data-reab="${n.id}">Reabrir</button>`}
        ${n.status !== 'arquivado' ? `<button class="btn sm ghost" data-arq="${n.id}">Arquivar</button>` : ''}</div></div>`;
  };
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">📰 Notícias offshore</div><div class="t2">IMCA · IMO/SOLAS · Marinha (DPC/NORMAM) · Nautical Institute — filtradas para a Stim Star</div></header>
    <div class="chips">${chip('importantes', 'Importantes')}${chip('novas', 'Novas')}${chip('avaliadas', 'Avaliadas')}${chip('arquivadas', 'Arquivadas')}${chip('todas', 'Todas')}</div>
    ${error ? `<div class="vazio">Erro: ${esc(error.message)}</div>` : lista.length ? lista.map(card).join('') : `<div class="vazio">${filtro === 'importantes' ? 'Nada importante pendente. 👍' : 'Nenhuma notícia aqui.'}</div>`}
    <div class="muted" style="text-align:center;padding:12px">Atualiza sozinho todo dia de manhã.</div><div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; telaNoticias(); });
  const upd = async (id, campos, msg) => { const { error } = await sb.from('noticias').update(campos).eq('id', id); if (error) return toast(error.message); toast(msg); telaNoticias(); };
  C.app.querySelectorAll('[data-av]').forEach(b => b.onclick = () => {
    const nota = prompt('Avaliado. Quer anotar o que foi feito/verificado? (opcional)', '');
    if (nota === null) return;
    upd(+b.dataset.av, { status: 'avaliado', nota: nota.trim() || null, avaliado_em: new Date().toISOString() }, 'Marcada como avaliada');
  });
  C.app.querySelectorAll('[data-reab]').forEach(b => b.onclick = () => upd(+b.dataset.reab, { status: 'novo' }, 'Reaberta'));
  C.app.querySelectorAll('[data-arq]').forEach(b => b.onclick = () => upd(+b.dataset.arq, { status: 'arquivado' }, 'Arquivada'));
}
