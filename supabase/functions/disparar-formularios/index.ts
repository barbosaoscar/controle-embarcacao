// Edge Function do Supabase: dispara na hora o gerador de formulários no GitHub (em vez de esperar o agendamento, que atrasa horas).
// Precisa do secret GITHUB_TOKEN (token "fine-grained" só deste repositório, permissão Actions: Read and write).
// Funciona para quem está logado no app (admin ou bordo).
import { createClient } from 'npm:@supabase/supabase-js@2';

const REPO = 'barbosaoscar/controle-embarcacao';
const WORKFLOW = 'formularios.yml';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const resp = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return resp('ok');
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: u } = await sb.auth.getUser(jwt);
    if (!u?.user) return resp({ erro: 'Faça login de novo' }, 401);
    const { data: perfil } = await sb.from('perfis').select('papel').eq('user_id', u.user.id).maybeSingle();
    if (!['admin', 'bordo'].includes(perfil?.papel)) return resp({ erro: 'Sem permissão para acionar o gerador' }, 403);

    const token = Deno.env.get('GITHUB_TOKEN');
    if (!token) return resp({ erro: 'Falta o secret GITHUB_TOKEN no Supabase' }, 500);
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'chief-mate-routine' },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (r.status !== 204) return resp({ erro: `GitHub recusou (${r.status}): ${(await r.text()).slice(0, 200)}` }, 502);
    return resp({ ok: true });
  } catch (e) {
    return resp({ erro: String((e as Error)?.message || e) }, 500);
  }
});
