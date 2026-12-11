// VERSÃO 12 (11/12/2026) — estanqueidade inicial 24 h (BU-I) separada da reciclagem 8 h (BU)
// Edge Function do Supabase: lê um certificado (PDF ou foto) com o Claude Haiku e devolve tripulante, tipo e datas.
// A chave fica só no Supabase (Edge Functions → Secrets → ANTHROPIC_API_KEY). Nunca no app nem no GitHub.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const resp = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function b64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return resp('ok');
  try {
    const chave = Deno.env.get('ANTHROPIC_API_KEY');
    if (!chave) return resp({ erro: 'ANTHROPIC_API_KEY não configurada no Supabase' }, 500);
    const { caminho, texto, tripulantes = [], colunas = [] } = await req.json();
    if (!caminho || !String(caminho).startsWith('entrada/')) return resp({ erro: 'caminho inválido' }, 400);

    // Baixa o arquivo com o login de quem chamou: as regras do Storage valem (só admin e bordo).
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: arq, error } = await sb.storage.from('certificados').download(caminho);
    if (error || !arq) return resp({ erro: 'Sem acesso ao arquivo' }, 403);

    // Econômico: se o app já extraiu o texto do PDF, manda só o texto. Senão, manda o arquivo (escaneado ou foto).
    let bloco: any;
    if (texto && String(texto).trim().length > 100) {
      bloco = { type: 'text', text: 'TEXTO EXTRAÍDO DO CERTIFICADO:\n' + String(texto).slice(0, 6000) };
    } else {
      // A IA aceita até 32 MB por envio (o arquivo cresce ~1/3 em base64): PDF escaneado até 20 MB; imagem até 5 MB.
      const tipo0 = arq.type || (caminho.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
      if (tipo0 === 'application/pdf' && arq.size > 20 * 1024 * 1024) return resp({ erro: 'PDF escaneado maior que 20 MB' }, 413);
      if (tipo0 !== 'application/pdf' && arq.size > 5 * 1024 * 1024) return resp({ erro: 'Imagem maior que 5 MB' }, 413);
      const tipo = tipo0;
      const dados = b64(await arq.arrayBuffer());
      bloco = tipo === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: dados } }
        : { type: 'image', source: { type: 'base64', media_type: tipo, data: dados } };
    }

    const listaTrip = tripulantes.map((t: any) => `${t.id} | ${t.nome} | ${t.cargo}`).join('\n');
    const listaCol = colunas.map((c: any) => `${c.coluna} | ${c.certificado} | ${c.grupo}`).join('\n');
    const prompt = `Você lê certificados de tripulantes de uma embarcação offshore brasileira (STCW/DPC, NRs, ASO, cursos da empresa, documentos pessoais).
Identifique no documento (anexo ou texto extraído) o tripulante e o tipo de certificado, escolhendo nas listas abaixo.

TRIPULANTES (id | nome | cargo):
${listaTrip}

CERTIFICADOS DA PLANILHA (coluna | nome | grupo):
${listaCol}

Responda SOMENTE com um JSON, sem texto antes ou depois:
{"tripulante_id": id da lista ou null, "nome_no_documento": "nome como está escrito",
 "coluna": coluna da lista ou null, "tipo_no_documento": "título do certificado como está escrito",
 "numero": "número do certificado" ou null, "emissao": "AAAA-MM-DD" ou null, "validade": "AAAA-MM-DD" ou null,
 "indeterminado": true se o documento diz que não vence ou validade indeterminada, senão false,
 "sem_assinatura": true se o documento tem campo de assinatura (do aluno, do instrutor ou do responsável) visivelmente em branco, senão false,
 "confianca": "alta" | "media" | "baixa", "observacao": "algo que o Imediato deva conferir, em uma frase" ou null}
Regras: datas brasileiras vêm como DD/MM/AAAA. Não invente validade que não está escrita no documento.
Se o nome não bater com ninguém da lista, tripulante_id = null. Se o certificado não estiver na lista, coluna = null.
A "confianca" mede só se você acertou o tripulante e o tipo de certificado. Número ou validade ausentes NÃO reduzem a confiança nem precisam de observação (sem número = null; sem validade escrita = validade null).
Use "observacao" só para algo realmente duvidoso (nome diferente, documento ilegível, dois certificados no mesmo arquivo).
Documento emitido pela Marinha (Centro de Instrução Almirante Graça Aranha – CIAGA, Centro de Instrução Almirante Brás de Aguiar – CIABA, Capitania dos Portos, DPC) é documento da Marinha: procure a coluna no grupo "Certificados (1031 e 1034)". Ex.: APMA/APNT = Aperfeiçoamento para Oficial de Máquinas/Náutica; CFAQ = Formação de Aquaviários.
Certificado da Marinha "ESPECIAL AVANÇADO DE COMBATE A INCÊNDIO" (sigla ECIA, regra VI/3) vai na coluna do ECIA, nunca na do CACI (CACI só se o documento disser CACI). Em geral, quando o documento traz a sigla do curso (ex.: ECIA, EESS, EERR, EPSM, TBS), use a coluna que começa com essa sigla.
NR-34 Teste de Estanqueidade: o curso INICIAL/básico (24 horas, sem a palavra reciclagem) vai na coluna BU-I; a RECICLAGEM/periódico (8 horas) vai na coluna BU. Olhe a carga horária e o título.
Cartão ou comprovante de vacinação vai para a coluna da vacina (Antitetânica, Febre Amarela ou COVID); se tiver várias, escolha a que aparece com mais destaque.
Assinatura: se o campo de assinatura do aluno, do instrutor ou do responsável estiver vazio, sem_assinatura = true e diga na observação qual assinatura falta. Documento com QR code de verificação de autenticidade (ex.: "verifique a autenticidade", app VIO, validação online) ou com assinatura digital/eletrônica NÃO precisa de assinatura à mão: sem_assinatura = false e não comente assinatura. Se você recebeu só o texto extraído (sem imagem), sem_assinatura = false.
Chouest Academy e Bram Academy são a MESMA plataforma de cursos da empresa: trate como iguais e nunca comente diferença entre elas (nem na observação nem na confiança).`;

    const corpo = JSON.stringify({
      model: Deno.env.get('MODELO_IA') || 'claude-haiku-5-5',
      max_tokens: 2000,
      messages: [{ role: 'user', content: [bloco, { type: 'text', text: prompt }] }],
    });
    // Tenta de novo quando a Anthropic pede para esperar (limite por minuto) ou está sobrecarregada.
    let r: Response | null = null, j: any = null;
    for (let tent = 0; tent < 4; tent++) {
      r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: corpo,
      });
      j = await r.json().catch(() => ({}));
      if (r.ok || ![429, 500, 502, 503, 529].includes(r.status)) break;
      const espera = Number(r.headers.get('retry-after')) || 5 * (tent + 1);
      await new Promise((ok) => setTimeout(ok, Math.min(espera, 20) * 1000));
    }
    if (!r!.ok) return resp({ erro: `IA (${r!.status}): ${j?.error?.message || 'erro'}` }, 502);
    // Junta só os blocos de texto (ignora blocos de raciocínio, se o modelo usar) e pega o JSON entre a 1ª { e a última }
    const resposta = (j.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text || '').join('');
    const ini = resposta.indexOf('{'), fim = resposta.lastIndexOf('}');
    if (ini < 0 || fim <= ini) {
      const tipos = (j.content || []).map((c: any) => c.type).join(',') || 'vazio';
      return resp({ erro: `[v10] A IA não devolveu JSON (parou por ${j.stop_reason}; blocos: ${tipos}; início: ${resposta.slice(0, 120) || '—'})` }, 502);
    }
    let dados: any;
    try { dados = JSON.parse(resposta.slice(ini, fim + 1)); }
    catch { return resp({ erro: `[v10] JSON inválido da IA: ${resposta.slice(ini, ini + 120)}` }, 502); }
    return resp({ ...dados, uso: j.usage, modelo: j.model });
  } catch (e) {
    return resp({ erro: String((e as Error)?.message || e) }, 500);
  }
});
