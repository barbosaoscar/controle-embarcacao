// Lê uma DTM escaneada (PDF de fotos, sem texto) e devolve nº, data e itens. Só o admin. A DTM em PDF digital é lida no app, sem IA.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (buf: ArrayBuffer) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const lista = (v: any): any[] => { if (Array.isArray(v)) return v; if (typeof v === 'string') { try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; } } return []; };

const SCHEMA = { type: 'object', properties: {
  numero: { type: 'string', description: 'nº da DTM (campo Nº no topo)' }, data: { type: 'string', description: 'data da DTM, AAAA-MM-DD' },
  itens: { type: 'array', items: { type: 'object', properties: {
    po: { type: 'string', description: 'coluna PO/FORM/INVOICE' }, req: { type: 'string', description: 'coluna PKS/CSE/REQ/NF' },
    codigo: { type: 'string', description: 'COD PROD no formato 10.123456; vazio se a coluna estiver em branco' }, descricao: { type: 'string' },
    quant: { type: 'number' }, unid: { type: 'string' } }, required: ['descricao', 'quant'] } } }, required: ['itens'] };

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
    const { caminho } = await req.json();
    const { data: arq, error } = await sb.storage.from('compras').download(caminho);
    if (error || !arq) return resp({ erro: 'sem acesso ao arquivo' }, 403);
    if (arq.size > 20 * 1024 * 1024) return resp({ erro: 'PDF maior que 20 MB' }, 413);
    const body = { model: Deno.env.get('MODELO_IA') || 'claude-haiku-5-5', max_tokens: 12000,
      tools: [{ name: 'resposta', description: 'DTM lida', input_schema: SCHEMA }], tool_choice: { type: 'tool', name: 'resposta' },
      messages: [{ role: 'user', content: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(await arq.arrayBuffer()) } },
        { type: 'text', text: 'DTM (documento de transporte de material) de um navio offshore, escaneada. Transcreva o nº da DTM, a data e TODAS as linhas de itens de todas as páginas: PO, REQ, COD PROD (código Fluig, formato 10.123456), descrição, quantidade e unidade. Muitas DTMs vêm com a coluna COD PROD em branco: nesse caso deixe codigo vazio e transcreva os outros campos. Linhas que não são material (ex.: cesta metálica, contêiner) podem ficar de fora. Não invente código: se estiver ilegível, deixe vazio. Datas em AAAA-MM-DD (o documento usa dia/mês/ano). Use a ferramenta "resposta".' },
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
    const x = uso?.input || {};
    return resp({ numero: x.numero || null, data: /^\d{4}-\d\d-\d\d$/.test(x.data || '') ? x.data : null, itens: lista(x.itens), cortado: j.stop_reason === 'max_tokens' });
  } catch (e) { return resp({ erro: String((e as Error)?.message || e) }, 500); }
});
