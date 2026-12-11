// Contrato da Stim Star Brasil (afretamento Petrobras): PDFs e busca por palavra no texto de todas as páginas.
// Só o admin vê (contrato tem cláusula de sigilo e preços). Os arquivos ficam no bucket privado "contrato".
let C;   // { sb, esc, toast, app, verArquivo }
export function initContrato(ctx) { C = ctx; }
let ultimaBusca = '';

export async function telaContrato() {
  const { sb, esc } = C;
  const { data: docs, error } = await sb.from('contrato_docs').select('id,grupo,titulo,ordem,caminho,paginas').order('ordem');
  const grupos = ['Contrato atual (HLB2 – 2022)', 'Novo contrato – prévia 2023', 'Contrato 2015 e anexos'];
  const lista = docs || [];
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">📑 Contrato</div><div class="t2">Afretamento Stim Star Brasil · documento sigiloso, só você vê</div></header>
    <div class="card"><div class="form" style="padding-bottom:12px">
      <label style="margin-top:0">Buscar no contrato</label>
      <div style="display:flex;gap:8px"><input id="ct-q" placeholder="ex.: fundeio, multa, hora extra, rancho, combustível" value="${esc(ultimaBusca)}" style="flex:1"><button class="btn" id="ct-ir">Buscar</button></div>
      <div class="muted" style="font-size:12px">Procura em todas as páginas, inclusive anexos escaneados (lidos por OCR).</div>
    </div><div id="ct-res"></div></div>
    ${error ? `<div class="vazio">${esc(error.message)}</div>` : grupos.map(g => { const ds = lista.filter(d => d.grupo === g); return ds.length ? `<div class="cap">${esc(g.toUpperCase())}</div><div class="card">${ds.map(d => `
      <button class="item" data-doc="${d.id}" style="width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--line)"><span style="font-size:20px">📄</span><div class="tx"><div class="a">${esc(d.titulo)}</div><div class="b">${d.paginas || '?'} página(s)</div></div><span class="link">Abrir ›</span></button>`).join('')}</div>` : ''; }).join('')}
    <div class="muted" style="text-align:center;padding:14px">O contrato atual é o 5900.0121321.22.2 (HLB2). O de 2015 e a prévia de 2023 ficam para consulta.</div><div style="height:16px"></div></div>`;
  const abrir = (id, pag) => { const d = lista.find(x => x.id === +id); if (d) C.verArquivo(d.caminho, d.titulo + (pag ? ` · pág. ${pag}` : ''), { bucket: 'contrato', nome: d.titulo }); };
  C.app.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => abrir(b.dataset.doc));
  const buscar = async () => {
    const q = document.getElementById('ct-q').value.trim(); ultimaBusca = q;
    const el = document.getElementById('ct-res');
    if (q.length < 3) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="muted" style="padding:10px 16px">Buscando…</div>';
    const { data, error } = await sb.rpc('buscar_contrato', { q });
    if (error) { el.innerHTML = `<div class="muted" style="padding:10px 16px">${esc(error.message)}</div>`; return; }
    el.innerHTML = data?.length ? data.map(r => `<button class="item" data-hit="${r.doc_id}" data-pag="${r.pagina}" style="width:100%;text-align:left;background:none;border:0;border-top:1px solid var(--line);align-items:flex-start">
      <div class="tx"><div class="a" style="font-size:14px">${esc(r.titulo)} · pág. ${r.pagina}</div><div class="b" style="font-size:13px">…${esc(r.trecho).replace(/«/g, '<mark>').replace(/»/g, '</mark>')}…</div></div></button>`).join('')
      : '<div class="muted" style="padding:10px 16px">Nada encontrado. Tente outra palavra (com acento, como está escrito no contrato).</div>';
    el.querySelectorAll('[data-hit]').forEach(b => b.onclick = () => abrir(b.dataset.hit, b.dataset.pag));
  };
  document.getElementById('ct-ir').onclick = buscar;
  document.getElementById('ct-q').onkeydown = e => { if (e.key === 'Enter') buscar(); };
  if (ultimaBusca) buscar();
}
