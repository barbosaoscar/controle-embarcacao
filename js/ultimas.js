// "Última vez": itens que o Oscar precisa saber quando aconteceram pela última vez.
// Itens ligados a uma rotina pegam a data sozinhos (a última vez que a rotina foi marcada); os outros ele registra.
let C = null;
export function initUltimas(ctx) { C = ctx; }

const PADRAO = [
  { id: 'enfermaria', nome: 'Inspeção da Enfermaria', rotina: 'enfermaria' },
  { id: 'cabos-guindaste', nome: 'Engraxamento dos cabos dos guindastes', rotina: 'lub-cabos', freq: 6 },
  { id: 'graxeiras', nome: 'Engraxamento dos pontos de graxeira', rotina: 'lub-graxeiras', freq: 1 },
  { id: 'fit-test', nome: 'Fit Test (ensaio de vedação)', rotina: 'fit-test', freq: 12 },
  { id: 'bote', nome: 'Treinamento do bote de resgate', rotina: 'treino-bote', freq: 1 },
  { id: 'epi', nome: 'Inspeção mensal de EPI', rotina: 'bram-epi', freq: 1 },
  { id: 'amarracao', nome: 'Inspeção dos cabos de amarração e reboque', rotina: 'bram-amarracao', freq: 1 },
  { id: 'pragas', nome: 'Controle de pragas e vetores', rotina: 'pragas' },
  { id: 'paiol', nome: 'Inventário do paiol químico', rotina: 'bram-quimicos', freq: 1 },
  { id: 'cozinha', nome: 'Avaliação dos itens de cozinha', rotina: 'itens-cozinha' },
  { id: 'tbt', nome: 'TBT de procedimentos atualizados', rotina: 'tbt-embarque' },
];
const itens = () => (C.cfg() || {}).ultimas_itens || PADRAO;
async function salvar(l) {
  const { error } = await C.sb.from('config').upsert({ chave: 'ultimas_itens', valor: l, atualizado_em: new Date().toISOString() });
  if (error) return C.toast(error.message);
  await C.recarregarCfg(); telaUltimas();
}
const lerData = (txt, atual) => {
  const v = prompt(txt, atual || ''); if (v == null) return undefined;
  if (!v.trim()) return null;
  const m = v.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (!m) { C.toast('Use dd/mm/aaaa'); return undefined; }
  const a = m[3].length === 2 ? '20' + m[3] : m[3];
  return `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
};

export async function telaUltimas() {
  const { R, esc, sb } = C, h = R.hoje(), hISO = R.iso(h);
  const l = itens();
  // última vez de cada rotina ligada (histórico inteiro)
  const ids = [...new Set(l.map(i => i.rotina).filter(Boolean))];
  const { data } = ids.length ? await sb.from('rotinas_feitas').select('rotina_id,feito_em,data_ref').in('rotina_id', ids) : { data: [] };
  const ult = {};
  (data || []).forEach(f => { const d = f.feito_em || f.data_ref; if (d && d <= hISO && (!ult[f.rotina_id] || d > ult[f.rotina_id])) ult[f.rotina_id] = d; });
  R.ROTINAS.filter(r => r.tipo === 'periodica' && ids.includes(r.id)).forEach(r => { const d = R.iso(R.addMeses(R.proximaDe(r), -r.meses)); if (!ult[r.id] || d > ult[r.id]) ult[r.id] = d; });
  const linhas = l.map((i, k) => {
    const cands = [i.data, i.rotina && ult[i.rotina]].filter(Boolean).sort();
    const u = cands.pop() || null;
    const dias = u ? Math.round((h - R.d(u)) / 864e5) : null;
    const prox = u && i.freq ? R.addMeses(R.d(u), +i.freq) : null;
    const atras = prox && prox < h;
    return `<div class="item"><div class="tx"><div class="a">${esc(i.nome)}</div>
      <div class="b">${u ? `<b>${R.br(R.d(u))}</b> · há ${dias} dia${dias === 1 ? '' : 's'}` : '<span class="muted">sem registro</span>'}${prox ? ` · <span class="${atras ? 'late-t' : ''}">próxima ${R.br(prox)}</span>` : ''}${i.obs ? ` · ${esc(i.obs)}` : ''}</div>
      <div class="b" style="font-size:11px">${i.rotina ? `pela rotina “${esc((R.ROTINAS.find(r => r.id === i.rotina) || {}).titulo || i.rotina)}”` : 'registro manual'}${i.freq ? ` · a cada ${i.freq} ${+i.freq === 1 ? 'mês' : 'meses'}` : ''}</div></div>
      <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end"><button class="btn sm" data-hoje="${k}">Hoje</button><button class="link" data-ed="${k}" style="font-size:12px">editar</button></div></div>`;
  });
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">Última vez</div><div class="t2">Quando cada coisa aconteceu pela última vez. Os ligados a uma rotina se atualizam sozinhos quando você marca a rotina.</div></header>
    <div class="card">${linhas.join('') || '<div class="vazio">Nenhum item.</div>'}</div>
    <div style="padding:10px 14px"><button class="btn ghost full" id="ul-add">＋ Adicionar item</button></div><div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-hoje]').forEach(b => b.onclick = () => { const n = l.map(x => ({ ...x })); n[+b.dataset.hoje].data = hISO; salvar(n); });
  C.app.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => {
    const n = l.map(x => ({ ...x })), i = n[+b.dataset.ed];
    const acao = prompt(`${i.nome}\n\n1 = mudar a data da última vez\n2 = mudar o nome\n3 = frequência (meses)\n4 = observação\n5 = remover`, '1');
    if (acao === '1') { const d = lerData('Data da última vez (dd/mm/aaaa) — vazio apaga o registro manual:', i.data ? R.br(R.d(i.data)) : ''); if (d === undefined) return; i.data = d; }
    else if (acao === '2') { const v = prompt('Nome:', i.nome); if (!v) return; i.nome = v.trim(); }
    else if (acao === '3') { const v = prompt('A cada quantos meses? (vazio = sem frequência)', i.freq || ''); if (v == null) return; i.freq = +v > 0 ? +v : null; }
    else if (acao === '4') { const v = prompt('Observação:', i.obs || ''); if (v == null) return; i.obs = v.trim() || null; }
    else if (acao === '5') { if (!confirm(`Remover “${i.nome}”?`)) return; n.splice(+b.dataset.ed, 1); }
    else return;
    salvar(n);
  });
  document.getElementById('ul-add').onclick = () => {
    const nome = prompt('Nome do item (ex.: Teste do gerador de emergência):'); if (!nome) return;
    const d = lerData('Última vez (dd/mm/aaaa) — vazio se não souber:', ''); if (d === undefined) return;
    const f = prompt('A cada quantos meses deve acontecer? (vazio = sem frequência)', '');
    salvar([...l.map(x => ({ ...x })), { id: 'u' + Date.now().toString(36), nome: nome.trim(), data: d, freq: +f > 0 ? +f : null }]);
  };
}
