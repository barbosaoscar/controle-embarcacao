// PDFs dos certificados da tripulação: arrastar/escolher arquivos, leitura por IA (Edge Function), conferência e arquivo.
import * as SC from './scanner.js';
import { aliviarPdf } from './pdfleve.js';
let C = null;   // { sb, R, esc, toast, S, carregarCert, redesenhar, email }
export function initTripCerts(ctx) { C = ctx; }

const OSCAR = 'oscar-barbosa-dos-santos-neto';
const FILA = [];   // { id, arquivo, caminho, estado: 'enviando'|'lendo'|'pronto'|'salvando', erro, f: {trip, col, emissao, validade, indet, numero}, obs, conf, nomeDoc, tipoDoc }
let SEQ = 0;

const colsValidas = () => C.S.cols.filter(c => c.certificado && c.certificado.trim() && c.coluna !== 'CT');
const ext = n => (n.match(/\.([a-z0-9]+)$/i)?.[1] || 'pdf').toLowerCase();
const tipoMime = f => f.type || (ext(f.name) === 'pdf' ? 'application/pdf' : 'image/jpeg');

// O texto embutido no PDF às vezes sai picado (ex.: Chouest Academy: "U g oF e r n a n d e z", "NR34-Bási").
// Nesses casos é melhor mandar o próprio PDF (a IA vê a página) do que um texto embaralhado.
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'para', 'com', 'por', 'que', 'se', 'ao', 'os', 'as', 'um', 'uma', 'the', 'of', 'and', 'to', 'in', 'for', 'is', 'on', 'certificado', 'curso', 'certificate', 'validade', 'data', 'nome', 'horas']);
function textoBom(txt) {
  const pal = txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(t => /[a-z]/.test(t));
  if (pal.length < 20) return false;                                        // pouco texto: escaneado
  const unit = pal.filter(t => t.length === 1).length / pal.length;         // letras soltas
  const stop = pal.filter(t => t.length > 1 && STOP.has(t)).length / pal.length;   // palavras comuns inteiras
  const longas = pal.filter(t => t.length >= 14).length / pal.length;       // palavras grudadas
  return unit <= 0.25 && stop >= 0.06 && longas <= 0.15;
}

// PDFs digitais com texto bom: manda só o texto para a IA (bem mais barato). Escaneado, foto ou texto picado vai como imagem.
async function textoDoPdf(arquivo) {
  try {
    const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await arquivo.arrayBuffer() }).promise;
    let txt = '';
    for (let i = 1; i <= Math.min(doc.numPages, 3); i++) {
      const pg = await doc.getPage(i);
      txt += (await pg.getTextContent()).items.map(it => it.str).join(' ') + '\n';
    }
    return textoBom(txt) ? txt.slice(0, 6000) : null;
  } catch { return null; }
}

// ---------- Compressão (só tripulação; os do Oscar ficam originais) ----------
// Acontece DEPOIS da leitura da IA (ela lê o original que ficou em "entrada/").
async function comprimir(arquivo) {
  const tipo = tipoMime(arquivo);
  if (/^Documento escaneado/i.test(arquivo.name || '')) return null;   // o scanner do app já entrega no tamanho certo: não recomprime
  try {
    if (/^image\//.test(tipo)) {
      const bmp = await createImageBitmap(arquivo);
      const f = Math.min(1, 1754 / Math.max(bmp.width, bmp.height));          // ~150 dpi numa folha A4
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * f); cv.height = Math.round(bmp.height * f);
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.68));
      return blob && blob.size < arquivo.size * 0.85 ? { blob, ext: 'jpg', tipo: 'image/jpeg' } : null;
    }
    if (tipo === 'application/pdf') {
      // 1º: jeito do iLovePDF (sem rasterizar: texto continua nítido). Quase sempre resolve.
      const leve = await aliviarPdf(arquivo).catch(e => (console.warn('aliviar falhou', e), null));
      if (leve) return { blob: leve, ext: 'pdf', tipo: 'application/pdf' };
      const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
      const doc = await pdfjs.getDocument({ data: await arquivo.arrayBuffer() }).promise;
      if (arquivo.size / doc.numPages < 600 * 1024 || doc.numPages > 30) return null;   // já é leve (ou grande demais para refazer)
      const { PDFDocument } = await import('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm');
      const novo = await PDFDocument.create();
      for (let i = 1; i <= doc.numPages; i++) {
        const pg = await doc.getPage(i);
        const v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 170 / 72 });
        const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        await pg.render({ canvasContext: ctx, viewport: vp }).promise;
        const jpg = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.78));
        const img = await novo.embedJpg(await jpg.arrayBuffer());
        novo.addPage([v1.width, v1.height]).drawImage(img, { x: 0, y: 0, width: v1.width, height: v1.height });
      }
      const bytes = await novo.save();
      return bytes.length < arquivo.size * 0.85 ? { blob: new Blob([bytes], { type: 'application/pdf' }), ext: 'pdf', tipo: 'application/pdf' } : null;
    }
  } catch (e) { console.warn('compressão falhou, vai o original', e); }
  return null;
}

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['dos', 'das', 'de', 'da', 'do'].includes(w));
// Se a IA não achou o id, tenta pelo nome escrito no documento (pelo menos 2 nomes em comum)
function acharTrip(nome) {
  const n = norm(nome); if (n.length < 2) return '';
  let melhor = '', pts = 1;
  for (const t of C.S.trip) { const k = norm(t.nome).filter(w => n.includes(w)).length; if (k > pts) { pts = k; melhor = t.id; } }
  return melhor;
}

export function htmlDrop(preTrip) {
  return `<div class="drop" id="drop" data-pre="${preTrip ? C.esc(preTrip) : ''}">
    <div style="font-size:26px">📄</div>
    <div style="font-weight:600">Arraste os certificados aqui</div>
    <div class="muted">ou toque para escolher · PDF, foto ou pacote .zip · vários de uma vez</div>
    <input type="file" id="drop-arq" accept="application/pdf,image/*,.zip" multiple style="display:none"></div>
  <div style="margin:-4px 16px 8px"><button class="btn ghost" id="scan-btn" style="width:100%">📷 Escanear documento com a câmera</button></div>
  <div id="fila"></div>`;
}

