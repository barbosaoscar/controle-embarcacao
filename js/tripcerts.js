// PDFs dos certificados da tripulação: arrastar/escolher arquivos, leitura por IA (Edge Function), conferência e arquivo.
let C = null;   // { sb, R, esc, toast, S, carregarCert, redesenhar, email }
export function initTripCerts(ctx) { C = ctx; }

const OSCAR = 'oscar-barbosa-dos-santos-neto';
const FILA = [];   // { id, arquivo, caminho, estado: 'enviando'|'lendo'|'pronto'|'salvando', erro, f: {trip, col, emissao, validade, indet, numero}, obs, conf, nomeDoc, tipoDoc }
let SEQ = 0;

const colsValidas = () => C.S.cols.filter(c => c.certificado && c.certificado.trim() && c.coluna !== 'CT');
const ext = n => (n.match(/\.([a-z0-9]+)$/i)?.[1] || 'pdf').toLowerCase();
const tipoMime = f => f.type || (ext(f.name) === 'pdf' ? 'application/pdf' : 'image/jpeg');

export function htmlDrop(preTrip) {
  return `<div class="drop" id="drop" data-pre="${preTrip ? C.esc(preTrip) : ''}">
    <div style="font-size:26px">📄</div>
    <div style="font-weight:600">Arraste os certificados aqui</div>
    <div class="muted">ou toque para escolher · PDF ou foto · vários de uma vez</div>
    <input type="file" id="drop-arq" accept="application/pdf,image/*" multiple style="display:none"></div>
  <div id="fila">${htmlFila()}</div>`;
}

function opcoesTrip(sel) {
  return `<option value="">— escolha o tripulante —</option>` + C.S.trip.map(t => `<option value="${C.esc(t.id)}" ${t.id === sel ? 'selected' : ''}>${C.esc(t.cargo)} ${C.esc(t.nome)}</option>`).join('');
}
function opcoesCol(sel) {
  const grupos = {};
  colsValidas().forEach(c => (grupos[c.grupo || 'Outros'] ||= []).push(c));
  return `<option value="">— escolha o certificado —</option>` + Object.entries(grupos).map(([g, cs]) => `<optgroup label="${C.esc(g)}">${cs.map(c => `<option value="${c.coluna}" ${c.coluna === sel ? 'selected' : ''}>${C.esc(c.certificado)}</option>`).join('')}</optgroup>`).join('');
}

function htmlFila() {
  if (!FILA.length) return '';
  return `<div class="cap">Para conferir (${FILA.length})</div>` + FILA.map(x => {
    const { esc } = C;
    if (x.estado === 'enviando' || x.estado === 'lendo') return `<div class="card fila"><div class="item"><span class="spin"></span><div class="tx"><div class="a">${esc(x.arquivo.name)}</div><div class="b">${x.estado === 'enviando' ? 'Enviando…' : 'Lendo o certificado…'}</div></div></div></div>`;
    const f = x.f, col = C.S.cols.find(c => c.coluna === f.col);
    const semVal = col?.sem_validade;
    return `<div class="card fila" data-fq="${x.id}"><div class="form">
      <div style="display:flex;gap:8px;align-items:center"><div style="flex:1;font-weight:600;word-break:break-all">${esc(x.arquivo.name)}</div><button class="link" data-ver="${x.id}">Ver arquivo</button></div>
      ${x.erro ? `<div class="aviso">${esc(x.erro)} Preencha à mão.</div>` : x.conf ? `<div class="muted">Leitura da IA: confiança <b>${esc(x.conf)}</b>${x.nomeDoc ? ` · nome no documento: ${esc(x.nomeDoc)}` : ''}${x.tipoDoc ? ` · ${esc(x.tipoDoc)}` : ''}</div>` : ''}
      ${x.obs ? `<div class="aviso">${esc(x.obs)}</div>` : ''}
      <label>Tripulante</label><select data-k="trip">${opcoesTrip(f.trip)}</select>
      <label>Certificado</label><select data-k="col">${opcoesCol(f.col)}</select>
      <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Emissão</label><input type="date" data-k="emissao" value="${f.emissao || ''}"></div>
      <div style="flex:1;min-width:0"><label>Validade${semVal ? ' (não vence)' : ''}</label><input type="date" data-k="validade" value="${f.validade || ''}" ${f.indet ? 'disabled' : ''}></div></div>
      <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" data-k="indet" ${f.indet ? 'checked' : ''} style="width:auto;height:auto"> Validade indeterminada</label>
      <label>Número</label><input data-k="numero" value="${esc(f.numero || '')}">
      <div style="display:flex;gap:8px"><button class="btn" style="flex:2" data-salvar="${x.id}" ${x.estado === 'salvando' ? 'disabled' : ''}>${x.estado === 'salvando' ? 'Salvando…' : 'Salvar certificado'}</button><button class="btn ghost" style="flex:1" data-desc="${x.id}">Descartar</button></div>
    </div></div>`;
  }).join('');
}

