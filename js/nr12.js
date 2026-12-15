// Gestão de NR-12: formulário mensal (até dia 05) — mostra o link e as respostas de sempre para copiar.
let C = null;
export function initNr12(ctx) { C = ctx; }

async function copiar(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }
  C.toast('Copiado');
}
// ocorrência da atividade neste mês (no embarque atual)
function ocorrenciaMes() {
  const h = C.R.hoje();
  for (const e of C.escalaLista()) {
    const o = C.R.ocorrencias(e).find(x => x.id === 'nr12' && x.data.getMonth() === h.getMonth() && x.data.getFullYear() === h.getFullYear());
    if (o) return C.R.iso(o.data);
  }
  return null;
}

export async function telaNr12() {
  const { esc, R, sb, toast } = C;
  const d = (C.cfg() || {}).nr12 || { respostas: [] };
  const ref = ocorrenciaMes(), feito = ref && C.feito('nr12@' + ref);
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#rotinas">‹ Rotinas</a>
    <div class="t1" style="margin-top:6px">Gestão de NR-12</div><div class="t2">Formulário mensal — preencher até o dia 05. As respostas são sempre as mesmas (abaixo).</div>
    ${d.link ? `<a class="btn sm" href="${esc(d.link)}" target="_blank" rel="noopener" style="background:#fff;color:var(--navy);margin-top:12px;display:inline-block">🔗 Abrir o formulário</a>` : ''}</header>
  <div class="cap">Respostas</div><div class="card">${d.respostas.map((q, k) => `<div class="item"><div class="tx"><div class="b">${esc(q.n)}. ${esc(q.p)}</div><div class="a" style="margin-top:3px;white-space:pre-wrap">${esc(q.r)}</div></div>
      <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end"><button class="btn sm ghost" data-cp="${k}">copiar</button><button class="link" data-ed="${k}" style="font-size:12px">editar</button></div></div>`).join('')}</div>
  <div style="padding:12px 14px">${ref ? `<button class="btn full" id="nr-ok"${feito ? ' disabled' : ''}>${feito ? '✅ Já marcado como feito este mês' : '✅ Enviei — marcar como feito'}</button>` : '<div class="muted">A atividade não cai neste mês do seu embarque.</div>'}</div><div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => copiar(d.respostas[+b.dataset.cp].r));
  C.app.querySelectorAll('[data-ed]').forEach(b => b.onclick = async () => {
    const q = d.respostas[+b.dataset.ed], v = prompt(`${q.n}. ${q.p}`, q.r); if (v == null) return;
    const n = { ...d, respostas: d.respostas.map((x, k) => k === +b.dataset.ed ? { ...x, r: v.trim() } : x) };
    const { error } = await sb.from('config').upsert({ chave: 'nr12', valor: n, atualizado_em: new Date().toISOString() }); if (error) return toast(error.message);
    await C.recarregarCfg(); telaNr12();
  });
  const ok = document.getElementById('nr-ok');
  if (ok && !feito) ok.onclick = async () => {
    const { error } = await sb.from('rotinas_feitas').upsert({ rotina_id: 'nr12', data_ref: ref, feito_em: R.iso(R.hoje()) }, { onConflict: 'rotina_id,data_ref' });
    if (error) return toast(error.message);
    await C.recarregar(); toast('NR-12 do mês marcada como feita'); telaNr12();
  };
}