function opcoesTrip(sel) {
  return `<option value="">— escolha o tripulante —</option>` + C.S.trip.map(t => `<option value="${C.esc(t.id)}" ${t.id === sel ? 'selected' : ''}>${C.esc(t.cargo)} ${C.esc(t.nome)}</option>`).join('');
}
export function opcoesCol(sel) {
  const grupos = {};
  colsValidas().forEach(c => (grupos[c.grupo || 'Outros'] ||= []).push(c));
  return `<option value="">— escolha o certificado —</option>` + Object.entries(grupos).map(([g, cs]) => `<optgroup label="${C.esc(/1031/.test(g) ? 'Documentos Marinha' : g)}">${cs.map(c => `<option value="${c.coluna}" ${c.coluna === sel ? 'selected' : ''}>${C.esc(c.certificado)}</option>`).join('')}</optgroup>`).join('') + `<optgroup label="Fora da planilha"><option value="EXTRA" ${sel === 'EXTRA' ? 'selected' : ''}>Outro documento (vai para “Outros documentos”)</option></optgroup>`;
}

function htmlCab() {
  const prontos = FILA.filter(x => x.estado === 'pronto').length;
  const auto = AUTO.lista.length ? `<details class="card auto-ok" style="margin-bottom:8px"><summary>✓ ${AUTO.lista.length} salvo(s) sozinho(s)</summary>${AUTO.lista.map(l => `<div class="muted" style="padding:2px 0">${C.esc(l)}</div>`).join('')}</details>` : '';
  if (!FILA.length) return auto;
  return auto + `<div class="cap" style="display:flex;align-items:center;justify-content:space-between">Para conferir (${FILA.length})${prontos > 1 ? `<button class="btn sm" id="salvar-todos" style="text-transform:none;letter-spacing:0">Salvar todos (${prontos})</button>` : ''}</div>`;
}
function htmlItem(x) {
    const { esc } = C;
    if (x.estado === 'salvando' && x.auto) return `<div class="card fila"><div class="item"><span class="spin"></span><div class="tx"><div class="a">${esc(x.arquivo.name)}</div><div class="b">Confiança alta · salvando sozinho…</div></div></div></div>`;
    if (x.estado === 'enviando' || x.estado === 'lendo') return `<div class="card fila"><div class="item"><span class="spin"></span><div class="tx"><div class="a">${esc(x.arquivo.name)}</div><div class="b">${x.estado === 'enviando' ? 'Enviando…' : 'Lendo o certificado…'}</div></div></div></div>`;
    const f = x.f, col = C.S.cols.find(c => c.coluna === f.col);
    const semVal = col?.sem_validade;
    return `<div class="card fila" data-fq="${x.id}"><div class="form">
      <div style="display:flex;gap:8px;align-items:center"><div style="flex:1;font-weight:600;word-break:break-all">${esc(x.arquivo.name)}</div><button class="link" data-ver="${x.id}">Ver arquivo</button></div>
      ${x.erro ? `<div class="aviso">${esc(x.erro)} Preencha à mão.</div>` : x.conf ? `<div class="muted">Leitura da IA${x.modo === 'texto' ? ' (pelo texto do PDF)' : x.modo === 'imagem' ? ' (pela imagem)' : ''}: confiança <b>${esc(x.conf)}</b>${x.nomeDoc ? ` · nome no documento: ${esc(x.nomeDoc)}` : ''}${x.tipoDoc ? ` · ${esc(x.tipoDoc)}` : ''}</div>` : ''}
      ${x.obs ? `<div class="aviso">${esc(x.obs)}</div>` : ''}
      ${x.contagem ? `<div class="contagem"><span>Confiança média: salva sozinho em <b id="cd-${x.id}">${x.contagem}</b> s se você não mexer.</span><button class="link" data-parar="${x.id}">Vou conferir</button></div>` : ''}
      <label>Tripulante</label><select data-k="trip">${opcoesTrip(f.trip)}</select>
      <label>Certificado</label><select data-k="col">${opcoesCol(f.col)}</select>
      ${f.col === 'EXTRA' ? `<label>Nome do documento</label><input data-k="titulo" value="${esc(f.titulo || '')}" placeholder="ex.: Saúde Mental, Permissão de Trabalho">` : ''}
      <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Emissão</label><input type="date" data-k="emissao" value="${f.emissao || ''}"></div>
      <div style="flex:1;min-width:0"><label>Validade${semVal ? ' (não vence)' : ''}</label><input type="date" data-k="validade" value="${f.validade || ''}" ${f.indet ? 'disabled' : ''}></div></div>
      <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" data-k="indet" ${f.indet ? 'checked' : ''} style="width:auto;height:auto"> Validade indeterminada</label>
      <label>Número</label><input data-k="numero" value="${esc(f.numero || '')}">
      <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" data-k="semass" ${f.semass ? 'checked' : ''} style="width:auto;height:auto"> ✍️ Sem assinatura (fica marcado como pendência)</label>
      <div style="display:flex;gap:8px"><button class="btn" style="flex:2" data-salvar="${x.id}" ${x.estado === 'salvando' ? 'disabled' : ''}>${x.estado === 'salvando' ? 'Salvando…' : 'Salvar certificado'}</button><button class="btn ghost" style="flex:1" data-desc="${x.id}">Descartar</button></div>
    </div></div>`;
  }

// Redesenha a fila sem mexer nos cartões que não mudaram: quem está conferindo um certificado
// não perde o que digitou nem o foco quando outro arquivo termina de ser lido.
function redesenharFila() {
  const el = document.getElementById('fila');
  if (!el) return;
  const velhos = new Map([...el.children].filter(n => n.dataset.it).map(n => [n.dataset.it, n]));
  const quer = [];
  const tmp = document.createElement('div');
  tmp.innerHTML = htmlCab();
  [...tmp.children].forEach(n => { n.dataset.cab = '1'; quer.push(n); });
  for (const x of FILA) {
    const sig = `${x.estado}|${x.v || 0}|${x.erro || ''}`;
    const v = velhos.get(String(x.id));
    if (v && v.dataset.sig === sig) { quer.push(v); continue; }
    tmp.innerHTML = htmlItem(x);
    const n = tmp.firstElementChild; n.dataset.it = x.id; n.dataset.sig = sig; quer.push(n);
  }
  const manter = new Set(quer);
  [...el.childNodes].forEach(n => { if (!manter.has(n)) n.remove(); });   // tira primeiro o que saiu: assim o cartão aberto não é movido
  let ref = el.firstChild;
  for (const n of quer) { if (n === ref) ref = ref.nextSibling; else el.insertBefore(n, ref); }
  while (ref) { const prox = ref.nextSibling; ref.remove(); ref = prox; }
  ligarFila();
}

