// CIR · Embarques e Anexo 1-S (NORMAM-13): fotos das páginas de embarque da CIR → IA lê → você confere →
// tempo de mar calculado (dia de embarque e de desembarque contam; dia repetido em troca de barco conta uma vez)
// → gera o Anexo 1-S em Word. Só o admin. Fotos ficam na sua pasta (originais), como "CIR - Embarques".
let C;   // { sb, R, esc, toast, app, S, verArquivo }
export function initCir(ctx) { C = ctx; }
const OSCAR = 'oscar-barbosa-dos-santos-neto';
let rascunho = null;   // embarques lidos pela IA, aguardando conferência

const br = iso => iso ? iso.split('-').reverse().join('/') : '';
const diasEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((x, i) => i === 1 ? x - 1 : +x)) - Date.UTC(...a.split('-').map((x, i) => i === 1 ? x - 1 : +x))) / 864e5);
// tempo de mar: une os períodos (dia de embarque e desembarque contam) sem contar duas vezes o mesmo dia
export function tempoDeMar(lista, hoje) {
  const dias = new Set();
  for (const e of lista) {
    if (!e.data_emb) continue;
    const fim = e.data_des || hoje;
    const n = diasEntre(e.data_emb, fim);
    if (n < 0 || n > 400) continue;
    const d0 = new Date(e.data_emb + 'T12:00:00');
    for (let i = 0; i <= n; i++) { const d = new Date(d0); d.setDate(d.getDate() + i); dias.add(d.toISOString().slice(0, 10)); }
  }
  const porAno = {};
  dias.forEach(d => { porAno[d.slice(0, 4)] = (porAno[d.slice(0, 4)] || 0) + 1; });
  return { total: dias.size, porAno };
}
const diasDo = (e, hoje) => e.data_emb ? diasEntre(e.data_emb, e.data_des || hoje) + 1 : 0;

async function reduzir(f) {   // cópia leve só para a IA ler (o original fica guardado)
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.85));
}

