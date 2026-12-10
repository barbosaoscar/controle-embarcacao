// Deixa o PDF mais leve do jeito do iLovePDF, sem rasterizar a página: texto e linhas continuam vetoriais.
//  1. tira "lixo" que não aparece na página (dados de edição do Illustrator/Photoshop, objetos órfãos);
//  2. comprime sem perda as fotos JPEG que vêm cheias de áreas repetidas (camadas de assinatura etc.);
//  3. fotos coloridas/cinza muito grandes são reduzidas para ~170 dpi (CMYK fica intacto: mudar cor estraga camadas).
// Devolve um File menor, ou null se não valeu a pena.

const LIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm';

async function deflate(bytes) {
  const cs = new CompressionStream('deflate');   // formato zlib = FlateDecode do PDF
  const out = new Response(new Blob([bytes]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
}

export async function aliviarPdf(arquivo, { maxLado = 2000, qualidade = 0.8, reduzirFotos = true } = {}) {
  if (typeof CompressionStream === 'undefined') return null;
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber, PDFArray, PDFDict, PDFRef, PDFNull } = await import(LIB);
  const original = await arquivo.arrayBuffer();
  const doc = await PDFDocument.load(original, { ignoreEncryption: true, updateMetadata: false });
  const ctx = doc.context;
  const N = k => PDFName.of(k);
  const nome = (d, k) => { const v = d.get(N(k)); return v instanceof PDFName ? v.asString() : v; };

  // 1. sobras de edição + objetos que nada usa
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const d = obj instanceof PDFDict ? obj : obj?.dict;
    if (d instanceof PDFDict) { d.delete(N('PieceInfo')); d.delete(N('Thumb')); }
  }
  const vivos = new Set(), pilha = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean);
  while (pilha.length) {
    const v = pilha.pop();
    if (v instanceof PDFRef) { if (vivos.has(v.tag)) continue; vivos.add(v.tag); const o = ctx.lookup(v); if (o) pilha.push(o); }
    else if (v instanceof PDFDict) for (const [, x] of v.entries()) pilha.push(x);
    else if (v instanceof PDFArray) for (let i = 0; i < v.size(); i++) pilha.push(v.get(i));
    else if (v?.dict instanceof PDFDict) pilha.push(v.dict);
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!vivos.has(ref.tag)) ctx.delete(ref);

  // 2 e 3. fluxos
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    const filtro = d.get(N('Filter'));
    const so = filtro instanceof PDFArray ? (filtro.size() === 1 ? filtro.get(0) : null) : filtro;
    // fluxo guardado sem compressão (desenho da página etc.): comprime sem perda
    if (!filtro && obj.contents.length > 10000) {
      const z = await deflate(obj.contents);
      if (z.length < obj.contents.length * 0.9) { const nd = d.clone(ctx); nd.set(N('Filter'), N('FlateDecode')); nd.set(N('Length'), PDFNumber.of(z.length)); ctx.assign(ref, PDFRawStream.of(nd, z)); }
      continue;
    }
    if (!(so instanceof PDFName) || so.asString() !== '/DCTDecode' || nome(d, 'Subtype') !== '/Image') continue;
    if (obj.contents.length < 20000) continue;
    let jpg = obj.contents, w = null, h = null;
    // foto RGB/cinza grande: reduz (CMYK e casos especiais ficam como estão)
    const cs = nome(d, 'ColorSpace');
    if (reduzirFotos && (cs === '/DeviceRGB' || cs === '/DeviceGray') && !d.get(N('Decode')) && !d.get(N('SMask'))) {
      const W = d.get(N('Width'))?.asNumber?.(), H = d.get(N('Height'))?.asNumber?.();
      if (W && H && Math.max(W, H) > maxLado * 1.15) {
        try {
          const bmp = await createImageBitmap(new Blob([jpg], { type: 'image/jpeg' }));
          if (bmp.width === W && bmp.height === H) {
            const f = maxLado / Math.max(W, H); w = Math.round(W * f); h = Math.round(H * f);
            const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
            const cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, w, h);
            const b = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', qualidade));
            const nb = b && new Uint8Array(await b.arrayBuffer());
            if (nb && nb.length < jpg.length * 0.9) jpg = nb; else w = h = null;
          }
          bmp.close?.();
        } catch { w = h = null; }
      }
    }
    // compressão sem perda por cima do JPEG (o iLovePDF faz igual): [FlateDecode DCTDecode]
    const z = await deflate(jpg);
    const usarZ = z.length < jpg.length * 0.9;
    if (!usarZ && jpg === obj.contents) continue;
    const nd = d.clone(ctx);
    const parms = d.get(N('DecodeParms'));
    if (w) {
      nd.set(N('Width'), PDFNumber.of(w)); nd.set(N('Height'), PDFNumber.of(h)); nd.set(N('BitsPerComponent'), PDFNumber.of(8));
      if (cs === '/DeviceGray') nd.set(N('ColorSpace'), N('DeviceRGB'));
      nd.delete(N('DecodeParms'));
    }
    if (usarZ) {
      nd.set(N('Filter'), ctx.obj([N('FlateDecode'), N('DCTDecode')]));
      if (!w && parms) nd.set(N('DecodeParms'), ctx.obj([PDFNull, parms instanceof PDFArray ? parms.get(0) : parms]));
    } else nd.set(N('Filter'), N('DCTDecode'));
    const dados = usarZ ? z : jpg;
    nd.set(N('Length'), PDFNumber.of(dados.length));
    ctx.assign(ref, PDFRawStream.of(nd, dados));
  }
  const novo = await doc.save({ useObjectStreams: true });
  if (novo.length > original.byteLength * 0.85) return null;
  return new File([novo], arquivo.name, { type: 'application/pdf' });
}