function ligarFila() {
  document.querySelectorAll('[data-fq]').forEach(card => {
    const x = FILA.find(y => y.id === +card.dataset.fq);
    if (x?.contagem) card.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener('pointerdown', () => pararContagem(x), { once: true }));   // mexeu: para de contar
    card.querySelectorAll('[data-k]').forEach(inp => inp.onchange = inp.oninput = () => {
      const k = inp.dataset.k;
      x.f[k] = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (x.contagem) pararContagem(x);
      if (k === 'indet' || k === 'col') { x.v = (x.v || 0) + 1; redesenharFila(); }
    });
  });
  document.querySelectorAll('[data-parar]').forEach(b => b.onclick = () => pararContagem(FILA.find(y => y.id === +b.dataset.parar)));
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
  const st = document.getElementById('salvar-todos');
  if (st) st.onclick = async () => {
    st.disabled = true;
    let ok = 0;
    for (const x of FILA.filter(y => y.estado === 'pronto')) if (await salvar(x, true)) ok++;
    C.toast(`${ok} salvo(s)${FILA.length ? ` · ${FILA.length} para conferir` : ''}`);
    await C.carregarCert(); C.redesenhar();
  };
}

export function ligarDrop() {
  const d = document.getElementById('drop');
  if (!d) return;
  const inp = document.getElementById('drop-arq');
  d.onclick = e => { if (e.target !== inp) inp.click(); };
  inp.onchange = () => { receber([...inp.files], d.dataset.pre); inp.value = ''; };
  const sc = document.getElementById('scan-btn');
  if (sc) sc.onclick = () => SC.abrirScanner(arq => receber([arq], d.dataset.pre), { esc: C.esc, toast: C.toast });
  d.ondragover = e => { e.preventDefault(); d.classList.add('on'); };
  d.ondragleave = () => d.classList.remove('on');
  d.ondrop = e => { e.preventDefault(); d.classList.remove('on'); receber([...e.dataTransfer.files], d.dataset.pre); };
  redesenharFila();
  ligarFila();
}

async function receber(arquivos, preTrip) {
  const zips = arquivos.filter(f => /\.zip$/i.test(f.name));
  if (zips.length) {
    arquivos = arquivos.filter(f => !zips.includes(f));
    const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
    const pacotes = [];
    for (const z of zips) {
      const zip = await JSZip.loadAsync(z);
      if (zip.file('manifest.json')) { pacotes.push(z); continue; }
      // zip comum: tira os PDFs e fotos de dentro e manda cada um para a leitura
      const dentro = Object.values(zip.files).filter(e => !e.dir && !/__MACOSX|\/\._|^\._|\.DS_Store/i.test(e.name) && /\.(pdf|jpe?g|png|heic)$/i.test(e.name));
      for (const e of dentro) {
        const nome = e.name.split('/').pop();
        const tipo = /\.pdf$/i.test(nome) ? 'application/pdf' : /\.png$/i.test(nome) ? 'image/png' : 'image/jpeg';
        arquivos.push(new File([await e.async('arraybuffer')], nome, { type: tipo }));
      }
      C.toast(`${dentro.length} arquivo(s) tirado(s) de ${z.name}`);
    }
    if (pacotes.length) {
      const el = document.getElementById('fila');
      el.insertAdjacentHTML('afterbegin', '<div class="card"><div class="form"><b>Importando pacotes…</b><div id="log-zip" class="muted" style="white-space:pre-line;max-height:200px;overflow:auto"></div></div></div>');
      const lg = document.getElementById('log-zip');
      try { const n = await importarPacotes(pacotes, m => { lg.textContent += m + '\n'; lg.scrollTop = 1e6; }); C.toast(`${n} arquivo(s) importado(s)`); if (!arquivos.length) C.redesenhar(); }
      catch (e) { lg.textContent += 'Erro: ' + (e.message || e); }
    }
    if (!arquivos.length) return;
  }
  const ok = arquivos.filter(f => /pdf|image/.test(tipoMime(f)));
  if (ok.length < arquivos.length) C.toast('Só PDF ou foto. Os outros arquivos foram ignorados.');
  for (const arquivo of ok) {
    const x = { id: ++SEQ, arquivo, estado: 'enviando', f: { trip: preTrip || '', col: '', emissao: '', validade: '', indet: false, numero: '' } };
    FILA.push(x);
  }
  redesenharFila();
  const pend = FILA.filter(x => x.estado === 'enviando' && ok.includes(x.arquivo));
  const trab = async () => { while (pend.length) await ler(pend.shift(), preTrip); };
  await trab();   // um por vez: evita estourar o limite por minuto da conta nova da Anthropic
}

