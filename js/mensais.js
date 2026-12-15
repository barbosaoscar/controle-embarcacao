// Formulários mensais feitos pela outra turma: envia todos de uma vez, a IA diz qual é cada um e o dia em que
// foi feito, e o app marca como feito no mês certo (a última data serve de base para o dia dos seus).
let C = null;
const V = { itens: [], lendo: 0 };
export function initMensais(ctx) { C = ctx; }

const opcoes = () => C.R.ROTINAS.filter(r => r.tipo === 'mensal_bram').map(r => ({ id: r.id, titulo: r.titulo.replace(/^Formulário mensal – /, '') }));
const ehMes = (d, iso) => d.getFullYear() === +iso.slice(0, 4) && d.getMonth() + 1 === +iso.slice(5, 7);

// em qual ocorrência (mês do embarque) entra um formulário feito no dia `iso`
function ocorrenciaDe(rid, iso) {
  for (const e of C.escalaLista()) {
    const o = C.R.ocorrencias(e).find(x => x.id === rid && x.mensal && ehMes(x.data, iso));
    if (o) return C.R.iso(o.data);
  }
  return null;
}

async function lerArquivos(files) {
  const { sb, toast } = C;
  for (const f of files) {
    V.lendo++; telaMensaisTurma();
    try {
      const ext = (f.name.match(/\.(pdf|png|jpe?g|heic)$/i) || ['', f.type.includes('pdf') ? 'pdf' : 'jpg'])[1].toLowerCase().replace('jpeg', 'jpg');
      if (ext === 'heic') throw new Error('foto HEIC: tire print ou exporte como JPG');
      const cam = `outra-turma/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
      const up = await sb.storage.from('formularios').upload(cam, f, { contentType: f.type || (ext === 'pdf' ? 'application/pdf' : 'image/jpeg') }); if (up.error) throw up.error;
      const { data, error } = await sb.functions.invoke('ler-mensal', { body: { caminho: cam, opcoes: opcoes() } });
      if (error || data?.erro) { let m = data?.erro; try { m ||= (await error.context.json()).erro; } catch { } throw new Error(m || error.message); }
      const fs = data.formularios || [];
      if (!fs.length) V.itens.push({ arq: f.name, cam, rotina_id: 'outro', data: null, titulo_lido: 'não reconheci nenhum formulário' });
      fs.forEach(x => V.itens.push({ arq: f.name, cam, ...x }));
    } catch (e) { V.itens.push({ arq: f.name, rotina_id: 'outro', data: null, titulo_lido: 'Erro: ' + (e.message || e) }); toast(f.name + ': ' + (e.message || e)); }
    V.lendo--; telaMensaisTurma();
  }
}

export async function telaMensaisTurma() {
  const { R, esc, sb, toast } = C;
  const ops = opcoes();
  const prontos = V.itens.filter(i => i.rotina_id !== 'outro' && i.data);
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#inicio">‹ Início</a>
    <div class="t1" style="margin-top:6px">Formulários mensais da outra turma</div>
    <div class="t2">Envie de uma vez todos os formulários mensais que a outra turma fez (PDF ou foto). O app lê qual é cada um e o dia em que foi feito, e marca como feito no mês certo.</div>
    <label class="btn sm" style="background:#fff;color:var(--navy);margin-top:12px;display:inline-flex;align-items:center;cursor:pointer">📥 Escolher os formulários<input type="file" id="mt-arq" accept="application/pdf,image/*" multiple style="display:none"></label></header>
  ${V.lendo ? `<div class="muted" style="padding:10px 16px">Lendo ${V.lendo} arquivo(s)… pode continuar enviando.</div>` : ''}
  ${V.itens.length ? `<div class="cap">Lidos (${V.itens.length}) — confira o formulário e a data</div><div class="card">${V.itens.map((i, k) => `<div class="item" style="flex-wrap:wrap;gap:6px">
      <div class="tx" style="min-width:200px"><div class="a" style="font-size:13px">${esc(i.titulo_lido || '—')}</div><div class="b">${esc(i.arq)}</div></div>
      <select data-r="${k}" style="flex:1;min-width:180px;height:36px">${[...ops, { id: 'outro', titulo: '— não é formulário mensal / ignorar' }].map(o => `<option value="${o.id}"${o.id === i.rotina_id ? ' selected' : ''}>${esc(o.titulo)}</option>`).join('')}</select>
      <input type="date" data-d="${k}" value="${i.data || ''}" style="height:36px">
      <button class="link" data-x="${k}" style="color:var(--red2)">remover</button></div>`).join('')}</div>
    <div style="padding:10px 14px"><button class="btn full" id="mt-salvar"${prontos.length ? '' : ' disabled'}>✅ Marcar como feitos (${prontos.length})</button></div>` : ''}
  <div style="height:16px"></div></div>`;
  document.getElementById('mt-arq').onchange = ev => { const fs = [...ev.target.files]; ev.target.value = ''; if (fs.length) lerArquivos(fs); };
  C.app.querySelectorAll('[data-r]').forEach(s => s.onchange = () => { V.itens[+s.dataset.r].rotina_id = s.value; telaMensaisTurma(); });
  C.app.querySelectorAll('[data-d]').forEach(s => s.onchange = () => { V.itens[+s.dataset.d].data = s.value || null; telaMensaisTurma(); });
  C.app.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { V.itens.splice(+b.dataset.x, 1); telaMensaisTurma(); });
  const bs = document.getElementById('mt-salvar');
  if (bs) bs.onclick = async () => {
    bs.disabled = true; let ok = 0;
    const lista = C.escalaLista();
    // se vier mais de um do mesmo formulário no mesmo mês, vale o mais recente
    const porChave = {};
    for (const i of prontos) { const ref = ocorrenciaDe(i.rotina_id, i.data) || i.data, k = i.rotina_id + '@' + ref; if (!porChave[k] || porChave[k].data < i.data) porChave[k] = { ...i, ref }; }
    for (const i of Object.values(porChave)) {
      const turma = R.estadoDia(R.d(i.data), lista) === 'bordo' ? null : 'A';
      const { error } = await sb.from('rotinas_feitas').upsert({ rotina_id: i.rotina_id, data_ref: i.ref, feito_em: i.data, turma, dados: i.cam ? { arquivo: i.cam } : null }, { onConflict: 'rotina_id,data_ref' });
      if (error) { toast(error.message); continue; }
      ok++;
    }
    toast(`${ok} formulário(s) marcados como feitos`);
    V.itens = []; await C.recarregar(); location.hash = '#inicio';
  };
}
