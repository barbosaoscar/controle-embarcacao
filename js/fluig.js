// 🔎 Caça Fluig + 🛒 Lista de compras (só o admin).
// Foto/câmera ou texto → a IA identifica o item e ordena os candidatos da lista de produtos da empresa
// (liberados primeiro; bloqueados em cinza, porque a observação às vezes diz qual código substituiu).
// Busca digitada e lista de compras não gastam IA.
let C;   // { sb, R, esc, toast, app }
export function initFluig(ctx) { C = ctx; }

let aba = 'lista';          // lista · cacar
let resultado = null;       // { grupos: [{ identificacao, itens }], foto, fotoUrl }
let vincularA = null;       // id do item da lista que está procurando o Fluig
let ultimaBusca = '';

const PASTA = 'oscar-barbosa-dos-santos-neto/caca-fluig';
let recentes = [];          // últimas caçadas (tabela fluig_cacas)
let vigia = null;           // acompanha caçadas em andamento, mesmo fora desta tela
const naTela = () => location.hash.startsWith('#fluig') && aba === 'cacar';

async function abrirCacada(row) {
  let fotoUrl = null;
  if (row.foto) { const { data } = await C.sb.storage.from('certificados').createSignedUrl(row.foto, 3600); fotoUrl = data?.signedUrl || null; }
  resultado = { grupos: row.grupos || [], foto: row.foto, fotoUrl, id: row.id };
}

function vigiar() {
  if (vigia) return;
  vigia = setInterval(async () => {
    const abertas = recentes.filter(r => r.status === 'processando').map(r => r.id);
    if (!abertas.length) { clearInterval(vigia); vigia = null; return; }
    const { data } = await C.sb.from('fluig_cacas').select('*').in('id', abertas);
    for (const row of data || []) {
      if (row.status === 'processando') continue;
      recentes = recentes.map(r => r.id === row.id ? row : r);
      if (row.status === 'erro') { C.toast('Caça Fluig: erro — ' + (row.erro || '')); if (naTela()) telaFluig(); continue; }
      const nObj = (row.grupos || []).length;
      if (naTela()) { await abrirCacada(row); const y = C.app.scrollTop; await telaFluig(); C.app.scrollTo(0, y); }
      else { await abrirCacada(row); C.toast(`🔎 Caça Fluig pronta (${nObj} objeto${nObj > 1 ? 's' : ''}) — veja em Mais › Lista de compras`); }
    }
  }, 3000);
}