async function reduzirImagem(f) {
  const im = await new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = URL.createObjectURL(f); });
  const k = Math.min(1, 2600 / Math.max(im.naturalWidth, im.naturalHeight));
  const cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
  URL.revokeObjectURL(im.src);
  return new Promise(ok => cv.toBlob(b => ok(new File([b], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.88));
}

async function ler(x, preTrip) {
  const { sb } = C;
  // PDF pesado (ex.: certificado da Chouest com 9 MB): a IA lê uma cópia aliviada; o original continua com você
  if (x.arquivo.size > 3 * 1024 * 1024 && tipoMime(x.arquivo) === 'application/pdf') {
    x.leitura = await aliviarPdf(x.arquivo).catch(() => null);
  }
  let paraLer = x.leitura || x.arquivo;
  // Foto grande: a IA aceita imagem de até 5 MB, então manda uma cópia reduzida (o original continua com você).
  if (tipoMime(x.arquivo).startsWith('image/') && paraLer.size > 4.5 * 1024 * 1024) paraLer = x.leitura = await reduzirImagem(paraLer).catch(() => paraLer);
  // PDF: com texto, a IA lê só o texto (tamanho não importa); escaneado vai inteiro, até 20 MB (limite da IA: 32 MB por envio).
  const textoPdf = tipoMime(x.arquivo) === 'application/pdf' ? await textoDoPdf(paraLer).catch(() => null) : null;
  if (!textoPdf && paraLer.size > 20 * 1024 * 1024) { x.estado = 'pronto'; x.erro = 'Arquivo escaneado maior que 20 MB, a IA não lê.'; return redesenharFila(); }
  x.caminho = `entrada/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${paraLer.type === 'image/jpeg' && paraLer !== x.arquivo ? 'jpg' : ext(x.arquivo.name)}`;
  const up = await sb.storage.from('certificados').upload(x.caminho, paraLer, { contentType: paraLer.type || tipoMime(x.arquivo) });
  if (up.error) { x.estado = 'pronto'; x.erro = 'Falha no envio: ' + up.error.message + '.'; x.caminho = null; return redesenharFila(); }
  x.estado = 'lendo'; redesenharFila();
  try {
    const texto = textoPdf;
    x.modo = texto ? 'texto' : 'imagem';
    const { data, error } = await sb.functions.invoke('ler-certificado', { body: {
      caminho: x.caminho, texto,
      tripulantes: C.S.trip.map(t => ({ id: t.id, nome: t.nome, cargo: t.cargo })),
      colunas: colsValidas().map(c => ({ coluna: c.coluna, certificado: c.certificado, grupo: c.grupo })),
    } });
    if (error) { let msg = error.message; try { const j = await error.context.json(); msg = j.erro || msg; } catch {} throw new Error(msg); }
    if (!data || data.erro) throw new Error(data?.erro || 'sem resposta');
    const trip = C.S.trip.some(t => t.id === data.tripulante_id) ? data.tripulante_id : acharTrip(data.nome_no_documento);
    const naPlanilha = colsValidas().some(c => c.coluna === data.coluna);
    x.f = { trip: trip || preTrip || '', col: naPlanilha ? data.coluna : (data.tipo_no_documento ? 'EXTRA' : ''), titulo: naPlanilha ? '' : String(data.tipo_no_documento || '').replace(/\s+/g, ' ').trim().slice(0, 90), emissao: data.emissao || '', validade: data.validade || '', indet: !!data.indeterminado, numero: data.numero || '' };
    x.conf = data.confianca; x.obs = data.observacao; x.nomeDoc = data.nome_no_documento; x.tipoDoc = data.tipo_no_documento;
    if (preTrip && trip && trip !== preTrip) { x.obs = `A IA achou outro tripulante (${data.nome_no_documento}). Confira. ` + (x.obs || ''); x.duvida = true; }
    if (data.confianca === 'baixa') x.duvida = true;
    // certificado sem assinatura: avisa e só salva quando você clicar
    const obsAss = /assinatura|assinad/i.test(data.observacao || '') && !/qr|digital|eletr[oô]nic|autenticidade/i.test(data.observacao || '');   // QR de autenticidade dispensa assinatura
    if (data.sem_assinatura === true || obsAss) {
      x.duvida = true; x.f.semass = true;
      if (!/assinatura/i.test(x.obs || '')) x.obs = 'Parece estar sem assinatura. Confira antes de salvar. ' + (x.obs || '');
    }
  } catch (e) {
    x.erro = 'Leitura automática indisponível (' + (e.message || e) + ').';
  }
  x.estado = 'pronto';
  // confiança alta: salva sem mostrar · média: mostra e salva sozinho em 10 s se você não mexer · baixa (ou dúvida): só salva quando você clicar
  // sem número fica em branco, sem validade fica indeterminada
  if (!x.erro && !x.duvida && podeAuto(x.f)) {
    if (x.conf === 'media') { iniciarContagem(x); return redesenharFila(); }
    x.auto = true;
    if (await autoSalvar(x)) return;
    x.auto = false;
  }
  redesenharFila();
}

async function autoSalvar(x) {
  const desc = `${nomeCurto(C.S.trip.find(t => t.id === x.f.trip))} · ${x.f.col === 'EXTRA' ? x.f.titulo + ' (Outros documentos)' : (C.S.cols.find(c => c.coluna === x.f.col)?.certificado || x.f.col)}`;
  if (await salvar(x, true)) { AUTO.n++; AUTO.lista.push(desc); agendarAviso(); return true; }
  return false;
}
function iniciarContagem(x) {
  x.contagem = 10;
  x.timer = setInterval(async () => {
    if (!x.contagem || !FILA.includes(x) || x.estado !== 'pronto') { x.contagem = null; return clearInterval(x.timer); }
    x.contagem--;
    const el = document.getElementById('cd-' + x.id);
    if (el) el.textContent = x.contagem;
    if (x.contagem <= 0) {
      clearInterval(x.timer); x.contagem = null;
      x.auto = true;
      if (podeAuto(x.f) && await autoSalvar(x)) return;
      x.auto = false; x.v = (x.v || 0) + 1; redesenharFila();
    }
  }, 1000);
}
function pararContagem(x) {
  if (!x.contagem) return;
  clearInterval(x.timer); x.contagem = null;
  document.getElementById('cd-' + x.id)?.closest('.contagem')?.remove();   // some o aviso sem redesenhar o cartão (não perde o campo que você tocou)
}

// ---- salvamento automático ----
const AUTO = { n: 0, t: null, lista: [] };
function podeAuto(f) {
  if (!f.trip || !C.S.trip.some(t => t.id === f.trip)) return false;
  if (f.col === 'EXTRA') return !!(f.titulo || '').trim();
  const col = C.S.cols.find(c => c.coluna === f.col);
  if (!col) return false;
  if (col.sem_validade && !f.emissao && !f.validade) return false;   // precisa de alguma data para a planilha
  return true;
}
function agendarAviso() {
  clearTimeout(AUTO.t);
  AUTO.t = setTimeout(async () => {
    const n = AUTO.n; AUTO.n = 0;
    const falta = FILA.filter(y => y.estado === 'pronto').length;
    if (n) C.toast(`${n} certificado(s) salvo(s) sozinho(s)${falta ? ` · ${falta} para conferir` : ''}`);
    await C.carregarCert();
    // só redesenha a tela inteira quando ninguém está conferindo nem lendo; senão atualiza só a fila
    if (FILA.length) redesenharFila(); else { AUTO.lista = []; C.redesenhar(); }
  }, 1200);
}

async function salvar(x, lote = false) {
  const { sb, R, toast } = C;
  const f = x.f;
  const extra = f.col === 'EXTRA';
  const t = C.S.trip.find(y => y.id === f.trip), col = extra ? { coluna: 'EXTRA' } : C.S.cols.find(c => c.coluna === f.col);
  const aviso = m => { if (lote) { x.erro = m + '.'; redesenharFila(); } else toast(m); return false; };
  if (!t || !col) return aviso('Escolha o tripulante e o certificado');
  if (extra && !(f.titulo || '').trim()) return aviso('Escreva o nome do documento');
  if (!extra && !f.indet && !f.validade && !col.sem_validade) f.indet = true;   // sem validade no documento: indeterminada
  if (!extra && col.sem_validade && !f.emissao && !f.validade) return aviso('Informe a data de emissão');
  x.estado = 'salvando'; redesenharFila();
  try {
    // 1. arquivo: se o envio para leitura falhou, sobe agora
    if (!x.caminho) {
      x.caminho = `entrada/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${paraLer.type === 'image/jpeg' && paraLer !== x.arquivo ? 'jpg' : ext(x.arquivo.name)}`;
      const up = await sb.storage.from('certificados').upload(x.caminho, x.arquivo, { contentType: tipoMime(x.arquivo) });
      if (up.error) throw up.error;
    }
    const ref = f.validade || f.emissao || R.iso(R.hoje());
    const legivel = caminhoPadrao({ coluna: col.coluna, validade: f.indet ? null : f.validade, atual: true, caminho: x.arquivo.name, nome_original: extra ? f.titulo : x.arquivo.name }, t).nome
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\-. ()]+/g, ' ').replace(/\s+/g, ' ').trim();
    const destino = `${t.id}/${col.coluna}/${ref}_${Date.now().toString(36)} ${legivel}`;
    const menor = t.id !== OSCAR ? await comprimir(x.arquivo) : null;
    let destinoFinal = destino;
    if (menor) {
      destinoFinal = destino.replace(/\.[a-z0-9]+$/i, '.' + menor.ext);
      const up = await sb.storage.from('certificados').upload(destinoFinal, menor.blob, { contentType: menor.tipo, upsert: true });
      if (up.error) throw up.error;
      await sb.storage.from('certificados').remove([x.caminho]);      // apaga o original que a IA leu
    } else if (t.id === OSCAR && x.leitura) {
      // seus certificados: guarda o ORIGINAL intacto (a cópia aliviada foi só para a IA ler)
      const up = await sb.storage.from('certificados').upload(destino, x.arquivo, { contentType: tipoMime(x.arquivo), upsert: true });
      if (up.error) throw up.error;
      await sb.storage.from('certificados').remove([x.caminho]);
    } else {
      const mv = await sb.storage.from('certificados').move(x.caminho, destino);
      if (mv.error) throw mv.error;
    }
    x.caminho = null;
    // 2. versões anteriores: as do Oscar ficam guardadas; as dos outros são substituídas
    let { data: velhos } = await sb.from('cert_arquivos').select('*').eq('tripulante_id', t.id).eq('coluna', col.coluna).eq('atual', true);
    if (extra) velhos = (velhos || []).filter(v => (v.nome_original || '').trim().toLowerCase() === f.titulo.trim().toLowerCase());   // outro documento: só substitui o de mesmo nome
    if (velhos?.length) {
      if (t.id === OSCAR) await sb.from('cert_arquivos').update({ atual: false }).in('id', velhos.map(v => v.id));
      else {
        await sb.storage.from('certificados').remove(velhos.map(v => v.caminho));
        await sb.from('cert_arquivos').delete().in('id', velhos.map(v => v.id));
      }
    }
    let r = await sb.from('cert_arquivos').insert({ tripulante_id: t.id, coluna: col.coluna, caminho: destinoFinal, nome_original: extra ? f.titulo.trim() : x.arquivo.name, emissao: f.emissao || null, validade: f.indet ? null : (f.validade || null), numero: f.numero || null, atual: true, enviado_por: C.email(), sem_assinatura: !!f.semass });
    if (r.error) throw r.error;
    if (extra) { FILA.splice(FILA.indexOf(x), 1); if (!lote) { toast(`${f.titulo} de ${t.nome.split(' ')[0]} salvo`); await C.carregarCert(); C.redesenhar(); } return true; }
    // 3. planilha geral
    const dataValor = col.sem_validade ? (f.emissao || f.validade) : f.validade;
    const valor = f.indet ? 'Indeter.' : R.br(R.d(dataValor));
    r = await sb.from('certificados').upsert({ tripulante_id: t.id, coluna: col.coluna, grupo: col.grupo, certificado: col.certificado, valor, validade: f.indet || col.sem_validade ? null : f.validade, arquivo: destinoFinal, atualizado_em: new Date().toISOString() }, { onConflict: 'tripulante_id,coluna' });
    if (r.error) throw r.error;
    const agora = new Date();
    await sb.from('planilha_meta').upsert({ chave: 'ultima_atualizacao', valor: `Última atualização: ${R.br(agora)} ${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}` });
    FILA.splice(FILA.indexOf(x), 1);
    if (!lote) { toast(`${col.certificado.split(' - ')[0]} de ${t.nome.split(' ')[0]} salvo`); await C.carregarCert(); C.redesenhar(); }
    return true;
  } catch (e) {
    x.estado = 'pronto'; x.erro = 'Não salvou: ' + (e.message || e) + '.'; redesenharFila();
    return false;
  }
}