export async function telaCir() {
  const { sb, R, esc, toast } = C;
  const hoje = R.iso(R.hoje());
  const [{ data: lista, error }, { data: cfgL }, { data: fotos }] = await Promise.all([
    sb.from('cir_embarques').select('*').order('data_emb'),
    sb.from('config').select('valor').eq('chave', 'anexo1s').maybeSingle(),
    sb.from('cert_arquivos').select('id,caminho,nome_original,criado_em').eq('tripulante_id', OSCAR).ilike('nome_original', 'CIR - Embarques%').order('criado_em'),
  ]);
  const cfg = cfgL?.valor || {};
  const emb = lista || [];
  const tm = tempoDeMar(emb, hoje);
  const linhaEmb = (e, i) => `<div class="item" style="align-items:flex-start;flex-wrap:wrap">
      <div class="tx"><div class="a">${esc(e.embarcacao)} · ${esc(e.funcao || '')}</div>
      <div class="b">${esc(e.local_emb || '')} ${br(e.data_emb)} → ${e.data_des ? `${esc(e.local_des || '')} ${br(e.data_des)}` : '<b>a bordo</b>'} · <b>${diasDo(e, hoje)} dias</b>${e.obs ? `<br><span style="color:var(--red2)">${esc(e.obs)}</span>` : ''}</div></div>
      <button class="link" data-ed="${e.id}" style="font-size:13px">editar</button></div>`;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">🧭 CIR · Embarques e Anexo 1-S</div><div class="t2">Tempo de mar pela CIR · dia de embarque e de desembarque contam</div>
    <div style="display:flex;gap:18px;margin-top:12px;align-items:flex-end"><div><div style="font-size:34px;font-weight:800;color:var(--gold);line-height:1">${tm.total}</div><div class="t2">dias de mar no total</div></div>
      <div class="t2" style="line-height:1.5">${Object.entries(tm.porAno).sort().map(([a, n]) => `${a}: <b style="color:#fff">${n}</b>`).join(' · ') || '—'}</div></div></header>
    <div class="cap">LER FOTOS DA CIR</div>
    <div class="card"><div class="form" style="padding-bottom:12px">
      <div class="muted">Fotografe as páginas de embarque da CIR (até 6 por vez). As fotos ficam na sua pasta como <b>CIR - Embarques</b> e a IA lê os registros à mão — confira antes de salvar.</div>
      <div style="display:flex;gap:8px;margin-top:8px"><label class="btn" style="flex:1;text-align:center">📷 Câmera<input type="file" id="cir-cam" accept="image/*" capture="environment" style="display:none"></label>
        <label class="btn ghost" style="flex:1;text-align:center">🖼 Fotos / PDF<input type="file" id="cir-gal" accept="image/*,application/pdf" multiple style="display:none"></label></div>
      <div id="cir-log" class="muted"></div>
    </div></div>
    <div id="cir-rasc"></div>
    <div class="cap">EMBARQUES (${emb.length})</div>
    <div class="card">${error ? `<div class="vazio">${esc(error.message)}</div>` : emb.length ? emb.map(linhaEmb).join('') : '<div class="muted" style="padding:12px 16px">Nenhum embarque ainda. Comece pelas fotos da CIR ou adicione à mão.</div>'}
      <div style="padding:10px 16px"><button class="link" id="cir-novo">＋ Adicionar embarque à mão</button></div></div>
    <div class="cap">ANEXO 1-S (WORD)</div>
    <div class="card"><div class="form" style="padding-bottom:12px">
      <div style="display:flex;gap:10px"><div style="flex:1;min-width:0"><label>De</label><input type="date" id="a1-de" value="${emb[0]?.data_emb || ''}"></div><div style="flex:1;min-width:0"><label>Até</label><input type="date" id="a1-ate" value="${hoje}"></div></div>
      <label>Categoria no texto</label><input id="a1-cat" value="${esc(cfg.categoria || '')}">
      <button class="btn" id="a1-ir" style="margin-top:10px">📄 Gerar Anexo 1-S</button>
      <div class="muted" style="font-size:12px">Sai com os embarques do período e o somatório de dias. Assinatura do procurador: ${esc(cfg.procurador || '—')}.</div>
    </div></div>
    ${fotos?.length ? `<div class="cap">FOTOS DA CIR NA SUA PASTA (${fotos.length})</div><div class="card">${fotos.map(f => `<button class="item" data-foto="${esc(f.caminho)}" style="width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--line)"><span>🖼</span><div class="tx"><div class="a">${esc(f.nome_original)}</div><div class="b">${R.br(new Date(f.criado_em))}</div></div></button>`).join('')}</div>` : ''}
    <div style="height:16px"></div></div>`;
  desenharRascunho();
  const log = m => { document.getElementById('cir-log').textContent = m; };
  const receber = async ev => {
    const fs = [...ev.target.files].slice(0, 6); ev.target.value = '';
    if (!fs.length) return;
    try {
      const caminhosIA = [];
      for (const [i, f] of fs.entries()) {
        log(`Guardando foto ${i + 1} de ${fs.length}…`);
        const ts = Date.now().toString(36) + i, pdf = f.type === 'application/pdf', ext = pdf ? 'pdf' : (f.name.split('.').pop() || 'jpg').toLowerCase();
        const nome = `CIR - Embarques (${R.br(R.hoje()).replace(/\//g, '.')} pág ${i + 1})`;
        const cam = `${OSCAR}/EXTRA/${ts} ${nome}.${ext}`;
        let up = await sb.storage.from('certificados').upload(cam, f, { contentType: f.type || 'image/jpeg' });
        if (up.error) throw up.error;
        await sb.from('cert_arquivos').insert({ tripulante_id: OSCAR, coluna: 'EXTRA', caminho: cam, nome_original: nome, atual: true, enviado_por: 'CIR', secao: 'topo', secao_fixa: true });
        if (pdf) { caminhosIA.push(cam); continue; }
        const leve = await reduzir(f);
        const camIA = `entrada/cir-${ts}.jpg`;
        up = await sb.storage.from('certificados').upload(camIA, leve, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        caminhosIA.push(camIA);
      }
      log('A IA está lendo a CIR (letra à mão, pode levar até 1 minuto)…');
      const { data, error } = await sb.functions.invoke('ler-cir', { body: { caminhos: caminhosIA } });
      sb.storage.from('certificados').remove(caminhosIA.filter(c => c.startsWith('entrada/'))).then(() => {});
      if (error || data?.erro) { let m = data?.erro; try { m ||= (await error.context.json()).erro; } catch { } throw new Error(m || error.message); }
      const navios = cfg.navios || {};
      rascunho = (data.embarques || []).map(e => ({ ...e, embarcacao: (e.embarcacao || '').toUpperCase(), ab_potencia: navios[(e.embarcacao || '').toUpperCase()] || '', navegacao: 'Mar aberto', funcao: e.funcao || 'OQN', on: !emb.some(x => x.data_emb === e.data_emb && x.embarcacao === (e.embarcacao || '').toUpperCase()) }));
      log(`${rascunho.length} embarque(s) lido(s). Confira abaixo e salve.`);
      desenharRascunho();
      document.getElementById('cir-rasc').scrollIntoView({ behavior: 'smooth' });
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  document.getElementById('cir-cam').onchange = receber;
  document.getElementById('cir-gal').onchange = receber;
  document.getElementById('cir-novo').onclick = () => { rascunho = [...(rascunho || []), { embarcacao: 'STIM STAR BRASIL', ab_potencia: (cfg.navios || {})['STIM STAR BRASIL'] || '', funcao: 'IMT', navegacao: 'Mar aberto', on: true }]; desenharRascunho(); };
  C.app.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { const e = emb.find(x => x.id === +b.dataset.ed); rascunho = [...(rascunho || []), { ...e, on: true }]; desenharRascunho(); document.getElementById('cir-rasc').scrollIntoView({ behavior: 'smooth' }); });
  C.app.querySelectorAll('[data-foto]').forEach(b => b.onclick = () => C.verArquivo(b.dataset.foto, 'CIR - Embarques'));
  document.getElementById('a1-ir').onclick = () => gerarAnexo(emb, cfg, document.getElementById('a1-de').value, document.getElementById('a1-ate').value, document.getElementById('a1-cat').value.trim());

  function desenharRascunho() {
    const el = document.getElementById('cir-rasc'); if (!el) return;
    if (!rascunho?.length) { el.innerHTML = ''; return; }
    const ent = (i, k, v, tipo = 'text', ph = '') => `<input data-i="${i}" data-k="${k}" type="${tipo}" value="${esc(v || '')}" placeholder="${ph}" style="min-width:0">`;
    el.innerHTML = `<div class="cap">CONFERIR E SALVAR</div><div class="card">${rascunho.map((e, i) => `<div class="form" style="border-bottom:1px solid var(--line);padding-bottom:10px${e.confianca === 'baixa' ? ';background:#FFF6E0' : ''}">
      <label style="display:flex;gap:8px;align-items:center;margin-top:4px"><input type="checkbox" data-on="${i}" ${e.on ? 'checked' : ''} style="width:auto;height:auto"> <b>${e.id ? 'Editar embarque' : 'Salvar este embarque'}</b>${e.confianca && e.confianca !== 'alta' ? ` <span class="pill" style="background:#FFE3B0">leitura ${esc(e.confianca)}</span>` : ''}</label>
      ${e.obs ? `<div class="muted" style="color:var(--red2)">${esc(e.obs)}</div>` : ''}
      <div style="display:flex;gap:8px"><div style="flex:2;min-width:0"><label>Embarcação</label>${ent(i, 'embarcacao', e.embarcacao)}</div><div style="flex:1;min-width:0"><label>AB / Potência</label>${ent(i, 'ab_potencia', e.ab_potencia, 'text', '6763t / 6000W')}</div></div>
      <div style="display:flex;gap:8px"><div style="flex:1;min-width:0"><label>Embarque</label>${ent(i, 'data_emb', e.data_emb, 'date')}</div><div style="flex:1;min-width:0"><label>Local</label>${ent(i, 'local_emb', e.local_emb, 'text', 'Niterói – RJ')}</div></div>
      <div style="display:flex;gap:8px"><div style="flex:1;min-width:0"><label>Desembarque</label>${ent(i, 'data_des', e.data_des, 'date')}</div><div style="flex:1;min-width:0"><label>Local</label>${ent(i, 'local_des', e.local_des, 'text', 'Niterói – RJ')}</div></div>
      <div style="display:flex;gap:8px"><div style="flex:1;min-width:0"><label>Função</label>${ent(i, 'funcao', e.funcao)}</div><div style="flex:1;min-width:0"><label>Navegação</label>${ent(i, 'navegacao', e.navegacao)}</div></div>
      ${e.id ? `<button class="link" data-del="${i}" style="color:var(--red2);margin-top:6px">🗑 Apagar este embarque</button>` : ''}</div>`).join('')}
      <div style="display:flex;gap:8px;padding:12px 16px"><button class="btn" id="r-salvar" style="flex:2">Salvar marcados</button><button class="btn ghost" id="r-cancel" style="flex:1">Descartar</button></div></div>`;
    el.querySelectorAll('[data-k]').forEach(inp => inp.oninput = () => {
      const e = rascunho[+inp.dataset.i]; e[inp.dataset.k] = inp.value;
      if (inp.dataset.k === 'embarcacao') { const ab = (cfg.navios || {})[inp.value.trim().toUpperCase()]; if (ab && !e.ab_potencia) { e.ab_potencia = ab; desenharRascunho(); } }
    });
    el.querySelectorAll('[data-on]').forEach(c => c.onchange = () => { rascunho[+c.dataset.on].on = c.checked; });
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const e = rascunho[+b.dataset.del]; if (!confirm(`Apagar o embarque ${e.embarcacao} de ${br(e.data_emb)}?`)) return;
      const r = await sb.from('cir_embarques').delete().eq('id', e.id); if (r.error) return toast(r.error.message);
      rascunho.splice(+b.dataset.del, 1); toast('Apagado'); telaCir();
    });
    document.getElementById('r-cancel').onclick = () => { rascunho = null; desenharRascunho(); };
    document.getElementById('r-salvar').onclick = async () => {
      const sel = rascunho.filter(e => e.on);
      for (const e of sel) {
        if (!e.embarcacao || !e.data_emb) return toast('Preencha embarcação e data de embarque');
        if (e.data_des && e.data_des < e.data_emb) return toast(`${e.embarcacao}: desembarque antes do embarque`);
      }
      for (const e of sel) {
        const row = { embarcacao: e.embarcacao.trim().toUpperCase(), ab_potencia: e.ab_potencia || null, local_emb: e.local_emb || null, data_emb: e.data_emb, local_des: e.local_des || null, data_des: e.data_des || null, funcao: e.funcao || null, navegacao: e.navegacao || 'Mar aberto', obs: null };
        const r = e.id ? await sb.from('cir_embarques').update(row).eq('id', e.id) : await sb.from('cir_embarques').insert(row);
        if (r.error) return toast(r.error.message);
      }
      // AB/potência de navio novo fica guardado para as próximas vezes
      const nv = { ...(cfg.navios || {}) }; let mudou = false;
      sel.forEach(e => { const k = e.embarcacao.trim().toUpperCase(); if (e.ab_potencia && nv[k] !== e.ab_potencia) { nv[k] = e.ab_potencia; mudou = true; } });
      if (mudou) await sb.from('config').upsert({ chave: 'anexo1s', valor: { ...cfg, navios: nv } });
      rascunho = null; toast(`${sel.length} embarque(s) salvo(s)`); telaCir();
    };
  }
}

