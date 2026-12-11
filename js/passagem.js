// Passagem de serviço: junta sozinho o que a próxima turma precisa saber — validades vencidas ou que vencem
// até 60 dias depois do desembarque (salvatagem e certificados do barco), rotinas em aberto, lembretes,
// formulários mensais feitos e notícias importantes — com as SUAS observações em cada item.
let C;   // { sb, R, esc, toast, app, S, ocorrencias, lembretes }
export function initPassagem(ctx) { C = ctx; }

const mesAno = iso => { const [a, m] = iso.split('-'); return `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+m - 1]}/${a}`; };
export const chaveSeg = g => `seg:${g.aba}|${g.tipo}|${g.validade.slice(0, 7)}`;
export const chaveNavio = i => `navio:${i.item}|${i.validade}`;

export async function lerObs() {
  const { data } = await C.sb.from('passagem_obs').select('chave,texto');
  return Object.fromEntries((data || []).map(o => [o.chave, o.texto]));
}
// janela para escrever/editar a observação de um item (vazia apaga)
export async function editarObs(chave, titulo, atual) {
  const t = prompt(`Observação para a passagem de serviço:\n${titulo}`, atual || '');
  if (t === null) return null;
  const r = t.trim() ? await C.sb.from('passagem_obs').upsert({ chave, texto: t.trim(), atualizado_em: new Date().toISOString() })
    : await C.sb.from('passagem_obs').delete().eq('chave', chave);
  if (r.error) { C.toast(r.error.message); return null; }
  C.toast(t.trim() ? 'Observação salva' : 'Observação apagada');
  return t.trim();
}

async function montar() {
  const { sb, R, S } = C;
  const { atual, occ } = C.ocorrencias();
  const hoje = R.iso(R.hoje());
  const fim = atual ? R.iso(atual.fim) : hoje;
  const horiz = R.iso(R.addDias(R.d(fim), 60));
  const [seg, nav, obs, nt] = await Promise.all([
    sb.from('seg_validades').select('aba,item,tipo,validade').lte('validade', horiz).order('validade'),
    sb.from('itens_seguranca').select('categoria,item,local,validade,obs').eq('origem', 'embarcacao').not('validade', 'is', null).lte('validade', horiz).order('validade'),
    lerObs(),
    sb.from('noticias').select('titulo,titulo_pt,acao,relevancia').eq('status', 'novo').gte('relevancia', 2).order('relevancia', { ascending: false }).limit(10),
  ]);
  const grupos = {};
  (seg.data || []).forEach(x => { const k = chaveSeg(x); (grupos[k] ||= { chave: k, aba: x.aba, tipo: x.tipo, validade: x.validade, itens: [] }).itens.push(x.item); });
  const curto = s => String(s || '').split(' / ')[0].replace(/^[\d.]+\s*/, '');
  return {
    atual, fim, horiz, hoje,
    seg: Object.values(grupos).sort((a, b) => a.validade.localeCompare(b.validade)),
    navio: (nav.data || []).map(i => ({ ...i, chave: chaveNavio(i), nome: curto(i.item) })),
    obs,
    pend: occ.filter(o => !o.feito && o.data <= R.hoje()).map(o => ({ titulo: o.titulo, data: R.iso(o.data) })),
    lemb: C.lembretes().filter(l => !l.feito),
    mensais: R.ROTINAS.filter(r => r.grupo === 'Formulários mensais').map(r => {
      const k = [...S.feitos].find(f => f.startsWith(r.id + '@') && f.split('@')[1] >= (atual ? R.iso(atual.inicio) : hoje).slice(0, 8) + '01');
      return { titulo: r.titulo.replace(/^Formulário mensal – /, ''), feito: k ? (S.feitoEm[k] || k.split('@')[1]) : null };
    }),
    noticias: nt.data || [],
  };
}