export async function abrirArquivo(caminho) { return verArquivo(caminho, caminho.split('/').pop()); }

// Visualizador na própria tela (PDF desenhado página por página, funciona igual no PC e no iPhone) com Baixar e Compartilhar.
// Admin pode girar as páginas e salvar: no PDF só muda a rotação da página (/Rotate), sem perder qualidade.
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
export async function verArquivo(caminho, titulo, opc = {}) {
  const { esc, toast } = C;
  const e = ext(caminho);
  const tipo = e === 'pdf' ? 'application/pdf' : e === 'png' ? 'image/png' : 'image/jpeg';
  const nomeArq = `${String(opc.nome || titulo || 'documento').replace(/[\\/:*?"<>|]+/g, ' - ').trim()}.${e}`;
  // fotos dos seus próprios certificados não giram aqui: girar foto recomprime, e os seus originais ficam intactos
  // opc.salvarGiro: tripulante na própria pasta (com PIN) — quem salva é o servidor, só em PDF
  const podeGirar = opc.salvarGiro ? e === 'pdf' : (!opc.url && !opc.bucket && C.S.papel === 'admin' && (e === 'pdf' || !caminho.startsWith(OSCAR + '/')));
  const ov = document.createElement('div');
  ov.className = 'visor';
  ov.innerHTML = `<div class="visor-topo"><button class="link" id="vz-fechar" style="color:#fff;font-size:16px">‹ Fechar</button>
    <div class="visor-tit">${esc(titulo || '')}</div>
    <div style="display:flex;gap:6px">${podeGirar ? '<button class="btn sm vz-ghost" id="vz-girar" disabled title="Girar páginas">⟳ Girar</button>' : ''}<button class="btn sm" id="vz-baixar" disabled>Baixar</button>${navigator.share ? '<button class="btn sm vz-ghost" id="vz-comp" disabled>Compartilhar</button>' : ''}</div></div>
    <div class="visor-giro" id="vz-giro" hidden>
      <span>Girar ${'<b id="vz-qual">todas as páginas</b>'}:</span>
      <button class="btn sm vz-ghost" data-g="-90">↺ 90°</button><button class="btn sm vz-ghost" data-g="90">↻ 90°</button><button class="btn sm vz-ghost" data-g="180">180°</button>
      <span style="flex:1"></span><button class="btn sm vz-ghost" id="vz-desf">Desfazer</button><button class="btn sm" id="vz-salvar" disabled style="background:#fff;color:var(--navy)">Salvar</button>
    </div>
    <div class="visor-corpo" id="vz-corpo"><div class="visor-msg"><span class="spin"></span> Abrindo…</div></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const fechar = () => { ov.remove(); document.body.style.overflow = ''; window.removeEventListener('popstate', fechar); };
  ov.querySelector('#vz-fechar').onclick = () => history.back();
  history.pushState({ visor: 1 }, '');
  window.addEventListener('popstate', fechar);
  let data = null, error = null;
  if (opc.url) { try { const r = await fetch(opc.url); if (!r.ok) throw new Error('link expirado, atualize a página'); data = await r.blob(); } catch (e) { error = e; } }
  else ({ data, error } = await C.sb.storage.from(opc.bucket || 'certificados').download(caminho));
  if (error || !data) { ov.querySelector('#vz-corpo').innerHTML = `<div class="visor-msg">Não abriu: ${esc(error?.message || 'arquivo não encontrado')}</div>`; return; }
  const original = new Uint8Array(await data.arrayBuffer());
  let bytes = original, blob, url;
  const corpo = ov.querySelector('#vz-corpo');
  const preparar = () => { blob = new Blob([bytes], { type: tipo }); if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(blob); };
  preparar();
  const bx = ov.querySelector('#vz-baixar');
  bx.disabled = false;
  bx.onclick = () => { const a = document.createElement('a'); a.href = url; a.download = nomeArq; a.click(); };
  const cp = ov.querySelector('#vz-comp');
  if (cp) { cp.disabled = false; cp.onclick = async () => { try { await navigator.share({ files: [new File([blob], nomeArq, { type: tipo })], title: titulo }); } catch (er) { if (er.name !== 'AbortError') toast('Não deu para compartilhar'); } }; }

  let pagSel = null;   // null = todas as páginas
  let giros = [];      // quanto cada página girou (para o servidor repetir o mesmo giro)
  async function desenhar() {
    if (tipo !== 'application/pdf') { corpo.innerHTML = `<img src="${url}" class="visor-pag" alt="">`; return; }
    try {
      const pdfjs = await import(PDFJS);
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS.replace('pdf.min.mjs', 'pdf.worker.min.mjs');
      const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      corpo.innerHTML = doc.numPages > 1 ? `<div class="visor-msg" style="padding:6px">${doc.numPages} páginas${podeGirar ? ' · para girar só uma, toque nela com “Girar” aberto' : ''}</div>` : '';
      const larg = Math.min(corpo.clientWidth - 16, 900);
      for (let i = 1; i <= Math.min(doc.numPages, 30); i++) {
        if (!ov.isConnected) return;
        const pg = await doc.getPage(i);
        const v1 = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: (larg / v1.width) * Math.min(window.devicePixelRatio || 1, 2) });
        const cv = document.createElement('canvas');
        cv.width = vp.width; cv.height = vp.height; cv.className = 'visor-pag' + (pagSel === i - 1 ? ' sel' : ''); cv.style.width = larg + 'px'; cv.dataset.p = i - 1;
        corpo.appendChild(cv);
        await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      }
    } catch (er) {
      corpo.innerHTML = `<iframe src="${url}" style="width:100%;height:100%;border:0;background:#fff"></iframe>`;
    }
  }
  await desenhar();
  if (!podeGirar) return;

  const barra = ov.querySelector('#vz-giro'), salvar = ov.querySelector('#vz-salvar'), qual = ov.querySelector('#vz-qual');
  const gir = ov.querySelector('#vz-girar');
  gir.disabled = false;
  gir.onclick = () => { barra.hidden = !barra.hidden; };
  corpo.onclick = ev => {
    const cv = ev.target.closest('canvas[data-p]');
    if (!cv || barra.hidden) return;
    pagSel = pagSel === +cv.dataset.p ? null : +cv.dataset.p;
    corpo.querySelectorAll('canvas[data-p]').forEach(c => c.classList.toggle('sel', +c.dataset.p === pagSel));
    qual.textContent = pagSel === null ? 'todas as páginas' : `a página ${pagSel + 1}`;
  };
  const mudou = () => { salvar.disabled = bytes === original; };
  barra.querySelectorAll('[data-g]').forEach(b => b.onclick = async () => {
    const g = +b.dataset.g;
    barra.querySelectorAll('button').forEach(x => x.disabled = true);
    try {
      if (tipo === 'application/pdf') {
        const { PDFDocument, degrees } = await import('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm');
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        doc.getPages().forEach((p, i) => { if (pagSel === null || pagSel === i) { p.setRotation(degrees(((p.getRotation().angle + g) % 360 + 360) % 360)); giros[i] = (giros[i] || 0) + g; } else giros[i] = giros[i] || 0; });
        bytes = await doc.save({ useObjectStreams: false });
      } else {
        const img = await createImageBitmap(new Blob([bytes], { type: tipo }));
        const vira = Math.abs(g) === 90, cv = document.createElement('canvas');
        cv.width = vira ? img.height : img.width; cv.height = vira ? img.width : img.height;
        const cx = cv.getContext('2d'); cx.translate(cv.width / 2, cv.height / 2); cx.rotate(g * Math.PI / 180); cx.drawImage(img, -img.width / 2, -img.height / 2);
        bytes = new Uint8Array(await (await new Promise(ok => cv.toBlob(ok, tipo, 0.95))).arrayBuffer());
      }
      preparar(); await desenhar();
    } catch (er) { toast('Não deu para girar: ' + (er.message || er)); }
    barra.querySelectorAll('button').forEach(x => x.disabled = false); mudou();
  });
  ov.querySelector('#vz-desf').onclick = async () => { bytes = original; giros = []; preparar(); await desenhar(); mudou(); };
  salvar.onclick = async () => {
    salvar.disabled = true; salvar.textContent = 'Salvando…';
    const { error: er } = opc.salvarGiro ? await opc.salvarGiro(giros.map(g => ((g % 360) + 360) % 360)) : await C.sb.storage.from('certificados').update(caminho, blob, { contentType: tipo, upsert: true });
    salvar.textContent = 'Salvar';
    if (er) { toast('Não salvou: ' + er.message); salvar.disabled = false; return; }
    toast('Página girada e salva'); barra.hidden = true;
  };
}

export async function versoes(tripId) {
  const { data } = await C.sb.from('cert_arquivos').select('*').eq('tripulante_id', tripId).order('criado_em', { ascending: false });
  return data || [];
}

// ---------- Seções da pasta (mesma ordem na tela, no zip e na pasta do QR) ----------
export const SECOES = [
  { id: 'topo', titulo: 'CIR e ASO' }, { id: 'vac', titulo: 'Vacinas' }, { id: 'mar', titulo: 'Documentos Marinha' },
  { id: 'dp', titulo: 'Certificados de DP' }, { id: 'nr', titulo: 'Certificados NR' }, { id: 'pb', titulo: 'Certificados Plataforma Petrobras' },
  { id: 'bram', titulo: 'Certificados Bram' }, { id: 'con', titulo: 'Contratual' }, { id: 'out', titulo: 'Outros documentos' },
];
const LETRA = { topo: 'A) CIR e ASO', vac: 'B) Vacinas', mar: 'C) Documentos Marinha', dp: 'D) Certificados de DP', nr: 'E) Certificados NR',
  pb: 'F) Certificados Plataforma Petrobras', bram: 'G) Certificados Bram', con: 'H) Contratual', out: 'I) Outros documentos', pes: 'J) Documentos pessoais' };
const COL_PESSOAIS = new Set(['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'CS']);
const RX_PESSOAL = /\b(cpf|rg|identidade|t[ií]tulo\s+(de\s+)?eleit|passaporte|visto|cnh|habilita[cç][aã]o\s+de\s+motorista|carteira\s+nacional\s+de\s+habilita|pis|pasep|ctps|carteira\s+de\s+trabalho|certid[aã]o|escolaridade|diploma|hist[oó]rico\s+escolar|contrato|curr[ií]culo|foto\s*3x4|comprovante\s+de\s+resid)/i;
const semAc = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function secaoDe(col) {
  if (!col) return 'out';
  if (COL_PESSOAIS.has(col.coluna)) return 'pes';
  if (col.coluna === 'V' || col.coluna === 'O') return 'topo';
  const g = col.grupo || '';
  if (/vacina/i.test(g)) return 'vac';
  if (/1031/.test(g)) return 'mar';
  if (/\bDP\b/.test(g)) return 'dp';
  if (/academy|NR/i.test(g)) return /^\s*NR\b/i.test(col.certificado || '') ? 'nr' : 'bram';
  if (/sispat|PB/i.test(g)) return 'pb';
  if (/contratual/i.test(g)) return 'con';
  return 'out';
}
// documento avulso ("Outros"): pelo nome e pelo que a leitura do texto marcou (v.secao)
export function secaoAvulso(v) {
  if (v.secao_fixa && v.secao) return v.secao;   // categoria escolhida à mão no ⋯
  const n = semAc(v.nome_original || v.caminho);
  if (v.secao === 'pes' || RX_PESSOAL.test(n)) return 'pes';
  if (/vacina|antitetan|febre amarela|covid/.test(n)) return 'vac';
  if (v.secao === 'vac' || v.secao === 'mar') return v.secao;   // ex.: emitido pela Capitania dos Portos
  if (/aquaviari|cfaq|apm[aq]?\b|caderneta de marit|graca aranha|bras de aguiar|marinha|capitania|\bdpc\b|stcw|\bcir\b/.test(n)) return 'mar';
  if (/\bcpd\b|continuous prof|posicionamento dinamico|\bdp\b/.test(n)) return 'dp';
  if (/\bnr\s*-?\s*\d/.test(n)) return 'nr';
  if (v.secao === 'dp' || v.secao === 'nr' || v.secao === 'pb' || v.secao === 'bram') return v.secao;
  if (/petrobr|sispat/.test(n)) return 'pb';
  return 'out';
}
export const secaoArquivo = v => v.coluna === 'EXTRA' ? secaoAvulso(v) : secaoDe(C.S.cols.find(c => c.coluna === v.coluna));

// ---------- Nome padrão do arquivo baixado ----------
// <CARGO> <Primeiro> <Último> - <Certificado> - <carga horária> - Val. dd.mm.aaaa   (Marinha: sem carga horária)
const limpa = s => String(s || '').replace(/[\\/:*?"<>|]+/g, ' - ').replace(/\s+-\s+-\s+/g, ' - ').replace(/\s+/g, ' ').trim().replace(/[\s-]+$/, '').replace(/^[\s-]+/, '');
export function nomeCurto(t) {
  if (t.nome_curto) return `${t.cargo} ${t.nome_curto}`.trim();
  const p = t.nome.trim().split(/\s+/), lig = ['da', 'de', 'do', 'dos', 'das', 'e'];
  const seg = p.slice(1).find(w => !lig.includes(w.toLowerCase()));
  return `${t.cargo} ${p[0]}${seg ? ' ' + seg : ''}`;
}
const RX_HORAS = /\b(\d{1,3})\s*(h\b|hs\b|hrs?\b|horas?\b|min\b|minutos?\b)/i;
function cargaHoraria(...fontes) {
  for (const f of fontes) { const m = RX_HORAS.exec(f || ''); if (m) return /^m/i.test(m[2]) ? `${m[1]} min` : `${m[1]}h`; }
  return '';
}
const semHoras = s => String(s || '').replace(/\s*\+?\s*\(?\s*\b\d{1,3}\s*(h|hs|hrs?|horas?|min|minutos?)\b\s*\)?/gi, ' ');
const nrPadrao = s => String(s || '').replace(/\bNR\s*-?\s*(\d{1,2})\b\s*(e\s*\d{1,2}\b)?\s*-?\s*/i, (m, a, b) => `NR-${a.padStart(2, '0')}${b ? ' ' + b.trim() : ''} - `);
export function tituloLimpo(v, t) {
  let s = String(v.nome_original || v.caminho.split('/').pop()).replace(/\.(pdf|jpe?g|png)$/i, '').replace(/^[0-9a-f]{8}-/, '').replace(/_/g, ' ');
  s = s.replace(/^\s*\d+\)\s*/, '').replace(/\s*-?\s*val\.?\s*[\d.:/]*\s*(pdf)?\s*$/i, '').replace(/\s*\(\d+\)\s*$/, '');
  const nomes = norm(t.nome);
  const partes = s.split(/\s+[-–]\s+/).filter(x => { const w = norm(x); return !(w.length && w.filter(y => nomes.includes(y)).length >= 1 && w.every(y => nomes.includes(y) || /^(imt|oqn|cmt|chm|scm|oqm|mnc|mnm|cza|taa|elt|on|om)$/.test(y))); });
  return limpa(partes.join(' - ') || s);
}
// título do certificado (sem o nome da pessoa) + carga horária, como aparece na pasta
export function tituloPadrao(v, t, col) {
  const sec = col ? secaoDe(col) : secaoAvulso(v);
  const orig = tituloLimpo(v, t);
  let tipo = col && col.certificado ? col.certificado.replace(/\s*\(Validade[^)]*\)/i, '').replace(/^\s*\d+\)\s*/, '') : orig;
  const horas = sec === 'mar' || sec === 'pes' ? '' : cargaHoraria(col ? orig : '', tipo);
  if (col) {   // "+ (Reciclagem)" do nome da coluna só entra se o arquivo for mesmo de reciclagem
    tipo = tipo.replace(/\s*(\+|\be\b)?\s*\(?\s*reciclagem\s*\)?/i, '');
    if (/reciclagem/i.test(orig)) tipo += ' - Reciclagem';
  }
  tipo = limpa(nrPadrao(semHoras(tipo)).replace(/\s+-\s*$/, '').replace(/\s+-\s+-\s+/g, ' - '));
  return horas ? `${tipo} - ${horas}` : tipo;
}
function validadeTxt(v, t) {
  if (v.validade) return ` - Val. ${C.R.br(C.R.d(v.validade)).replace(/\//g, '.')}`;
  const c = (C.S.cert || []).find(x => x.tripulante_id === t.id && x.coluna === v.coluna);
  if (c && v.atual !== false) {
    if (c.validade) return ` - Val. ${C.R.br(C.R.d(c.validade)).replace(/\//g, '.')}`;
    if (/indeter/i.test(c.valor || '')) return ' - Val. Indeterminada';
  }
  return '';
}
export function nomePadrao(v, t) {
  const col = v.coluna === 'EXTRA' ? null : C.S.cols.find(c => c.coluna === v.coluna);
  return `${nomeCurto(t)} - ${tituloPadrao(v, t, col).slice(0, 110)}${validadeTxt(v, t)}`;
}
export function caminhoPadrao(v, t) {
  const pessoa = nomeCurto(t);
  let pasta = LETRA[secaoArquivo(v)] || LETRA.out;
  if (!v.atual) pasta = 'Histórico (vencidos e substituídos)';
  return { pasta: `${pessoa}/${pasta}`, nome: `${nomePadrao(v, t)}.${ext(v.caminho)}` };
}

async function juntarNoZip(zip, t, lista, log) {
  const usados = {};
  let n = 0;
  for (const v of lista) {
    const { data, error } = await C.sb.storage.from('certificados').download(v.caminho);
    if (error) continue;
    const { pasta, nome } = caminhoPadrao(v, t);
    let k = `${pasta}/${nome}`;
    if (usados[k]) k = k.replace(/(\.\w+)$/, ` (${++usados[k]})$1`); else usados[k] = 1;
    zip.file(k, data);
    if (log && ++n % 10 === 0) log(n);
  }
}
function baixarBlob(blob, nome) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click(); }

export async function baixarTodos(t) {
  const { toast, R } = C;
  const vers = await versoes(t.id);
  const lista = t.id === OSCAR ? vers : vers.filter(v => v.atual);
  if (!lista.length) return toast('Nenhum PDF guardado para este tripulante');
  toast(`Organizando ${lista.length} arquivo(s)…`);
  const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
  const zip = new JSZip();
  await juntarNoZip(zip, t, lista);
  baixarBlob(await zip.generateAsync({ type: 'blob' }), `${nomeCurto(t)} - Certificados - ${R.br(R.hoje()).replace(/\//g, '.')}.zip`);
}

// Pasta de toda a tripulação ativa, uma pasta por tripulante (sem os seus históricos)
export async function baixarTodosTripulantes(log) {
  const { sb, R } = C;
  const data = [];
  for (let i = 0; ; i += 1000) { const r = await sb.from('cert_arquivos').select('*').eq('atual', true).order('id').range(i, i + 999); data.push(...(r.data || [])); if (!r.data || r.data.length < 1000) break; }
  const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
  const zip = new JSZip();
  for (const t of C.S.trip) {
    const lista = (data || []).filter(v => v.tripulante_id === t.id);
    if (!lista.length) continue;
    log(`${nomeCurto(t)}: ${lista.length} arquivo(s)`);
    await juntarNoZip(zip, t, lista);
  }
  log('Compactando…');
  baixarBlob(await zip.generateAsync({ type: 'blob' }), `Certificados Turma B - ${R.br(R.hoje()).replace(/\//g, '.')}.zip`);
}

// Importa os pacotes "certificados-<tripulante>.zip" montados pelo Claude (PDFs já organizados, sem gastar IA).
export async function importarPacotes(arquivos, log) {
  const { sb, R } = C;
  const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
  const mime = n => /\.pdf$/i.test(n) ? 'application/pdf' : /\.png$/i.test(n) ? 'image/png' : 'image/jpeg';
  let total = 0;
  for (const f of arquivos) {
    const zip = await JSZip.loadAsync(f);
    const man = JSON.parse(await zip.file('manifest.json').async('string'));
    const t = man.tripulante_id;   // pacote de um tripulante; no modo 'acrescentar' cada item traz o seu
    log(`${f.name}: ${man.itens.length} arquivo(s)…`);
    const linhas = [];
    let n = 0;
    for (const it of man.itens) {
      const dados = new Blob([await zip.file(it.arquivo).async('arraybuffer')], { type: mime(it.arquivo) });
      const tt = it.tripulante_id || t;
      const caminho = `${tt}/${it.arquivo}`;
      const up = await sb.storage.from('certificados').upload(caminho, dados, { contentType: mime(it.arquivo), upsert: true });
      if (up.error) { log(`  erro em ${it.arquivo}: ${up.error.message}`); continue; }
      linhas.push({ tripulante_id: tt, coluna: it.coluna, caminho, nome_original: it.titulo, validade: it.validade, atual: it.atual, enviado_por: 'importação' });
      if (++n % 10 === 0) log(`  ${n}/${man.itens.length}`);
    }
    if (!man.acrescentar) await sb.from('cert_arquivos').delete().eq('tripulante_id', t).eq('enviado_por', 'importação');   // pacote completo substitui a importação anterior
    for (let i = 0; i < linhas.length; i += 200) { const r = await sb.from('cert_arquivos').insert(linhas.slice(i, i + 200)); if (r.error) log('  ' + r.error.message); }
    // liga o PDF atual a cada linha da planilha (e atualiza a validade se o arquivo for mais novo)
    for (const l of linhas.filter(l => l.atual && l.coluna !== 'EXTRA')) {
      const col = C.S.cols.find(c => c.coluna === l.coluna); if (!col) continue;
      const atual = C.S.cert.find(c => c.tripulante_id === l.tripulante_id && c.coluna === l.coluna);
      const upd = { tripulante_id: l.tripulante_id, coluna: l.coluna, grupo: col.grupo, certificado: col.certificado, arquivo: l.caminho, atualizado_em: new Date().toISOString() };
      if (l.validade && !col.sem_validade && (!atual?.validade || l.validade > atual.validade)) { upd.validade = l.validade; upd.valor = R.br(R.d(l.validade)); }
      else if (!atual) upd.valor = l.validade ? R.br(R.d(l.validade)) : 'Ok';
      await sb.from('certificados').upsert(upd, { onConflict: 'tripulante_id,coluna' });
    }
    total += linhas.length;
    log(`  ✓ ${linhas.length} guardado(s)`);
  }
  await C.carregarCert();
  return total;
}