// Anexo 1-S: modelo sem dados pessoais no repositório; nome, CPF etc. vêm da sua configuração (privada)
async function gerarAnexo(emb, cfg, de, ate, categoria) {
  const { R, toast } = C;
  const hoje = R.iso(R.hoje());
  const l = emb.filter(e => (!de || (e.data_des || hoje) >= de) && (!ate || e.data_emb <= ate)).sort((a, b) => a.data_emb.localeCompare(b.data_emb));
  if (!l.length) return toast('Nenhum embarque no período');
  const tm = tempoDeMar(l, hoje);
  const { default: JSZip } = await import('https://esm.sh/jszip@3.10.1');
  const zip = await JSZip.loadAsync(await (await fetch('forms/modelos/anexo1s.docx', { cache: 'no-cache' })).arrayBuffer());
  let xml = await zip.file('word/document.xml').async('string');
  const x = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ini = xml.lastIndexOf('<w:tr ', xml.indexOf('{EMB}')), fim = xml.indexOf('</w:tr>', xml.indexOf('{EMB}')) + 7;
  const modelo = xml.slice(ini, fim);
  const linhas = l.map(e => modelo.replace('{EMB}', x(e.embarcacao)).replace('{ABP}', x(e.ab_potencia || '')).replace('{LE}', x(e.local_emb || '')).replace('{DE}', br(e.data_emb))
    .replace('{LD}', x(e.local_des || '')).replace('{DD}', br(e.data_des)).replace('{FUN}', x(e.funcao || '')).replace('{NAV}', x(e.navegacao || 'Mar aberto'))).join('');
  xml = xml.slice(0, ini) + linhas + xml.slice(fim);
  const campos = { NOME: cfg.nome, CATEGORIA: categoria || cfg.categoria, CPF: cfg.cpf, SISAQUA: cfg.sisaqua, PROCURADOR: cfg.procurador, NAVIO: cfg.navio || 'Stim Star Brasil', TOTAL: tm.total };
  for (const [k, v] of Object.entries(campos)) xml = xml.split(`{${k}}`).join(x(v));
  zip.file('word/document.xml', xml);
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `Anexo 1-S - ${cfg.nome?.split(' ')[0] || ''} - ${br(l[0].data_emb).replace(/\//g, '.')} a ${br(l[l.length - 1].data_des || hoje).replace(/\//g, '.')}.docx`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`Anexo 1-S gerado: ${l.length} embarque(s), ${tm.total} dias`);
}
