import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { SUPABASE_URL, SUPABASE_ANON_KEY, VAPID_PUBLIC_KEY, EMAIL_BORDO } from './config.js';
import * as R from './rotinas.js';
import * as T from './tempo.js';
import * as SV from './servicos.js';
import * as NV from './navio.js';
import * as MN from './manuais.js';
import * as TC from './tripcerts.js';
import * as CP from './capa.js';
import * as PZ from './pasta.js';
import * as AS from './assinaturas.js';
import * as EN from './encerrar.js';
import * as LS from './listas.js';
import * as BD from './bandeiras.js';
import * as NT from './noticias.js';
import * as CT from './contrato.js';
import * as SG from './salvatagem.js';
import * as CI from './cir.js';
import * as PS from './passagem.js';
import * as FL from './fluig.js';
import * as ENF from './enfermaria.js';
import * as RC from './recebimentos.js';
import * as DS from './distancia.js';
import { initArrastar } from './arrastar.js';
import * as INAT from './inatividade.js';
import * as MT from './mensais.js';
import * as UL from './ultimas.js';
import * as NR from './nr12.js';
import * as CZ from './cozinha.js';
import * as BB from './bbs.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const S = { papel: null, cfg: {}, ajustes: [], feitos: new Set(), trip: [], cert: [], cols: [], meta: {}, forms: [], calAberto: false, mesEscala: null };

// ---------- utilidades ----------
queueMicrotask(() => T.initTempo({ app: $app }));
const recarregarCfg = async () => { const { data } = await sb.from('config').select('*'); S.cfg = Object.fromEntries((data || []).map(r => [r.chave, r.valor])); R.definirProximas(S.cfg.periodicas); };
queueMicrotask(() => AS.initAssinaturas({ sb, esc, toast }));
queueMicrotask(() => PZ.initPasta({ sb, R, esc, toast, app: $app, S }));
queueMicrotask(() => CP.initCapa({ R, esc, S, carregarCert, app: $app, toast, coberto: substituido, qr: async ids => { const m = await PZ.linksDe(ids); const o = {}; for (const id of ids) o[id] = await PZ.qrSvg(PZ.urlPasta(m[id]), 3); return o; } }));
queueMicrotask(() => TC.initTripCerts({ sb, R, esc, toast, S, carregarCert, email: () => S.email, redesenhar: () => rotear() }));
queueMicrotask(() => MN.initManuais({ sb, R, esc, toast, app: $app, cfg: () => S.cfg, recarregarCfg, embarque: () => { const h = R.hoje(); return [...escalaLista()].reverse().find(e => e.inicio <= h) || null; } }));
queueMicrotask(() => CZ.initCozinha({ sb, R, esc, toast, app: $app, escalaLista: () => escalaLista(), feito: k => S.feitos.has(k) }));
queueMicrotask(() => BB.initBbs({ sb, R, esc, toast, app: $app, cfg: () => S.cfg, recarregarCfg }));
queueMicrotask(() => NR.initNr12({ sb, R, esc, toast, app: $app, cfg: () => S.cfg, recarregarCfg, escalaLista: () => escalaLista(), feito: k => S.feitos.has(k), recarregar: () => carregarBase() }));
queueMicrotask(() => UL.initUltimas({ sb, R, esc, toast, app: $app, cfg: () => S.cfg, recarregarCfg }));
queueMicrotask(() => MT.initMensais({ sb, R, esc, toast, app: $app, escalaLista: () => escalaLista(), recarregar: () => carregarBase() }));
queueMicrotask(() => NV.initNavio({ sb, R, esc, toast, app: $app, cfg: () => S.cfg, embarque: () => { const h = R.hoje(); return [...escalaLista()].reverse().find(e => e.inicio <= h) || null; }, recarregarCfg: async () => { const { data } = await sb.from('config').select('*'); S.cfg = Object.fromEntries((data || []).map(r => [r.chave, r.valor])); } }));
queueMicrotask(() => DS.initDistancia({ sb, R, esc, toast, app: $app }));
initArrastar(toast);
queueMicrotask(() => RC.initRecebimentos({ sb, R, esc, toast, app: $app, ocorrencias: ocorrenciasRelevantes }));
queueMicrotask(() => ENF.initEnfermaria({ sb, R, esc, toast, app: $app, ocorrencias: ocorrenciasRelevantes }));
queueMicrotask(() => FL.initFluig({ sb, R, esc, toast, app: $app }));
queueMicrotask(() => PS.initPassagem({ sb, R, esc, toast, app: $app, S, ocorrencias: ocorrenciasRelevantes, lembretes: () => lembretes() }));
queueMicrotask(() => CI.initCir({ sb, R, esc, toast, app: $app, S, verArquivo: TC.verArquivo }));
queueMicrotask(() => SG.initSalvatagem({ sb, R, esc, toast, app: $app, S }));
queueMicrotask(() => CT.initContrato({ sb, esc, toast, app: $app, verArquivo: TC.verArquivo }));
queueMicrotask(() => NT.initNoticias({ sb, R, esc, toast, app: $app }));
queueMicrotask(() => LS.initListas({ sb, R, esc, toast, app: $app, S, carregarCert, escalaLista, dispararGerador, verArquivo: TC.verArquivo }));
queueMicrotask(() => SV.initServicos({ sb, R, esc, toast, app: $app, cfg: () => S.cfg, aBordo: iso => R.estadoDia(R.d(iso), escalaLista()) === 'bordo', indicados: servicosIndicados }));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg, ms = 2600) { const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, ms); }
const LOGO_APP = 'icons/logo_chief_mate.png';
const LOGO_BORDO = 'icons/logo_controle.png';
function parseValor(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}
// Certificados que podem vencer enquanto houver a reciclagem válida (regras do Oscar):
// • NR-34 Condições e Meio Ambiente - Admissional (BQ) e NR-30 sozinha - treinamento inicial (BM): cobertos pela NR-30 e 34 Periódico.
// • NR-34 Teste de Estanqueidade inicial 24 h (BU-I): coberto pela reciclagem de 8 h (BU) válida. Os dois ficam guardados.
function coberto_pela_reciclagem(c) {
  const n = c?.certificado || '';
  return c?.coluna === 'BU-I' || c?.coluna === 'BQ' || c?.coluna === 'BM' || /admissional/i.test(n) || (/NR-?\s?30/i.test(n) && !/34/.test(n) && /inicial/i.test(n));
}
const valido = x => { const d = x?.validade ? R.d(x.validade) : parseValor(x?.valor); return d && d >= R.hoje(); };
// Reciclagem válida: para BU-I, a reciclagem de estanqueidade (BU); para os outros, NR-30 periódico, NR-34 periódico ou a unificada
function temReciclagem(tripId, coluna) {
  if (coluna === 'BU-I') return S.cert.some(x => x.tripulante_id === tripId && x.coluna === 'BU' && valido(x));
  return S.cert.some(x => x.tripulante_id === tripId && x.coluna !== 'BU' && /peri[oó]dico/i.test(x.certificado || '') && /30|34/.test(x.certificado || '') && valido(x));
}
// Coberto: certificado dispensável (admissional / inicial) e reciclagem válida. Nunca vira pendência.
function substituido(c) { return !!c && coberto_pela_reciclagem(c) && temReciclagem(c.tripulante_id, c.coluna); }
function situacao(c, col) {
  const v = (c?.valor || '').trim();
  if (!v) return { cls: '', txt: '' };
  if (v === '-') return substituido(c) ? { cls: 'o', txt: 'ok (reciclagem)' } : c.arquivo ? { cls: 'o', txt: 'Ok' } : { cls: '', txt: '–' };   // sem data: ok pela reciclagem, ou tem PDF
  if (c.ignorar) return { cls: 'i', txt: 'não acompanha' };   // marcado para não cobrar renovação
  if (/indeter/i.test(v)) return { cls: 'o', txt: 'Indeter.' };
  const dt = c.validade ? R.d(c.validade) : parseValor(v);
  if (!dt) return { cls: substituido(c) ? 'o' : '', txt: v };
  if (col?.sem_validade) return { cls: '', txt: R.br(dt) };
  const dias = R.difDias(R.hoje(), dt);
  if (substituido(c)) return dias < 0 ? { cls: 'o', txt: 'ok (reciclagem)' } : { cls: 'o', txt: R.br(dt), dias };   // nem vencido nem "a vencer"
  return { cls: dias < 0 ? 'v' : dias <= 90 ? 'a' : 'o', txt: R.br(dt), dias };
}

// ---------- dados ----------
async function carregarBase() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) { S.papel = null; return; }
  const { data: p } = await sb.from('perfis').select('papel').eq('user_id', user.id).maybeSingle();
  S.papel = p?.papel || 'sem-perfil';
  S.email = user.email;
  if (S.papel === 'admin') {
    const [cfg, emb, feitos] = await Promise.all([
      sb.from('config').select('*'),
      sb.from('embarques').select('*').order('inicio'),
      sb.from('rotinas_feitas').select('rotina_id,data_ref,feito_em,turma,dados').gte('data_ref', R.iso(R.addDias(R.hoje(), -90))),
    ]);
    S.cfg = Object.fromEntries((cfg.data || []).map(r => [r.chave, r.valor]));
    R.definirProximas(S.cfg.periodicas);
    S.ajustes = emb.data || [];
    S.feitos = new Set((feitos.data || []).map(f => f.rotina_id + '@' + f.data_ref));
    S.feitoEm = Object.fromEntries((feitos.data || []).filter(f => f.feito_em).map(f => [f.rotina_id + '@' + f.data_ref, f.feito_em]));
    S.turmaDe = Object.fromEntries((feitos.data || []).filter(f => f.turma).map(f => [f.rotina_id + '@' + f.data_ref, f.turma]));
    S.dadosDe = Object.fromEntries((feitos.data || []).filter(f => f.dados).map(f => [f.rotina_id + '@' + f.data_ref, f.dados]));
    S.ultimoMensal = {}; (feitos.data || []).forEach(f => { if (f.feito_em && (!S.ultimoMensal[f.rotina_id] || f.feito_em > S.ultimoMensal[f.rotina_id])) S.ultimoMensal[f.rotina_id] = f.feito_em; });
  } else if (S.papel === 'bordo') {   // só o que as listas da DUV precisam (escala e padrões dos portos)
    const [cfg, emb] = await Promise.all([sb.from('config').select('*'), sb.from('embarques').select('*').order('inicio')]);
    S.cfg = Object.fromEntries((cfg.data || []).map(r => [r.chave, r.valor]));
    S.ajustes = emb.data || [];
  }
}
// O Supabase devolve no máximo 1000 linhas por consulta: busca em páginas
async function todasLinhas(q) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await q().range(i, i + 999);
    if (error) return { data: out.length ? out : null, error };
    out.push(...data); if (data.length < 1000) break;
  }
  return { data: out };
}
const RANK = ['CMT', 'IMT', 'OQN', 'CHM', 'SCM', 'OQM', 'ELT', 'MNC', 'MNM', 'CZA', 'TAA'];
// A bordo primeiro, de comandante a taifeiro; desembarcados embaixo
function ordenarTrip(l) {
  const rk = c => { const i = RANK.indexOf(c); return i < 0 ? 99 : i; };
  return [...l].sort((a, b) => (b.a_bordo ? 1 : 0) - (a.a_bordo ? 1 : 0) || rk(a.cargo) - rk(b.cargo) || (a.ordem ?? 99) - (b.ordem ?? 99) || a.nome.localeCompare(b.nome));
}
async function carregarCert() {
  const tabela = S.papel === 'admin' ? 'tripulantes' : 'tripulantes_bordo';
  const [t, c, cols, meta, ass] = await Promise.all([
    sb.from(tabela).select('*').order('ordem'),
    todasLinhas(() => sb.from('certificados').select('*').order('id')),
    sb.from('planilha_colunas').select('*').order('ordem'),
    sb.from('planilha_meta').select('*'),
    sb.from('cert_arquivos').select('tripulante_id').eq('atual', true).eq('sem_assinatura', true),
  ]);
  S.semAss = {}; (ass.data || []).forEach(a => { S.semAss[a.tripulante_id] = (S.semAss[a.tripulante_id] || 0) + 1; });
  S.tripTodos = ordenarTrip(t.data || []); S.trip = S.tripTodos.filter(x => x.ativo !== false); S.cert = c.data || []; S.cols = cols.data || [];
  S.meta = Object.fromEntries((meta.data || []).map(r => [r.chave, r.valor]));
}
async function carregarForms(e) {
  const { data } = await sb.from('formularios').select('*').gte('data_ref', R.iso(R.addDias(e.inicio, -1))).lte('data_ref', R.iso(e.fim)).order('data_ref').order('codigo');
  S.forms = data || [];
}
function escalaLista() {
  const cfg = S.cfg.escala || { ancora_embarque: '2026-11-18', dias_bordo: 28, dias_folga: 28 };
  const h = R.hoje();
  return R.embarques(cfg, S.ajustes, R.addDias(h, -400), R.addDias(h, 400));
}

// ---------- navegação ----------
const NAV = [
  ['inicio', 'Início', '<path d="M3 10.5 12 3l9 7.5V21H3z"/>'],
  ['tempo', 'Tempo', '<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 11 3.5 3.5 0 0 1 18 18z"/>'],
  ['servicos', 'Serviços', '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>'],
  ['formularios', 'Formulários', '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'],
  ['certificados', 'Certificados', '<circle cx="12" cy="9" r="5"/><path d="m8.5 13-1.5 8 5-3 5 3-1.5-8"/>'],
  ['mais', 'Mais', '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>'],
];
const NAV_BORDO = [
  ['certificados', 'Certificados', '<circle cx="12" cy="9" r="5"/><path d="m8.5 13-1.5 8 5-3 5 3-1.5-8"/>'],
  ['tripulantes', 'Tripulação', '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>'],
];
function desenharNav(rota) {
  const lista = rota === null ? null : S.papel === 'admin' ? NAV : S.papel === 'bordo' && rota ? NAV_BORDO : null;
  if (!lista) { $nav.hidden = true; document.body.classList.add('sem-nav'); return; }
  document.body.classList.remove('sem-nav');
  $nav.hidden = false;
  $nav.classList.toggle('dois', lista === NAV_BORDO);
  $nav.innerHTML = lista.map(([id, nome, svg]) => `<a href="#${id}" class="${rota === id ? 'on' : ''}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>${nome}</a>`).join('');
}
async function rotear(manter = false) {
  const y0 = $app.scrollTop;
  const rota = (location.hash.slice(1) || '').split('/')[0];
  const arg = decodeURIComponent((location.hash.slice(1) || '').split('/')[1] || '');
  if (PAGINA_PASTA) return;
  if (rota === 'meu') { location.replace('pasta.html?t=' + encodeURIComponent(arg)); return; }   // link antigo da pasta: página própria
  marca(); if (!S.papel) { desenharNav(''); return rota === 'login' ? telaLogin() : telaPin(); }
  if (S.papel === 'sem-perfil') { desenharNav(''); return telaSemPerfil(); }
  if (S.papel === 'bordo') {
    if (!manter) $app.scrollTo(0, 0);
    const tripul = ['tripulantes', 'tripform', 'listas'].includes(rota);
    desenharNav(tripul ? 'tripulantes' : 'certificados');
    if (rota === 'tripulante') return telaTripulante(arg);
    if (rota === 'planilha') return telaPlanilha();
    if (rota === 'vencendo') return telaVencendo();
    if (rota === 'faltando') return telaFaltando();
    if (rota === 'capa') return CP.telaCapa(arg);
    if (rota === 'tripulantes') return telaTripulantes();
    if (rota === 'tripform') return telaTripForm(arg);
    if (rota === 'listas') return LS.telaListas();
    return telaBordo();
  }
  const r = rota || 'inicio';
  desenharNav(['servico', 'ata', 'relatorio'].includes(r) ? 'servicos' : ['mare', 'previsao'].includes(r) ? 'tempo' : ['navio', 'manuais', 'noticias', 'contrato', 'salvatagem', 'cir', 'passagem', 'fluig', 'enfermaria', 'recebimentos', 'distancia', 'mensais-turma', 'ultimas', 'nr12', 'cozinha', 'rancho', 'bbs'].includes(r) ? 'mais' : r === 'capa' ? 'certificados' : r);
  if (!manter) $app.scrollTo(0, 0);
  const telas = { cozinha: CZ.telaCozinha, rancho: CZ.telaRancho, bbs: BB.telaBbs, nr12: NR.telaNr12, ultimas: UL.telaUltimas, 'mensais-turma': MT.telaMensaisTurma, inicio: telaInicio, tempo: telaTempo, mare: () => T.telaMare(arg), previsao: () => T.telaPrevisao(arg), servicos: SV.telaServicos, servico: () => SV.telaServico(arg), ata: SV.telaAta, relatorio: SV.telaRelatorio, escala: telaEscala, formularios: telaFormularios, certificados: telaCertificados, mais: telaMais, tripulantes: telaTripulantes, tripulante: () => telaTripulante(arg), planilha: telaPlanilha, vencendo: telaVencendo, faltando: telaFaltando, rotinas: telaRotinas, ajustes: telaAjustes, navio: NV.telaNavio, tripform: () => telaTripForm(arg), encerrar: () => EN.telaEncerrar({ sb, R, esc, toast, app: $app, cfg: () => S.cfg, lista: escalaLista, recarregarCfg }), capa: () => CP.telaCapa(arg), manuais: MN.telaManuais, listas: () => LS.telaListas(), noticias: NT.telaNoticias, contrato: CT.telaContrato, salvatagem: SG.telaSalvatagem, cir: CI.telaCir, passagem: PS.telaPassagem, fluig: FL.telaFluig, enfermaria: ENF.telaEnfermaria, recebimentos: RC.telaRecebimentos, distancia: DS.telaDistancia };
  await (telas[r] || telaInicio)();
  if (manter) $app.scrollTo(0, y0);   // marcou algo: continua de onde estava
  else { const ir = (location.hash.slice(1) || '').split('/')[2]; if (ir) document.getElementById('sec-' + ir)?.scrollIntoView(); }   // ex.: #tripulante/x/pes
}
window.addEventListener('hashchange', () => rotear());

