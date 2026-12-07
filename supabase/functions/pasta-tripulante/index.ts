// Edge Function do Supabase: pasta pessoal do tripulante pelo QR code (só leitura, só os documentos dele).
// Recebe o código secreto do link, confere na tabela tripulante_links e devolve a lista com links temporários (1 hora).
// Usa a chave de serviço que o próprio Supabase já coloca nas Edge Functions (não precisa configurar nada).
import { createClient } from 'npm:@supabase/supabase-js@2';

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
    const { token } = await req.json();
    if (!token || !/^[A-Za-z0-9_-]{20,80}$/.test(String(token))) return resp({ erro: 'Link inválido' }, 400);
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    const { data: link } = await sb.from('tripulante_links').select('tripulante_id, ativo').eq('token', token).maybeSingle();
    if (!link || !link.ativo) return resp({ erro: 'Link inválido ou substituído. Peça um QR code novo ao Imediato.' }, 404);
    const id = link.tripulante_id;

    const [t, certs, cols, arqs] = await Promise.all([
      sb.from('tripulantes').select('id, nome, nome_curto, cargo, categoria, turma').eq('id', id).maybeSingle(),
      sb.from('certificados').select('tripulante_id, coluna, certificado, grupo, valor, validade, arquivo').eq('tripulante_id', id),
      sb.from('planilha_colunas').select('coluna, certificado, grupo, sem_validade, ordem').order('ordem'),
      sb.from('cert_arquivos').select('id, coluna, caminho, nome_original, validade, atual').eq('tripulante_id', id).eq('atual', true),
    ]);
    if (!t.data) return resp({ erro: 'Tripulante não encontrado' }, 404);

    const caminhos = (arqs.data || []).map((a) => a.caminho);
    const urls: Record<string, string> = {};
    for (let i = 0; i < caminhos.length; i += 100) {
      const { data } = await sb.storage.from('certificados').createSignedUrls(caminhos.slice(i, i + 100), 3600);
      (data || []).forEach((u) => { if (u.signedUrl && u.path) urls[u.path] = u.signedUrl; });
    }
    await sb.from('tripulante_links').update({ ultimo_acesso: new Date().toISOString() }).eq('token', token);
    return resp({
      tripulante: t.data,
      certificados: certs.data || [],
      colunas: cols.data || [],
      arquivos: (arqs.data || []).map((a) => ({ ...a, url: urls[a.caminho] || null })),
      validos_ate: new Date(Date.now() + 3600 * 1000).toISOString(),
    });
  } catch (e) {
    return resp({ erro: String((e as Error)?.message || e) }, 500);
  }
});
