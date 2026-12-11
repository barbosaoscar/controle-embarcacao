// Caça Fluig: foto (ou texto) → a IA identifica o que é (inclusive o nome técnico, ex.: "nicopress") →
// busca na lista de produtos da empresa → a IA ordena do mais ao menos provável. Só o admin.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (buf: ArrayBuffer) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
// a IA às vezes manda uma lista como texto JSON: aceita os dois jeitos
const lista = (v: any): any[] => { if (Array.isArray(v)) return v; if (typeof v === 'string') { try { const j = JSON.parse(v); return Array.isArray(j) ? j : (j && typeof j === 'object' ? [j] : []); } catch { return v.trim() ? [v] : []; } } return v && typeof v === 'object' ? [v] : []; };

// Resposta sempre por "ferramenta": a API garante um objeto válido (sem JSON quebrado por aspas de polegada ou corte).
async function ia(chave: string, modelo: string, content: unknown, schema: Record<string, unknown>, max = 4000) {
  let r: Response | null = null, j: any = null;
  const body = { model: modelo, max_tokens: max, tools: [{ name: 'resposta', description: 'Devolve a resposta', input_schema: schema }], tool_choice: { type: 'tool', name: 'resposta' }, messages: [{ role: 'user', content }] };
  for (let t = 0; t < 3; t++) {
    r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    j = await r.json().catch(() => ({}));
    if (r.ok || ![429, 500, 502, 503, 529].includes(r.status)) break;
    await new Promise((ok) => setTimeout(ok, (Number(r!.headers.get('retry-after')) || 5 * (t + 1)) * 1000));
  }
  if (!r!.ok) throw new Error(`IA (${r!.status}): ${j?.error?.message || 'erro'}`);
  const uso = (j.content || []).find((c: any) => c.type === 'tool_use');
  if (!uso) throw new Error('IA sem resposta');
  return uso.input;
}
const S_ID = { type: 'object', properties: { itens: { type: 'array', maxItems: 6, items: { type: 'object', properties: {
  o_que_e: { type: 'string', description: 'descrição curta (até 15 palavras)' }, nomes: { type: 'array', items: { type: 'string' }, maxItems: 4 },
  marca: { type: 'string' }, pn: { type: 'string' }, medidas: { type: 'string', description: 'curto, até 20 palavras' },
  termos: { type: 'array', items: { type: 'string' }, maxItems: 6 } }, required: ['o_que_e', 'termos'] } } }, required: ['itens'] };
const S_ORD = { type: 'object', properties: { objetos: { type: 'array', items: { type: 'object', properties: { objeto: { type: 'integer' },
  ordem: { type: 'array', maxItems: 12, items: { type: 'object', properties: { n: { type: 'integer' }, motivo: { type: 'string', description: 'curto' } }, required: ['n'] } } }, required: ['objeto', 'ordem'] } } }, required: ['objetos'] };