function texto(d) {
  const { R } = C;
  const L = [];
  L.push(`PASSAGEM DE SERVIÇO – IMEDIATO – ${R.br(R.d(d.hoje))}`);
  if (d.atual) L.push(`Embarque ${R.br(d.atual.inicio)} a ${R.br(d.atual.fim)}`);
  L.push('', `VALIDADES (vencidas ou até ${R.br(R.d(d.horiz))})`);
  if (!d.seg.length && !d.navio.length) L.push('• Nada vencendo.');
  d.navio.forEach(i => L.push(`• ${i.validade < d.hoje ? 'VENCIDO' : 'Vence'} ${R.br(R.d(i.validade))} – ${i.nome}${i.local && i.local !== 'Stim Star Brasil' ? ' (' + i.local + ')' : ''}${d.obs[i.chave] ? `\n   Obs.: ${d.obs[i.chave]}` : ''}`));
  d.seg.forEach(g => L.push(`• ${g.validade < d.hoje ? 'VENCIDO' : 'Vence'} ${mesAno(g.validade)} – ${g.aba}: ${g.tipo} (${g.itens.length} ${g.itens.length > 1 ? 'itens' : 'item'})${d.obs[g.chave] ? `\n   Obs.: ${d.obs[g.chave]}` : ''}`));
  L.push('', 'FORMULÁRIOS MENSAIS');
  d.mensais.forEach(m => L.push(`• ${m.titulo}: ${m.feito ? 'feito em ' + R.br(R.d(m.feito)) : 'PENDENTE'}`));
  if (d.pend.length) { L.push('', 'ROTINAS EM ABERTO'); d.pend.forEach(p => L.push(`• ${p.titulo} (${R.br(R.d(p.data))})`)); }
  if (d.lemb.length) { L.push('', 'LEMBRETES'); d.lemb.forEach(l => L.push(`• ${l.texto}`)); }
  if (d.noticias.length) { L.push('', 'NOTÍCIAS PARA AVALIAR'); d.noticias.forEach(n => L.push(`• ${n.titulo_pt || n.titulo}${n.acao ? ' – ' + n.acao : ''}`)); }
  if (d.obs.geral) L.push('', 'OBSERVAÇÕES GERAIS', d.obs.geral);
  return L.join('\n');
}

