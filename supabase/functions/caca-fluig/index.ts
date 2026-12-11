// Caça Fluig: foto (ou texto) → a IA identifica o que é (inclusive o nome técnico, ex.: "nicopress") →
// busca na lista de produtos da empresa → a IA ordena do mais ao menos provável. Só o admin.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (buf: ArrayBuffer) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const jsonDe = (t: string) => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(t.slice(a, b + 1)); };

async function ia(chave: string, modelo: string, content: unknown, max = 1500) {
  let r: Response | null = null, j: any = null;
  for (let t = 0; t < 3; t++) {
    r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: modelo, max_tokens: max, messages: [{ role: 'user', content }] }) });
    j = await r.json().catch(() => ({}));
    if (r.ok || ![429, 500, 502, 503, 529].includes(r.status)) break;
    await new Promise((ok) => setTimeout(ok, (Number(r!.headers.get('retry-after')) || 5 * (t + 1)) * 1000));
  }
  if (!r!.ok) throw new Error(`IA (${r!.status}): ${j?.error?.message || 'erro'}`);
  return (j.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
}

const IDENT = `Você ajuda o Imediato de um navio offshore brasileiro a achar o código de compra (Fluig) de um material.
O catálogo da empresa usa nomes em MAIÚSCULAS, sem acento, no estilo "NICOPRESS COBRE 1/8\\"", "ABRACADEIRA ACO INOX ...", "BATERIA SELADA 12V 100AH", "FILTRO OLEO (FABRICANTE P/N XXXX)".
Identifique o objeto (mesmo sem etiqueta: diga o nome técnico usado no mercado naval/industrial brasileiro e sinônimos) e responda SÓ com JSON:
{"o_que_e":"descrição curta em português","nomes":["nome técnico","sinônimos"],"marca":"","pn":"part number/modelo se aparecer, senão vazio","medidas":"medidas/material/voltagem que dá para ver ou estimar","termos":["4 a 8 buscas no estilo do catálogo, da mais específica para a mais genérica, ex.: NICOPRESS COBRE 1/8, NICOPRESS, LUVA PRENSAR CABO ACO"]}`;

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
    const { foto, texto } = await req.json();
    const forte = Deno.env.get('MODELO_IA_CIR') || 'claude-sonnet-5-5', leve = Deno.env.get('MODELO_IA') || 'claude-haiku-5-5';

    // 1. identificar
    const blocos: any[] = [];
    if (foto) {
      const { data: arq, error } = await sb.storage.from('certificados').download(foto);
      if (error || !arq) return resp({ erro: 'sem acesso à foto' }, 403);
      blocos.push({ type: 'image', source: { type: 'base64', media_type: arq.type?.startsWith('image/') ? arq.type : 'image/jpeg', data: b64(await arq.arrayBuffer()) } });
    }
    blocos.push({ type: 'text', text: IDENT + (texto ? `\n\nO que o Imediato escreveu: "${String(texto).slice(0, 300)}"` : '') });
    const id = jsonDe(await ia(chave, foto ? forte : leve, blocos, 800));

    // 2. buscar no catálogo (banco, sem IA)
    const cand = new Map<string, any>(); let errBusca = '';
    const buscas = [...(id.termos || []), id.pn, texto].filter((x: string) => x && String(x).trim().length > 1).slice(0, 10);
    for (const q of buscas) {
      const { data, error: eb } = await sb.rpc('buscar_fluig', { q: String(q), lim: 12 }); if (eb) errBusca = eb.message;
      for (const c of data || []) { const v = cand.get(c.codigo); if (!v || v.nota < c.nota) cand.set(c.codigo, c); }
    }
    let lista = [...cand.values()].sort((a, b) => b.nota - a.nota).slice(0, 40);
    if (!lista.length) return resp(errBusca ? { erro: 'busca na lista: ' + errBusca } : { identificacao: id, itens: [] });

    // 3. ordenar do mais ao menos provável
    const txt = lista.map((c, i) => `${i + 1}. [${c.codigo}] ${c.produto}${c.pn ? ' | PN ' + c.pn : ''}${c.bloqueado ? ' | BLOQUEADO' : ''}${c.obs ? ' | obs: ' + String(c.obs).slice(0, 160) : ''}`).join('\n');
    const ord = jsonDe(await ia(chave, leve, [{ type: 'text', text: `Item procurado: ${id.o_que_e} (${(id.nomes || []).join(', ')}) ${id.medidas || ''} ${id.marca || ''} ${id.pn || ''}\n\nCandidatos do catálogo:\n${txt}\n\nOrdene os candidatos do MAIS para o MENOS provável de ser o item procurado (só os que fazem sentido, até 15). Se a obs. de um bloqueado indicar o código substituto, diga no motivo. Responda SÓ com JSON: {"ordem":[{"n":numero_do_candidato,"motivo":"curto, em português"}]}` }], 1500));
    const usados = new Set<number>();
    const itens = (ord.ordem || []).filter((o: any) => lista[o.n - 1] && !usados.has(o.n) && usados.add(o.n)).map((o: any) => ({ ...lista[o.n - 1], motivo: o.motivo }));
    lista.forEach((c, i) => { if (!usados.has(i + 1)) itens.push({ ...c, motivo: '', fraco: true }); });
    return resp({ identificacao: id, itens });
  } catch (e) { return resp({ erro: String((e as Error)?.message || e) }, 500); }
});