// ---------- marca (ícone e nome) ----------
// Na pasta do tripulante, o atalho na tela inicial tem que abrir a PASTA, não o app do barco:
// sem manifesto o celular grava o endereço atual (com o código da pasta) como destino do atalho.
function marcaPasta(token) {
  document.getElementById('mf')?.remove();
  let t = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (!t) { t = document.createElement('meta'); t.name = 'apple-mobile-web-app-title'; document.head.appendChild(t); }
  t.content = 'Minha pasta';
  document.title = 'Minha pasta de certificados';
  try { if (token) localStorage.setItem('cmr_pasta', token); } catch { }
}
function marca() {
  const adm = S.papel === 'admin';
  if (!document.getElementById('mf')) { const l = document.createElement('link'); l.rel = 'manifest'; l.id = 'mf'; document.head.appendChild(l); }
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.remove();
  const set = (id, attr, v) => { const el = document.getElementById(id); if (el && el.getAttribute(attr) !== v) el.setAttribute(attr, v); };
  set('mf', 'href', adm ? 'manifest.webmanifest' : 'manifest-bordo.webmanifest');
  set('ati', 'href', adm ? 'icons/icon-180.png' : 'icons/bordo-180.png');
  set('fav', 'href', adm ? 'icons/icon-192.png' : 'icons/bordo-192.png');
  set('tc', 'content', adm ? '#13283F' : '#C8102E');
  document.title = adm ? 'Chief Mate Routine' : 'Controle de Certificados';
}

// ---------- login ----------
function telaLogin() {
  $app.innerHTML = `<div class="login"><div class="box">
    <div style="text-align:center;font-family:'Space Grotesk';font-weight:700;font-size:20px;margin-bottom:10px">Entrar</div>
    <form class="form" id="f" style="padding:0">
      <label>E-mail</label><input name="email" type="email" autocomplete="username" required>
      <label>Senha</label><input name="senha" type="password" autocomplete="current-password" required>
      <button class="btn full" style="margin-top:6px">Entrar</button>
      <label style="display:flex;gap:8px;align-items:flex-start;font-weight:500;font-size:13px;margin-top:10px;text-align:left;cursor:pointer"><input type="checkbox" id="compart" style="width:auto;margin-top:2px"${INAT.compartilhado() ? ' checked' : ''}> Computador compartilhado (ex.: PC do passadiço): sair sozinho após 15 min sem uso</label>
    </form>
    <div style="text-align:center;margin-top:14px"><a class="link" href="#">‹ Voltar ao PIN</a></div>
  </div></div>`;
  document.getElementById('f').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const { error } = await sb.auth.signInWithPassword({ email: f.get('email'), password: f.get('senha') });
    if (error) return toast('E-mail ou senha incorretos');
    INAT.setCompartilhado(document.getElementById('compart').checked);
    location.hash = ''; await iniciar();
  };
}
function telaPin() {
  $app.innerHTML = `<div class="login" style="background:#C8102E"><div class="box">
    <img src="${LOGO_BORDO}" alt="Controle de Certificados">
    <div style="text-align:center;font-family:'Space Grotesk';font-weight:700;font-size:20px;letter-spacing:.05em">STIM STAR BRASIL</div>
    <div class="muted" style="text-align:center;margin-top:4px">Digite o PIN de bordo</div>
    <div class="pin">${Array.from({ length: 6 }, (_, i) => `<input inputmode="numeric" maxlength="1" data-i="${i}">`).join('')}</div>
    <button class="btn red full" id="ok">Entrar</button>
    <label style="display:flex;gap:8px;align-items:flex-start;font-weight:500;font-size:13px;margin-top:10px;text-align:left;cursor:pointer"><input type="checkbox" id="compart" style="width:auto;margin-top:2px"${INAT.compartilhado() ? ' checked' : ''}> Computador compartilhado (ex.: PC do passadiço): sair sozinho após 15 min sem uso</label>
    <div style="text-align:center;margin-top:12px"><a class="link" style="color:var(--mut);font-weight:500" href="#login">Entrar com e-mail</a></div>
  </div></div>`;
  const ins = [...$app.querySelectorAll('.pin input')];
  ins[0].focus();
  ins.forEach((el, i) => el.addEventListener('input', () => { el.value = el.value.replace(/\D/g, ''); if (el.value && ins[i + 1]) ins[i + 1].focus(); if (ins.every(x => x.value)) entrar(); }));
  ins.forEach((el, i) => el.addEventListener('keydown', e => { if (e.key === 'Backspace' && !el.value && ins[i - 1]) ins[i - 1].focus(); }));
  const entrar = async () => {
    const pin = ins.map(x => x.value).join('');
    const { error } = await sb.auth.signInWithPassword({ email: EMAIL_BORDO, password: pin });
    if (error) { toast('PIN incorreto'); ins.forEach(x => x.value = ''); ins[0].focus(); return; }
    INAT.setCompartilhado(document.getElementById('compart').checked);
    location.hash = ''; await iniciar();
  };
  document.getElementById('ok').onclick = entrar;
}
function telaSemPerfil() {
  $app.innerHTML = `<div class="login"><div class="box"><h2>Usuário sem perfil</h2><p class="muted">Este login existe, mas ainda não tem perfil (admin ou bordo). Rode o bloco final do arquivo schema.sql no Supabase.</p><button class="btn ghost full" id="sair">Sair</button></div></div>`;
  document.getElementById('sair').onclick = sair;
}
async function sair() { await sb.auth.signOut(); S.papel = null; location.hash = ''; rotear(); }

// ---------- Início ----------
function ocorrenciasRelevantes() {
  const lista = escalaLista();
  const h = R.hoje();
  const atual = R.embarqueAtual(lista, h);
  if (!atual) return { atual: null, occ: [] };
  let occ = R.ocorrencias(atual);
  // na folga, mostra também o 1º rancho do próximo embarque
  const prox = lista.find(e => e.inicio > atual.inicio);
  if (prox) occ = occ.concat(R.ocorrencias(prox).filter(o => o.id === 'rancho1'));
  R.aplicarFeitos(occ, S.feitos);
  return { atual, occ };
}
// pequena janela para escolher uma data (devolve 'AAAA-MM-DD' ou null)
function pedirData(titulo, texto, padrao, caixa) {   // caixa: { rotulo, marcado } → devolve { data, marcado }
  return new Promise(ok => {
    const ov = document.createElement('div'); ov.className = 'janela-fundo';
    ov.innerHTML = `<div class="janela"><div style="font-weight:700;font-size:16px">${esc(titulo)}</div><div class="muted" style="margin:4px 0 10px">${esc(texto)}</div>
      <input type="date" id="jd-data" value="${padrao}">${caixa ? `<label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-weight:500"><input type="checkbox" id="jd-cx" ${caixa.marcado ? 'checked' : ''} style="width:auto;height:auto"> ${esc(caixa.rotulo)}</label>` : ''}<div style="display:flex;gap:8px;margin-top:12px"><button class="btn" style="flex:2" id="jd-ok">Salvar</button><button class="btn ghost" style="flex:1" id="jd-x">Cancelar</button></div></div>`;
    document.body.appendChild(ov);
    const fim = v => { ov.remove(); ok(v); };
    ov.querySelector('#jd-x').onclick = () => fim(null);
    ov.onclick = e => { if (e.target === ov) fim(null); };
    ov.querySelector('#jd-ok').onclick = () => { const v = ov.querySelector('#jd-data').value || null; fim(caixa ? (v ? { data: v, marcado: ov.querySelector('#jd-cx').checked } : null) : v); };
  });
}
async function salvarProxima(id, iso) {
  const p = { ...(S.cfg.periodicas || {}), [id]: iso };
  const { error } = await sb.from('config').upsert({ chave: 'periodicas', valor: p });
  if (error) { toast('Não salvou: ' + error.message); return false; }
  S.cfg.periodicas = p; R.definirProximas(p); return true;
}
// rotina periódica: sempre se informa o dia em que FOI FEITA; o app calcula a próxima (feita + intervalo)
async function marcarPeriodica(o, padrao, direto = false) {
  const feito = direto ? R.iso(o.data) : await pedirData(o.titulo, 'Em que dia foi feita? A próxima é calculada a partir dela.', padrao || R.iso(o.data));
  if (!feito) return;
  const prox = R.iso(R.addMeses(R.d(feito), o.meses));
  await sb.from('rotinas_feitas').upsert({ rotina_id: o.id, data_ref: feito, feito_em: feito }, { onConflict: 'rotina_id,data_ref' });   // histórico (vai para formulários e passagem de serviço)
  if (await salvarProxima(o.id, prox)) { toast(`Feita em ${R.br(R.d(feito))} · próxima ${R.br(R.d(prox))}`); rotear(true); }
}
const ultimaFeita = r => R.addMeses(R.proximaDe(r), -r.meses);
const alterarData = o => marcarPeriodica(o, R.iso(ultimaFeita(o)));
// formulário mensal: ao marcar feito, pergunta o dia em que foi realizado (vai para o formulário)
async function marcarMensal(o, padrao, direto = false) {
  let feito = null, dados = null;
  if (direto) { feito = R.iso(o.data); dados = o.bote ? { agua: true } : null; }   // quadradinho: aceita a data programada ("alterar" muda a data)
  else if (o.bote) {
    const r = await pedirData(o.titulo, 'Em que dia foi realizado?', padrao || R.iso(R.hoje()), { rotulo: '🚤 O bote desceu para a água', marcado: S.dadosDe?.[o.chave]?.agua ?? true });
    if (!r) return; feito = r.data; dados = { agua: r.marcado };
  } else { feito = await pedirData(o.titulo, 'Em que dia foi realizado?', padrao || R.iso(R.hoje())); if (!feito) return; }
  // data num dia de folga (desembarcado): quem fez foi a Turma A
  const turma = R.estadoDia(R.d(feito), escalaLista()) === 'bordo' ? null : 'A';
  const { error } = await sb.from('rotinas_feitas').upsert({ rotina_id: o.id, data_ref: R.iso(o.data), feito_em: feito, turma, dados }, { onConflict: 'rotina_id,data_ref' });
  if (error) return toast('Não consegui salvar: ' + error.message);
  S.feitos.add(o.chave); (S.feitoEm ||= {})[o.chave] = feito; (S.turmaDe ||= {})[o.chave] = turma; (S.dadosDe ||= {})[o.chave] = dados;
  toast(turma ? `Realizado pela Turma A em ${R.br(R.d(feito))} (você estava de folga)` : 'Realizado em ' + R.br(R.d(feito))); rotear(true);
}
async function marcar(o, el) {
  if (o.periodica) return marcarPeriodica(o, null, true);
  if (o.mensal && !o.turmaA && !S.feitos.has(o.chave)) return marcarMensal(o, null, true);
  const dt = R.iso(o.data);
  if (S.feitos.has(o.chave)) {
    await sb.from('rotinas_feitas').delete().eq('rotina_id', o.id).eq('data_ref', dt);
    S.feitos.delete(o.chave); if (S.turmaDe) delete S.turmaDe[o.chave];
  } else {
    const feito = dt;   // quadradinho = feito na data programada
    const { error } = await sb.from('rotinas_feitas').upsert({ rotina_id: o.id, data_ref: dt, feito_em: feito }, { onConflict: 'rotina_id,data_ref' });
    if (error) return toast('Não consegui salvar: ' + error.message);
    S.feitos.add(o.chave); (S.feitoEm ||= {})[o.chave] = feito;
  }
  rotear(true);
}
function linhaRotina(o, h) {
  const late = !o.feito && o.data < h;
  const quando = o.feito && S.feitoEm?.[o.chave] ? (S.turmaDe?.[o.chave] === 'A' ? 'feito pela Turma A em ' : 'realizado em ') + R.br(R.d(S.feitoEm[o.chave]), false) : R.iso(o.data) === R.iso(h) ? 'hoje' : (late ? 'atrasada · ' : '') + R.SEMANA[o.data.getDay()] + ' ' + R.br(o.data, false);
  let sugestao = '';
  if (o.mensal && !o.feito && S.ultimoMensal?.[o.id]) {
    const u = R.d(S.ultimoMensal[o.id]), alvo = new Date(u.getFullYear(), u.getMonth() + 1, Math.min(u.getDate(), 28));
    if (alvo <= o.data) sugestao = `último ${R.br(u, false)} → fazer ~${R.br(alvo, false)}`;
  }
  const extra = [sugestao, o.feito && o.bote && S.dadosDe?.[o.chave] ? (S.dadosDe[o.chave].agua ? '🚤 bote na água' : 'bote não desceu') : '', o.codigo, o.periodica ? (o.meses === 1 ? 'mensal' : o.meses === 12 ? 'anual' : `a cada ${o.meses} meses`) : '', o.mensal ? 'mensal ' + o.mensal : '', o.semana ? 'semana ' + o.semana : '', o.hora ? 'até ' + o.hora : ''].filter(Boolean).join(' · ');
  if (o.turmaA) return `<div class="item done"><span class="chk on" style="background:#8A95A3;border-color:#8A95A3;font-size:10px">A</span><div class="tx"><div class="a">${esc(o.titulo)}</div><div class="b">feito pela Turma A · ${esc(o.mensal || '')}</div></div></div>`;
  const link = o.periodica || (o.mensal && o.feito) ? `<button class="link" data-altdata="${esc(o.chave)}">alterar</button>` : o.mensal && !o.turmaA ? `<button class="link" data-altdata="${esc(o.chave)}">alterar</button>` : o.link && S.cfg[o.link + '_link'] ? `<a class="link" href="${esc(S.cfg[o.link + '_link'])}" target="_blank" rel="noopener">Abrir ↗</a>` : o.rota ? `<a class="link" href="#${esc(o.rota)}">Abrir ›</a>` : '';
  return `<div class="item ${o.feito ? 'done' : ''}"><button class="chk ${o.feito ? 'on' : late ? 'late' : ''}" data-k="${esc(o.chave)}" aria-label="Marcar feito">${o.feito ? '✓' : ''}</button>
    <div class="tx"><div class="a">${esc(o.titulo)}</div><div class="b ${late ? 'late-t' : ''}">${esc(quando)}${extra ? ' · ' + esc(extra) : ''}</div></div>${link}</div>`;
}
function ligarChecks(occ) {
  $app.querySelectorAll('.chk[data-k]').forEach(b => b.onclick = () => marcar(occ.find(o => o.chave === b.dataset.k), b));
  $app.querySelectorAll('[data-altdata]').forEach(b => b.onclick = () => { const o = occ.find(x => x.chave === b.dataset.altdata); return o.periodica ? alterarData(o) : marcarMensal(o, S.feitoEm?.[o.chave]); });
}
// ---------- Calendário da semana no Início: cor do dia = situação do navio; pontinhos = o que foi feito ----------
const CAT_FEITO = { mensal: { cor: '#7B4FD0', nome: 'Formulário mensal' }, semanal: { cor: '#2F7FD8', nome: 'Formulário semanal' }, rotina: { cor: '#E09A00', nome: 'Rotinas (lubrificação, certificações…)' }, servico: { cor: '#2F9E44', nome: 'Serviço realizado' }, residuo: { cor: '#8B5E3C', nome: 'Descarte de resíduo' }, bandeira: { cor: '#D4A017', nome: '🚩 Embandeiramento' }, lembrete: { cor: '#D6336C', nome: '🔔 Lembrete' } };
function catRotina(r) { return r?.tipo === 'mensal_bram' && !r.bote ? 'mensal' : r?.tipo === 'sexta' && (r.form || r.codigo) ? 'semanal' : 'rotina'; }
// Lembretes do próprio app (aparecem no calendário e no Início 2 dias antes). Guardados em config 'lembretes'.
const LEMBRETES_INICIAIS = [{ id: 'cir-embarques', data: '2026-12-11', texto: 'Backup dos embarques da CIR: na minha pasta, "CIR" e separado "CIR - Embarques"; gerar o Anexo 1S preenchido (mandar o modelo do Anexo 1S para o Claude)' }];
const lembretes = () => S.cfg.lembretes || LEMBRETES_INICIAIS;
async function salvarLembretes(l) { const { error } = await sb.from('config').upsert({ chave: 'lembretes', valor: l }); if (error) return toast(error.message); S.cfg.lembretes = l; }

