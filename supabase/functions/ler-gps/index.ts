// Lê posição(ões) GPS numa foto (tela do GPS, bandalho) e devolve graus/minutos/hemisfério. A conta da distância é feita no app.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (buf: ArrayBuffer) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const lista = (v: any): any[] => { if (Array.isArray(v)) return v; if (typeof v === 'string') { try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; } } return []; };

const SCHEMA = { type: 'object', properties: { posicoes: { type: 'array', maxItems: 6, items: { type: 'object', properties: {
  rotulo: { type: 'string', description: 'o que identifica a posição na foto, ex.: início, fim, hora 10:30 (vazio se não houver)' },
  lat_graus: { type: 'integer' }, lat_min: { type: 'number', description: 'minutos com decimais' }, lat_hem: { type: 'string', enum: ['N', 'S'] },
  lon_graus: { type: 'integer' }, lon_min: { type: 'number' }, lon_hem: { type: 'string', enum: ['E', 'W'] },
  texto: { type: 'string', description: 'como está escrito na foto' } }, required: ['lat_graus', 'lat_min', 'lat_hem', 'lon_graus', 'lon_min', 'lon_hem'] } } }, required: ['posicoes'] };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return resp('ok');
  try {
    const chave = Deno.env.get('ANTHROPIC_API_KEY');
    if (!chave) return resp({ erro: 'ANTHROPIC_API_KEY não configurada' }, 500);
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return resp({ erro: 'não autorizado' }, 401);
    const { bucket, caminho } = await req.json();
    if (!['servicos', 'certificados'].includes(bucket)) return resp({ erro: 'bucket inválido' }, 400);
    const { data: arq, error } = await sb.storage.from(bucket).download(caminho);   // regras do Storage valem (login de quem chamou)
    if (error || !arq) return resp({ erro: 'sem acesso à foto' }, 403);
    if (arq.size > 5 * 1024 * 1024) return resp({ erro: 'foto maior que 5 MB' }, 413);
    const body = { model: Deno.env.get('MODELO_IA') || 'claude-haiku-5-5', max_tokens: 1500,
      tools: [{ name: 'resposta', description: 'Posições lidas', input_schema: SCHEMA }], tool_choice: { type: 'tool', name: 'resposta' },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: arq.type?.startsWith('image/') ? arq.type : 'image/jpeg', data: b64(await arq.arrayBuffer()) } },
        { type: 'text', text: 'Foto de um navio no Brasil com posição GPS (tela do GPS/ECDIS ou anotação no bandalho de descarte). Leia TODAS as posições no formato graus e minutos decimais (ex.: 22°30,25\' S  040°15,10\' W). No Brasil a latitude costuma ser S e a longitude W. Se houver segundos (ex.: 22°30\'15"), converta para minutos decimais. Não invente: se não der para ler um número, não inclua a posição. Use a ferramenta "resposta".' },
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
    return resp({ posicoes: lista(uso?.input?.posicoes) });
  } catch (e) { return resp({ erro: String((e as Error)?.message || e) }, 500); }
});
