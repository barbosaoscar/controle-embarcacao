// BBS: banco de observações e gerador de um BBS por dia do embarque.
// O formato do banco ainda vai chegar; por enquanto importa qualquer planilha (cada linha = um BBS) e sorteia sem repetir.
let C = null;
export function initBbs(ctx) { C = ctx; }
const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';

async function salvar(chave, valor) {
  const { error } = await C.sb.from('config').upsert({ chave, valor, atualizado_em: new Date().toISOString() });
  if (error) throw error;
  await C.recarregarCfg();
}
async function importar(f) {
  const XLSX = await import(SHEETJS);
  const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const linhas = XLSX.utils.sheet_to_json(ws, { defval: '', raw: false }).filter(r => Object.values(r).some(v => String(v).trim()));
  if (!linhas.length) throw new Error('A planilha está vazia');
  await salvar('bbs_banco', { arquivo: f.name, em: new Date().toISOString(), colunas: Object.keys(linhas[0]), linhas });
  return linhas.length;
}

export function telaBbs() {
  const { R, esc, toast } = C, cfg = C.cfg() || {}, banco = cfg.bbs_banco, usados = cfg.bbs_usados || [];
  const hISO = R.iso(R.hoje());
  const deHoje = usados.find(u => u.data === hISO);
  const txt = l => (banco?.colunas || []).map(c => String(l[c] || '').trim() ? `${c}: ${String(l[c]).trim()}` : '').filter(Boolean).join('\n');
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a><div class="t1" style="margin-top:6px">BBS</div>
    <div class="t2">${banco ? `Banco: ${esc(banco.arquivo)} · ${banco.linhas.length} BBS · ${usados.length} já usados` : 'Ainda sem banco de BBS. Envie a planilha (cada linha um BBS).'}</div>
    <label class="btn sm" style="background:#fff;color:var(--navy);margin-top:12px;display:inline-block;cursor:pointer">📥 ${banco ? 'Trocar' : 'Enviar'} banco de BBS (.xlsx/.csv)<input type="file" id="bb-arq" accept=".xlsx,.xls,.csv" style="display:none"></label></header>
  ${banco ? `<div class="cap">BBS de hoje (${R.br(R.hoje())})</div><div class="card pad">${deHoje ? `<pre style="white-space:pre-wrap;font:14px/1.5 inherit;margin:0">${esc(txt(banco.linhas[deHoje.idx] || {}))}</pre>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px"><button class="btn" id="bb-cp">📋 Copiar</button><button class="btn ghost" id="bb-outro">🔄 Sortear outro</button></div>`
      : `<button class="btn full" id="bb-gerar">✨ Gerar o BBS de hoje</button>`}</div>
    ${usados.length ? `<div class="cap">Já gerados</div><div class="card">${usados.slice(-15).reverse().map(u => `<div class="item"><div class="tx"><div class="a" style="font-size:13px">${esc(String(Object.values(banco.linhas[u.idx] || {})[0] || '').slice(0, 90))}</div><div class="b">${R.br(R.d(u.data))}</div></div></div>`).join('')}</div>` : ''}` : ''}
  <div style="height:16px"></div></div>`;
  document.getElementById('bb-arq').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; try { toast(`${await importar(f)} BBS importados`); telaBbs(); } catch (e) { toast(e.message || String(e)); } };
  const sortear = async () => {
    const livres = banco.linhas.map((_, i) => i).filter(i => !usados.some(u => u.idx === i && u.data !== hISO));
    const pool = livres.length ? livres : banco.linhas.map((_, i) => i);
    const idx = pool[Math.floor(Math.random() * pool.length)];
    try { await salvar('bbs_usados', [...usados.filter(u => u.data !== hISO), { data: hISO, idx }]); telaBbs(); } catch (e) { toast(e.message); }
  };
  const g = document.getElementById('bb-gerar'); if (g) g.onclick = sortear;
  const o = document.getElementById('bb-outro'); if (o) o.onclick = sortear;
  const cp = document.getElementById('bb-cp'); if (cp) cp.onclick = async () => { const t = txt(banco.linhas[deHoje.idx]); try { await navigator.clipboard.writeText(t); } catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); } toast('BBS copiado'); };
}