async function calendarioSemana(occ) {
  const el = document.getElementById('cal-semana'); if (!el) return;
  const h = R.hoje(), mes = !!S.calMes;
  let dias;
  if (mes) {   // mês inteiro
    const ref = S.calMesRef || new Date(h.getFullYear(), h.getMonth(), 1);
    const nd = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
    dias = Array.from({ length: nd }, (_, i) => new Date(ref.getFullYear(), ref.getMonth(), i + 1));
  } else {
    const base = R.addDias(h, -((h.getDay() + 6) % 7) + 7 * (S.calSem || 0));
    dias = Array.from({ length: 7 }, (_, i) => R.addDias(base, i));
  }
  const isos = dias.map(R.iso), de = isos[0], ate = isos[isos.length - 1];
  const [sit, rf, sv] = await Promise.all([
    SV.situacoesDias(isos).catch(() => ({})),
    sb.from('rotinas_feitas').select('id,rotina_id,data_ref,feito_em,turma,dados').gte('data_ref', R.iso(R.addDias(dias[0], -45))).lte('data_ref', R.iso(R.addDias(dias[dias.length - 1], 45))),
    sb.from('servicos').select('id,data,titulo,categoria').eq('status', 'concluido').gte('data', de).lte('data', ate),
  ]);
  const feitos = {};   // iso -> [{cat, titulo, rf|sv}]
  const add = (iso, x) => { iso = String(iso || '').slice(0, 10); if (iso >= de && iso <= ate) (feitos[iso] ||= []).push(x); };
  // dia no calendário = dia em que foi realizada (quadradinho = dia programado; "alterar" = dia escolhido)
  (rf.data || []).filter(f => f.rotina_id !== 'turmaA-bram').forEach(f => { const r = R.ROTINAS.find(x => x.id === f.rotina_id); add(r?.tipo === 'periodica' ? f.data_ref : (f.feito_em || f.data_ref), { cat: catRotina(r), titulo: (r?.titulo || f.rotina_id) + (f.turma === 'A' ? ' · Turma A' : '') + (f.dados && 'agua' in f.dados ? (f.dados.agua ? ' · bote na água' : ' · bote não desceu') : ''), rf: f }); });
  (sv.data || []).forEach(x => add(x.data, { cat: x.categoria === 'Descarte de resíduos' ? 'residuo' : 'servico', titulo: x.titulo, sv: x.id }));
  // lembrete fica aparecendo (no dia de hoje) até dar baixa
  const hjIso = R.iso(h);
  lembretes().filter(l => !l.feito).forEach(l => add(l.data < hjIso ? hjIso : l.data, { cat: 'lembrete', titulo: l.texto + (l.data < hjIso ? ` (desde ${R.br(R.d(l.data), false)})` : ''), lb: l.id }));
  BD.embandeiramentosEntre(de, ate, S.cfg.dia_maritimo).forEach(b => add(b.iso, { cat: 'bandeira', titulo: `${b.tipoNome}: ${b.nome}`, sub: b.como + (b.confirmar ? ' · confirmar a data divulgada pela DPC' : '') }));
  const atras = iso => occ.some(o => !o.feito && R.iso(o.data) === iso && o.data < h);
  S.calDia = S.calDia && S.calDia >= de && S.calDia <= ate ? S.calDia : (isos.includes(R.iso(h)) ? R.iso(h) : de);
  const sel = S.calDia, lista = feitos[sel] || [], sd = sit[sel];
  const botao = (dt, iso) => { const c = sit[iso] || {}, cats = [...new Set((feitos[iso] || []).map(x => x.cat))];
    return `<button data-cal="${iso}" class="${iso === sel ? 'sel' : ''} ${iso === R.iso(h) ? 'hj' : ''}" style="background:${c.bg || '#fff'};color:${c.fg || 'inherit'}">${mes ? '' : `<div class="w">${R.SEMANA[dt.getDay()][0].toUpperCase()}</div>`}${c.ic || ''}<div class="n">${mes ? dt.getDate() : String(dt.getDate()).padStart(2, '0')}</div>
      ${cats.includes('bandeira') || cats.includes('lembrete') ? `<div class="calic">${cats.includes('bandeira') ? '🚩' : ''}${cats.includes('lembrete') ? '🔔' : ''}</div>` : ''}
      <div class="p">${cats.filter(k => k !== 'bandeira' && k !== 'lembrete').map(k => `<i style="background:${CAT_FEITO[k].cor}"></i>`).join('')}${atras(iso) ? '<i style="background:var(--red2);outline:1px solid #fff"></i>' : ''}</div></button>`; };
  const grade = mes
    ? `<div class="mesg calmes">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => `<div class="h">${x}</div>`).join('')}${'<div></div>'.repeat(dias[0].getDay())}${dias.map((dt, i) => botao(dt, isos[i])).join('')}</div>`
    : `<div class="week calsem">${dias.map((dt, i) => botao(dt, isos[i])).join('')}</div>`;
  el.innerHTML = `<div class="calsem-nav"><button class="link" id="cs-ant">‹</button><span>${mes ? R.MESES[dias[0].getMonth()] + ' ' + dias[0].getFullYear() : R.br(dias[0], false) + ' – ' + R.br(dias[6], false)}</span><button class="link" id="cs-prox">›</button></div>
    ${grade}
    <div style="display:flex;justify-content:space-between;margin:2px 0 4px">${isos.includes(R.iso(h)) ? '<span></span>' : '<button class="link" id="cs-hoje" style="font-size:12px">↺ Voltar para hoje</button>'}<button class="link" id="cs-modo" style="font-size:12px">${mes ? '‹ Ver semana' : 'Ver mês ›'}</button></div>
    <div class="calsem-dia"><div class="muted" style="margin-bottom:4px"><b>${R.SEMANA[R.d(sel).getDay()]} ${R.br(R.d(sel), false)}</b>${sd?.nome ? ' · ' + esc(sd.nome) : ''}</div>
      ${lista.length ? lista.map((x, i) => `<div class="calsem-it">${x.cat === 'bandeira' ? '<span>🚩</span>' : x.cat === 'lembrete' ? '<span>🔔</span>' : `<i style="background:${CAT_FEITO[x.cat].cor}"></i>`}<span style="flex:1">${esc(x.titulo)}${x.sub ? `<br><span class="muted" style="font-size:12px">${esc(x.sub)}</span>` : ''}</span>${x.rf ? `<button class="link" data-desm="${i}" style="font-size:12px">desmarcar</button>` : x.sv ? `<a class="link" href="#servico/${x.sv}" style="font-size:12px">abrir</a>` : x.lb ? `<button class="link" data-lbok="${esc(x.lb)}" style="font-size:12px">concluir</button>` : ''}</div>`).join('') : '<div class="muted">Nada registrado como feito neste dia.</div>'}
      <div style="text-align:right;margin-top:4px"><button class="link" id="cs-lemb" style="font-size:12px">＋ Lembrete neste dia</button></div></div>
    <div class="calsem-leg">${Object.entries(CAT_FEITO).map(([k, c]) => k === 'bandeira' || k === 'lembrete' ? `<span>${c.nome}</span>` : `<span><i style="background:${c.cor}"></i>${c.nome}</span>`).join('')}<span><i style="background:var(--red2)"></i>Atrasada</span></div>
    <div class="legenda-sit">${SV.legendaSituacoes().map(c => `<span><i style="background:${c.bg}">${c.ic}</i>${c.nome}</span>`).join('')}</div>`;
  el.querySelectorAll('[data-cal]').forEach(b => b.onclick = () => { S.calDia = b.dataset.cal; calendarioSemana(occ); });
  el.querySelector('#cs-lemb').onclick = async () => {
    const t = prompt(`Lembrete para ${R.br(R.d(sel))} (aparece no Início 2 dias antes):`, ''); if (!t?.trim()) return;
    await salvarLembretes([...lembretes(), { id: Date.now().toString(36), data: sel, texto: t.trim() }]); calendarioSemana(occ);
  };
  el.querySelectorAll('[data-lbok]').forEach(b => b.onclick = async () => {
    await salvarLembretes(lembretes().map(l => l.id === b.dataset.lbok ? { ...l, feito: R.iso(R.hoje()) } : l)); toast('Lembrete concluído'); calendarioSemana(occ);
  });
  el.querySelectorAll('[data-desm]').forEach(b => b.onclick = async () => {
    const x = lista[+b.dataset.desm], f = x.rf, r = R.ROTINAS.find(z => z.id === f.rotina_id);
    if (!confirm(`Desmarcar "${x.titulo}"?\nEla volta a aparecer como pendente.`)) return;
    const { error } = await sb.from('rotinas_feitas').delete().eq('id', f.id);
    if (error) return toast(error.message);
    if (r?.tipo === 'periodica') {   // a próxima volta a contar da realização anterior (ou da data-base)
      const { data: ant } = await sb.from('rotinas_feitas').select('data_ref').eq('rotina_id', r.id).order('data_ref', { ascending: false }).limit(1);
      const p = { ...(S.cfg.periodicas || {}) };
      if (ant?.length) p[r.id] = R.iso(R.addMeses(R.d(ant[0].data_ref), r.meses)); else delete p[r.id];
      await sb.from('config').upsert({ chave: 'periodicas', valor: p }); S.cfg.periodicas = p; R.definirProximas(p);
    }
    S.feitos.delete(f.rotina_id + '@' + f.data_ref);
    toast('Desmarcada'); rotear(true);
  });
  const passo = n => {
    if (mes) { const r = S.calMesRef || new Date(h.getFullYear(), h.getMonth(), 1); S.calMesRef = new Date(r.getFullYear(), r.getMonth() + n, 1); }
    else S.calSem = (S.calSem || 0) + n;
    S.calDia = null; calendarioSemana(occ);
  };
  const bh = el.querySelector('#cs-hoje');
  if (bh) bh.onclick = () => { S.calSem = 0; S.calMesRef = null; S.calDia = R.iso(h); calendarioSemana(occ); };
  el.querySelector('#cs-ant').onclick = () => passo(-1);
  el.querySelector('#cs-prox').onclick = () => passo(1);
  el.querySelector('#cs-modo').onclick = () => {
    const d = R.d(sel);
    if (mes) { const seg0 = R.addDias(h, -((h.getDay() + 6) % 7)), segD = R.addDias(d, -((d.getDay() + 6) % 7)); S.calSem = Math.round(R.difDias(seg0, segD) / 7); }
    else S.calMesRef = new Date(d.getFullYear(), d.getMonth(), 1);
    S.calMes = !mes; calendarioSemana(occ);
  };
}
// Avisos do início: planilhas da empresa ainda não importadas neste embarque e limpeza dos tanques perto de vencer
async function avisosInicio(atual) {
  const el = document.getElementById('avisos-inicio'); if (!el || !atual?.aBordo) return;
  const ini = R.iso(atual.inicio), av = [];
  const velha = k => !S.cfg[k]?.em || S.cfg[k].em.slice(0, 10) < ini;
  if (velha('navio_import')) av.push(`<a class="item" href="#navio" style="text-decoration:none;color:inherit"><span style="font-size:20px">📑</span><div class="tx"><div class="a">Importar a planilha de certificados do barco</div><div class="b">ainda não importada neste embarque</div></div><span class="link">Abrir ›</span></a>`);
  if (velha('manuais_import')) av.push(`<a class="item" href="#manuais" style="text-decoration:none;color:inherit"><span style="font-size:20px">📘</span><div class="tx"><div class="a">Importar a planilha de procedimentos</div><div class="b">ainda não importada neste embarque</div></div><span class="link">Abrir ›</span></a>`);
  // embandeiramento hoje ou nos próximos 2 dias (dá tempo de separar as bandeiras)
  const hj = R.iso(R.hoje());
  BD.embandeiramentosEntre(hj, R.iso(R.addDias(R.hoje(), 2)), S.cfg.dia_maritimo).forEach(b => {
    const n = R.difDias(R.hoje(), R.d(b.iso));
    av.push(`<div class="item" style="align-items:flex-start"><span style="font-size:20px">🚩</span><div class="tx"><div class="a">${n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : `${R.SEMANA[R.d(b.iso).getDay()]} ${R.br(R.d(b.iso), false)}`}: embandeiramento de ${esc(b.tipoNome.toLowerCase())}</div>
      <div class="b">${esc(b.nome)} — ${esc(b.como)}${b.confirmar ? ' (confirme a data divulgada pela DPC)' : ''}</div></div></div>`);
  });
  lembretes().filter(l => !l.feito && l.data <= R.iso(R.addDias(R.hoje(), 2))).forEach(l => {
    const n = R.difDias(R.hoje(), R.d(l.data));
    av.push(`<div class="item" style="align-items:flex-start"><span style="font-size:20px">🔔</span><div class="tx"><div class="a">${n < 0 ? 'Lembrete atrasado' : n === 0 ? 'Lembrete de hoje' : n === 1 ? 'Lembrete de amanhã' : `Lembrete de ${R.br(R.d(l.data), false)}`}</div><div class="b">${esc(l.texto)}</div></div><button class="link" data-lbok="${esc(l.id)}">Concluir</button></div>`);
  });
  const nt = await NT.pendentesImportantes().catch(() => 0);
  if (nt) av.push(`<a class="item" href="#noticias" style="text-decoration:none;color:inherit"><span style="font-size:20px">📰</span><div class="tx"><div class="a">${nt} notícia(s) offshore para avaliar</div><div class="b">IMCA, IMO, Marinha e Nautical Institute — filtradas para o navio</div></div><span class="link">Abrir ›</span></a>`);
  const sg = await SG.alertasSalvatagem(R).catch(() => []);
  if (sg.length) av.push(`<a class="item" href="#salvatagem" style="text-decoration:none;color:inherit;align-items:flex-start"><span style="font-size:20px">🛟</span><div class="tx"><div class="a">Segurança e salvatagem: programar troca/certificação</div>
    <div class="b">${sg.slice(0, 5).map(x => `${esc(x.nome)}: ${x.val < R.iso(R.hoje()) ? '<b style="color:var(--red2)">vencido</b>' : 'vence ' + R.br(R.d(x.val))}`).join('<br>')}${sg.length > 5 ? `<br>+ ${sg.length - 5} grupo(s)` : ''}</div></div><span class="link">Abrir ›</span></a>`);
  const tq = await tanquesAVencer().catch(() => []);
  if (tq.length) av.push(`<a class="item" href="#navio" style="text-decoration:none;color:inherit;align-items:flex-start"><span style="font-size:20px">🛢️</span><div class="tx"><div class="a">Programar limpeza dos tanques</div>
    <div class="b">${tq.map(t => `${esc(t.nome)}: vence ${R.br(R.d(t.validade))}${t.dias < 0 ? ' (vencido)' : ` (${t.dias} dias)`}`).join('<br>')}</div>
    <div class="b" style="margin-top:4px">Deixe consumir o par que vai limpar: <b>1S com 2P</b> e <b>1P com 2S</b>.</div></div></a>`);
  const an = await analisesAVencer().catch(() => []);
  if (an.length) av.push(`<a class="item" href="#navio" style="text-decoration:none;color:inherit;align-items:flex-start"><span style="font-size:20px">🧪</span><div class="tx"><div class="a">Coletar água para análise</div>
    <div class="b">${an.map(t => `${esc(t.nome)}: vence ${R.br(R.d(t.validade))}${t.dias < 0 ? ' (vencido)' : ` (${t.dias} dias)`}`).join('<br>')}</div>
    <div class="b" style="margin-top:4px">A cultura leva <b>15 dias</b> — colete com antecedência.</div></div></a>`);
  el.innerHTML = av.length ? `<div class="card" style="margin-top:14px;border-left:4px solid var(--yellow)">${av.join('')}</div>` : '';
  el.querySelectorAll('[data-lbok]').forEach(b => b.onclick = async () => { await salvarLembretes(lembretes().map(l => l.id === b.dataset.lbok ? { ...l, feito: R.iso(R.hoje()) } : l)); toast('Lembrete concluído'); avisosInicio(atual); });
}
// laudos de potabilidade e análises de SAO/efluente (ETE) que vencem em até 30 dias — coleta precisa de 15 dias de cultura
async function analisesAVencer() {
  const lim = R.iso(R.addDias(R.hoje(), 30));
  const { data } = await sb.from('itens_seguranca').select('item,obs,validade').eq('origem', 'embarcacao').not('validade', 'is', null).lte('validade', lim);
  const curto = i => (i.item.split(' / ')[0] || i.item).replace(/^[\d.]+\s*/, '');
  return (data || []).filter(i => /potabil|potability|\bSAO\b|OWS|efluente|sewage/i.test(i.item) && !/limp|clean/i.test(i.item))
    .map(i => ({ nome: [curto(i), (i.obs || '').match(/Tanque[^\n]*/i)?.[0]].filter(Boolean).join(' · '), validade: i.validade, dias: R.difDias(R.hoje(), R.d(i.validade)) }))
    .sort((a, b) => a.validade.localeCompare(b.validade));
}
// certificados de limpeza de tanque (semestral) que vencem em até 2 meses, da planilha do barco
async function tanquesAVencer() {
  const lim = R.iso(R.addDias(R.hoje(), 61));
  const { data } = await sb.from('itens_seguranca').select('categoria,item,local,obs,validade').eq('origem', 'embarcacao').not('validade', 'is', null).lte('validade', lim);
  const tx = i => [i.categoria, i.item, i.local, i.obs].join(' ');
  return (data || []).filter(i => /tanq|tank/i.test(tx(i)) && /limp|clean/i.test(tx(i)))
    .map(i => ({ nome: [i.item, i.local].filter(Boolean).join(' · '), validade: i.validade, dias: R.difDias(R.hoje(), R.d(i.validade)) }))
    .sort((a, b) => a.validade.localeCompare(b.validade));
}
async function telaInicio() {
  const { atual, occ } = ocorrenciasRelevantes();
  const h = R.hoje();
  if (!atual) { $app.innerHTML = '<div class="vazio">Configure a escala em Ajustes.</div>'; return; }
  await carregarForms(atual);
  const pend = occ.filter(o => !o.feito && o.data <= h);
  const total = R.difDias(atual.inicio, atual.fim) + 1;
  const dia = R.diaDoEmbarque(atual, h);
  const faltam = atual.aBordo ? R.diasParaDesembarque(atual, h) : R.difDias(h, atual.inicio);
  const pct = atual.aBordo ? Math.min(100, Math.round(dia / total * 100)) : 0;
  // semana em volta de hoje
  const seg = R.addDias(h, -((h.getDay() + 6) % 7));
  const dias = Array.from({ length: 7 }, (_, i) => R.addDias(seg, i));
  const cor = dt => { const os = occ.filter(o => R.iso(o.data) === R.iso(dt)); if (!os.length) return ''; if (os.some(o => !o.feito && o.data < h)) return 'var(--red2)'; if (os.every(o => o.feito)) return 'var(--green)'; return 'var(--yellow)'; };
  const sextas = R.sextasDoEmbarque(atual);
  const proxSexta = sextas.find(s => s >= h) || sextas[sextas.length - 1];
  const semIdx = sextas.findIndex(s => R.iso(s) === R.iso(proxSexta)) + 1;
  const daSexta = occ.filter(o => o.tipo === 'sexta' && R.iso(o.data) === R.iso(proxSexta));
  const formsSexta = S.forms.filter(f => f.data_ref === R.iso(proxSexta));
  const proximos = occ.filter(o => !o.feito && o.data > h && o.tipo !== 'sexta').slice(0, 6);

  $app.innerHTML = `<div class="wrap">
  <header class="hdr"><div class="row">
    <img class="logo" src="${LOGO_APP}" alt="">
    <div style="flex:1"><div class="t1">Chief Mate Routine</div><div class="t2">${esc(S.cfg.embarcacao?.nome || 'Stim Star Brasil')} · Turma ${esc(S.cfg.embarcacao?.turma || 'B')}</div></div>
    <button class="calbtn" id="cal"><span class="m">${R.MESES[h.getMonth()].slice(0, 3).toUpperCase()}</span><span class="dd">${String(h.getDate()).padStart(2, '0')}</span>${pend.length ? `<span class="badge">${pend.length}</span>` : ''}</button>
  </div>
  <div class="count" onclick="location.hash='escala'" style="cursor:pointer"><div class="n">${faltam}</div><div style="flex:1"><div class="l1">${atual.aBordo ? 'dias para o desembarque' : 'dias para o embarque'}</div>
    <div class="l2">${atual.aBordo ? `${R.SEMANA[atual.fim.getDay()]} ${R.br(atual.fim, false)} · dia ${dia} de ${total} a bordo` : `${R.SEMANA[atual.inicio.getDay()]} ${R.br(atual.inicio, false)} · viagem na véspera`}</div>
    ${atual.aBordo ? `<div class="bar"><div style="width:${pct}%"></div></div>` : ''}</div></div>
  </header>

  <section class="card pad float ${S.calAberto || pend.length ? '' : 'hidden'}" id="pend">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:14px">Rotinas em aberto</b><span style="font-size:12px;color:${pend.length ? 'var(--red2)' : 'var(--green)'};font-weight:600">${pend.length ? pend.length + ' pendente' + (pend.length > 1 ? 's' : '') : 'tudo em dia'}</span></div>
    <div id="cal-semana"></div>
    ${pend.length ? pend.map(o => linhaRotina(o, h)).join('') : '<div class="vazio">Nenhuma rotina atrasada.</div>'}
  </section>

  <div id="avisos-inicio"></div>
  ${atual.aBordo && proxSexta ? `
  <div class="sec"><h2>${R.iso(proxSexta) === R.iso(h) ? 'Hoje' : 'Sexta ' + R.br(proxSexta, false)} · semanais</h2><span>Semana ${semIdx} de ${sextas.length}</span></div>
  <div class="card">
    <div class="item" style="background:#EEF3F9"><div class="tx"><div class="a">${formsSexta.filter(f => f.status === 'pronto').length} formulário(s) pronto(s)</div><div class="b">gerados automaticamente na sexta de manhã</div></div><a class="btn sm" href="#formularios">Abrir</a></div>
    ${daSexta.map(o => linhaRotina(o, h)).join('')}
  </div>` : ''}

  <a class="card item" id="serv-hoje" href="#servicos" style="text-decoration:none;color:inherit;margin-top:14px"><span style="font-size:22px">🛠️</span><div class="tx"><div class="a">Serviços de hoje</div><div class="b" id="serv-hoje-b">carregando…</div></div><span class="link">Abrir ›</span></a>

  <div class="sec"><h2>Próximos</h2><a class="link" href="#rotinas">Ver todas</a></div>
  <div class="card">${proximos.length ? proximos.map(o => linhaRotina(o, h)).join('') : '<div class="vazio">Nada nos próximos dias.</div>'}</div>
  <div style="height:16px"></div></div>`;
  // rancho: aviso bem visível de 2 dias antes até ser marcado
  const ranchos = occ.filter(o => (o.id === 'rancho1' || o.id === 'rancho2') && !o.feito && o.data <= R.addDias(h, 2));
  if (ranchos.length) $app.querySelector('header.hdr')?.insertAdjacentHTML('afterend', ranchos.map(o => {
    const d = Math.round((o.data - h) / 864e5), q = d < 0 ? `ATRASADO (${R.br(o.data, false)})` : d === 0 ? `HOJE${o.hora ? ' até ' + o.hora : ''}` : d === 1 ? 'AMANHÃ' : `em ${d} dias (${R.br(o.data, false)})`;
    return `<div style="margin:12px 14px 0;padding:14px 16px;border-radius:14px;background:${d <= 0 ? '#C62828' : '#E65100'};color:#fff;display:flex;gap:12px;align-items:center"><div style="font-size:28px">🍽️</div><div style="flex:1"><div style="font-weight:800;font-size:16px">${esc(o.titulo)}</div><div style="opacity:.9">${q}</div></div><button class="btn sm" data-ok-rancho="${esc(o.chave)}" style="background:#fff;color:#C62828">Feito</button></div>`;
  }).join(''));
  $app.querySelectorAll('[data-ok-rancho]').forEach(b => b.onclick = async () => { const o = occ.find(x => x.chave === b.dataset.okRancho); if (o) { await marcar(o); telaInicio(); } });
  document.getElementById('cal').onclick = () => { S.calAberto = !S.calAberto; document.getElementById('pend').classList.toggle('hidden'); };
  ligarChecks(occ);
  SV.resumoHoje(R).then(r => { const el = document.getElementById('serv-hoje-b'); if (el) el.textContent = r.total ? `${r.feitos} de ${r.total} concluído(s)${r.andamento ? ' · ' + r.andamento + ' em andamento' : ''}` : 'Dia ainda não aberto · toque para abrir'; }).catch(() => { });
  avisosInicio(atual);
  calendarioSemana(occ);
}

