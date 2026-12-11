// Lê a foto da planilha de pedidos (requisições) e devolve as linhas. Só o admin. O app confere antes de salvar.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (buf: ArrayBuffer) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const lista = (v: any): any[] => { if (Array.isArray(v)) return v; if (typeof v === 'string') { try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; } } return []; };

const SCHEMA = { type: 'object', properties: { linhas: { type: 'array', items: { type: 'object', properties: {
  solicitacao: { type: 'string', description: 'nº da solicitação/requisição; se a célula estiver vazia repita a de cima' },
  codigo: { type: 'string', description: 'código Fluig no formato 10.123456' }, item: { type: 'string' }, quantidade: { type: 'string' },
  data: { type: 'string', description: 'data de envio para compras, AAAA-MM-DD' } }, required: ['codigo'] } } }, required: ['linhas'] };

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
    const { foto } = await req.json();
    const { data: arq, error } = await sb.storage.from('certificados').download(foto);
    if (error || !arq) return resp({ erro: 'sem acesso à foto' }, 403);
    const body = { model: Deno.env.get('MODELO_IA') || 'claude-haiku-5-5', max_tokens: 6000,
      tools: [{ name: 'resposta', description: 'Linhas lidas', input_schema: SCHEMA }], tool_choice: { type: 'tool', name: 'resposta' },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: arq.type?.startsWith('image/') ? arq.type : 'image/jpeg', data: b64(await arq.arrayBuffer()) } },
        { type: 'text', text: 'Foto de uma planilha de pedidos de materiais de um navio (colunas como SOLICITAÇÃO, Numero Fluig, Itens, Quantidade, Data de envio para compras). Transcreva TODAS as linhas de itens visíveis. Código Fluig sempre no formato 10.123456. Datas em AAAA-MM-DD (a planilha usa dia/mês/ano). Não invente: se não der para ler, deixe vazio. Use a ferramenta "resposta".' },
      ] }] };
    let r: Response | null = null, j: any = null;
    for (let t = 0; t < 3; t++) {
      r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(body) });
      j = await r.json().catch(() => ({}));
      if (r.ok || ![429, 500, 502, 503, 529].includes(r.status)) break;
      await new Promise((ok) => setTimeout(ok, 5000 * (t + 1)));
    }
    if (!r!.ok) return resp({ erro: `IA (${r!.status}): ${j?.error?.message || 'erro'}` }, 500);
    const uso = (j.content || []).find((c: any) => c.type === 'tool_use');
    return resp({ linhas: lista(uso?.input?.linhas) });
  } catch (e) { return resp({ erro: String((e as Error)?.message || e) }, 500); }
});
