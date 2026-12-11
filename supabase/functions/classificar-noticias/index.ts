// Classifica as notícias novas (IMCA, IMO, DPC, Nautical Institute) para a realidade da Stim Star Brasil.
// Chamada pelo coletor no GitHub (com a chave de serviço) ou pelo admin no app. A chave da IA fica só aqui no Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const resp = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const NAVIO = `Contexto do navio (para avaliar relevância):
- Stim Star Brasil: embarcação de estimulação de poços (well stimulation vessel / OSV) de bandeira brasileira (REB), empresa Bram Offshore (grupo Edison Chouest), afretada à Petrobras, operando nas Bacias de Campos e Santos e portos de Niterói/Rio.
- Classe ABS; SOLAS, MARPOL, MLC, ISM/ISPS, LSA e FSS Code, NORMAMs da DPC, exigências ANVISA e Petrobras.
- Tem: posicionamento dinâmico (DP), guindastes de convés, bote de resgate com turco, balsas salva-vidas, transferência de cargas químicas/óleo/água, sistemas fixos de CO2 e água nebulizada, planta química de estimulação (Halliburton) no convés.
- Quem lê é o Imediato (Chief Mate): segurança, salvatagem, combate a incêndio, certificados, convés e içamento, carga, tripulação, inspeções, documentos para a Marinha/ANVISA.`;

const PROMPT = `${NAVIO}

Avalie a notícia abaixo e responda SÓ com JSON:
{"relevancia": 0|1|2|3, "categoria": "Salvatagem"|"Incêndio"|"Içamento e convés"|"Navegação e DP"|"Regulamentação"|"Saúde e ANVISA"|"Meio ambiente"|"Segurança do trabalho"|"Tripulação e certificação"|"Outros", "titulo_pt": "título curto em português", "resumo": "2 a 3 frases em português do que aconteceu ou mudou", "acao": "o que o Imediato deve verificar ou fazer a bordo (vazio se nada)", "vigencia": "data de entrada em vigor ou prazo, se houver (senão vazio)"}

Relevância:
3 = exige ação/verificação a bordo neste tipo de navio (mudança de equipamento obrigatório, nova exigência com prazo, falha recorrente em equipamento que temos, NORMAM nova/alterada que nos afeta);
2 = vale avaliar/divulgar à tripulação (lição aprendida aplicável a OSV/convés/içamento/salvatagem, DDS);
1 = informativo (indústria, eventos, outros tipos de navio);
0 = não se aplica (credenciamento de escola, navios de passageiro/pesca/recreio, administrativo).
REGRA FIXA: normativa nova ou alterada (NORMAM, portaria da DPC, resolução/emenda da IMO adotada — SOLAS, MARPOL, STCW, LSA, FSS, MLC —, circular obrigatória, exigência nova da ANVISA ou da Petrobras) ou equipamento que passa a ser obrigatório/muda de tipo (ex.: tipo de boia, colete, balsa, extintor, EPIRB) = relevância 3 SEMPRE, e em "acao" diga o que verificar/comprar e o prazo.
Notícias de escola (formaturas, visitas, cerimônias, concursos) = 0.
Seja criterioso: fora a regra fixa, só dê 3 quando houver algo concreto para fazer a bordo.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return resp('ok');
  try {
    const url = Deno.env.get('SUPABASE_URL')!, servico = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (token !== servico) {   // não é o coletor: só o admin pode disparar
      const u = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: `Bearer ${token}` } } });
      const { data: { user } } = await u.auth.getUser();
      if (!user) return resp({ erro: 'não autorizado' }, 401);
      const { data: p } = await u.from('perfis').select('papel').eq('user_id', user.id).maybeSingle();
      if (p?.papel !== 'admin') return resp({ erro: 'só o admin' }, 403);
    }
    const chave = Deno.env.get('ANTHROPIC_API_KEY');
    if (!chave) return resp({ erro: 'ANTHROPIC_API_KEY não configurada' }, 500);
    const sb = createClient(url, servico);
    const { data: pend } = await sb.from('noticias').select('id,fonte,titulo,texto,publicado').eq('classificado', false).order('id').limit(25);
    let feitos = 0, falhas = 0; const motivos: string[] = [];
    for (const n of pend || []) {
      const corpo = JSON.stringify({
        model: Deno.env.get('MODELO_IA') || 'claude-haiku-5-5',
        max_tokens: 1500,
        messages: [{ role: 'user', content: `${PROMPT}\n\nFONTE: ${n.fonte}\nDATA: ${n.publicado || '?'}\nTÍTULO: ${n.titulo}\nRESUMO DA NOTÍCIA:\n${String(n.texto || '').slice(0, 1200)}` }],
      });
      let r: Response | null = null, j: any = null;
      for (let t = 0; t < 3; t++) {
        r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: corpo });
        j = await r.json().catch(() => ({}));
        if (r.ok || ![429, 500, 502, 503, 529].includes(r.status)) break;
        await new Promise((ok) => setTimeout(ok, (Number(r!.headers.get('retry-after')) || 5 * (t + 1)) * 1000));
      }
      if (!r!.ok) { falhas++; motivos.push(`IA ${r!.status}`); continue; }
      const txt = (j.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
      const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
      let d: any;
      try { d = JSON.parse(txt.slice(a, b + 1)); } catch { falhas++; motivos.push(`JSON (${j.stop_reason})`); continue; }
      const rel = Math.max(0, Math.min(3, Number(d.relevancia) || 0));
      await sb.from('noticias').update({
        classificado: true, relevancia: rel, categoria: d.categoria || 'Outros', titulo_pt: d.titulo_pt || null,
        resumo: d.resumo || null, acao: d.acao || null, vigencia: d.vigencia || null,
        status: rel === 0 ? 'arquivado' : 'novo',
      }).eq('id', n.id);
      feitos++;
    }
    const { count } = await sb.from('noticias').select('id', { count: 'exact', head: true }).eq('classificado', false);
    return resp({ classificadas: feitos, falhas, motivos: motivos.slice(0, 5), faltam: count || 0 });
  } catch (e) {
    return resp({ erro: String((e as Error)?.message || e) }, 500);
  }
});
