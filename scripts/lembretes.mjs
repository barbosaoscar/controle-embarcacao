// Envia o resumo do dia para o iPhone (web push). Roda no GitHub Actions.
import webpush from 'web-push';
import * as R from '../js/rotinas.js';
import { VAPID_PUBLIC_KEY } from '../js/config.js';

const URL = process.env.SUPABASE_URL.replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_KEY;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const get = async (t, q = '') => { const r = await fetch(`${URL}/rest/v1/${t}?${q}`, { headers: H }); if (!r.ok) throw new Error(t + ' ' + r.status); return r.json(); };

const cfg = Object.fromEntries((await get('config', 'select=chave,valor')).map(c => [c.chave, c.valor]));
const ajustes = await get('embarques', 'select=inicio,fim,obs');
const h = R.hoje();
const lista = R.embarques(cfg.escala, ajustes, R.addDias(h, -120), R.addDias(h, 120));
const atual = R.embarqueAtual(lista, h);
const prox = lista.find(e => atual && e.inicio > atual.inicio);
let occ = atual ? R.ocorrencias(atual) : [];
if (prox) occ = occ.concat(R.ocorrencias(prox).filter(o => o.id === 'rancho1'));
const feitos = new Set((await get('rotinas_feitas', `select=rotina_id,data_ref&data_ref=gte.${R.iso(R.addDias(h, -60))}`)).map(f => f.rotina_id + '@' + f.data_ref));
R.aplicarFeitos(occ, feitos);
occ = occ.filter(o => !o.feito);

const tarde = new Date().getHours() >= 12;
const deHoje = occ.filter(o => R.iso(o.data) === R.iso(h));
const atrasadas = occ.filter(o => o.data < h);
const amanha = occ.filter(o => o.lembreteVespera && R.iso(o.data) === R.iso(R.addDias(h, 1)));

const msgs = [];
if (!tarde) {
  if (deHoje.length || atrasadas.length) {
    const nomes = deHoje.slice(0, 4).map(o => o.titulo).join(', ');
    msgs.push({ title: deHoje.length ? `${deHoje.length} rotina(s) hoje` : 'Rotinas atrasadas', body: (nomes ? nomes : '') + (atrasadas.length ? `${nomes ? ' · ' : ''}${atrasadas.length} atrasada(s)` : '') });
  }
  if (deHoje.some(o => o.form)) msgs.push({ title: 'Formulários de sexta prontos', body: 'Abra a aba Formulários para baixar os PDFs.' });
  for (const o of amanha.filter(o => !o.id.startsWith('rancho'))) msgs.push({ title: 'Amanhã: ' + o.titulo, body: 'Não esqueça.' });
}
// rancho: insiste de 2 dias antes até ser marcado (manhã e tarde), fica fixo na tela
for (const o of occ.filter(o => o.id === 'rancho1' || o.id === 'rancho2')) {
  const d = Math.round((o.data - h) / 864e5);
  if (d > 2) continue;
  const quando = d < 0 ? `ATRASADO desde ${R.br(o.data, false)}` : d === 0 ? (o.id === 'rancho2' ? 'HOJE até as 16h' : 'HOJE') : d === 1 ? `AMANHÃ${o.id === 'rancho2' ? ' (até 16h)' : ''}` : `em 2 dias (${R.br(o.data, false)})`;
  msgs.push({ title: `🍽️ ${o.titulo}`, body: `${quando} — marque como feito no app para parar o aviso.`, tag: 'rancho-' + o.id, fixo: true, url: './#inicio' });
}
if (!msgs.length) { console.log('sem lembretes'); process.exit(0); }

webpush.setVapidDetails('mailto:contato@controle-bordo.app', VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
const subs = await get('push_subs', 'select=id,endpoint,sub');
for (const s of subs) {
  for (const m of msgs) {
    try { await webpush.sendNotification(s.sub, JSON.stringify(m)); console.log('enviado', m.title); }
    catch (e) {
      console.log('falhou', e.statusCode);
      if (e.statusCode === 404 || e.statusCode === 410) await fetch(`${URL}/rest/v1/push_subs?id=eq.${s.id}`, { method: 'DELETE', headers: H });
    }
  }
}