function redesenharFila() {
  const el = document.getElementById('fila');
  if (!el) return;
  el.innerHTML = htmlFila();
  ligarFila();
}

function ligarFila() {
  document.querySelectorAll('[data-fq]').forEach(card => {
    const x = FILA.find(y => y.id === +card.dataset.fq);
    card.querySelectorAll('[data-k]').forEach(inp => inp.onchange = inp.oninput = () => {
      const k = inp.dataset.k;
      x.f[k] = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (k === 'indet' || k === 'col') redesenharFila();
    });
  });
  document.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => {
    const x = FILA.find(y => y.id === +b.dataset.ver);
    window.open(URL.createObjectURL(x.arquivo), '_blank');
  });
  document.querySelectorAll('[data-desc]').forEach(b => b.onclick = async () => {
    const i = FILA.findIndex(y => y.id === +b.dataset.desc);
    const [x] = FILA.splice(i, 1);
    if (x.caminho) C.sb.storage.from('certificados').remove([x.caminho]);
    redesenharFila();
  });
  document.querySelectorAll('[data-salvar]').forEach(b => b.onclick = () => salvar(FILA.find(y => y.id === +b.dataset.salvar)));
}

export function ligarDrop() {
  const d = document.getElementById('drop');
  if (!d) return;
  const inp = document.getElementById('drop-arq');
  d.onclick = e => { if (e.target !== inp) inp.click(); };
  inp.onchange = () => { receber([...inp.files], d.dataset.pre); inp.value = ''; };
  d.ondragover = e => { e.preventDefault(); d.classList.add('on'); };
  d.ondragleave = () => d.classList.remove('on');
  d.ondrop = e => { e.preventDefault(); d.classList.remove('on'); receber([...e.dataTransfer.files], d.dataset.pre); };
  ligarFila();
}

async function receber(arquivos, preTrip) {
  const ok = arquivos.filter(f => /pdf|image/.test(tipoMime(f)));
  if (ok.length < arquivos.length) C.toast('Só PDF ou foto. Os outros arquivos foram ignorados.');
  for (const arquivo of ok) {
    const x = { id: ++SEQ, arquivo, estado: 'enviando', f: { trip: preTrip || '', col: '', emissao: '', validade: '', indet: false, numero: '' } };
    FILA.push(x);
  }
  redesenharFila();
  // até 3 ao mesmo tempo
  const pend = FILA.filter(x => x.estado === 'enviando' && ok.includes(x.arquivo));
  const trab = async () => { while (pend.length) await ler(pend.shift(), preTrip); };
  await Promise.all([trab(), trab(), trab()]);
}

async function ler(x, preTrip) {
  const { sb } = C;
  if (x.arquivo.size > 9 * 1024 * 1024) { x.estado = 'pronto'; x.erro = 'Arquivo maior que 9 MB, a IA não lê.'; return redesenharFila(); }
  x.caminho = `entrada/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext(x.arquivo.name)}`;
  const up = await sb.storage.from('certificados').upload(x.caminho, x.arquivo, { contentType: tipoMime(x.arquivo) });
  if (up.error) { x.estado = 'pronto'; x.erro = 'Falha no envio: ' + up.error.message + '.'; x.caminho = null; return redesenharFila(); }
  x.estado = 'lendo'; redesenharFila();
  try {
    const { data, error } = await sb.functions.invoke('ler-certificado', { body: {
      caminho: x.caminho,
      tripulantes: C.S.trip.map(t => ({ id: t.id, nome: t.nome, cargo: t.cargo })),
      colunas: colsValidas().map(c => ({ coluna: c.coluna, certificado: c.certificado, grupo: c.grupo })),
    } });
    if (error || !data || data.erro) throw new Error(data?.erro || error?.message || 'sem resposta');
    const trip = C.S.trip.some(t => t.id === data.tripulante_id) ? data.tripulante_id : '';
    x.f = { trip: trip || preTrip || '', col: colsValidas().some(c => c.coluna === data.coluna) ? data.coluna : '', emissao: data.emissao || '', validade: data.validade || '', indet: !!data.indeterminado, numero: data.numero || '' };
    x.conf = data.confianca; x.obs = data.observacao; x.nomeDoc = data.nome_no_documento; x.tipoDoc = data.tipo_no_documento;
    if (preTrip && trip && trip !== preTrip) x.obs = `A IA achou outro tripulante (${data.nome_no_documento}). Confira. ` + (x.obs || '');
  } catch (e) {
    x.erro = 'Leitura automática indisponível (' + (e.message || e) + ').';
  }
  x.estado = 'pronto'; redesenharFila();
}