export async function telaPassagem() {
  const { R, esc, toast } = C;
  const d = await montar();
  const obsBtn = (chave, tit) => `<button class="link" data-obs="${esc(chave)}" data-tit="${esc(tit)}" style="font-size:12px;white-space:nowrap">📝 ${d.obs[chave] ? 'editar obs.' : 'obs.'}</button>`;
  const obsTxt = chave => d.obs[chave] ? `<div class="not-nota" style="margin-top:4px">📝 ${esc(d.obs[chave])}</div>` : '';
  const cor = v => v < d.hoje ? 'var(--red2)' : '#E09A00';
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">📓 Passagem de serviço</div><div class="t2">${d.atual ? `Embarque ${R.br(d.atual.inicio, false)} – ${R.br(d.atual.fim, false)} · ` : ''}validades até ${R.br(R.d(d.horiz))} (60 dias após o desembarque)</div>
    <div style="display:flex;gap:8px;margin-top:12px"><button class="btn sm" id="ps-copiar" style="background:#fff;color:var(--navy)">Copiar texto</button>${navigator.share ? '<button class="btn sm" id="ps-comp" style="background:transparent;border:1px solid rgba(255,255,255,.6)">Compartilhar</button>' : ''}</div></header>
    <div class="cap">CERTIFICADOS DO BARCO</div><div class="card">${d.navio.length ? d.navio.map(i => `<div class="item" style="align-items:flex-start"><div style="min-width:78px;font-weight:700;color:${cor(i.validade)}">${R.br(R.d(i.validade))}</div><div class="tx"><div class="a">${esc(i.nome)}</div><div class="b">${esc(i.local && i.local !== 'Stim Star Brasil' ? i.local : '')}</div>${obsTxt(i.chave)}</div>${obsBtn(i.chave, i.nome)}</div>`).join('') : '<div class="muted" style="padding:12px 16px">Nada vencendo.</div>'}</div>
    <div class="cap">SEGURANÇA E SALVATAGEM</div><div class="card">${d.seg.length ? d.seg.map(g => `<div class="item" style="align-items:flex-start"><div style="min-width:78px;font-weight:700;color:${cor(g.validade)}">${mesAno(g.validade)}</div><div class="tx"><div class="a">${esc(g.aba)} — ${g.itens.length} ${g.itens.length > 1 ? 'itens' : 'item'}</div><div class="b">${esc(g.tipo)}</div>${obsTxt(g.chave)}</div>${obsBtn(g.chave, `${g.aba} — ${g.tipo} (${mesAno(g.validade)})`)}</div>`).join('') : '<div class="muted" style="padding:12px 16px">Nada vencendo.</div>'}</div>
    <div class="cap">FORMULÁRIOS MENSAIS</div><div class="card">${d.mensais.map(m => `<div class="item"><div class="tx"><div class="a">${esc(m.titulo)}</div></div><span style="font-weight:600;color:${m.feito ? 'var(--green)' : 'var(--red2)'}">${m.feito ? 'feito ' + R.br(R.d(m.feito), false) : 'pendente'}</span></div>`).join('')}</div>
    ${d.pend.length ? `<div class="cap">ROTINAS EM ABERTO (${d.pend.length})</div><div class="card">${d.pend.map(p => `<div class="item"><div class="tx"><div class="a">${esc(p.titulo)}</div><div class="b">${R.br(R.d(p.data))}</div></div></div>`).join('')}</div>` : ''}
    ${d.lemb.length ? `<div class="cap">LEMBRETES</div><div class="card">${d.lemb.map(l => `<div class="item"><span>🔔</span><div class="tx"><div class="b">${esc(l.texto)}</div></div></div>`).join('')}</div>` : ''}
    ${d.noticias.length ? `<div class="cap">NOTÍCIAS PARA AVALIAR</div><div class="card">${d.noticias.map(n => `<a class="item" href="#noticias" style="text-decoration:none;color:inherit"><div class="tx"><div class="a">${esc(n.titulo_pt || n.titulo)}</div>${n.acao ? `<div class="b">${esc(n.acao)}</div>` : ''}</div></a>`).join('')}</div>` : ''}
    <div class="cap">OBSERVAÇÕES GERAIS</div><div class="card"><div class="form" style="padding-bottom:12px"><textarea id="ps-geral" rows="4" placeholder="O que mais a próxima turma precisa saber">${esc(d.obs.geral || '')}</textarea><button class="btn" id="ps-salvar" style="margin-top:8px">Salvar observações gerais</button></div></div>
    <div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-obs]').forEach(b => b.onclick = async () => { const r = await editarObs(b.dataset.obs, b.dataset.tit, d.obs[b.dataset.obs]); if (r !== null) { const y = C.app.scrollTop; await telaPassagem(); C.app.scrollTo(0, y); } });
  document.getElementById('ps-salvar').onclick = async () => {
    const t = document.getElementById('ps-geral').value.trim();
    const r = t ? await C.sb.from('passagem_obs').upsert({ chave: 'geral', texto: t, atualizado_em: new Date().toISOString() }) : await C.sb.from('passagem_obs').delete().eq('chave', 'geral');
    toast(r.error ? r.error.message : 'Salvo');
  };
  document.getElementById('ps-copiar').onclick = async () => { try { await navigator.clipboard.writeText(texto(await montar())); toast('Texto copiado'); } catch { toast('Não deu para copiar'); } };
  const cp = document.getElementById('ps-comp'); if (cp) cp.onclick = async () => { try { await navigator.share({ title: 'Passagem de serviço', text: texto(await montar()) }); } catch { } };
}
