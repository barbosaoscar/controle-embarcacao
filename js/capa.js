// Capa padronizada da pasta física (Rosto) e Planilha geral no modelo da empresa (Controle Geral).
let C = null;   // { R, esc, S, carregarCert, app, toast }
export function initCapa(ctx) { C = ctx; }

const ORDEM_GRUPOS = ['Vacinas/ASO', 'Certificados (1031 e 1034)', 'Certificados de DP/ BTC', 'Bram Academy / NRs', 'Contratual', 'SISPAT/ PB', 'Outros:'];   // mesma ordem da pasta no app
const TITULO = { 'Certificados (1031 e 1034)': 'Documentos Marinha', 'Vacinas/ASO': 'ASO e Vacinas', 'Certificados de DP/ BTC': 'Certificados de DP / BTC', 'SISPAT/ PB': 'SISPAT / Petrobras', 'Outros:': 'Outros' };

function parseValor(v) {
  const m = String(v || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}
function cor(c, col) {
  if (!c || c.ignorar || col.sem_validade || (C.coberto && C.coberto(c))) return '';
  const dt = c.validade ? C.R.d(c.validade) : parseValor(c.valor);
  if (!dt) return '';
  const d = C.R.difDias(C.R.hoje(), dt);
  return d < 0 ? 'cv' : d <= 30 ? 'ca' : d <= 90 ? 'cg' : '';
}

function htmlCapa(t, qr) {
  const { esc, S, R } = C;
  const certs = S.cert.filter(c => c.tripulante_id === t.id);
  const grupos = ORDEM_GRUPOS.map(g => {
    const linhas = S.cols.filter(col => col.grupo === g && col.certificado && col.coluna !== 'CT').map(col => ({ col, c: certs.find(c => c.coluna === col.coluna) }))
      .filter(x => x.c && x.c.valor && x.c.valor.trim() !== '-');
    return { g, linhas };
  }).filter(x => x.linhas.length);
  const obs = certs.find(c => c.coluna === 'CT' && c.valor && c.valor !== '-');
  return `<section class="capa">
    <div class="capa-topo">${qr ? `<div class="capa-qr">${qr}<span>Minha pasta</span></div>` : ''}<div class="capa-barco">STIM STAR BRASIL</div><div class="capa-nome">${esc(t.nome.toUpperCase())}</div>
      <div class="capa-sub">${esc(t.categoria || t.cargo)} / ${esc(t.cargo)} · Turma ${esc(t.turma || 'B')}</div></div>
    <div class="capa-info"><div><b>Controle de Certificados impresso em:</b><br><span class="capa-data">${R.br(R.hoje())}</span></div>
      <div class="capa-leg"><b>LEGENDA</b><span class="cg">Verde</span> vence nos próximos 2 a 3 meses<br><span class="ca">Amarelo</span> vence nos próximos 30 dias<br><span class="cv">Vermelho</span> vencido</div></div>
    ${grupos.map(({ g, linhas }) => `<div class="capa-grupo">${esc(TITULO[g] || g)}</div>
      <table class="capa-t"><thead><tr><th style="width:26px">N˚</th><th>Certificados</th><th style="width:92px">Validade</th></tr></thead><tbody>
      ${linhas.map(({ col, c }, i) => `<tr><td class="n">${i + 1}</td><td>${esc(col.certificado)}</td><td class="val ${cor(c, col)}">${esc(c.valor)}${C.coberto && C.coberto(c) && (() => { const d = c.validade ? C.R.d(c.validade) : parseValor(c.valor); return d && d < C.R.hoje(); })() ? '<br><small>ok pela reciclagem</small>' : ''}</td></tr>`).join('')}</tbody></table>`).join('')}
    ${obs ? `<div class="capa-grupo">Observações</div><div class="capa-obs">${esc(obs.valor)}</div>` : ''}
  </section>`;
}

export async function telaCapa(arg) {
  const { S, esc } = C;
  if (!S.cols.length) await C.carregarCert();
  const lista = arg === 'todos' ? S.trip : S.trip.filter(t => t.id === arg);
  C.app.innerHTML = `<div class="capa-barra noprint"><a class="link" href="${arg === 'todos' ? '#certificados' : '#tripulante/' + encodeURIComponent(arg)}">‹ Voltar</a>
    <span>${lista.length === 1 ? 'Capa da pasta: ' + esc(lista[0].nome) : `Capas das pastas (${lista.length} tripulantes)`}</span>
    <button class="btn sm" id="imprimir">Imprimir / Salvar PDF</button></div>
    <div class="capas">${lista.map(t => htmlCapa(t)).join('')}</div>`;
  // QR da pasta pessoal no canto de cada capa
  if (C.qr) C.qr(lista.map(t => t.id)).then(m => { document.querySelector('.capas').innerHTML = lista.map(t => htmlCapa(t, m[t.id])).join(''); caberNaPagina(); }).catch(() => {});
  caberNaPagina(); setTimeout(caberNaPagina, 600);
  window.onbeforeprint = caberNaPagina;
  document.getElementById('imprimir').onclick = () => { caberNaPagina(); window.print(); };
}
// cada tripulante numa folha A4: se a lista for maior que a página, a capa encolhe até caber
function caberNaPagina() {
  const mm = 96 / 25.4, alturaA4 = 258 * mm;   // área útil da folha com a margem que o Safari/Chrome põem
  document.querySelectorAll('.capa').forEach(c => {
    c.style.zoom = ''; c.style.minHeight = '0'; c.style.width = '194mm'; c.style.padding = '6mm 8mm';   // mede como vai sair na folha
    let z = 1;
    for (let k = 0; k < 4; k++) {
      const h = c.scrollHeight * z;   // altura do conteúdo já com o zoom
      if (h <= alturaA4) break;
      z = Math.max(0.45, z * alturaA4 / h - 0.005); c.style.zoom = z;
    }
    c.style.minHeight = ''; c.style.width = ''; c.style.padding = '';
  });
  // imagens (QR) que terminam de carregar depois mudam a altura: mede de novo
  document.querySelectorAll('.capa img').forEach(i => { if (!i.complete) i.addEventListener('load', () => setTimeout(caberNaPagina, 50), { once: true }); });
}

// ---------- Planilha geral no modelo da empresa ----------
function carregarScript(src) {
  return new Promise((ok, erro) => { if (window.ExcelJS) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = erro; document.head.appendChild(s); });
}
export async function baixarPlanilhaGeral() {
  const { S, R, toast } = C;
  toast('Montando a planilha…');
  await carregarScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
  const wb = new window.ExcelJS.Workbook();
  await wb.xlsx.load(await (await fetch('forms/templates/controle-certificados.xlsx')).arrayBuffer());
  const ws = wb.getWorksheet('Controle Geral');
  const trip = [...S.trip].sort((a, b) => (a.ordem ?? 99) - (b.ordem ?? 99));
  const extra = trip.length - 17;
  if (extra > 0) ws.duplicateRow(21, extra, true);
  const cols = S.cols.filter(c => c.certificado && /^[A-Z]{1,3}$/.test(c.coluna));   // colunas só do app (ex.: BU-I) não existem no modelo
  const ultimaLinha = Math.max(21, 4 + trip.length);
  for (let i = 0; i < ultimaLinha - 4; i++) {
    const r = 5 + i, t = trip[i];
    ws.getCell(`B${r}`).value = t ? t.cargo : null;
    ws.getCell(`C${r}`).value = t ? t.nome.toUpperCase() : null;
    ws.getCell(`D${r}`).value = t ? (t.categoria || '') : null;
    for (const col of cols) {
      const cel = ws.getCell(`${col.coluna}${r}`);
      if (!t) { cel.value = null; continue; }
      const c = S.cert.find(x => x.tripulante_id === t.id && x.coluna === col.coluna);
      const v = (c?.valor || '').trim();
      const dt = c?.validade ? R.d(c.validade) : parseValor(v);
      cel.value = dt ? new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate())) : (v || '-');
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = `Controle de Certificados Tripulantes - Turma B - ${R.br(R.hoje()).replace(/\//g, '.')}.xlsx`;
  a.click();
}