async function salvar(x) {
  const { sb, R, toast } = C;
  const f = x.f;
  const t = C.S.trip.find(y => y.id === f.trip), col = C.S.cols.find(c => c.coluna === f.col);
  if (!t || !col) return toast('Escolha o tripulante e o certificado');
  if (!f.indet && !f.validade && !col.sem_validade) return toast('Informe a validade ou marque indeterminada');
  if (col.sem_validade && !f.emissao && !f.validade) return toast('Informe a data de emissão');
  x.estado = 'salvando'; redesenharFila();
  try {
    // 1. arquivo: se o envio para leitura falhou, sobe agora
    if (!x.caminho) {
      x.caminho = `entrada/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext(x.arquivo.name)}`;
      const up = await sb.storage.from('certificados').upload(x.caminho, x.arquivo, { contentType: tipoMime(x.arquivo) });
      if (up.error) throw up.error;
    }
    const ref = f.validade || f.emissao || R.iso(R.hoje());
    const destino = `${t.id}/${col.coluna}/${ref}_${Date.now().toString(36)}.${ext(x.arquivo.name)}`;
    const mv = await sb.storage.from('certificados').move(x.caminho, destino);
    if (mv.error) throw mv.error;
    x.caminho = null;
    // 2. versões anteriores: as do Oscar ficam guardadas; as dos outros são substituídas
    const { data: velhos } = await sb.from('cert_arquivos').select('*').eq('tripulante_id', t.id).eq('coluna', col.coluna).eq('atual', true);
    if (velhos?.length) {
      if (t.id === OSCAR) await sb.from('cert_arquivos').update({ atual: false }).eq('tripulante_id', t.id).eq('coluna', col.coluna);
      else {
        await sb.storage.from('certificados').remove(velhos.map(v => v.caminho));
        await sb.from('cert_arquivos').delete().eq('tripulante_id', t.id).eq('coluna', col.coluna);
      }
    }
    let r = await sb.from('cert_arquivos').insert({ tripulante_id: t.id, coluna: col.coluna, caminho: destino, nome_original: x.arquivo.name, emissao: f.emissao || null, validade: f.indet ? null : (f.validade || null), numero: f.numero || null, atual: true, enviado_por: C.email() });
    if (r.error) throw r.error;
    // 3. planilha geral
    const dataValor = col.sem_validade ? (f.emissao || f.validade) : f.validade;
    const valor = f.indet ? 'Indeter.' : R.br(R.d(dataValor));
    r = await sb.from('certificados').upsert({ tripulante_id: t.id, coluna: col.coluna, grupo: col.grupo, certificado: col.certificado, valor, validade: f.indet || col.sem_validade ? null : f.validade, arquivo: destino, atualizado_em: new Date().toISOString() }, { onConflict: 'tripulante_id,coluna' });
    if (r.error) throw r.error;
    const agora = new Date();
    await sb.from('planilha_meta').upsert({ chave: 'ultima_atualizacao', valor: `Última atualização: ${R.br(agora)} ${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}` });
    FILA.splice(FILA.indexOf(x), 1);
    toast(`${col.certificado.split(' - ')[0]} de ${t.nome.split(' ')[0]} salvo`);
    await C.carregarCert();
    C.redesenhar();
  } catch (e) {
    x.estado = 'pronto'; x.erro = 'Não salvou: ' + (e.message || e) + '.'; redesenharFila();
  }
}

export async function abrirArquivo(caminho) {
  const { data, error } = await C.sb.storage.from('certificados').createSignedUrl(caminho, 600);
  if (error) return C.toast(error.message);
  window.open(data.signedUrl, '_blank');
}

export async function versoes(tripId) {
  const { data } = await C.sb.from('cert_arquivos').select('*').eq('tripulante_id', tripId).order('criado_em', { ascending: false });
  return data || [];
}

export async function baixarTodos(t) {
  const { sb, toast, R } = C;
  const lista = (await versoes(t.id)).filter(v => v.atual);
  if (!lista.length) return toast('Nenhum PDF guardado para este tripulante');
  toast(`Juntando ${lista.length} arquivo(s)…`);
  const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
  const zip = new JSZip();
  const usados = {};
  for (const v of lista) {
    const { data, error } = await sb.storage.from('certificados').download(v.caminho);
    if (error) continue;
    const col = C.S.cols.find(c => c.coluna === v.coluna);
    let nome = `${(col?.certificado || v.coluna).replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.${ext(v.caminho)}`;
    if (usados[nome]) nome = nome.replace(/(\.\w+)$/, ` (${++usados[nome]})$1`); else usados[nome] = 1;
    zip.file(nome, data);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Certificados - ${t.cargo} ${t.nome} - ${R.br(R.hoje()).replace(/\//g, '.')}.zip`;
  a.click();
}
