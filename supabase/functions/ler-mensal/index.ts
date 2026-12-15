// Lê formulários mensais (PDF ou foto) feitos pela outra turma: qual formulário é e em que dia foi feito. Só o admin.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (buf: ArrayBuffer) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const lista = (v: any): any[] => { if (Array.isArray(v)) return v; if (typeof v === 'string') { try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; } } return []; };

const SCHEMA = { type: 'object', properties: {
  formularios: { type: 'array', items: { type: 'object', properties: {
    rotina_id: { type: 'string', description: 'id do formulário da lista, ou "outro" se não for nenhum deles' },
    titulo_lido: { type: 'string', description: 'título como está no documento' },
    data: { type: 'string', description: 'data em que foi realizado/preenchido, AAAA-MM-DD' },
    mes_ref: { type: 'string', description: 'mês de referência AAAA-MM, se o documento indicar' } }, required: ['rotina_id', 'data'] } } }, required: ['formularios'] };
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return resp('ok');
  try {
    const chave = Deno.env.get('ANTHROPIC_API_KEY');
    if (!chave) return resp({ erro: 'ANTHROPIC_API_KEY não configurada' }, 500);
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return resp({ erro: 'não autorizado' }, 401);
    const { data: p } = await sb.from('perfis').select('papel').eq('user_id', user.id).maybeSingle();
    if (p?.papel !== 'admin') return resp({ erro: 'só o admin' }, 403);
    const { caminho, opcoes } = await req.json();
    const { data: arq, error } = await sb.storage.from('formularios').download(caminho);
    if (error || !arq) return resp({ erro: 'sem acesso ao arquivo' }, 403);
    if (arq.size > 20 * 1024 * 1024) return resp({ erro: 'arquivo maior que 20 MB' }, 413);
    const tipo = /\.pdf$/i.test(caminho) ? 'application/pdf' : /\.png$/i.test(caminho) ? 'image/png' : 'image/jpeg';
    const listaTxt = (Array.isArray(opcoes) ? opcoes : []).map((o: any) => `- ${o.id}: ${o.titulo}`).join('\n');
    const body = { model: Deno.env.get('MODELO_IA') || 'claude-haiku-5-5', max_tokens: 2000,
      tools: [{ name: 'resposta', description: 'formulários identificados', input_schema: SCHEMA }], tool_choice: { type: 'tool', name: 'resposta' },
      messages: [{ role: 'user', content: [
        tipo === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: tipo, data: b64(await arq.arrayBuffer()) } } : { type: 'image', source: { type: 'base64', media_type: tipo, data: b64(await arq.arrayBuffer()) } },
        { type: 'text', text: `Formulário(s) mensal(is) de um navio offshore, preenchidos e assinados. Pode haver mais de um formulário no arquivo. Para cada um, diga qual é da lista abaixo e a data em que foi realizado (a data do preenchimento/inspeção; o documento usa dia/mês/ano). O código 1274 serve para dois formulários: veja se é o cabo de aço do guindaste ou do turco do bote. Se não for nenhum da lista, use "outro". Não invente datas.\n\nLista:\n${listaTxt}\n\nUse a ferramenta "resposta".` },
      ] }] };
    let r: Response | null = null, j: any = null;
    for (let t = 0; t < 3; t++) {
      r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(body) });
      j = await r.json().catch(() => ({}));
      if (r.ok || ![429, 500, 502, 503, 529].includes(r.status)) break;
      await new Promise((ok) => setTimeout(ok, 5000 * (t + 1)));
    }
    if (!r!.ok) return resp({ erro: `IA (${r!.status}): ${j?.error?.message || 'erro'}` }, 502);
    const uso = (j.content || []).find((c: any) => c.type === 'tool_use');
    const ids = new Set((opcoes || []).map((o: any) => o.id));
    const f = lista(uso?.input?.formularios).map((x: any) => ({ rotina_id: ids.has(x.rotina_id) ? x.rotina_id : 'outro', titulo_lido: x.titulo_lido || '', data: /^\d{4}-\d\d-\d\d$/.test(x.data || '') ? x.data : null, mes_ref: x.mes_ref || null }));
    return resp({ formularios: f });
  } catch (e) { return resp({ erro: String((e as Error)?.message || e) }, 500); }
});
