// Lê as fotos das páginas de embarque da CIR (anotações à mão) e devolve os embarques em JSON.
// Só o admin. As fotos ficam no bucket privado "certificados" (pasta do Oscar). A chave da IA fica só no Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (buf: ArrayBuffer) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

const PROMPT = `Estas são fotos das páginas de EMBARQUES da Caderneta de Inscrição e Registro (CIR) de um aquaviário brasileiro.
Cada linha (ou bloco carimbado/escrito à mão) registra um embarque: nome da embarcação, função/cargo exercido, data e porto de embarque, data e porto de desembarque, e assinatura/carimbo do comandante.
Transcreva TODOS os embarques que conseguir ler, na ordem em que aparecem. Responda SÓ com JSON:
{"embarques":[{"embarcacao":"NOME EM MAIÚSCULAS","funcao":"sigla ou função (ex.: OQN, 2ON, IMT, 1ON)","data_emb":"AAAA-MM-DD","local_emb":"Cidade – UF","data_des":"AAAA-MM-DD ou vazio se ainda a bordo","local_des":"Cidade – UF","pagina":1,"confianca":"alta|media|baixa","obs":"o que ficou duvidoso (vazio se nada)"}]}
Regras: datas no Brasil são dia/mês/ano. Se um dígito estiver ilegível, dê o melhor palpite e marque confianca "baixa" explicando em obs. Não invente embarques que não estão na foto. Portos comuns: Niterói – RJ, Rio de Janeiro – RJ, São João da Barra – RJ (Porto do Açu), Macaé – RJ, Navegantes – SC.`;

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
    const { caminhos = [] } = await req.json();
    if (!caminhos.length || caminhos.length > 6) return resp({ erro: 'mande de 1 a 6 fotos por vez' }, 400);
    const blocos: any[] = [];
    for (const [i, c] of caminhos.entries()) {
      const { data: arq, error } = await sb.storage.from('certificados').download(c);
      if (error || !arq) return resp({ erro: 'sem acesso à foto ' + (i + 1) }, 403);
      const tipo = arq.type?.startsWith('image/') ? arq.type : 'image/jpeg';
      blocos.push({ type: 'text', text: `Página ${i + 1}:` });
      blocos.push(tipo === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(await arq.arrayBuffer()) } }
        : { type: 'image', source: { type: 'base64', media_type: tipo, data: b64(await arq.arrayBuffer()) } });
    }
    blocos.push({ type: 'text', text: PROMPT });
    let r: Response | null = null, j: any = null;
    for (let t = 0; t < 3; t++) {
      r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: Deno.env.get('MODELO_IA_CIR') || 'claude-sonnet-5-5', max_tokens: 4000, messages: [{ role: 'user', content: blocos }] }),
      });
      j = await r.json().catch(() => ({}));
      if (r.ok || ![429, 500, 502, 503, 529].includes(r.status)) break;
      await new Promise((ok) => setTimeout(ok, (Number(r!.headers.get('retry-after')) || 5 * (t + 1)) * 1000));
    }
    if (!r!.ok) return resp({ erro: `IA (${r!.status}): ${j?.error?.message || 'erro'}` }, 502);
    const txt = (j.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
    const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
    try { return resp({ ...JSON.parse(txt.slice(a, b + 1)), uso: j.usage }); }
    catch { return resp({ erro: 'A IA não devolveu JSON: ' + txt.slice(0, 120) }, 502); }
  } catch (e) { return resp({ erro: String((e as Error)?.message || e) }, 500); }
});