// Recorte: mostra a foto com um quadro arrastável (cantos redimensionam, meio move).
// Devolve o JPEG já reduzido (máx. 1800 px) do pedaço escolhido, ou null se cancelar.
function carregarImg(f) {
  return new Promise((ok, erro) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => erro(new Error('não consegui abrir a foto')); im.src = URL.createObjectURL(f); });
}
function recortar(f) {
  return new Promise((ok, falha) => (async () => {
    const im = await carregarImg(f);           // <img> é mais leve que bitmap no iPhone
    const W = im.naturalWidth, H = im.naturalHeight;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#000;display:flex;flex-direction:column;touch-action:none;user-select:none;-webkit-user-select:none';
    ov.innerHTML = `<div style="color:#fff;text-align:center;padding:calc(env(safe-area-inset-top) + 10px) 12px 8px;font-size:14px">Arraste o quadro e os cantos para enquadrar só o objeto</div>
      <div id="rc-area" style="flex:1;position:relative;overflow:hidden;min-height:200px"></div>
      <div style="display:flex;gap:8px;padding:10px 12px calc(env(safe-area-inset-bottom) + 12px)">
        <button class="btn ghost" data-r="cancelar" style="flex:1;background:#222;color:#fff;border-color:#444">Cancelar</button>
        <button class="btn ghost" data-r="inteira" style="flex:1;background:#222;color:#fff;border-color:#444">Foto inteira</button>
        <button class="btn" data-r="ok" style="flex:1.2">Usar recorte</button></div>`;
    document.body.appendChild(ov);
    const area = ov.querySelector('#rc-area');
    await new Promise(r => requestAnimationFrame(() => r()));
    const aw = area.clientWidth || innerWidth, ah = area.clientHeight || innerHeight * 0.7, k = Math.min(aw / W, ah / H);
    const dw = W * k, dh = H * k, ox = (aw - dw) / 2, oy = (ah - dh) / 2;
    im.style.cssText = `position:absolute;left:${ox}px;top:${oy}px;width:${dw}px;height:${dh}px;pointer-events:none`;
    area.appendChild(im);
    const q = document.createElement('div');
    q.style.cssText = 'position:absolute;border:2px solid #fff;box-shadow:0 0 0 9999px rgba(0,0,0,.55);box-sizing:border-box';
    q.innerHTML = ['nw', 'ne', 'sw', 'se'].map(c => `<div data-k="${c}" style="position:absolute;width:40px;height:40px;${c[0] === 'n' ? 'top' : 'bottom'}:-20px;${c[1] === 'w' ? 'left' : 'right'}:-20px;display:flex;align-items:center;justify-content:center"><div style="width:18px;height:18px;background:#fff;border-radius:50%"></div></div>`).join('');
    area.appendChild(q);
    let r = { x: dw * 0.1, y: dh * 0.1, w: dw * 0.8, h: dh * 0.8 };
    const MIN = 40;
    const pintar = () => Object.assign(q.style, { left: ox + r.x + 'px', top: oy + r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    pintar();
    let arr = null;
    area.addEventListener('pointerdown', e => { const alvo = e.target.closest('[data-k]'); const k2 = alvo?.dataset.k || (q.contains(e.target) ? 'mover' : null); if (!k2) return; arr = { k: k2, x: e.clientX, y: e.clientY, r: { ...r } }; try { area.setPointerCapture(e.pointerId); } catch { } e.preventDefault(); });
    area.addEventListener('pointermove', e => {
      if (!arr) return;
      const dx = e.clientX - arr.x, dy = e.clientY - arr.y, o = arr.r; const n = { ...o };
      if (arr.k === 'mover') { n.x = Math.min(Math.max(0, o.x + dx), dw - o.w); n.y = Math.min(Math.max(0, o.y + dy), dh - o.h); }
      else {
        if (arr.k.includes('w')) { const x = Math.min(Math.max(0, o.x + dx), o.x + o.w - MIN); n.w = o.w + (o.x - x); n.x = x; }
        if (arr.k.includes('e')) n.w = Math.min(Math.max(MIN, o.w + dx), dw - o.x);
        if (arr.k.includes('n')) { const y = Math.min(Math.max(0, o.y + dy), o.y + o.h - MIN); n.h = o.h + (o.y - y); n.y = y; }
        if (arr.k.includes('s')) n.h = Math.min(Math.max(MIN, o.h + dy), dh - o.y);
      }
      r = n; pintar();
    });
    const soltar = () => { arr = null; };
    area.addEventListener('pointerup', soltar); area.addEventListener('pointercancel', soltar);
    ov.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
      const modo = b.dataset.r; ov.remove();
      if (modo === 'cancelar') { URL.revokeObjectURL(im.src); return ok(null); }
      const c = modo === 'inteira' ? { x: 0, y: 0, w: W, h: H } : { x: r.x / k, y: r.y / k, w: r.w / k, h: r.h / k };
      const z = Math.min(1, 1800 / Math.max(c.w, c.h));
      const out = document.createElement('canvas'); out.width = Math.round(c.w * z); out.height = Math.round(c.h * z);
      out.getContext('2d').drawImage(im, c.x, c.y, c.w, c.h, 0, 0, out.width, out.height);
      out.toBlob(bl => { URL.revokeObjectURL(im.src); ok(bl); }, 'image/jpeg', 0.85);
    });
  })().catch(falha));
}