// ---------- Tempo e maré ----------
function telaTempo() {
  const h = R.hoje(), agora = new Date();
  $app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Tempo e maré</div><div class="t2">${R.SEMANA[h.getDay()]} ${R.br(h)} · atualizado a cada hora</div></header>
  <div class="sec"><h2>Tempo agora</h2><span>Open-Meteo</span></div>
  <div class="card" id="tempo"><div class="vazio">Carregando previsão…</div></div>
  <div class="sec"><h2>Maré hoje</h2><span>modelo · não usar p/ navegação</span></div>
  <div class="card" id="mare"><div class="vazio">Carregando maré…</div></div>
  <div style="height:16px"></div></div>`;
  T.buscarTempo().then(l => { const el = document.getElementById('tempo'); if (el) el.innerHTML = T.htmlTempo(l); })
    .catch(() => { const el = document.getElementById('tempo'); if (el) el.innerHTML = '<div class="vazio">Sem conexão para a previsão.</div>'; });
  T.buscarMareSerie(h).then(l => { const el = document.getElementById('mare'); if (el) el.innerHTML = T.htmlMareResumo(l, agora) + '<div class="muted" style="padding:0 14px 12px">Toque para ver os próximos dias. Para manobra, use a tábua oficial da Marinha (DHN).</div>'; })
    .catch(() => { const el = document.getElementById('mare'); if (el) el.innerHTML = '<div class="vazio">Sem conexão para a maré.</div>'; });
}

function telaRotinas() {
  const { atual, occ } = ocorrenciasRelevantes();
  const h = R.hoje();
  if (!atual) return;
  const grupos = {};
  for (const o of occ) { const g = o.mensal ? (o.grupo || 'Formulários mensais') + ' · ' + o.mensal + '|' + R.chaveMes(o.data) : o.grupo || (o.tipo === 'sexta' ? `Sexta ${R.br(o.data, false)} · semana ${o.semana}` : o.tipo.startsWith('rancho') ? 'Rancho' : 'Outras'); (grupos[g] ||= []).push(o); }
  $app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Rotinas do embarque</div><div class="t2">${R.br(atual.inicio)} a ${R.br(atual.fim)}</div></header>
  ${Object.entries(grupos).map(([g, os]) => {
    const [nome, mes] = g.split('|');
    const turmaA = mes && S.feitos.has('turmaA-bram@' + mes);
    const btn = mes ? `<span style="display:flex;gap:12px">${/^Formulários mensais/.test(nome) ? '<a class="link" style="font-size:11px;padding:0" href="#mensais-turma">📥 da outra turma</a>' : ''}<button class="link" style="font-size:11px;padding:0" data-turmaa="${mes}">${turmaA ? 'Desfazer Turma A' : 'Este mês é da Turma A'}</button></span>` : '';
    return `<div class="cap" style="display:flex;justify-content:space-between;align-items:center"><span>${esc(nome.toUpperCase())}</span>${btn}</div><div class="card" style="margin-top:0">${os.map(o => linhaRotina(o, h)).join('')}</div>`;
  }).join('')}
  <div class="cap">PRÓXIMAS DATAS DAS PERIÓDICAS</div><div class="card" style="margin-top:0">${R.ROTINAS.filter(r => r.tipo === 'periodica').map(r => { const dt = R.proximaDe(r); return `<div class="item"><div class="tx"><div class="a">${esc(r.titulo)}</div><div class="b ${dt < h ? 'late-t' : ''}">feita ${R.br(ultimaFeita(r))} · próxima ${R.SEMANA[dt.getDay()]} ${R.br(dt)}</div></div><button class="link" data-altper="${r.id}">alterar</button></div>`; }).join('')}</div>
  <div style="height:16px"></div></div>`;
  ligarChecks(occ);
  $app.querySelectorAll('[data-altper]').forEach(b => b.onclick = () => { const r = R.ROTINAS.find(x => x.id === b.dataset.altper); alterarData({ ...r, data: R.proximaDe(r) }); });
  $app.querySelectorAll('[data-turmaa]').forEach(b => b.onclick = async () => {
    const mes = b.dataset.turmaa, k = 'turmaA-bram@' + mes;
    if (S.feitos.has(k)) { await sb.from('rotinas_feitas').delete().eq('rotina_id', 'turmaA-bram').eq('data_ref', mes); S.feitos.delete(k); }
    else { const { error } = await sb.from('rotinas_feitas').upsert({ rotina_id: 'turmaA-bram', data_ref: mes }); if (error) return toast(error.message); S.feitos.add(k); }
    const y = $app.scrollTop; telaRotinas(); $app.scrollTo(0, y);
  });
}

// ---------- Escala ----------
function telaEscala() {
  const lista = escalaLista();
  const h = R.hoje();
  S.mesEscala ||= new Date(h.getFullYear(), h.getMonth(), 1);
  const m = S.mesEscala;
  const ini = new Date(m.getFullYear(), m.getMonth(), 1);
  const nd = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const off = ini.getDay();
  const cells = [];
  for (let i = 0; i < off; i++) cells.push('<div></div>');
  for (let dd = 1; dd <= nd; dd++) {
    const dt = new Date(m.getFullYear(), m.getMonth(), dd);
    cells.push(`<div class="c ${R.estadoDia(dt, lista)} ${R.iso(dt) === R.iso(h) ? 'hj' : ''}">${dd}</div>`);
  }
  const futuros = lista.filter(e => e.fim >= h).slice(0, 4);
  const atual = R.embarqueAtual(lista, h);
  $app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Escala 28x28</div><div class="t2">${atual?.aBordo ? `A bordo · desembarque ${R.br(atual.fim)}` : atual ? `Folga · embarque ${R.br(atual.inicio)}` : ''}</div></header>
  <div class="card"><div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px 0">
    <button class="link" id="ant">‹</button><b style="text-transform:capitalize">${R.MESES[m.getMonth()]} ${m.getFullYear()}</b><button class="link" id="prox">›</button></div>
    <div class="cal">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => `<div class="h">${x}</div>`).join('')}${cells.join('')}</div>
    <div class="legend"><span><i style="background:#FAD58A"></i>A bordo</span><span><i style="background:#F5C0C0"></i>Viagem</span><span><i style="background:#C9E4B4"></i>Folga</span></div></div>
  <div class="sec"><h2>Próximos embarques</h2></div>
  <div class="card">${futuros.map(e => `<div class="item"><span class="dot" style="background:#E8A317"></span><div class="tx"><div class="a">${R.br(e.inicio)} → ${R.br(e.fim)}</div><div class="b">viagem ${R.SEMANA[R.addDias(e.inicio, -1).getDay()]} ${R.br(R.addDias(e.inicio, -1), false)}${e.ajustado ? ' · ajustado' : ''}</div></div></div>`).join('')}</div>
  <div style="height:16px"></div></div>`;
  document.getElementById('ant').onclick = () => { S.mesEscala = new Date(m.getFullYear(), m.getMonth() - 1, 1); telaEscala(); };
  document.getElementById('prox').onclick = () => { S.mesEscala = new Date(m.getFullYear(), m.getMonth() + 1, 1); telaEscala(); };
}

// ---------- Formulários ----------
const NOMES_FORM = { '4425': 'Camarotes e Compartimentos', '6302': 'Rotinas do Serviço de Alimentação', '1791': 'Peação e Elevação de Carga', '2085': 'Saúde do Manipulador', '2231': 'Pragas e Vetores (quinzenal)' };
async function urlAssinada(caminho) {
  const { data, error } = await sb.storage.from('formularios').createSignedUrl(caminho, 600);
  if (error) throw error; return data.signedUrl;
}
async function baixarZip(lista, nome) {
  toast('Preparando o zip…');
  const { default: JSZip } = await import('https://esm.sh/jszip@3.10.1');
  const zip = new JSZip();
  for (const f of lista) {
    const { data } = await sb.storage.from('formularios').download(f.arquivo);
    if (data) zip.file(f.arquivo.split('/').pop(), data);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click();
}
function opcoes(lista, sel) { return lista.map(t => `<option value="${esc(t.id)}" ${t.id === sel ? 'selected' : ''}>${esc(t.cargo)} ${esc(t.nome)}</option>`).join(''); }
// dispara o gerador no GitHub na hora (Edge Function disparar-formularios); se falhar, o agendamento pega depois
async function dispararGerador() {
  try {
    const { error } = await sb.functions.invoke('disparar-formularios', { body: {} });
    if (error) { let m = ''; try { m = (await error.context.json()).erro; } catch { } console.warn('disparar', m || error.message); return false; }
    return true;
  } catch { return false; }
}
// formulários esperados na semana que não estão prontos (nem com erro registrado)
function esperados(sem) { return ['4425', '6302', '1791', '2085'].concat([1, 3].includes(sem) ? ['2231'] : []); }
function faltando(fs, sem, s, h, pedido) {
  if (pedido || s > h) return '';
  const prontos = fs.filter(f => f.status === 'pronto' && f.arquivo).length;
  if (!prontos && !fs.length) return '';
  const tem = c => fs.some(f => f.codigo === c && ((f.status === 'pronto' && f.arquivo) || f.status === 'erro'));
  const falta = esperados(sem).filter(c => !tem(c));
  if (!falta.length) return '';
  return falta.map(c => `<div class="item"><span class="dot" style="background:var(--amber,#D69E2E)"></span><div class="tx"><div class="a">Faltou: ${esc(NOMES_FORM[c] || c)}</div><div class="b">${c}</div></div></div>`).join('') +
    `<div class="item"><button class="btn sm" data-faltam="${R.iso(s)}" data-sem="${sem}" data-cods="${falta.join(',')}" style="width:100%">Gerar os que faltam (${falta.join(', ')})</button></div>`;
}
function painelAjuste(s, sem) {
  const T = S.tripForm || [];
  const bordo = T.filter(t => t.a_bordo);
  const porCargo = c => T.filter(t => t.cargo === c);
  const mncNome = (S.cfg.mnc_rotacao || [])[sem - 1] || '';
  const mncSel = (porCargo('MNC').find(t => mncNome && t.nome.split(' ')[0] === mncNome.split(' ')[0]) || {}).id;
  const taas = porCargo('TAA');
  const taaPad = nome => (taas.find(t => t.nome.toLowerCase().startsWith(nome)) || {}).id;
  const k = R.iso(s);
  const sel = (nome, lista, v) => `<label>${nome}</label><select data-k="${k}" data-c="${nome}">${opcoes(lista, v)}</select>`;
  return `<details class="ajuste" style="border-top:1px solid var(--line)"><summary style="padding:12px 14px;font-size:13px;font-weight:600;color:var(--red2);cursor:pointer">Ajustar nomes ou data e gerar de novo</summary>
    <div class="form" data-painel="${k}" data-sem="${sem}">
      <label>Data no documento</label><input type="date" name="data" value="${k}">
      <label>Formulários</label>
      <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:14px">${['4425', '6302', '1791', '2085', '2231'].map(c => `<label style="color:var(--txt);font-weight:500"><input type="checkbox" name="cod" value="${c}" ${c !== '2231' || [1, 3].includes(sem) ? 'checked' : ''} style="width:auto;height:auto"> ${c}</label>`).join('')}</div>
      <label>Comandante (1791)</label><select name="cmt_id">${opcoes(porCargo('CMT'), (bordo.find(t => t.cargo === 'CMT') || {}).id)}</select>
      <label>MNC da semana (1791)</label><select name="mnc_id">${opcoes(porCargo('MNC'), mncSel)}</select>
      <label>TAA do refeitório (4425)</label><select name="taa_refeitorio_id">${opcoes(taas, taaPad('alu'))}</select>
      <label>TAA dos camarotes, banheiros e hospital (4425)</label><select name="taa_camarotes_id">${opcoes(taas, taaPad('joal'))}</select>
      <label>Manipuladores (2085)</label>
      <div style="display:flex;flex-direction:column;gap:6px;font-size:14px">${T.filter(t => ['CZA', 'TAA'].includes(t.cargo)).map(t => `<label style="color:var(--txt);font-weight:500"><input type="checkbox" name="man" value="${esc(t.id)}" ${t.a_bordo ? 'checked' : ''} style="width:auto;height:auto"> ${esc(t.cargo)} ${esc(t.nome)}</label>`).join('')}</div>
      <button class="btn red" data-gerar="${k}">Gerar com estes dados</button>
    </div></details>`;
}
async function telaFormularios() {
  if (!S.tripForm) { const { data } = await sb.from('tripulantes').select('id,nome,cargo,a_bordo').order('ordem'); S.tripForm = data || []; }
  const lista = escalaLista();
  const atual = R.embarqueAtual(lista);
  if (!atual) return;
  await carregarForms(atual);
  const sextas = R.sextasDoEmbarque(atual);
  const h = R.hoje();
  if (!S.semForm) { const i = sextas.findIndex(s => s >= h); S.semForm = i < 0 ? sextas.length : i + 1; }
  S.semForm = Math.min(S.semForm, sextas.length);
  const abas = `<div class="seg">${sextas.map((s, i) => `<button class="${S.semForm === i + 1 ? 'on' : ''}" data-sem-aba="${i + 1}">Semana ${i + 1}</button>`).join('')}</div>`;
  const blocos = sextas.map((s, i) => {
    if (S.semForm !== i + 1) return '';
    const fs = S.forms.filter(f => f.data_ref === R.iso(s));
    const prontos = fs.filter(f => f.status === 'pronto' && f.arquivo);
    const pedido = fs.some(f => f.status === 'pedido' || f.status === 'gerando');
    return `<div class="sec"><h2>Semana ${i + 1}</h2><span>sexta ${R.br(s)}</span></div>
    <div class="card">
      ${prontos.length ? `<div class="item" style="background:#EEF3F9"><div class="tx"><div class="a">${prontos.length} PDF(s) prontos</div><div class="b">datados ${R.br(s)}</div></div><button class="btn sm" data-zip="${R.iso(s)}">Baixar todos (.zip)</button></div>` : ''}
      ${prontos.map(f => `<div class="item"><span class="dot" style="background:var(--green)"></span><div class="tx"><div class="a">${esc(f.titulo || NOMES_FORM[f.codigo] || f.codigo)}</div><div class="b">${esc(f.codigo)} · ${esc(f.arquivo.split('/').pop())}</div></div><button class="link" data-pdf="${esc(f.arquivo)}">Ver</button></div>`).join('')}
      ${faltando(fs, i + 1, s, h, pedido)}
      ${fs.filter(f => f.status === 'erro').map(f => `<div class="item"><span class="dot" style="background:var(--red2)"></span><div class="tx"><div class="a">Erro ao gerar ${esc(f.codigo)}</div><div class="b">${esc(f.erro || '')}</div></div></div>`).join('')}
      ${pedido ? (() => { const p = fs.filter(f => f.status === 'pedido' || f.status === 'gerando').map(f => new Date(f.criado_em || Date.now())).sort((a, b) => a - b)[0]; const min = Math.max(0, Math.round((Date.now() - p) / 60000)); return `<div class="vazio">⏳ Gerando… pedido há ${min < 60 ? min + ' min' : Math.floor(min / 60) + 'h' + String(min % 60).padStart(2, '0')}. Costuma levar uns 5 minutos.${min >= 15 ? `<br><button class="btn sm" data-reacionar style="margin-top:10px">Acionar o gerador de novo</button>` : ''}</div>`; })() : ''}
      ${!prontos.length && !pedido ? `<div class="vazio">${s > h ? 'Serão gerados automaticamente na sexta de manhã.' : 'Ainda não gerados.'}</div>` : ''}
      ${painelAjuste(s, i + 1)}
    </div>`;
  }).join('');
  $app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Formulários semanais</div><div class="t2">Embarque ${R.br(atual.inicio, false)} a ${R.br(atual.fim, false)} · 4425, 6302, 1791 e 2085 toda semana · 2231 nas semanas 1 e 3</div></header>${abas}${blocos}<div style="height:16px"></div></div>`;
  $app.querySelectorAll('[data-sem-aba]').forEach(b => b.onclick = () => { S.semForm = +b.dataset.semAba; telaFormularios(); });
  $app.querySelectorAll('[data-pdf]').forEach(b => b.onclick = async () => { const w = window.open('', '_blank'); w.location = await urlAssinada(b.dataset.pdf); });
  $app.querySelectorAll('[data-zip]').forEach(b => b.onclick = () => baixarZip(S.forms.filter(f => f.data_ref === b.dataset.zip && f.status === 'pronto' && f.arquivo), `Formularios ${R.br(R.d(b.dataset.zip)).replace(/\//g, '.')}.zip`));
  $app.querySelectorAll('[data-reacionar]').forEach(b => b.onclick = async () => { b.disabled = true; toast(await dispararGerador() ? 'Gerador acionado. Uns 5 minutos.' : 'Não consegui acionar. Confira o secret GITHUB_TOKEN no Supabase.'); });
  $app.querySelectorAll('[data-faltam]').forEach(b => b.onclick = async () => {
    const pedido = { data_documento: b.dataset.faltam, codigos: b.dataset.cods.split(',') };
    const { error } = await sb.from('formularios').insert({ codigo: 'semana', data_ref: b.dataset.faltam, semana: +b.dataset.sem, status: 'pedido', pedido });
    if (error) return toast(error.message);
    const ok = await dispararGerador();
    toast(ok ? 'Pedido enviado. Os PDFs aparecem aqui em uns 5 minutos.' : 'Pedido registrado, mas não consegui acionar o gerador agora. Ele roda no próximo agendamento.'); telaFormularios();
  });
  $app.querySelectorAll('[data-gerar]').forEach(b => b.onclick = async () => {
    const sexta = b.dataset.gerar;
    const p = $app.querySelector(`[data-painel="${sexta}"]`);
    const v = n => p.querySelector(`[name="${n}"]`)?.value || null;
    const codigos = [...p.querySelectorAll('[name="cod"]:checked')].map(x => x.value);
    if (!codigos.length) return toast('Escolha ao menos um formulário');
    const pedido = { data_documento: v('data') || sexta, codigos, ajustes: { cmt_id: v('cmt_id'), mnc_id: v('mnc_id'), taa_refeitorio_id: v('taa_refeitorio_id'), taa_camarotes_id: v('taa_camarotes_id'), manipuladores: [...p.querySelectorAll('[name="man"]:checked')].map(x => x.value) } };
    const { error } = await sb.from('formularios').insert({ codigo: 'semana', data_ref: sexta, semana: +p.dataset.sem, status: 'pedido', pedido });
    if (error) return toast(error.message);
    const ok = await dispararGerador();
    toast(ok ? 'Pedido enviado. Os PDFs aparecem aqui em uns 5 minutos.' : 'Pedido registrado, mas não consegui acionar o gerador agora. Ele roda no próximo agendamento.'); telaFormularios();
  });
}

