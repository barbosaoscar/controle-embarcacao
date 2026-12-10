// Edge Function do Supabase: pasta pessoal do tripulante pelo QR code (só leitura, só os documentos dele).
// Recebe o código secreto do link, confere na tabela tripulante_links e devolve a lista com links temporários (1 hora).
// Usa a chave de serviço que o próprio Supabase já coloca nas Edge Functions (não precisa configurar nada).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { PDFDocument, degrees } from 'npm:pdf-lib@1.17.1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const resp = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Documentos pessoais: só aparecem com o PIN do tripulante
const COL_PESSOAIS = ['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'CS'];
const RX_PESSOAL = /\b(cpf|rg|identidade|t[ií]tulo\s+(de\s+)?eleit|passaporte|visto|cnh|habilita[cç][aã]o\s+de\s+motorista|pis|pasep|ctps|carteira\s+de\s+trabalho|certid[aã]o|escolaridade|diploma|hist[oó]rico\s+escolar|contrato|curr[ií]culo|\bcv\b|foto\s*3x4|comprovante\s+de\s+resid)/i;
const pessoal = (coluna: string, nome?: string | null) => COL_PESSOAIS.includes(coluna) || (coluna === 'EXTRA' && RX_PESSOAL.test(nome || ''));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return resp('ok');
  try {
    const { token, pin, girar } = await req.json();
    if (!token || !/^[A-Za-z0-9_-]{20,80}$/.test(String(token))) return resp({ erro: 'Link inválido' }, 400);
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    const { data: link } = await sb.from('tripulante_links').select('tripulante_id, ativo').eq('token', token).maybeSingle();
    if (!link || !link.ativo) return resp({ erro: 'Link inválido ou substituído. Peça um QR code novo ao Imediato.' }, 404);
    const id = link.tripulante_id;

    // PIN: libera os documentos pessoais
    let liberado = false, aviso: string | null = null;
    if (pin) {
      const { data: r } = await sb.rpc('pasta_conferir_pin', { p_token: token, p_pin: String(pin) });
      if (r === 'ok') liberado = true;
      else if (r === 'bloqueado') return resp({ erro_pin: 'Muitas tentativas erradas. Tente de novo em 15 minutos.' }, 403);
      else if (r === 'sem_pin') return resp({ erro_pin: 'Ainda não tem PIN cadastrado. Peça ao Imediato.' }, 403);
      else if (String(r).startsWith('errado')) return resp({ erro_pin: `PIN errado. Restam ${String(r).split(':')[1]} tentativa(s).` }, 403);
      else return resp({ erro_pin: 'Não deu para conferir o PIN.' }, 403);
    }
    // Girar páginas de um PDF da própria pasta: só com o PIN do tripulante. Só muda a rotação da página, sem perder qualidade.
    if (girar) {
      if (!liberado) return resp({ erro: 'Para girar, abra a pasta com o seu PIN.' }, 403);
      const { caminho, rotacoes } = girar;
      if (!/\.pdf$/i.test(String(caminho)) || !Array.isArray(rotacoes) || rotacoes.length > 200) return resp({ erro: 'Só dá para girar PDF.' }, 400);
      const { data: dono } = await sb.from('cert_arquivos').select('id').eq('tripulante_id', id).eq('caminho', caminho).maybeSingle();
      if (!dono) return resp({ erro: 'Documento não é desta pasta.' }, 403);
      const { data: arq, error: e1 } = await sb.storage.from('certificados').download(caminho);
      if (e1 || !arq) return resp({ erro: 'Arquivo não encontrado.' }, 404);
      const doc = await PDFDocument.load(new Uint8Array(await arq.arrayBuffer()), { ignoreEncryption: true });
      doc.getPages().forEach((p, i) => { const g = Math.round(Number(rotacoes[i]) || 0); if (g % 90 === 0 && g) p.setRotation(degrees((((p.getRotation().angle + g) % 360) + 360) % 360)); });
      const novo = await doc.save({ useObjectStreams: false });
      const { error: e2 } = await sb.storage.from('certificados').upload(caminho, novo, { contentType: 'application/pdf', upsert: true });
      if (e2) return resp({ erro: 'Não salvou: ' + e2.message }, 500);
      return resp({ ok: true });
    }
    const { data: pinRow } = await sb.from('tripulante_pin').select('tripulante_id').eq('tripulante_id', id).maybeSingle();

    const [t, certs, cols, arqs] = await Promise.all([
      sb.from('tripulantes').select('id, nome, nome_curto, cargo, categoria, turma').eq('id', id).maybeSingle(),
      sb.from('certificados').select('tripulante_id, coluna, certificado, grupo, valor, validade, arquivo, ignorar').eq('tripulante_id', id),
      sb.from('planilha_colunas').select('coluna, certificado, grupo, sem_validade, ordem').order('ordem'),
      sb.from('cert_arquivos').select('id, coluna, caminho, nome_original, validade, atual, secao').eq('tripulante_id', id).eq('atual', true),
    ]);
    if (!t.data) return resp({ erro: 'Tripulante não encontrado' }, 404);

    const todosArq = (arqs.data || []).map((a) => ({ ...a, pessoal: pessoal(a.coluna, a.nome_original) || a.secao === 'pes' }));
    const todosCert = (certs.data || []).map((c) => ({ ...c, pessoal: pessoal(c.coluna, c.certificado) }));
    const arqVisiveis = todosArq.filter((a) => liberado || !a.pessoal);
    const certVisiveis = todosCert.filter((c) => liberado || !c.pessoal);
    const qtdPessoais = todosArq.filter((a) => a.pessoal).length + todosCert.filter((c) => c.pessoal && !todosArq.some((a) => a.coluna === c.coluna) && c.valor && c.valor.trim() !== '-').length;
    const caminhos = arqVisiveis.map((a) => a.caminho);
    const urls: Record<string, string> = {};
    for (let i = 0; i < caminhos.length; i += 100) {
      const { data } = await sb.storage.from('certificados').createSignedUrls(caminhos.slice(i, i + 100), 3600);
      (data || []).forEach((u) => { if (u.signedUrl && u.path) urls[u.path] = u.signedUrl; });
    }
    await sb.from('tripulante_links').update({ ultimo_acesso: new Date().toISOString() }).eq('token', token);
    return resp({
      tripulante: t.data,
      certificados: certVisiveis,
      colunas: cols.data || [],
      arquivos: arqVisiveis.map((a) => ({ ...a, url: urls[a.caminho] || null })),
      liberado, tem_pin: !!pinRow, qtd_pessoais: qtdPessoais, aviso,
      validos_ate: new Date(Date.now() + 3600 * 1000).toISOString(),
    });
  } catch (e) {
    return resp({ erro: String((e as Error)?.message || e) }, 500);
  }
});
