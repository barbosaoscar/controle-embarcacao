// Preenche a planilha "Controle de Certificados" do Oscar (o modelo dele, sem mudar nada do formato)
// com as datas mais novas da planilha do sistema. Mexe só nos valores da aba "Completo"
// (Emissão, Emissor e Validade); as abas por seção puxam de lá por fórmula.

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const desc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const serial = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5); };
const isoDe = n => { const t = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5); return t.toISOString().slice(0, 10); };
export const numNorm = n => String(n || '').trim().split('.').map(x => String(parseInt(x, 10))).join('.');
const palavras = t => new Set(String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(w => w.length >= 2 && !/^(DE|DO|DA|DOS|DAS|COM|PARA|EM|OS|AS|NO|NA|CERTIFICADO|VALIDADE)$/.test(w)));

function lerShared(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => desc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
}
function celulas(rowXml) {
  const out = {};
  for (const m of rowXml.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) out[m[1]] = { xml: m[0], attrs: m[2], inner: m[3] || '' };
  return out;
}
function valor(c, ss) {
  if (!c) return null;
  const v = (c.inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
  if (/t="s"/.test(c.attrs)) return v != null ? ss[+v] : null;
  if (/t="inlineStr"/.test(c.attrs)) return desc([...c.inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
  if (/t="str"/.test(c.attrs)) return v != null ? desc(v) : null;
  return v != null ? +v : null;
}
const estilo = c => (c.attrs.match(/\ss="\d+"/) || [''])[0];

async function caminhoAba(zip, nome) {
  const wb = await zip.file('xl/workbook.xml').async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const out = {};
  for (const m of wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const t = (rels.match(new RegExp(`Id="${m[2]}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${m[2]}"`)) || [])[1];
    if (t) out[desc(m[1])] = 'xl/' + t.replace(/^\/?xl\//, '');
  }
  return nome ? out[nome] : out;
}

export async function preencherModelo(JSZip, buf, sistema, hojeISO) {
  const zip = await JSZip.loadAsync(buf);
  const abas = await caminhoAba(zip);
  const pc = abas['Completo'];
  if (!pc) throw new Error('Não achei a aba "Completo" na planilha modelo');
  const ss = lerShared(await zip.file('xl/sharedStrings.xml')?.async('string'));
  let xml = await zip.file(pc).async('string');

  // linhas do modelo com número de certificado (ex.: 1.01, 10.04.2)
  const linhas = [];
  for (const m of xml.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const r = +m[1], cs = celulas(m[2]);
    const num = valor(cs.C, ss);
    if (num == null || !/^\d{1,2}\.\d+(\.\d+)*$/.test(String(num).trim())) continue;
    const emis = valor(cs.E, ss), val = valor(cs.G, ss);
    linhas.push({ r, num: numNorm(num), numTxt: String(num).trim(), cs, nome: String(valor(cs.D, ss) || '').trim(), coment: String(valor(cs.H, ss) || ''), emisAtual: typeof emis === 'number' ? isoDe(emis) : null, emissor: valor(cs.F, ss), gFormula: /<f>/.test(cs.G?.inner || ''), valAtual: typeof val === 'number' ? isoDe(val) : null });
  }
  // certificados do sistema por número
  const porNum = {};
  for (const s of sistema) {
    const n = (String(s.item || '').replace(/\t/g, ' ').trim().match(/^(\d+(?:\.\d+)*)\s/) || [])[1];
    if (n && (s.emissao || s.validade)) (porNum[numNorm(n)] ||= []).push(s);
  }
  // para cada número, casa as linhas do modelo com os certificados do sistema (comentário BB/BE etc. ajuda)
  const novos = {}, mudancas = [], conferir = [];
  const grupos = {}; linhas.forEach(l => (grupos[l.num] ||= []).push(l));
  for (const [num, ls] of Object.entries(grupos)) {
    const sis = [...(porNum[num] || [])];
    if (!sis.length) continue;
    const pares = [];
    ls.forEach((l, i) => sis.forEach((s, j) => {
      const a = palavras(l.coment), b = palavras(`${s.obs || ''} ${s.numero || ''}`);
      const comum = [...a].filter(w => b.has(w)).length;
      pares.push({ i, j, sc: comum * 10 + (s.emissao && s.emissao === l.emisAtual ? 3 : 0) + (s.emissao && l.emisAtual && s.emissao >= l.emisAtual ? 1 : 0) - Math.abs(i - j) * 0.1 });
    }));
    pares.sort((x, y) => y.sc - x.sc);
    const usL = new Set(), usS = new Set();
    for (const p of pares) {
      if (usL.has(p.i) || usS.has(p.j)) continue;
      usL.add(p.i); usS.add(p.j);
      const l = ls[p.i], s = sis[p.j];
      const maisNovo = s.emissao && s.emissao <= hojeISO && (!l.emisAtual || s.emissao > l.emisAtual);
      const info = { num: l.numTxt, nome: l.nome, coment: l.coment, emisAntes: l.emisAtual, emis: s.emissao, valAntes: l.valAtual, val: s.validade || null, formula: l.gFormula };
      if (!maisNovo) {   // mesma emissão com validade diferente: não mexe, só avisa
        if (s.emissao === l.emisAtual && s.validade && l.valAtual && s.validade !== l.valAtual && !l.gFormula) conferir.push({ ...info, motivo: 'validade diferente no sistema' });
        continue;
      }
      // várias linhas com o mesmo número e nada que diga qual é qual: não adivinha
      const outras = ls.filter((x, k) => k !== p.i && !usL.has(k) && (!x.emisAtual || s.emissao > x.emisAtual));
      const difere = sis.some((y, jj) => jj !== p.j && !usS.has(jj) && (y.emissao !== s.emissao || y.validade !== s.validade)) || sis.length < ls.length;
      if (ls.length > 1 && p.sc < 10 && outras.length && difere) { conferir.push({ ...info, motivo: `há ${ls.length} linhas ${l.numTxt} no modelo — não sei em qual entra` }); usL.delete(p.i); continue; }
      novos[l.r] = { E: serial(s.emissao), F: s.emissor && String(l.emissor || '').trim().toLowerCase() !== s.emissor.trim().toLowerCase() ? s.emissor.trim() : null, G: s.validade && !l.gFormula ? serial(s.validade) : null };
      mudancas.push(info);
    }
  }
  // grava os valores (mantém o estilo de cada célula)
  const valoresE = {};
  xml = xml.replace(/<row r="(\d+)"([^>]*)>([\s\S]*?)<\/row>/g, (tudo, r, at, corpo) => {
    const n = novos[r];
    let c = corpo;
    if (n) {
      const cs = celulas(c);
      if (n.E != null && cs.E) c = c.replace(cs.E.xml, `<c r="E${r}"${estilo(cs.E)}><v>${n.E}</v></c>`);
      if (n.F != null && cs.F) c = c.replace(cs.F.xml, `<c r="F${r}"${estilo(cs.F)} t="inlineStr"><is><t>${esc(n.F)}</t></is></c>`);
      if (n.G != null && cs.G) c = c.replace(cs.G.xml, `<c r="G${r}"${estilo(cs.G)}><v>${n.G}</v></c>`);
    }
    const cE = celulas(c).E; const vE = cE && (cE.inner.match(/<v>([\d.]+)<\/v>/) || [])[1]; if (vE) valoresE[r] = +vE;
    return `<row r="${r}"${at}>${c}</row>`;
  });
  // validades por fórmula (=E194+365*5): atualiza o valor guardado para quem abre sem recalcular
  xml = xml.replace(/<c r="G(\d+)"([^>]*)><f>E(\d+)\+([\d*+.]+)<\/f><v>[^<]*<\/v><\/c>/g, (tudo, r, at, re, expr) => {
    const base = valoresE[re]; if (base == null || !/^[\d*+.]+$/.test(expr)) return tudo;
    const soma = expr.split('+').reduce((t, p) => t + p.split('*').reduce((a, b) => a * +b, 1), 0);
    return `<c r="G${r}"${at}><f>E${re}+${expr}</f><v>${base + soma}</v></c>`;
  });
  // hoje (=TODAY()) nas abas
  const hojeS = serial(hojeISO);
  const completo = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)>([\s\S]*?)<\/c>/g)) {
    const v = (m[3].match(/<v>([\s\S]*?)<\/v>/) || [])[1];
    if (/t="inlineStr"/.test(m[2])) completo[m[1]] = { s: desc((m[3].match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '') };
    else if (/t="s"/.test(m[2]) && v != null) completo[m[1]] = { s: ss[+v] };
    else if (v != null) completo[m[1]] = /t="str"/.test(m[2]) ? { s: desc(v) } : { n: +v };
  }
  xml = xml.replace(/<f>TODAY\(\)<\/f><v>[^<]*<\/v>/g, `<f>TODAY()</f><v>${hojeS}</v>`);
  zip.file(pc, xml);
  // abas das seções: atualiza o valor guardado das fórmulas =Completo!X
  for (const [nome, cam] of Object.entries(abas)) {
    if (nome === 'Completo' || !cam.includes('worksheets/') || !zip.file(cam)) continue;
    let x = await zip.file(cam).async('string');
    x = x.replace(/<c r="([A-Z]+\d+)"([^>]*?)><f>Completo!([A-Z]+\d+)<\/f>(?:<v>[^<]*<\/v>)?<\/c>/g, (tudo, ref, at, alvo) => {
      const v = completo[alvo]; const at2 = at.replace(/\st="[^"]*"/, '');
      if (!v) return tudo;
      return v.s != null ? `<c r="${ref}"${at2} t="str"><f>Completo!${alvo}</f><v>${esc(v.s)}</v></c>` : `<c r="${ref}"${at2}><f>Completo!${alvo}</f><v>${v.n}</v></c>`;
    });
    x = x.replace(/<f>TODAY\(\)<\/f><v>[^<]*<\/v>/g, `<f>TODAY()</f><v>${hojeS}</v>`);
    zip.file(cam, x);
  }
  // o Excel recalcula tudo ao abrir
  let wbx = await zip.file('xl/workbook.xml').async('string');
  wbx = /<calcPr[^>]*fullCalcOnLoad/.test(wbx) ? wbx : wbx.replace(/<calcPr([^>]*)\/>/, '<calcPr$1 fullCalcOnLoad="1"/>');
  zip.file('xl/workbook.xml', wbx);
  const nosModelo = new Set(linhas.map(l => l.num));
  const fora = sistema.filter(s => { const n = (String(s.item || '').replace(/\t/g, ' ').trim().match(/^(\d+(?:\.\d+)*)\s/) || [])[1]; return n && (s.emissao || s.validade) && !nosModelo.has(numNorm(n)); });
  return { bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), mudancas, conferir, fora };
}