// ---------- Certificados ----------
function certsDe(id) { return S.cert.filter(c => c.tripulante_id === id); }
// Ordem da pasta de cada tripulante (definida em tripcerts.js): CIR e ASO, vacinas, Marinha, DP, NRs, Petrobras, Bram, contratual, outros; pessoais à parte
const { SECOES, secaoDe, secaoAvulso } = TC;
const nomeGrupo = g => /1031/.test(g || '') ? 'Documentos Marinha' : (g || '');
// Documentos pessoais (RG, CPF, título, passaporte…): aparecem à parte e sem alarme vermelho
const PESSOAIS = new Set(['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'CS']);
const ehPessoal = col => !!col && PESSOAIS.has(col.coluna);
function resumo(id) {
  let v = 0, a = 0, p = 0;
  for (const c of certsDe(id)) {
    const col = S.cols.find(x => x.coluna === c.coluna); const s = situacao(c, col);
    if (s.cls !== 'v' && s.cls !== 'a') continue;
    if (ehPessoal(col)) p++; else if (s.cls === 'v') v++; else a++;
  }
  return { v, a, p };
}
async function telaCertificados() {
  await carregarCert();
  const bordo = S.papel === 'bordo';
  const ult = S.meta.ultima_atualizacao || '';
  $app.innerHTML = `<div class="wrap">
  <header class="hdr ${bordo ? 'red' : ''}">
    ${bordo ? `<div class="row"><div style="background:#fff;border-radius:14px;padding:6px 8px;display:flex"><img src="${LOGO_BORDO}" style="height:40px" alt=""></div><div style="flex:1"></div><button class="link" style="color:#fff" id="sair">Sair</button></div>
    <div style="font-family:'Space Grotesk';font-weight:700;font-size:24px;letter-spacing:.06em;margin-top:14px">STIM STAR BRASIL</div>` : `<div class="t1">Certificados da tripulação</div>`}
    <div class="t2" style="margin-top:2px">Controle de Certificados · Turma B · ${S.trip.length} tripulantes${ult ? ' · ' + esc(ult) : ''}</div>
    <div style="display:flex;gap:8px;margin-top:14px">
      <a class="btn sm" style="flex:1;background:#fff;color:${bordo ? 'var(--red)' : 'var(--navy)'}" href="#planilha">Ver planilha</a>
      <a class="btn sm" style="flex:1.3;background:transparent;border:1px solid rgba(255,255,255,.6)" href="#vencendo">Vencidos e a vencer</a>
    </div>
    <div style="display:flex;gap:8px;margin-top:8px">
      <button class="btn sm" style="flex:1;background:transparent;border:1px solid rgba(255,255,255,.6)" id="pl-geral">Planilha geral (.xlsx)</button>
      <a class="btn sm" style="flex:1;background:transparent;border:1px solid rgba(255,255,255,.6)" href="#capa/todos">Capas das pastas</a>
    </div>
    <div style="display:flex;gap:8px;margin-top:8px">
      <a class="btn sm" style="flex:1;background:transparent;border:1px solid rgba(255,255,255,.6)" href="#faltando">PDFs faltando</a>
      <button class="btn sm" style="flex:1.4;background:transparent;border:1px solid rgba(255,255,255,.6)" id="zip-todos">Baixar pastas de todos (.zip)</button>
    </div>
    <div id="zip-log" class="t2" style="margin-top:6px"></div>
  </header>
  ${TC.htmlDrop()}
  <div class="cap">Tripulação</div>
  <div class="card">${S.trip.map(t => { const r = resumo(t.id); return `<a class="item" style="text-decoration:none;color:inherit" href="#tripulante/${encodeURIComponent(t.id)}"><span class="pill n">${esc(t.cargo)}</span><div class="tx"><div class="a">${esc(t.nome)}</div><div class="b">${certsDe(t.id).filter(c => c.valor && c.valor !== '-').length} registros</div></div><div class="pend">${r.v ? `<span class="pill v">${r.v} vencido${r.v > 1 ? 's' : ''}</span>` : ''}${r.a ? `<span class="pill a">${r.a} a vencer</span>` : ''}${!r.v && !r.a ? '<span class="pill o">em dia</span>' : ''}${r.p ? `<span class="pill p" title="Documento pessoal vencido ou a vencer">🪪 ${r.p} pessoal</span>` : ''}${S.semAss?.[t.id] ? `<span class="pill ass" title="Certificado sem assinatura">✍️ ${S.semAss[t.id]} sem assinatura</span>` : ''}</div></a>`; }).join('')}</div>
  <div style="height:16px"></div></div>`;
  const s = document.getElementById('sair'); if (s) s.onclick = sair;
  TC.ligarDrop();
  document.getElementById('zip-todos').onclick = async () => {
    const lg = document.getElementById('zip-log'); const log = m => { lg.textContent = m; };
    try { await TC.baixarTodosTripulantes(log); log('Pronto.'); } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  document.getElementById('pl-geral').onclick = () => CP.baixarPlanilhaGeral().catch(e => toast('Erro: ' + e.message));
}
const telaBordo = telaCertificados;
async function telaTripulante(id) {
  if (!S.trip.length) await carregarCert();
  const t = S.trip.find(x => x.id === id);
  if (!t) { location.hash = 'certificados'; return; }
  const vers = await TC.versoes(id);
  const linhas = S.cols.map(col => ({ col, c: S.cert.find(c => c.tripulante_id === id && c.coluna === col.coluna) })).filter(x => x.c && ((x.c.valor && x.c.valor !== '-') || x.c.arquivo));   // mostra também o que tem PDF sem data na planilha
  const antigas = vers.filter(v => !v.atual);
  const vistos = new Set();
  const outros = vers.filter(v => v.atual && v.coluna === 'EXTRA').filter(v => { const k = (v.nome_original || '').toLowerCase().replace(/\s*\(\d+\)\s*$/, ''); if (vistos.has(k)) return false; vistos.add(k); return true; });
  const ED = {};   // cartões de edição abertos pelo ⋯
  const podeApagar = S.papel === 'admin' || t.id !== 'oscar-barbosa-dos-santos-neto';
  const nPdf = vers.filter(v => v.atual).length;
  $app.innerHTML = `<div class="wrap"><header class="hdr ${S.papel === 'bordo' ? 'red' : ''}"><a class="link" style="color:#fff;padding:0" href="#certificados">‹ Voltar</a>
    <div class="t1" style="margin-top:6px">${esc(t.cargo)} ${esc(t.nome)}</div><div class="t2">${esc(t.categoria || '')}${t.cpf_mascarado ? ' · CPF ' + esc(t.cpf_mascarado) : ''} · ${nPdf} PDF(s) guardado(s)</div>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">${nPdf ? `<button class="btn sm" style="background:#fff;color:${S.papel === 'bordo' ? 'var(--red)' : 'var(--navy)'}" id="zip">Baixar todos os PDFs (.zip)</button>` : ''}
    <a class="btn sm" style="background:transparent;border:1px solid rgba(255,255,255,.6)" href="#capa/${encodeURIComponent(t.id)}">Capa da pasta</a>
    <a class="btn sm" style="background:transparent;border:1px solid rgba(255,255,255,.6)" href="#tripform/${encodeURIComponent(t.id)}">Editar dados</a>
    <button class="btn sm" style="background:transparent;border:1px solid rgba(255,255,255,.6)" id="qr">QR da pasta pessoal</button></div></header>
  ${TC.htmlDrop(id)}
  ${(() => {
    const adm = S.papel === 'admin';
    // pendência de assinatura: o admin toca na marca quando chegar a versão assinada (ou envia o PDF novo, que já substitui)
    const marcaAss = v => `<div class="b"><${adm ? `button class="pill ass" data-assok="${v.id}" title="Toque quando estiver assinado"` : 'span class="pill ass"'}>✍️ pendente: sem assinatura</${adm ? 'button' : 'span'}></div>`;
    // ⋯ abre o cartão inteiro do certificado: trocar o tipo (e com ele a categoria), datas, número, assinatura, acompanhar, excluir
    const editor = (k, o) => {
      ED[k] = o;
      const { c, col, v } = o, ext = !col;
      const indet = /indeter/i.test(c?.valor || ''), validade = c?.validade || v?.validade || '';
      const ck = (nome, on, txt) => `<label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" name="${nome}" ${on ? 'checked' : ''} style="width:auto;height:auto"> ${txt}</label>`;
      const cats = [['', `Automática (${ext ? (SECOES.find(x => x.id === secaoAvulso({ ...v, secao_fixa: false }))?.titulo || 'Documentos pessoais') : ''})`], ...SECOES.map(x => [x.id, x.titulo]), ['pes', 'Documentos pessoais']];
      const ex = ext ? `data-apagar="${v.id}"` : `data-exc="${esc(col.coluna)}"`;
      return `<div class="acoes" id="ac-${k}" hidden>
        <button class="btn sm ghost" data-edabrir="${k}">✏️ Corrigir documento</button>
        ${ext ? '' : `<button class="btn sm ghost" data-ign="${esc(col.coluna)}">${c?.ignorar ? '🔔 Voltar a acompanhar' : '🔕 Não acompanhar renovação'}</button>`}
        <button class="btn sm ghost" ${ex} style="color:var(--red2)">🗑 Excluir</button>
      </div><div class="acoes ed" id="ed-${k}" hidden><div class="form" style="padding:4px 0 0">
        <label>Certificado</label><select name="col">${TC.opcoesCol(ext ? 'EXTRA' : col.coluna)}</select>
        <div data-so-extra ${ext ? '' : 'hidden'}><label>Nome do documento</label><input name="titulo" value="${esc(ext ? TC.tituloLimpo(v, t) : (col.certificado || ''))}">
          <label>Categoria na pasta</label><select name="secao">${cats.map(([id, tt]) => `<option value="${id}" ${v?.secao_fixa && v.secao === id ? 'selected' : ''}>${esc(tt)}</option>`).join('')}</select></div>
        <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Emissão</label><input type="date" name="emissao" value="${v?.emissao || ''}"></div>
        <div style="flex:1;min-width:0"><label>Validade</label><input type="date" name="validade" value="${validade}" ${indet ? 'disabled' : ''}></div></div>
        ${ck('indet', indet, 'Validade indeterminada')}
        <label>Número</label><input name="numero" value="${esc(v?.numero || '')}">
        ${v ? ck('semass', v.sem_assinatura, '✍️ Sem assinatura (pendência)') : ''}
        <div style="display:flex;gap:8px;margin-top:4px"><button class="btn sm" style="flex:2" data-edsalvar="${k}">Salvar correção</button>
        <button class="btn sm ghost" style="flex:1" data-edfechar="${k}">Cancelar</button></div></div></div>`;
    };
    const item = ({ col, c }, pes) => {
      const s = situacao(c, col), k = esc(col.coluna);
      const pdf = c.arquivo ? `<button class="link" data-pdf="${esc(c.arquivo)}" data-nome="${esc(col.certificado)}" style="font-size:18px;padding:0 6px" title="Abrir PDF">📄</button>` : '';
      const va = vers.find(v => v.atual && v.caminho === c.arquivo) || (c.arquivo ? null : vers.find(v => v.atual && v.coluna === col.coluna));
      const acoes = adm ? editor(k, { c, col, v: va }) : '';
      return `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(TC.tituloPadrao(va || { coluna: col.coluna, caminho: '', nome_original: '' }, t, col))}</div>${c.arquivo ? '' : '<div class="b"><span class="sem-pdf">sem PDF</span></div>'}${va?.sem_assinatura ? marcaAss(va) : ''}</div>${pdf}<span class="pill ${pes && (s.cls === 'v' || s.cls === 'a') ? 'p' : s.cls || 'n'}">${esc(s.txt)}</span>${adm ? `<button class="link mais-ac" data-menu="${k}" title="Opções">⋯</button>` : ''}</div>${acoes}`;
    };
    const hojeIso = R.iso(R.hoje());
    const ehOscar = t.id === 'oscar-barbosa-dos-santos-neto';
    // Oscar: vencidos e versões antigas descem para "Vencidos ou desatualizados", na mesma ordem das seções
    const vencLinha = x => ehOscar && situacao(x.c, x.col).cls === 'v';
    const vencAv = v => ehOscar && v.validade && v.validade < hojeIso;
    const linhaOutro = v => `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(TC.tituloPadrao(v, t, null))}</div>${v.validade ? `<div class="b">validade ${R.br(R.d(v.validade))}</div>` : ''}${v.sem_assinatura ? marcaAss(v) : ''}</div><button class="link" data-pdf="${esc(v.caminho)}" style="font-size:18px;padding:0 6px">📄</button>${adm ? `<button class="link mais-ac" data-menu="a${v.id}" title="Editar">⋯</button>` : podeApagar ? `<button class="link" data-apagar="${v.id}" style="font-size:16px;padding:0 4px;color:#B0B8C3" title="Apagar">🗑</button>` : ''}</div>${adm ? editor('a' + v.id, { c: null, col: null, v }) : ''}`;
    const linhaAntiga = v => { const col = S.cols.find(c => c.coluna === v.coluna); return `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(TC.tituloPadrao(v, t, col))}</div><div class="b">${v.validade ? 'validade ' + R.br(R.d(v.validade)) : v.emissao ? 'emitido ' + R.br(R.d(v.emissao)) : ''} · versão anterior</div></div><button class="link" data-pdf="${esc(v.caminho)}" style="font-size:18px;padding:0 6px">📄</button></div>`; };
    const montar = (lin, avs, ant = []) => SECOES.map(sec => ({ ...sec,
        itens: lin.filter(x => secaoDe(x.col) === sec.id),
        avulsos: avs.filter(v => secaoAvulso(v) === sec.id),
        antigas: ant.filter(v => TC.secaoArquivo(v) === sec.id) }))
      .filter(s => s.itens.length || s.avulsos.length || s.antigas.length);
    const bloco = (s, sub) => `<div class="cap${sub ? ' sub' : ''}">${s.titulo} (${s.itens.length + s.avulsos.length + s.antigas.length})</div><div class="card" style="margin-top:0">${s.itens.map(x => item(x, false)).join('')}${s.avulsos.map(linhaOutro).join('')}${s.antigas.map(linhaAntiga).join('')}</div>`;
    const naoPes = linhas.filter(x => !ehPessoal(x.col));
    const avNaoPes = outros.filter(v => secaoAvulso(v) !== 'pes');
    const secoes = montar(naoPes.filter(x => !vencLinha(x)), avNaoPes.filter(v => !vencAv(v)));
    const pes = linhas.filter(x => ehPessoal(x.col)), pesAv = outros.filter(v => secaoAvulso(v) === 'pes');
    const vencidas = ehOscar ? montar(naoPes.filter(vencLinha), avNaoPes.filter(vencAv), antigas) : [];
    return secoes.map(s => bloco(s)).join('')
      + (!secoes.length ? '<div class="vazio">Sem certificados registrados.</div>' : '')
      + (pes.length + pesAv.length ? `<div class="cap" id="sec-pes">🪪 Documentos pessoais (${pes.length + pesAv.length})</div><div class="card" style="margin-top:0">${pes.map(x => item(x, true)).join('')}${pesAv.map(linhaOutro).join('')}</div>` : '')
      + (vencidas.length ? `<div class="cap venc">Vencidos ou desatualizados</div>${vencidas.map(s => bloco(s, true)).join('')}` : '');
  })()}
  ${antigas.length && t.id !== 'oscar-barbosa-dos-santos-neto' ? `<div class="cap">Versões anteriores (${antigas.length})</div><div class="card">${antigas.map(v => `<div class="item"><div class="tx"><div class="a" style="font-weight:500;font-size:13px">${esc(TC.tituloPadrao(v, t, S.cols.find(c => c.coluna === v.coluna)))}</div><div class="b">${v.validade ? 'validade ' + R.br(R.d(v.validade)) : v.emissao ? 'emitido ' + R.br(R.d(v.emissao)) : ''} · enviado ${R.br(new Date(v.criado_em))}</div></div><button class="link" data-pdf="${esc(v.caminho)}" style="font-size:18px;padding:0 6px">📄</button></div>`).join('')}</div>` : ''}
  <div style="height:16px"></div></div>`;
  // ver e baixar com o nome padrão: cargo, nome, certificado, carga horária, validade
  $app.querySelectorAll('[data-pdf]').forEach(b => b.onclick = () => {
    const cam = b.dataset.pdf;
    const v = vers.find(x => x.caminho === cam) || (() => { const c = S.cert.find(x => x.tripulante_id === id && x.arquivo === cam); return { caminho: cam, coluna: c?.coluna || 'EXTRA', validade: c?.validade || null, atual: true, nome_original: '' }; })();
    const nome = TC.nomePadrao(v, t);
    TC.verArquivo(cam, nome, { nome });
  });
  // ⋯ de cada certificado: não acompanhar, corrigir validade, excluir
  const certDe = k => S.cert.find(c => c.tripulante_id === id && c.coluna === k);
  $app.querySelectorAll('[data-menu]').forEach(b => b.onclick = () => {
    const k = b.dataset.menu, el = document.getElementById('ac-' + k), ed = document.getElementById('ed-' + k);
    if (!ed.hidden) { ed.hidden = true; el.hidden = true; return; }
    el.hidden = !el.hidden;
  });
  $app.querySelectorAll('[data-edabrir]').forEach(b => b.onclick = () => { const k = b.dataset.edabrir; document.getElementById('ac-' + k).hidden = true; document.getElementById('ed-' + k).hidden = false; });
  $app.querySelectorAll('[data-edfechar]').forEach(b => b.onclick = () => { document.getElementById('ed-' + b.dataset.edfechar).hidden = true; });
  $app.querySelectorAll('[data-ign]').forEach(b => b.onclick = async () => {
    const c = certDe(b.dataset.ign);
    const { error } = await sb.from('certificados').update({ ignorar: !c.ignorar }).eq('tripulante_id', id).eq('coluna', c.coluna);
    if (error) return toast(error.message);
    toast(c.ignorar ? 'Volta a ser acompanhado' : 'Não vai mais cobrar renovação deste'); await carregarCert(); telaTripulante(id);
  });
  $app.querySelectorAll('.acoes.ed').forEach(box => {
    const sel = box.querySelector('[name=col]'), ind = box.querySelector('[name=indet]'), val = box.querySelector('[name=validade]');
    sel.onchange = () => { box.querySelector('[data-so-extra]').hidden = sel.value !== 'EXTRA'; };
    ind.onchange = () => { val.disabled = ind.checked; };
  });
  $app.querySelectorAll('[data-edsalvar]').forEach(b => b.onclick = async () => {
    const k = b.dataset.edsalvar, { c, col, v } = ED[k], box = document.getElementById('ed-' + k);
    const g = n => box.querySelector(`[name=${n}]`), ch = n => !!g(n)?.checked;
    const de = col ? col.coluna : 'EXTRA', para = g('col').value;
    if (!para) return toast('Escolha o certificado');
    const f = { emissao: g('emissao').value || null, indet: ch('indet'), validade: ch('indet') ? null : (g('validade').value || null), numero: g('numero').value.trim() || null, semass: ch('semass'), ignorar: !!c?.ignorar, titulo: g('titulo').value.trim(), secao: g('secao').value };
    if (para === 'EXTRA' && !f.titulo) return toast('Escreva o nome do documento');
    if (para === 'EXTRA' && !v) return toast('Este certificado não tem PDF: não dá para virar “Outro documento”');
    b.disabled = true; b.textContent = 'Salvando…';
    try {
      const ok = r => { if (r.error) throw r.error; return r; };
      const arqs = v ? (de === 'EXTRA' ? [v] : vers.filter(x => x.atual && x.coluna === de)) : [];
      const dadosArq = { emissao: f.emissao, validade: f.validade, numero: f.numero, ...(v ? { sem_assinatura: f.semass } : {}) };
      if (para === 'EXTRA') {
        dadosArq.coluna = 'EXTRA'; dadosArq.nome_original = f.titulo;
        dadosArq.secao = f.secao || (de === 'EXTRA' ? v.secao : null); dadosArq.secao_fixa = !!f.secao;
      } else {
        const cy = S.cols.find(x => x.coluna === para);
        if (para !== de) {
          // o PDF muda de tipo: o que já existia no tipo novo vira versão anterior
          ok(await sb.from('cert_arquivos').update({ atual: false }).eq('tripulante_id', id).eq('coluna', para).eq('atual', true));
          dadosArq.coluna = para; dadosArq.secao = null; dadosArq.secao_fixa = false;
        }
        const dataValor = cy.sem_validade ? (f.emissao || f.validade) : f.validade;
        const valor = f.indet ? 'Indeterminado' : dataValor ? R.br(R.d(dataValor)) : '-';
        const arquivo = v ? v.caminho : (c?.arquivo || null);
        ok(await sb.from('certificados').upsert({ tripulante_id: id, coluna: para, grupo: cy.grupo, certificado: cy.certificado, valor, validade: f.indet || cy.sem_validade ? null : f.validade, arquivo, ignorar: f.ignorar, atualizado_em: new Date().toISOString() }, { onConflict: 'tripulante_id,coluna' }));
      }
      if (arqs.length) ok(await sb.from('cert_arquivos').update(dadosArq).in('id', arqs.map(x => x.id)));
      if (de !== 'EXTRA' && para !== de) ok(await sb.from('certificados').delete().eq('tripulante_id', id).eq('coluna', de));   // sai do tipo antigo
      toast(para !== de ? 'Salvo e movido para o tipo novo' : 'Alterações salvas');
      await carregarCert(); telaTripulante(id);
    } catch (e) { toast('Não salvou: ' + (e.message || e)); b.disabled = false; b.textContent = 'Salvar correção'; }
  });
  $app.querySelectorAll('[data-exc]').forEach(b => b.onclick = async () => {
    const k = b.dataset.exc, c = certDe(k), col = S.cols.find(x => x.coluna === k);
    if (!confirm(`Excluir "${col?.certificado || k}" de ${t.nome}?\nApaga a data${c.arquivo ? ' e o PDF' : ''}. Não dá para desfazer.`)) return;
    const atuais = vers.filter(v => v.atual && v.coluna === k);
    if (atuais.length) {
      await sb.storage.from('certificados').remove(atuais.map(v => v.caminho));
      await sb.from('cert_arquivos').delete().in('id', atuais.map(v => v.id));
    }
    const { error } = await sb.from('certificados').delete().eq('tripulante_id', id).eq('coluna', k);
    if (error) return toast(error.message);
    toast('Excluído'); await carregarCert(); telaTripulante(id);
  });
  $app.querySelectorAll('[data-assok]').forEach(b => b.onclick = async () => {
    if (!confirm('Este certificado já está assinado?\nA pendência de assinatura sai da lista.')) return;
    const { error } = await sb.from('cert_arquivos').update({ sem_assinatura: false }).eq('id', +b.dataset.assok);
    if (error) return toast(error.message);
    toast('Pendência de assinatura resolvida'); await carregarCert(); telaTripulante(id);
  });
  $app.querySelectorAll('[data-apagar]').forEach(b => b.onclick = async () => {
    const v = vers.find(x => String(x.id) === b.dataset.apagar);
    if (!confirm(`Apagar "${v.nome_original || 'documento'}"?`)) return;
    // apaga também cópias repetidas com o mesmo nome
    const base = (v.nome_original || '').toLowerCase().replace(/\s*\(\d+\)\s*$/, '');
    const iguais = vers.filter(x => x.atual && x.coluna === 'EXTRA' && (x.nome_original || '').toLowerCase().replace(/\s*\(\d+\)\s*$/, '') === base);
    await sb.storage.from('certificados').remove(iguais.map(x => x.caminho));
    const { error } = await sb.from('cert_arquivos').delete().in('id', iguais.map(x => x.id));
    toast(error ? error.message : 'Apagado'); telaTripulante(id);
  });
  const z = document.getElementById('zip'); if (z) z.onclick = () => TC.baixarTodos(t);
  document.getElementById('qr').onclick = () => PZ.abrirQr(t);
  TC.ligarDrop();
}
async function telaPlanilha() {
  if (!S.cols.length) await carregarCert();
  const cols = S.cols.filter(col => S.cert.some(c => c.coluna === col.coluna && c.valor && c.valor !== '-'));
  $app.innerHTML = `<div class="wrap" style="max-width:none"><header class="hdr ${S.papel === 'bordo' ? 'red' : ''}"><a class="link" style="color:#fff;padding:0" href="#certificados">‹ Voltar</a>
    <div class="t1" style="margin-top:6px">Planilha de certificados</div><div class="t2">${esc(S.meta.ultima_atualizacao || '')}</div>
    <div style="margin-top:12px"><button class="btn sm" style="background:#fff;color:var(--navy)" id="xlsx">Baixar planilha (.xlsx)</button></div></header>
  <div class="card"><div class="tablewrap"><table class="pl"><thead><tr><th>Tripulante</th>${cols.map(c => `<th title="${esc(c.certificado)}">${esc(c.certificado.slice(0, 40))}</th>`).join('')}</tr></thead>
  <tbody>${S.trip.map(t => `<tr><td>${esc(t.cargo)} ${esc(t.nome.split(' ')[0])} ${esc(t.nome.split(' ').slice(-1)[0])}</td>${cols.map(col => { const c = S.cert.find(x => x.tripulante_id === t.id && x.coluna === col.coluna); const s = situacao(c, col); return `<td class="${s.cls}">${esc(s.txt)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></div>
  <div class="legend" style="margin-top:10px"><span><i style="background:#FDECEC"></i>Vencido</span><span><i style="background:#FFF1D6"></i>Vence em até 90 dias</span><span><i style="background:#E9F5E1"></i>Em dia</span></div></div>`;
  document.getElementById('xlsx').onclick = () => CP.baixarPlanilhaGeral().catch(e => toast('Erro: ' + e.message));
}
async function telaVencendo() {
  if (!S.cols.length) await carregarCert();
  const pend = t => certsDe(t.id).map(c => ({ c, col: S.cols.find(x => x.coluna === c.coluna) })).map(x => ({ ...x, s: situacao(x.c, x.col) })).filter(x => x.s.cls === 'v' || x.s.cls === 'a').sort((a, b) => a.s.dias - b.s.dias);
  const pessoais = S.trip.map(t => ({ t, itens: pend(t).filter(x => ehPessoal(x.col)) })).filter(x => x.itens.length);
  const blocos = S.trip.map(t => {
    const itens = pend(t).filter(x => !ehPessoal(x.col));
    return itens.length ? `<div class="cap">${esc(t.cargo)} ${esc(t.nome.toUpperCase())}</div><div class="card" style="margin-top:0">${itens.map(x => `<div class="item"><div class="tx"><div class="a" style="font-size:13px;font-weight:500">${esc(x.col?.certificado || x.c.certificado)}</div></div><span class="pill ${x.s.cls}">${x.s.cls === 'v' ? 'venceu ' : 'vence '}${esc(x.s.txt)}</span></div>`).join('')}</div>` : '';
  }).join('');
  $app.innerHTML = `<div class="wrap"><header class="hdr ${S.papel === 'bordo' ? 'red' : ''}"><a class="link" style="color:#fff;padding:0" href="#certificados">‹ Voltar</a><div class="t1" style="margin-top:6px">Vencidos e a vencer em 3 meses</div><div class="t2">Gerado em ${R.br(R.hoje())}</div>
  <div style="margin-top:12px"><button class="btn sm" style="background:#fff;color:var(--navy)" id="copiar">Copiar lista</button></div></header>${blocos || '<div class="vazio">Nenhum certificado vencido ou a vencer. 🎉</div>'}
  ${pessoais.length ? `<div class="sub-pes">🪪 Documentos pessoais · só para você saber, fora da lista copiada</div><div class="card pes" style="margin-top:0">${pessoais.map(({ t, itens }) => itens.map(x => `<div class="item"><div class="tx"><div class="a" style="font-size:13px;font-weight:500">${esc(x.col?.certificado || x.c.certificado)}</div><div class="b">${esc(t.cargo)} ${esc(t.nome)}</div></div><span class="pill p">${x.s.cls === 'v' ? 'venceu ' : 'vence '}${esc(x.s.txt)}</span></div>`).join('')).join('')}</div>` : ''}<div style="height:16px"></div></div>`;
  document.getElementById('copiar').onclick = () => {
    const txt = [...$app.querySelectorAll('.cap')].map(cap => cap.textContent + '\n' + [...cap.nextElementSibling.querySelectorAll('.item')].map(i => '- ' + i.querySelector('.a').textContent + ': ' + i.querySelector('.pill').textContent).join('\n')).join('\n\n');
    navigator.clipboard.writeText(txt).then(() => toast('Lista copiada'));
  };
}

// Certificados com data na planilha mas sem PDF guardado: lista para cobrar cada tripulante
const SEM_CURSO = /^n[aã]o\s*tem$/i;
function faltandoDe(t) {
  return certsDe(t.id).map(c => ({ c, col: S.cols.find(x => x.coluna === c.coluna) }))
    .filter(({ c, col }) => col && col.certificado && col.coluna !== 'CT' && !c.arquivo && !c.ignorar && (c.valor || '').trim() && c.valor.trim() !== '-' && !SEM_CURSO.test(c.valor.trim()))
    .sort((a, b) => (ehPessoal(a.col) - ehPessoal(b.col)) || S.cols.indexOf(a.col) - S.cols.indexOf(b.col));
}
function textoCobranca(t, itens) {
  const nome = (t.nome_curto || t.nome).split(' ')[0];
  return `Olá, ${nome}! Para completar a sua pasta de certificados, preciso do PDF (ou foto legível) de:\n` + itens.map(({ col }) => `• ${col.certificado}`).join('\n') + `\nPode me mandar por aqui quando puder. Obrigado!`;
}
// Treinamento prático feito a bordo: falta a parte online até chegar o certificado renovado
const PERIODO_ANOS = { BN: 1, BO: 1 };   // reciclagem anual; os demais, 2 anos
function onlinePendente(trein) {
  const por = {};
  for (const p of trein) {
    const t = S.trip.find(x => x.id === p.tripulante_id); if (!t) continue;
    const c = S.cert.find(x => x.tripulante_id === p.tripulante_id && x.coluna === p.coluna);
    if (c?.ignorar) continue;
    const limite = R.addDias(R.d(p.data), (PERIODO_ANOS[p.coluna] || 2) * 365 - 75);
    if (c?.validade && R.d(c.validade) >= limite) continue;   // já chegou o certificado novo
    (por[t.id] ||= { t, itens: [] }).itens.push({ p, c, col: S.cols.find(x => x.coluna === p.coluna) });
  }
  return S.trip.map(t => por[t.id]).filter(Boolean);
}
function textoOnline(t, itens) {
  const nome = (t.nome_curto || t.nome).split(' ')[0];
  return `Olá, ${nome}! Você já fez a parte prática a bordo destes cursos:\n` + itens.map(({ col, p }) => `• ${col?.certificado || p.coluna} (prática em ${R.br(R.d(p.data))})`).join('\n') + `\nFalta concluir a parte online na Bram Academy. Assim que sair o certificado, me manda o PDF ASSINADO por aqui. Obrigado!`;
}
async function telaFaltando() {
  await carregarCert();   // sempre busca de novo: reflete na hora os PDFs lançados (inclusive de outro aparelho)
  const { data: trein } = await sb.from('treinamentos_praticos').select('*');
  const online = onlinePendente(trein || []);
  const lista = S.trip.map(t => ({ t, itens: faltandoDe(t) })).filter(x => x.itens.length);
  const total = lista.reduce((n, x) => n + x.itens.length, 0);
  $app.innerHTML = `<div class="wrap"><header class="hdr ${S.papel === 'bordo' ? 'red' : ''}"><a class="link" style="color:#fff;padding:0" href="#certificados">‹ Voltar</a><div class="t1" style="margin-top:6px">PDFs faltando</div>
    <div class="t2">${total} item(ns) de ${lista.length} tripulante(s) com data na planilha mas sem PDF guardado. Não entram os marcados "NÃO TEM" nem os que você deixou de acompanhar.</div></header>
  ${online.length ? `<div class="sub-online">📚 Parte online pendente · prática feita a bordo, falta o certificado da Bram Academy (${online.reduce((n, x) => n + x.itens.length, 0)})</div>` + online.map(({ t, itens }, i) => `<div class="cap" style="display:flex;align-items:center;justify-content:space-between"><span>${esc(t.cargo)} ${esc(t.nome)} (${itens.length})</span><button class="btn sm" data-onl="${i}" style="text-transform:none;letter-spacing:0">Copiar mensagem</button></div>
    <div class="card" style="margin-top:0">${itens.map(({ c, col, p }) => `<a class="item" style="text-decoration:none;color:inherit" href="#tripulante/${encodeURIComponent(t.id)}"><div class="tx"><div class="a" style="font-size:13px;font-weight:500">${esc(col?.certificado || p.coluna)}</div><div class="b">prática em ${R.br(R.d(p.data))}</div></div><span class="pill ${c?.validade && R.d(c.validade) < R.hoje() ? 'v' : 'a'}">${esc(c?.valor && c.valor !== '-' ? c.valor : 'sem certificado')}</span></a>`).join('')}</div>`).join('') + '<div class="sub-online">📄 PDFs faltando · data na planilha sem o arquivo guardado</div>' : ''}
  ${lista.map(({ t, itens }, i) => `<div class="cap" style="display:flex;align-items:center;justify-content:space-between"><span>${esc(t.cargo)} ${esc(t.nome)} (${itens.length})</span><button class="btn sm" data-cob="${i}" style="text-transform:none;letter-spacing:0">Copiar mensagem</button></div>
    <div class="card" style="margin-top:0">${itens.map(({ c, col }) => `<a class="item" style="text-decoration:none;color:inherit" href="#tripulante/${encodeURIComponent(t.id)}"><div class="tx"><div class="a" style="font-size:13px;font-weight:500">${esc(col.certificado)}</div><div class="b">${esc(col.grupo || '')}</div></div><span class="pill ${ehPessoal(col) ? 'p' : 'n'}">${esc(c.valor)}</span></a>`).join('')}</div>`).join('') || '<div class="vazio">Todos os certificados com data já têm PDF. 🎉</div>'}
  <div style="height:16px"></div></div>`;
  $app.querySelectorAll('[data-onl]').forEach(b => b.onclick = () => { const x = online[+b.dataset.onl]; navigator.clipboard.writeText(textoOnline(x.t, x.itens)).then(() => toast('Mensagem copiada. É só colar no WhatsApp.')); });
  $app.querySelectorAll('[data-cob]').forEach(b => b.onclick = () => { const x = lista[+b.dataset.cob]; navigator.clipboard.writeText(textoCobranca(x.t, x.itens)).then(() => toast('Mensagem copiada. É só colar no WhatsApp.')); });
}

async function servicosIndicados() {
  // Vencimentos da embarcação (planilha de resumo geral) e da planilha de segurança e salvatagem
  const h = R.hoje();
  const { data } = await sb.from('itens_seguranca').select('*').lte('validade', R.iso(R.addDias(h, 90))).order('validade');
  return (data || []).map(i => {
    const dt = R.d(i.validade);
    return { titulo: i.origem === 'embarcacao' ? NV.nomeCurto(i.item) : `${i.item}${i.local ? ' (' + i.local + ')' : ''}`, origem: (i.origem === 'embarcacao' ? 'Certificado da embarcação' : 'Segurança e salvatagem') + (i.tipo ? ' · ' + i.tipo : ''), validade: dt, dias: R.difDias(h, dt), executor: 'Terceirizada' };
  });
}

// ---------- Tripulantes ----------
const CARGOS = ['CMT', 'IMT', 'OQN', 'CHM', 'SCM', 'OQM', 'ELT', 'MNC', 'MNM', 'CZA', 'TAA', 'Outro'];
// Admin grava direto na tabela; o barco grava por uma função que não expõe CPF/RG
async function salvarTrip(id, dados, novo) {
  if (S.papel === 'admin') return novo ? sb.from('tripulantes').insert({ id, ...dados }) : sb.from('tripulantes').update(dados).eq('id', id);
  return sb.rpc('bordo_tripulante', { p_id: id, p_dados: dados });
}
async function telaTripulantes() {
  await carregarCert();
  const ativos = S.tripTodos.filter(t => t.ativo !== false);
  const bordo = ativos.filter(t => t.a_bordo), desemb = ativos.filter(t => !t.a_bordo), inativos = S.tripTodos.filter(t => t.ativo === false);
  const linha = t => `<div class="item"><span class="pill n">${esc(t.cargo)}</span><a class="tx" style="text-decoration:none;color:inherit" href="#tripform/${encodeURIComponent(t.id)}"><div class="a">${esc(t.nome)}</div><div class="b">Turma ${esc(t.turma || '')}${t.pendencias ? ' · ' + esc(t.pendencias) : ''} · editar</div></a><label style="display:flex;align-items:center;gap:6px;font-size:12px"><input type="checkbox" data-t="${esc(t.id)}" ${t.a_bordo ? 'checked' : ''}> a bordo</label></div>`;
  const bd = S.papel === 'bordo';
  $app.innerHTML = `<div class="wrap"><header class="hdr ${bd ? 'red' : ''}">${bd ? '' : '<a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>'}<div class="t1" style="margin-top:6px">${bd ? 'Tripulação' : 'Tripulantes'}</div><div class="t2">Marque quem está a bordo (embarque e desembarque)${bd ? '' : ': isso define quem entra nos formulários'}</div>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" style="background:#fff;color:${bd ? 'var(--red)' : 'var(--navy)'}" href="#tripform/novo">+ Novo tripulante</a><a class="btn sm" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)" href="#listas">📋 Listas de tripulantes (DUV)</a></div></header>
  <div class="cap">A bordo (${bordo.length})</div>
  <div class="card">${bordo.map(linha).join('') || '<div class="vazio">Ninguém marcado a bordo.</div>'}</div>
  ${desemb.length ? `<div class="cap">Desembarcados / outras turmas (${desemb.length})</div><div class="card">${desemb.map(linha).join('')}</div>` : ''}
  ${inativos.length ? `<div class="cap">Fora da turma (${inativos.length})</div><div class="card">${inativos.map(t => `<a class="item" style="text-decoration:none;color:#8A95A3" href="#tripform/${encodeURIComponent(t.id)}"><span class="pill n">${esc(t.cargo)}</span><div class="tx"><div class="a">${esc(t.nome)}</div></div></a>`).join('')}</div>` : ''}
  <div style="height:16px"></div></div>`;
  $app.querySelectorAll('[data-t]').forEach(cb => cb.onchange = async () => { const { error } = await salvarTrip(cb.dataset.t, { a_bordo: cb.checked }); toast(error ? error.message : cb.checked ? 'Embarcado' : 'Desembarcado'); telaTripulantes(); });
}
async function telaTripForm(id) {
  if (!S.trip.length) await carregarCert();
  const novo = id === 'novo';
  const t = novo ? { nome: '', cargo: 'CZA', categoria: '', turma: 'B', a_bordo: true, ativo: true } : S.tripTodos.find(x => x.id === id);
  if (!t) { location.hash = 'tripulantes'; return; }
  const v = k => esc(t[k] ?? '');
  const docs = S.papel === 'admin' || novo;   // bordo só preenche documentos ao cadastrar
  $app.innerHTML = `<div class="wrap"><header class="hdr ${S.papel === 'bordo' ? 'red' : ''}"><a class="link" style="color:#fff;padding:0" href="#tripulantes">‹ Tripulantes</a><div class="t1" style="margin-top:6px">${novo ? 'Novo tripulante' : esc(t.nome)}</div><div class="t2">${novo ? 'Ex.: cozinheiro que veio cobrir a vaga' : 'Dados do tripulante'}</div></header>
  <div class="card"><div class="form">
    <label>Nome completo</label><input id="f-nome" value="${v('nome')}">
    <label>Nome curto (pastas e arquivos)</label><input id="f-curto" value="${v('nome_curto')}" placeholder="ex.: Gustavo Batista">
    <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Função</label><select id="f-cargo">${CARGOS.map(c => `<option ${c === t.cargo ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
    <div style="flex:1;min-width:0"><label>Categoria</label><input id="f-cat" value="${v('categoria')}" placeholder="ex.: CZA, 2ON"></div></div>
    <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Turma</label><input id="f-turma" value="${v('turma')}"></div>
    ${docs ? `<div style="flex:1;min-width:0"><label>Nascimento</label><input id="f-nasc" type="date" value="${v('nascimento')}"></div>` : ''}</div>
    ${docs ? `<div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>CPF</label><input id="f-cpf" value="${v('cpf')}" inputmode="numeric"></div>
    <div style="flex:1;min-width:0"><label>RG</label><input id="f-rg" value="${v('rg')}"></div></div>` : `<div class="muted">CPF: ${esc(t.cpf_mascarado || '—')}</div>`}
    ${docs ? `<div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>Nacionalidade</label><input id="f-nac" value="${v('nacionalidade') || 'BRASILEIRO'}"></div>
    <div style="flex:1;min-width:0"><label>Nº de inscrição (CIR)</label><input id="f-cirn" value="${v('cir_numero')}" placeholder="ex.: 381P2003009157"></div></div>` : ''}
    <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" id="f-bordo" ${t.a_bordo ? 'checked' : ''} style="width:auto;height:auto"> Está a bordo agora</label>
    <button class="btn" id="f-salvar">${novo ? 'Cadastrar' : 'Salvar'}</button>
    ${novo ? '' : t.ativo === false ? '<button class="btn ghost" id="f-reativar">Voltou para a turma (reativar)</button>' : '<button class="btn ghost" id="f-desemb">Desembarcou de vez / saiu da turma</button>'}
    <div class="muted">${novo ? 'Depois de cadastrar, arraste os certificados dele na aba Certificados. A assinatura para formulários é cadastrada aqui mesmo, abrindo o tripulante depois de salvo.' : 'Quem sai da turma some das listas e formulários, mas os certificados ficam guardados.'}</div>
  </div></div>${!novo && S.papel === 'admin' ? await AS.htmlAssinaturas(t) : ''}<div style="height:16px"></div></div>`;
  if (!novo && S.papel === 'admin') AS.ligarAssinaturas(t, () => telaTripForm(id));
  const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  document.getElementById('f-salvar').onclick = async () => {
    const nome = document.getElementById('f-nome').value.trim();
    if (nome.split(' ').length < 2) return toast('Escreva o nome completo');
    const dados = { nome, nome_curto: document.getElementById('f-curto').value.trim() || null, cargo: document.getElementById('f-cargo').value, categoria: document.getElementById('f-cat').value.trim() || null, turma: document.getElementById('f-turma').value.trim() || 'B',
      a_bordo: document.getElementById('f-bordo').checked };
    if (docs) Object.assign(dados, { nacionalidade: document.getElementById('f-nac').value.trim().toUpperCase() || 'BRASILEIRO', cir_numero: document.getElementById('f-cirn').value.trim().toUpperCase() || null, nascimento: document.getElementById('f-nasc').value || null, cpf: document.getElementById('f-cpf').value.trim() || null, rg: document.getElementById('f-rg').value.trim() || null });
    let r;
    if (novo) {
      let nid = slug(nome), k = 2; while (S.tripTodos.some(x => x.id === nid)) nid = slug(nome) + '-' + k++;
      r = await salvarTrip(nid, { ...dados, ativo: true, ordem: 50 + S.tripTodos.length, pendencias: 'Sem assinatura cadastrada' }, true);
    } else r = await salvarTrip(t.id, dados);
    if (r.error) return toast(r.error.message);
    toast(novo ? 'Tripulante cadastrado' : 'Salvo'); location.hash = 'tripulantes';
  };
  const ds = document.getElementById('f-desemb');
  if (ds) ds.onclick = async () => { if (!confirm(`${t.nome} sai da turma? Os certificados continuam guardados.`)) return; const r = await salvarTrip(t.id, { ativo: false, a_bordo: false }); toast(r.error ? r.error.message : 'Marcado como fora da turma'); location.hash = 'tripulantes'; };
  const ra = document.getElementById('f-reativar');
  if (ra) ra.onclick = async () => { const r = await salvarTrip(t.id, { ativo: true }); toast(r.error ? r.error.message : 'Reativado'); location.hash = 'tripulantes'; };
}

// ---------- Mais ----------
function telaMais() {
  const { occ } = ocorrenciasRelevantes();
  const h = R.hoje();
  const pend = occ.filter(o => !o.feito && o.data <= h).length;
  const T = (ic, nm, href, tag = '', cls = '') => `<a class="tile ${href ? '' : 'soon'}" ${href ? `href="${href}"` : ''} data-soon="${href ? '' : nm}">${tag ? `<span class="tag ${cls}">${tag}</span>` : ''}<span class="ic">${ic}</span><span class="nm">${nm}</span></a>`;
  const g = (t, items) => `<div class="cap">${t}</div><div class="grid4">${items.join('')}</div>`;
  $app.innerHTML = `<div class="wrap"><header class="hdr"><div class="row"><img class="logo" src="${LOGO_APP}" alt=""><div><div class="t1">Todas as funções</div><div class="t2">${esc(S.email || '')}</div></div></div></header>
  ${g('ROTINA DE BORDO', [T('📋', 'Rotinas do embarque', '#rotinas', pend ? pend + ' pend.' : '', 'r'), T('🛠️', 'Serviços de bordo', '#servicos'), T('📅', 'Escala', '#escala'), T('⏱️', 'Última vez', '#ultimas'), T('👁️', 'BBS', '#bbs'), T('📝', 'Formulários', '#formularios'), T('📓', 'Passagem de serviço', '#passagem'), T('🛒', 'Lista de compras · Caça Fluig', '#fluig'), T('📦', 'Recebimentos do embarque (DTM)', '#recebimentos'), T('🩺', 'Enfermaria · pedido de medicamentos', '#enfermaria'), T('📸', 'Relatório fotográfico'), T('🚨', 'Drills')])}
  ${g('TRIPULAÇÃO', [T('👥', 'Tripulantes', '#tripulantes'), T('🎓', 'Certificados da tripulação', '#certificados'), T('🦺', 'Entrega de EPI')])}
  ${g('NAVIO', [T('📜', 'Certificados do barco', '#navio'), T('🛟', 'Segurança e Salvatagem', '#salvatagem'), T('📚', 'Publicações e cartas'), T('🔄', 'Revisões de procedimentos', '#manuais'), T('📰', 'Notícias offshore', '#noticias'), T('📑', 'Contrato', '#contrato')])}
  ${g('LOGÍSTICA E MEIO AMBIENTE', [T('🍽️', 'Cozinha', '#cozinha'), T('💧', 'RDP · água e diesel'), T('♻️', 'Lixo · MRM e GRB'), T('🌤️', 'Tempo e maré', '#tempo'), T('📍', 'Distância até terra', '#distancia')])}
  ${g('EMBARQUE', [T('🗂️', 'Histórico de embarques'), T('🏁', 'Encerrar embarque', '#encerrar'), T('🚢', 'Trocar de barco'), T('⚙️', 'Ajustes', '#ajustes')])}
  ${g('MEUS DOCUMENTOS', [T('🏅', 'Meus certificados', '#tripulante/oscar-barbosa-dos-santos-neto'), T('⚓', 'CIR · Embarques e Anexo 1-S', '#cir'), T('🧭', 'DP · dias e logbook'), T('🪪', 'Documentos pessoais', '#tripulante/oscar-barbosa-dos-santos-neto/pes')])}
  <div class="muted" style="text-align:center;padding:14px">Versão do app: ${VERSAO_APP}</div>
  <div style="height:16px"></div></div>`;
  $app.querySelectorAll('[data-soon]').forEach(a => { if (a.dataset.soon) a.onclick = () => toast(a.dataset.soon + ': chega nas próximas versões'); });
}

// ---------- Ajustes ----------
// Backup: zip com os PDFs guardados (pasta por tripulante). Monta no próprio aparelho, sem compactar de novo (PDF já é comprimido).
async function baixarBackup(quem, botao, log) {
  if (!S.trip.length) await carregarCert();
  botao.disabled = true;
  try {
    let qy = sb.from('cert_arquivos').select('*').order('id');
    if (quem) qy = qy.eq('tripulante_id', quem);
    const { data: arqs, error } = await qy.limit(5000);
    if (error) throw error;
    const { default: JSZip } = await import('https://esm.sh/jszip@3.10.1');
    const zip = new JSZip(), usados = new Set(), limpa = x => String(x).replace(/[\\/:*?"<>|]+/g, ' ').trim();
    let ok = 0, falhou = 0, bytes = 0;
    for (const a of arqs) {
      const t = S.trip.find(x => x.id === a.tripulante_id);
      // mesma organização da pasta do tripulante: A) CIR e ASO, C) Documentos Marinha, E) Certificados NR…
      let pasta, nome;
      if (t) ({ pasta, nome } = TC.caminhoPadrao(a, t));
      else { pasta = limpa(a.tripulante_id); nome = limpa(a.caminho.split('/').pop()); }
      let cam = `${pasta}/${nome}`, i = 2;
      while (usados.has(cam)) cam = `${pasta}/${nome.replace(/(\.[a-z0-9]+)?$/i, ` (${i++})$1`)}`;
      usados.add(cam);
      log.textContent = `Baixando ${ok + falhou + 1} de ${arqs.length}… (${(bytes / 1048576).toFixed(0)} MB)`;
      const { data } = await sb.storage.from('certificados').download(a.caminho);
      if (data) { zip.file(cam, data); ok++; bytes += data.size; } else falhou++;
    }
    log.textContent = 'Montando o .zip…';
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', streamFiles: true });
    const t = quem && S.trip.find(x => x.id === quem);
    const hoje = R.iso(R.hoje()).split('-').reverse().join('.');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `Backup certificados${t ? ' - ' + limpa(t.nome) : ''} ${hoje}.zip`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    log.textContent = `Pronto: ${ok} arquivo(s), ${(bytes / 1048576).toFixed(0)} MB${falhou ? ` · ${falhou} não baixaram (tente de novo)` : ''}.`;
  } catch (e) { log.textContent = 'Não deu: ' + (e.message || e); }
  botao.disabled = false;
}

async function telaAjustes() {
  if (S.papel === 'admin' && !S.trip.length) await carregarCert();
  const cfg = S.cfg;
  $app.innerHTML = `<div class="wrap"><header class="hdr"><div class="t1">Ajustes</div><div class="t2">${esc(S.email || '')}</div></header>
  <div class="cap">NOTIFICAÇÕES NO IPHONE</div>
  <div class="card pad"><div class="muted" style="margin-bottom:10px">Funciona com o app instalado na Tela de Início (Safari → Compartilhar → Adicionar à Tela de Início) e aberto por esse ícone.</div><button class="btn full" id="push">Ativar notificações</button></div>
  <div class="cap">BODI</div>
  <div class="card"><div class="form"><label>Link do BODI (planilha)</label><input id="bodi" value="${esc(cfg.bodi_link || '')}" placeholder="https://docs.google.com/..."><button class="btn" id="sbodi">Salvar link</button></div></div>
  <div class="card"><div class="form"><label>Link da pasta do POB (Drive)</label><input id="pobl" value="${esc(cfg.pob_link || '')}" placeholder="https://drive.google.com/..."><button class="btn" id="spob">Salvar</button></div></div>
  <div class="cap">MNC DA SEMANA (1791) · SEMANAS 1 A 4</div>
  <div class="card"><div class="form">${[0, 1, 2, 3].map(i => `<input class="mnc" value="${esc((cfg.mnc_rotacao || [])[i] || '')}" placeholder="Semana ${i + 1}">`).join('')}<button class="btn" id="smnc">Salvar</button></div></div>
  <div class="cap">AJUSTAR UM EMBARQUE (ATRASO, ADIANTAMENTO, DOBRA)</div>
  <div class="card"><div class="form"><label>Embarque</label><input type="date" id="ei"><label>Desembarque</label><input type="date" id="ef"><input id="eo" placeholder="Observação (opcional)"><button class="btn" id="semb">Salvar ajuste</button>
  ${S.ajustes.map(a => `<div class="muted">${R.br(R.d(a.inicio))} → ${R.br(R.d(a.fim))} ${esc(a.obs || '')} <button class="link" data-del="${a.id}">remover</button></div>`).join('')}</div></div>
  <div class="cap">PRAGAS E VETORES (2231) · DADOS DO CERTIFICADO</div>
  <div class="card"><div class="form"><div class="muted">Atualize a cada nova aplicação. O responsável pela vistoria é sempre você, nas sextas das semanas 1 e 3.</div>
  ${(() => { const pg = { acompanhou: 'Oscar Barbosa', funcao: 'IMT', empresa: 'Rachadel Group', produtos: 'Blatum Gel F / Cymperator 25 CE / Tenopa 6 SC (BASF) / Rodilon', locais: 'Conforme abaixo', aplicacao: '2026-12-01', proxima: '2027-06-01', aplicador: 'Adler Gomes de Menezes', ...(cfg.pragas_cert || {}) };
    const c = (k, t, tp = 'text') => `<label>${t}</label><input class="pg" data-k="${k}" type="${tp}" value="${esc(pg[k])}">`;
    return c('acompanhou', 'Responsável por acompanhar o serviço') + c('funcao', 'Função') + c('empresa', 'Empresa terceirizada') + c('produtos', 'Produtos utilizados') + c('locais', 'Locais aplicados') + c('aplicacao', 'Data da aplicação', 'date') + c('proxima', 'Próxima aplicação', 'date') + c('aplicador', 'Responsável pela aplicação'); })()}
  <button class="btn" id="spg">Salvar dados do certificado</button></div></div>
  <div class="cap">PDFS DOS CERTIFICADOS (PACOTES ORGANIZADOS)</div>
  <div class="card"><div class="form"><div class="muted">Escolha os arquivos certificados-*.zip que o Claude te mandou (pode selecionar vários). Os PDFs vão para a pasta de cada tripulante, sem gastar leitura de IA.</div><input type="file" id="pdfs" accept=".zip" multiple style="height:auto;padding:10px"><button class="btn" id="imppdf">Importar PDFs</button><div id="logpdf" class="muted" style="white-space:pre-line;max-height:240px;overflow:auto"></div></div></div>
  <div class="cap">PACOTE INICIAL (TRIPULANTES, PLANILHA E ASSINATURAS)</div>
  <div class="card"><div class="form"><div class="muted">Escolha o arquivo pacote-inicial.zip que o Claude te mandou. Pode importar de novo quando houver atualização.</div><input type="file" id="pac" accept=".zip" style="height:auto;padding:10px"><button class="btn" id="imp">Importar</button><div id="log" class="muted"></div></div></div>
  <div class="cap">ROTINAS</div>
  <div class="card pad"><div class="muted" style="margin-bottom:10px">Use ao começar a usar o app no meio de um embarque: marca como feito tudo que tinha data antes de hoje.</div><button class="btn ghost full" id="passadas">Marcar rotinas anteriores a hoje como feitas</button></div>
  ${S.papel === 'admin' ? `<div class="cap">PIN DE BORDO</div>
  <div class="card"><div class="form"><div class="muted">PIN de 6 números que a tripulação usa para entrar no app do barco. Ao trocar, os aparelhos conectados saem e pedem o PIN novo (em até 1 hora).</div>
  <input id="pin1" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="PIN novo (6 números)"><input id="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="Repita o PIN novo">
  <button class="btn" id="spin">Trocar PIN de bordo</button></div></div>
  <div class="cap">BACKUP DOS CERTIFICADOS</div>
  <div class="card"><div class="form"><div class="muted">Baixa um .zip com todos os PDFs guardados (inclusive versões antigas), uma pasta por tripulante, separada em Marinha, NR, Bram, Petrobras… Todos juntos dá uns 330 MB: melhor com Wi-Fi bom, de preferência no notebook. Com internet fraca, baixe um tripulante por vez.</div>
  <select id="bk-quem"><option value="">Todos os tripulantes</option>${S.trip.map(t => `<option value="${esc(t.id)}">${esc(t.cargo)} ${esc(t.nome)}</option>`).join('')}</select>
  <button class="btn" id="bk-ir">Baixar .zip</button><div id="bk-log" class="muted"></div></div></div>` : ''}
  <div class="cap">ESTE APARELHO</div>
  <div class="card pad"><label style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="compart-cfg" style="width:auto;margin-top:3px"${INAT.compartilhado() ? ' checked' : ''}><span><b>Computador compartilhado</b><br><span class="muted">Sai sozinho após 15 min sem uso (avisa 1 min antes). Vale só para este navegador — deixe desmarcado no seu celular e no seu PC.</span></span></label></div>
  <div class="card pad" style="margin-bottom:20px"><button class="btn ghost full" id="sair">Sair</button></div></div>`;
  const salvarCfg = async (chave, valor) => { const { error } = await sb.from('config').upsert({ chave, valor, atualizado_em: new Date().toISOString() }); if (error) return toast(error.message); S.cfg[chave] = valor; toast('Salvo'); };
  document.getElementById('spg').onclick = () => salvarCfg('pragas_cert', Object.fromEntries([...$app.querySelectorAll('.pg')].map(i => [i.dataset.k, i.value.trim()])));
  document.getElementById('sbodi').onclick = () => salvarCfg('bodi_link', document.getElementById('bodi').value.trim());
  document.getElementById('spob').onclick = () => salvarCfg('pob_link', document.getElementById('pobl').value.trim());
  document.getElementById('smnc').onclick = () => salvarCfg('mnc_rotacao', [...$app.querySelectorAll('.mnc')].map(i => i.value.trim()));
  document.getElementById('semb').onclick = async () => {
    const inicio = document.getElementById('ei').value, fim = document.getElementById('ef').value;
    if (!inicio || !fim) return toast('Preencha as duas datas');
    const { error } = await sb.from('embarques').insert({ inicio, fim, obs: document.getElementById('eo').value });
    if (error) return toast(error.message); await carregarBase(); telaAjustes(); toast('Ajuste salvo');
  };
  $app.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { await sb.from('embarques').delete().eq('id', b.dataset.del); await carregarBase(); telaAjustes(); });
  const bp = document.getElementById('spin');
  if (bp) bp.onclick = async () => {
    const a = document.getElementById('pin1').value.trim(), b = document.getElementById('pin2').value.trim();
    if (!/^\d{6}$/.test(a)) return toast('O PIN precisa ter 6 números');
    if (a !== b) return toast('Os dois PINs não são iguais');
    if (!confirm('Trocar o PIN de bordo? Avise a tripulação do PIN novo.')) return;
    bp.disabled = true; bp.textContent = 'Trocando…';
    const r = await sb.functions.invoke('trocar-pin-bordo', { body: { pin: a } });
    let erro = null; if (r.error) { try { erro = (await r.error.context.json()).erro; } catch { erro = r.error.message; } }
    bp.disabled = false; bp.textContent = 'Trocar PIN de bordo';
    if (erro) return toast(erro);
    document.getElementById('pin1').value = document.getElementById('pin2').value = '';
    toast('PIN de bordo trocado');
  };
  const bk = document.getElementById('bk-ir');
  if (bk) bk.onclick = () => baixarBackup(document.getElementById('bk-quem').value, bk, document.getElementById('bk-log'));
  document.getElementById('sair').onclick = sair;
  document.getElementById('compart-cfg').onchange = e => { INAT.setCompartilhado(e.target.checked); toast(e.target.checked ? 'Este computador sai sozinho após 15 min sem uso' : 'Este aparelho fica logado'); };
  document.getElementById('push').onclick = ativarPush;
  document.getElementById('imp').onclick = importarPacote;
  document.getElementById('imppdf').onclick = async () => {
    const fs = [...document.getElementById('pdfs').files]; if (!fs.length) return toast('Escolha os .zip');
    const lg = document.getElementById('logpdf'); lg.textContent = '';
    const log = m => { lg.textContent += m + '\n'; lg.scrollTop = 1e6; };
    if (!S.cols.length) await carregarCert();
    try { const n = await TC.importarPacotes(fs, log); log(`Pronto: ${n} arquivo(s).`); toast('PDFs importados'); } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  document.getElementById('passadas').onclick = async () => { try { const n = await marcarPassadas(); toast(n + ' rotinas marcadas'); } catch (e) { toast(e.message); } };
}

async function marcarPassadas() {
  const { occ } = ocorrenciasRelevantes();
  const h = R.hoje();
  const linhas = occ.filter(o => o.data < h && !o.feito && !o.periodica).map(o => ({ rotina_id: o.id, data_ref: R.iso(o.data) }));
  if (!linhas.length) return 0;
  const { error } = await sb.from('rotinas_feitas').upsert(linhas, { onConflict: 'rotina_id,data_ref' });
  if (error) throw error;
  linhas.forEach(l => S.feitos.add(l.rotina_id + '@' + l.data_ref));
  return linhas.length;
}
async function importarPacote() {
  const f = document.getElementById('pac').files[0];
  const log = m => document.getElementById('log').innerHTML += esc(m) + '<br>';
  if (!f) return toast('Escolha o arquivo .zip');
  const { default: JSZip } = await import('https://esm.sh/jszip@3.10.1');
  const zip = await JSZip.loadAsync(f);
  const ler = async n => JSON.parse(await zip.file(n).async('string'));
  const tem = n => !!zip.file(n);
  try {
    if (tem('tripulantes.json')) {
      const trip = await ler('tripulantes.json');
      let r = await sb.from('tripulantes').upsert(trip); if (r.error) throw r.error; log(`✓ ${trip.length} tripulantes`);
    }
    if (tem('planilha_colunas.json')) {
      const cols = await ler('planilha_colunas.json');
      const r = await sb.from('planilha_colunas').upsert(cols); if (r.error) throw r.error; log(`✓ ${cols.length} colunas da planilha`);
    }
    if (tem('certificados.json')) {
      const cert = await ler('certificados.json');
      for (let i = 0; i < cert.length; i += 500) { const r = await sb.from('certificados').upsert(cert.slice(i, i + 500), { onConflict: 'tripulante_id,coluna' }); if (r.error) throw r.error; }
      log(`✓ ${cert.length} registros de certificados`);
    }
    if (tem('planilha_meta.json')) { const r = await sb.from('planilha_meta').upsert(await ler('planilha_meta.json')); if (r.error) throw r.error; }
    if (tem('assinaturas.json')) {
      const ass = await ler('assinaturas.json');
      let n = 0;
      for (const a of ass) {
        const blob = await zip.file('assinaturas/' + a.caminho).async('blob');
        const up = await sb.storage.from('assinaturas').upload(a.caminho, blob, { upsert: true, contentType: 'image/png' });
        if (up.error) throw up.error;
        n++;
      }
      const r = await sb.from('assinaturas').upsert(ass, { onConflict: 'tripulante_id,caminho' }); if (r.error) throw r.error;
      await sb.from('tripulantes').update({ pendencias: null }).in('id', [...new Set(ass.map(a => a.tripulante_id))]).eq('pendencias', 'Sem assinatura cadastrada');
      log(`✓ ${n} assinatura(s)`);
    }
    if (!tem('tripulantes.json')) { toast('Importado!'); return; }
    const m = await marcarPassadas(); log(`✓ ${m} rotinas anteriores a hoje marcadas como feitas`);
    toast('Pacote importado!');
  } catch (e) { log('✕ ' + (e.message || e)); toast('Erro na importação'); }
}

function b64ToU8(b64) { const p = '='.repeat((4 - b64.length % 4) % 4); const s = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...s].map(c => c.charCodeAt(0))); }
async function ativarPush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('Abra pelo ícone na Tela de Início para ativar');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Permissão negada');
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    const { error } = await sb.from('push_subs').upsert({ endpoint: j.endpoint, sub: j }, { onConflict: 'endpoint' });
    toast(error ? error.message : 'Notificações ativadas ✓');
  } catch (e) { toast('Erro: ' + e.message); }
}

// ---------- início ----------
// muda a cada publicação: confira em Mais (rodapé) se o celular já pegou a versão nova
const VERSAO_APP = '138 · 15/12';
// pasta.html?t=<código>: página só da pasta pessoal (sem manifesto, para o atalho do iPhone abrir nela)
const PAGINA_PASTA = /\/pasta\.html$/.test(location.pathname);
const tokenPasta = () => new URLSearchParams(location.search).get('t') || decodeURIComponent((location.hash.match(/^#meu\/(.+)/) || [])[1] || '');
async function iniciar() {
  if (PAGINA_PASTA) { await null; desenharNav(null); try { localStorage.setItem('cmr_pasta', tokenPasta()); } catch { } return PZ.telaPasta(tokenPasta()); }
  await carregarBase();
  // atalho antigo da pasta pessoal que abre na raiz: sem login, volta para a pasta guardada neste celular
  let pasta = null; try { pasta = localStorage.getItem('cmr_pasta'); } catch { }
  const atalho = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!S.papel && !location.hash && atalho && pasta) { location.replace('pasta.html?t=' + encodeURIComponent(pasta)); return; }
  rotear();
}
if ('serviceWorker' in navigator) {
  // versão nova publicada: aparece um aviso para recarregar (não recarrega sozinho para não perder o que está sendo preenchido)
  const tinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinha || document.getElementById('nova-versao')) return;
    const b = document.createElement('button'); b.id = 'nova-versao'; b.className = 'nova-versao'; b.textContent = '↻ Versão nova do app · toque para atualizar';
    b.onclick = () => location.reload(); document.body.appendChild(b);
  });
  navigator.serviceWorker.register('sw.js').then(r => { r.update(); document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update(); }); }).catch(() => { });
}
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { S.papel = null; } });
INAT.initInatividade(sb, sair, toast);
INAT.verificarAoAbrir(sb).finally(iniciar);