const IDENT = `Você ajuda o Imediato de um navio offshore brasileiro a achar o código de compra (Fluig) de materiais.
O catálogo da empresa usa nomes em MAIÚSCULAS, sem acento, no estilo "NICOPRESS COBRE 1/8\\"", "ABRACADEIRA ACO INOX ...", "BATERIA SELADA 12V 100AH", "FILTRO OLEO (FABRICANTE P/N XXXX)".
Liste os OBJETOS presentes (até 6), do mais destacado ao menos. NÃO liste a superfície ou o fundo onde as coisas estão apoiadas (mesa, bancada, piso, parede, papel, mão), a não ser que seja o tema principal da foto.
Para cada objeto diga o nome técnico usado no mercado naval/industrial brasileiro e sinônimos (mesmo sem etiqueta).
Em "termos" ponha 3 a 6 buscas no estilo do catálogo, da mais específica para a mais genérica (ex.: NICOPRESS COBRE 1/8, NICOPRESS, LUVA PRENSAR CABO ACO). Escreva polegada como POL, nunca com aspas. Seja curto. Use a ferramenta "resposta".`;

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
    const leve = Deno.env.get('MODELO_IA') || 'claude-haiku-5-5';
    // registra a caçada e responde na hora; o trabalho continua no servidor mesmo se o app fechar
    const { data: reg, error: eReg } = await sb.from('fluig_cacas').insert({ foto: foto || null, texto: texto || null }).select('id').single();
    if (eReg) return resp({ erro: eReg.message }, 500);
    const fim = (o: Record<string, unknown>) => sb.from('fluig_cacas').update(o).eq('id', reg.id);
    const trabalho = (async () => { try {

    // 1. identificar
    const blocos: any[] = [];
    if (foto) {
      const { data: arq, error } = await sb.storage.from('certificados').download(foto);
      if (error || !arq) throw new Error('sem acesso à foto');
      blocos.push({ type: 'image', source: { type: 'base64', media_type: arq.type?.startsWith('image/') ? arq.type : 'image/jpeg', data: b64(await arq.arrayBuffer()) } });
    }
    blocos.push({ type: 'text', text: IDENT + (texto ? `\n\nO que o Imediato escreveu: "${String(texto).slice(0, 300)}"` : '') });
    const lido = await ia(chave, leve, blocos, S_ID, 3000);
    const objs = lista(lido.itens ?? lido).map((o: any) => ({ ...o, nomes: lista(o.nomes), termos: lista(o.termos) })).filter((o: any) => o && o.o_que_e).slice(0, 6);

    // 2. buscar no catálogo (banco, sem IA), separado por objeto
    let errBusca = '';
    const listas: any[][] = [];
    for (const id of objs) {
      const cand = new Map<string, any>();
      const buscas = [...(id.termos || []).slice(0, 6), id.pn, objs.length === 1 ? texto : ''].filter((x: string) => x && String(x).trim().length > 1);
      for (const q of buscas) {
        const { data, error: eb } = await sb.rpc('buscar_fluig', { q: String(q), lim: objs.length > 2 ? 8 : 12 }); if (eb) errBusca = eb.message;
        for (const c of data || []) { const v = cand.get(c.codigo); if (!v || v.nota < c.nota) cand.set(c.codigo, c); }
      }
      listas.push([...cand.values()].sort((a, b) => b.nota - a.nota).slice(0, objs.length > 2 ? 20 : 35));
    }
    if (!listas.some(l => l.length) && errBusca) throw new Error('busca na lista: ' + errBusca);

    // 3. ordenar do mais ao menos provável — uma chamada só para todos os objetos
    const blocosTxt = objs.map((id: any, k: number) => listas[k].length ? `### OBJETO ${k + 1}: ${id.o_que_e} (${(id.nomes || []).join(', ')}) ${id.medidas || ''} ${id.marca || ''} ${id.pn || ''}\n` + listas[k].map((c, i) => `${i + 1}. [${c.codigo}] ${c.produto}${c.pn ? ' | PN ' + c.pn : ''}${c.bloqueado ? ' | BLOQUEADO' : ''}${c.obs ? ' | obs: ' + String(c.obs).slice(0, 140) : ''}`).join('\n') : '').filter(Boolean).join('\n\n');
    let ord: any = { objetos: [] };
    if (blocosTxt) ord = await ia(chave, leve, [{ type: 'text', text: `Para cada OBJETO abaixo há candidatos do catálogo. Ordene os candidatos de cada objeto do MAIS para o MENOS provável (só os que fazem sentido, até 12 por objeto). Se a obs. de um bloqueado indicar o código substituto, diga no motivo. Motivos curtos, em português. Use a ferramenta "resposta".\n\n${blocosTxt}` }], S_ORD, 4000);
    const grupos = objs.map((id: any, k: number) => {
      const cands = listas[k], o = lista(ord.objetos).find((x: any) => Number(x.objeto) === k + 1) || { ordem: [] };
      const usados = new Set<number>();
      const itens = lista(o.ordem).map((x: any) => ({ ...x, n: Number(x.n) })).filter((x: any) => cands[x.n - 1] && !usados.has(x.n) && usados.add(x.n)).map((x: any) => ({ ...cands[x.n - 1], motivo: x.motivo }));
      cands.forEach((c, i) => { if (!usados.has(i + 1)) itens.push({ ...c, motivo: '', fraco: true }); });
      return { identificacao: id, itens };
    });
    await fim({ status: 'pronto', grupos });
    } catch (e) { await fim({ status: 'erro', erro: String((e as Error)?.message || e) }); } })();
    // @ts-ignore EdgeRuntime existe no Supabase
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(trabalho); else await trabalho;
    return resp({ id: reg.id });
  } catch (e) { return resp({ erro: String((e as Error)?.message || e) }, 500); }
});
