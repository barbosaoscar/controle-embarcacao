// Edge Function do Supabase: troca o PIN de bordo (a senha do login compartilhado do barco).
// Só o admin (Imediato) pode trocar. Os aparelhos que já estavam conectados saem e pedem o PIN novo.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const resp = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// PIN fácil de adivinhar: todos iguais, sequência, ou repetição de 2-3 dígitos
function fraco(p: string) {
  if (/^(\d)\1{5}$/.test(p)) return true;
  const sobe = '01234567890', desce = '09876543210';
  if (sobe.includes(p) || desce.includes(p)) return true;
  if (/^(\d\d)\1\1$/.test(p) || /^(\d\d\d)\1$/.test(p)) return true;
  return false;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return resp('ok');
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: u } = await sb.auth.getUser(jwt);
    if (!u?.user) return resp({ erro: 'Faça login de novo' }, 401);
    const { data: perfil } = await sb.from('perfis').select('papel').eq('user_id', u.user.id).maybeSingle();
    if (perfil?.papel !== 'admin') return resp({ erro: 'Só o Imediato pode trocar o PIN de bordo' }, 403);

    const { pin } = await req.json();
    const p = String(pin || '');
    if (!/^\d{6}$/.test(p)) return resp({ erro: 'O PIN precisa ter 6 números' }, 400);
    if (fraco(p)) return resp({ erro: 'PIN fácil demais (sequência ou números repetidos). Escolha outro.' }, 400);

    const { data: bordo } = await sb.from('perfis').select('user_id').eq('papel', 'bordo');
    if (!bordo?.length) return resp({ erro: 'Usuário de bordo não encontrado' }, 404);
    for (const b of bordo) {
      const { error } = await sb.auth.admin.updateUserById(b.user_id, { password: p });
      if (error) return resp({ erro: 'Não trocou: ' + error.message }, 500);
      await sb.rpc('deslogar_usuario', { p_user: b.user_id });   // quem estava conectado com o PIN antigo sai
    }
    return resp({ ok: true });
  } catch (e) {
    return resp({ erro: String((e as Error)?.message || e) }, 500);
  }
});