export async function telaFluig() {
  const { sb, esc } = C;
  const [{ data: lista }, { data: rec }, { data: cfg }] = await Promise.all([
    sb.from('lista_compras').select('*').order('comprado').order('criado_em', { ascending: false }),
    sb.from('fluig_cacas').select('id,criado_em,foto,texto,status,grupos,erro').order('id', { ascending: false }).limit(8),
    sb.from('config').select('valor').eq('chave', 'fluig_import').maybeSingle(),
  ]);
  const itens = lista || [];
  recentes = Array.isArray(rec) ? rec : []; if (recentes.some(r => r.status === 'processando')) vigiar();
  const abertos = itens.filter(i => !i.comprado).length;
  const vinc = vincularA && itens.find(i => i.id === vincularA);
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a>
    <div class="t1" style="margin-top:6px">🔎 Caça Fluig</div><div class="t2">${cfg?.valor ? `${Number(cfg.valor.total).toLocaleString('pt-BR')} produtos da empresa · lista de ${C.R.br(new Date(cfg.valor.em))}` : 'Lista de produtos ainda não importada'}</div></header>
    <div class="chips"><button class="chip ${aba === 'lista' ? 'on' : ''}" data-aba="lista">🛒 Lista de compras${abertos ? ` (${abertos})` : ''}</button><button class="chip ${aba === 'cacar' ? 'on' : ''}" data-aba="cacar">🔎 Caçar Fluig</button></div>
    <div id="fl-corpo"></div><div style="height:16px"></div></div>`;
  C.app.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; if (aba === 'lista') vincularA = null; telaFluig(); });
  const corpo = document.getElementById('fl-corpo');
  if (aba === 'lista') return desenharLista(corpo, itens);
  desenharCacar(corpo, vinc);
}

// ---------- lista de compras ----------
function desenharLista(corpo, itens) {
  const { sb, esc, toast } = C;
  const linha = i => `<div class="item" style="align-items:flex-start;${i.comprado ? 'opacity:.55' : ''}">
      <button class="ck ${i.comprado ? 'on' : ''}" data-ck="${i.id}" title="comprado" style="flex:none">${i.comprado ? '✓' : ''}</button>
      <div class="tx" style="min-width:0"><div class="a" style="${i.comprado ? 'text-decoration:line-through' : ''}">${esc(i.produto || i.texto)}</div>
        <div class="b">${i.codigo ? `<b>Fluig ${esc(i.codigo)}</b>` : '<span style="color:#E09A00">sem Fluig</span>'} · ${esc(String(i.qtd ?? 1).replace('.', ','))} ${esc(i.unidade || 'UN')}${i.obs ? ' · ' + esc(i.obs) : ''}${i.produto && i.texto !== i.produto ? `<br><span class="muted">pedido: ${esc(i.texto)}</span>` : ''}</div>
        <div style="display:flex;gap:14px;margin-top:4px">${!i.codigo && !i.comprado ? `<button class="link" data-proc="${i.id}" style="font-size:13px">🔎 procurar Fluig</button>` : ''}${i.codigo ? `<button class="link" data-copia="${esc(i.codigo)}" style="font-size:13px">copiar nº</button>` : ''}<button class="link" data-ed="${i.id}" style="font-size:13px">editar</button><button class="link" data-del="${i.id}" style="font-size:13px;color:var(--red2)">excluir</button></div></div></div>`;
  const ab = itens.filter(i => !i.comprado), feitos = itens.filter(i => i.comprado);
  corpo.innerHTML = `<div class="card"><div class="form" style="padding-bottom:12px">
      <label style="margin-top:0">Anotar rápido (sem Fluig, procura depois)</label>
      <input id="ls-txt" placeholder="ex.: panela de pressão 20 L – cozinha">
      <div style="display:flex;gap:8px;margin-top:8px"><input id="ls-qtd" type="number" inputmode="decimal" value="1" min="0" step="any" style="width:90px"><input id="ls-obs" placeholder="setor / medidas / quem pediu (opcional)" style="flex:1;min-width:0"></div>
      <button class="btn" id="ls-add" style="margin-top:8px">＋ Anotar na lista</button></div></div>
    <div class="cap">A COMPRAR (${ab.length})</div><div class="card">${ab.length ? ab.map(linha).join('') : '<div class="muted" style="padding:12px 16px">Nada pendente.</div>'}</div>
    ${ab.length ? `<div style="display:flex;gap:8px;margin:8px 16px"><button class="btn ghost" id="ls-copiar" style="flex:1">Copiar lista</button>${navigator.share ? '<button class="btn ghost" id="ls-comp" style="flex:1">Compartilhar</button>' : ''}</div>` : ''}
    ${feitos.length ? `<div class="cap">COMPRADOS (${feitos.length})</div><div class="card">${feitos.map(linha).join('')}</div>` : ''}`;
  document.getElementById('ls-add').onclick = async () => {
    const t = document.getElementById('ls-txt').value.trim(); if (!t) return toast('Escreva o item');
    const r = await sb.from('lista_compras').insert({ texto: t, qtd: Number(document.getElementById('ls-qtd').value) || 1, obs: document.getElementById('ls-obs').value.trim() || null });
    if (r.error) return toast(r.error.message); toast('Anotado'); telaFluig();
  };
  corpo.querySelectorAll('[data-ck]').forEach(b => b.onclick = async () => {
    const i = itens.find(x => x.id === +b.dataset.ck);
    await sb.from('lista_compras').update({ comprado: !i.comprado, comprado_em: i.comprado ? null : new Date().toISOString() }).eq('id', i.id); telaFluig();
  });
  corpo.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const i = itens.find(x => x.id === +b.dataset.del); if (!confirm(`Excluir "${i.produto || i.texto}" da lista?`)) return;
    await sb.from('lista_compras').delete().eq('id', i.id); toast('Excluído'); telaFluig();
  });
  corpo.querySelectorAll('[data-ed]').forEach(b => b.onclick = async () => {
    const i = itens.find(x => x.id === +b.dataset.ed);
    const q = prompt('Quantidade:', String(i.qtd ?? 1)); if (q === null) return;
    const o = prompt('Setor / medidas / observação:', i.obs || ''); if (o === null) return;
    await sb.from('lista_compras').update({ qtd: Number(q.replace(',', '.')) || 1, obs: o.trim() || null }).eq('id', i.id); telaFluig();
  });
  corpo.querySelectorAll('[data-proc]').forEach(b => b.onclick = () => { vincularA = +b.dataset.proc; ultimaBusca = itens.find(x => x.id === vincularA).texto; resultado = null; aba = 'cacar'; telaFluig(); });
  corpo.querySelectorAll('[data-copia]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copia).then(() => toast('Nº copiado')));
  const texto = () => 'LISTA DE COMPRAS\n' + ab.map(i => `• ${i.codigo ? i.codigo + ' – ' : '[sem Fluig] '}${i.produto || i.texto} – ${String(i.qtd ?? 1).replace('.', ',')} ${i.unidade || 'UN'}${i.obs ? ' – ' + i.obs : ''}`).join('\n');
  const cp = document.getElementById('ls-copiar'); if (cp) cp.onclick = () => navigator.clipboard.writeText(texto()).then(() => toast('Lista copiada'));
  const sh = document.getElementById('ls-comp'); if (sh) sh.onclick = () => navigator.share({ title: 'Lista de compras', text: texto() }).catch(() => {});
}

// ---------- caçar ----------
function desenharCacar(corpo, vinc) {
  const { sb, esc, toast } = C;
  const cartao = g => (c, i) => `<div class="item" style="align-items:flex-start;${c.bloqueado ? 'opacity:.6;filter:grayscale(1)' : ''}">
      <div style="min-width:26px;font-weight:800;color:var(--mut)">${c.fraco ? '' : i + 1}</div>
      <div class="tx" style="min-width:0"><div class="a">${esc(c.produto)}</div>
        <div class="b"><b>Fluig ${esc(c.codigo)}</b>${c.pn ? ` · PN ${esc(c.pn)}` : ''} · ${esc(c.unidade || '')}${c.bloqueado ? ' · <b>BLOQUEADO</b>' : ''}</div>
        ${c.motivo ? `<div class="b" style="color:var(--navy)">💡 ${esc(c.motivo)}</div>` : ''}
        ${c.obs ? `<div class="b muted" style="font-size:12px">${esc(String(c.obs).slice(0, 260))}</div>` : ''}
        <div style="display:flex;gap:14px;margin-top:4px"><button class="link" data-add="${g}|${esc(c.codigo)}" style="font-size:13px">${vinc ? '✓ é este' : '＋ lista'}</button><button class="link" data-copia="${esc(c.codigo)}" style="font-size:13px">copiar nº</button></div></div></div>`;
    corpo.innerHTML = `${vinc ? `<div class="card" style="border-left:4px solid #E09A00"><div class="item"><div class="tx"><div class="a">Procurando o Fluig de:</div><div class="b">${esc(vinc.texto)}${vinc.obs ? ' · ' + esc(vinc.obs) : ''}</div></div><button class="link" id="fl-sair">cancelar</button></div></div>` : ''}
    <div class="card"><div class="form" style="padding-bottom:12px">
      <label style="margin-top:0">Foto (pode ter vários itens; a IA identifica, mesmo sem etiqueta)</label>
      <div style="display:flex;gap:8px"><label class="btn" style="flex:1;text-align:center;color:#fff">📷 Câmera<input type="file" id="fl-cam" accept="image/*" capture="environment" style="display:none"></label><label class="btn ghost" style="flex:1;text-align:center">🖼 Galeria<input type="file" id="fl-gal" accept="image/*" style="display:none"></label></div>
      <label>Ou escreva</label>
      <div style="display:flex;gap:8px"><input id="fl-q" value="${esc(ultimaBusca)}" placeholder="ex.: bateria 12v bote, nicopress 1/8" style="flex:1;min-width:0"><button class="btn" id="fl-buscar">Buscar</button></div>
      <button class="link" id="fl-ia" style="margin-top:6px">🤖 Não sei o nome — caçar com IA pelo texto</button>
      <div id="fl-log" class="muted"></div></div></div>
    ${recentes.length ? `<div class="cap">ÚLTIMAS CAÇADAS <span class="muted" style="font-weight:400;text-transform:none">· pode sair da tela, a busca continua</span></div><div class="card">${recentes.map(r => { const g = r.grupos || []; const nome = g.map(x => x.identificacao?.o_que_e).filter(Boolean).map(t => String(t).split(/[,.(]/)[0]).join(' · ') || r.texto || 'foto'; return `<button class="item" data-cac="${r.id}" style="width:100%;text-align:left;background:${resultado?.id === r.id ? '#EEF3FA' : 'none'};border:0;font:inherit;color:inherit"><span style="font-size:18px">${r.status === 'processando' ? '⏳' : r.status === 'erro' ? '⚠️' : r.foto ? '📷' : '🔤'}</span><div class="tx" style="min-width:0"><div class="a" style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.status === 'processando' ? 'A IA está caçando… (uns 20–40 s)' : nome)}</div><div class="b">${new Date(r.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${g.length > 1 ? ` · ${g.length} objetos` : ''}${r.status === 'erro' ? ' · toque para tentar de novo' : ''}</div></div></button>`; }).join('')}</div>` : ''}
    <div id="fl-res"></div>${(resultado?.grupos || []).map((gr, g) => { const id = gr.identificacao, n = resultado.grupos.length; return `
      ${id ? `<div class="cap">${n > 1 ? `OBJETO ${g + 1} DE ${n}` : 'O QUE A IA VIU'}</div><div class="card"><div class="item" style="align-items:flex-start">${resultado.fotoUrl ? `<img src="${resultado.fotoUrl}" style="width:56px;height:56px;object-fit:cover;border-radius:8px;flex:none">` : '<span style="font-size:22px">🤖</span>'}<div class="tx"><div class="a">${esc(id.o_que_e || '')}</div><div class="b">${esc((id.nomes || []).slice(0, 3).join(' · '))}${id.medidas ? '<br>' + esc(String(id.medidas).slice(0, 160)) : ''}${id.pn ? '<br>PN ' + esc(String(id.pn).slice(0, 80)) : ''}</div></div></div></div>` : ''}
      <div class="cap" style="margin-top:4px">${gr.itens.length ? 'Fluig · do mais provável ao menos provável' : 'Nada encontrado na lista'}</div><div class="card">${gr.itens.map(cartao(g)).join('') || '<div class="muted" style="padding:12px 16px">Tente outra foto (mais perto, com a etiqueta) ou outro nome.</div>'}</div>`; }).join('')}`;
  const log = m => { document.getElementById('fl-log').textContent = m; };
  const sair = document.getElementById('fl-sair'); if (sair) sair.onclick = () => { vincularA = null; aba = 'lista'; telaFluig(); };
  const mostrar = r => { resultado = r; const y = C.app.scrollTop; telaFluig().then(() => C.app.scrollTo(0, y)); };
  const buscar = async () => {
    const q = document.getElementById('fl-q').value.trim(); ultimaBusca = q; if (q.length < 2) return;
    log('Buscando…');
    const { data, error } = await sb.rpc('buscar_fluig', { q, lim: 40 });
    if (error) return log(error.message);
    mostrar({ grupos: [{ identificacao: null, itens: data || [] }] });
  };
  const comIA = async (foto, fotoUrl) => {
    log('Enviando para a IA…'); ultimaBusca = foto ? ultimaBusca : document.getElementById('fl-q').value.trim();
    const { data, error } = await sb.functions.invoke('caca-fluig', { body: foto ? { foto } : { texto: document.getElementById('fl-q').value.trim() } });
    if (error || data?.erro) { let m = data?.erro; try { m ||= (await error.context.json()).erro; } catch { } return log('Erro: ' + (m || error.message)); }
    recentes.unshift({ id: data.id, criado_em: new Date().toISOString(), foto, texto: foto ? null : ultimaBusca, status: 'processando' });
    resultado = null; vigiar(); telaFluig();
  };
  const foto = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      log('Abrindo a foto…');
      const leve = await recortar(f); ev.target.value = '';
      if (!leve) return log('');
      log('Enviando a foto…');
      const cam = `${PASTA}/${Date.now().toString(36)}.jpg`;
      const up = await sb.storage.from('certificados').upload(cam, leve, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      await comIA(cam, URL.createObjectURL(leve));
    } catch (e) { log('Erro: ' + (e.message || e)); }
  };
  document.getElementById('fl-cam').onchange = foto;
  document.getElementById('fl-gal').onchange = foto;
  document.getElementById('fl-buscar').onclick = buscar;
  document.getElementById('fl-q').onkeydown = e => { if (e.key === 'Enter') buscar(); };
  document.getElementById('fl-ia').onclick = () => { if (document.getElementById('fl-q').value.trim().length < 2) return toast('Escreva o que é'); comIA(null, null); };
  corpo.querySelectorAll('[data-cac]').forEach(b => b.onclick = async () => { const r = recentes.find(x => x.id === +b.dataset.cac); if (r.status === 'erro') { if (!confirm('Tentar de novo esta caçada?')) return; return r.foto ? comIA(r.foto, null) : (document.getElementById('fl-q').value = r.texto || '', comIA(null, null)); } if (r.status !== 'pronto') return; await abrirCacada(r); await telaFluig(); document.getElementById('fl-res')?.scrollIntoView(); });
  corpo.querySelectorAll('[data-copia]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copia).then(() => toast('Nº copiado')));
  corpo.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
    const [g, cod] = b.dataset.add.split('|'); const gr = resultado.grupos[+g];
    const c = gr.itens.find(x => x.codigo === cod);
    if (vinc) {
      const r = await sb.from('lista_compras').update({ codigo: c.codigo, produto: c.produto, unidade: c.unidade }).eq('id', vinc.id);
      if (r.error) return toast(r.error.message);
      toast('Fluig ligado ao item'); vincularA = null; resultado = null; aba = 'lista'; return telaFluig();
    }
    const q = prompt(`Quantidade (${c.unidade || 'UN'}):`, '1'); if (q === null) return;
    const o = prompt('Setor / observação (opcional):', '');
    const r = await sb.from('lista_compras').insert({ texto: gr.identificacao?.o_que_e || ultimaBusca || c.produto, codigo: c.codigo, produto: c.produto, unidade: c.unidade, qtd: Number(q.replace(',', '.')) || 1, obs: o?.trim() || null, foto: resultado.foto || null });
    if (r.error) return toast(r.error.message); toast('Na lista de compras');
  });
}
