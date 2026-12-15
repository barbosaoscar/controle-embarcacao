// Cozinha: Rancho (pedidos do embarque) e, em breve, pratos extras e documentos da cozinha.
let C = null;
export function initCozinha(ctx) { C = ctx; }

export function telaCozinha() {
  const { esc } = C;
  const T = (ic, nm, href, sub = '') => `<a class="tile ${href ? '' : 'soon'}" ${href ? `href="${href}"` : ''} data-soon="${href ? '' : nm}"><span class="ic">${ic}</span><span class="nm">${esc(nm)}</span>${sub ? `<span class="muted" style="font-size:11px">${esc(sub)}</span>` : ''}</a>`;
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#mais">‹ Mais</a><div class="t1" style="margin-top:6px">Cozinha</div><div class="t2">Rancho, pratos extras e documentos da cozinha.</div></header>
    <div class="grid4" style="margin-top:12px">${T('🍽️', 'Rancho', '#rancho')}${T('👨‍🍳', 'Pratos extras – cozinheiros')}${T('💰', 'Pratos extras – complemento de budget')}${T('📁', 'Documentos da cozinha')}</div>
    <div class="muted" style="padding:12px 16px">Os itens em cinza ainda vão ser montados — me mande como funcionam que eu crio.</div></div>`;
  C.app.querySelectorAll('.tile.soon').forEach(t => t.onclick = () => C.toast(`${t.dataset.soon}: em breve`));
}

export function telaRancho() {
  const { R, esc } = C, h = R.hoje();
  const lista = C.escalaLista().filter(e => e.fim >= R.addDias(h, -10)).slice(0, 3);
  const blocos = lista.map(e => {
    const os = R.ocorrencias(e).filter(o => o.id === 'rancho1' || o.id === 'rancho2');
    return `<div class="cap">Embarque ${R.br(e.inicio)} a ${R.br(e.fim)}</div><div class="card">${os.map(o => {
      const feito = C.feito(o.chave), d = Math.round((o.data - h) / 864e5);
      const st = feito ? '<span class="pill o">feito</span>' : d < 0 ? '<span class="pill v">atrasado</span>' : d <= 2 ? `<span class="pill a">${d === 0 ? 'hoje' : d === 1 ? 'amanhã' : 'em 2 dias'}</span>` : '';
      return `<div class="item"><div class="tx"><div class="a">${esc(o.titulo)}</div><div class="b">${R.br(o.data)}${o.hora ? ' · até ' + o.hora : ''}</div></div>${st}</div>`;
    }).join('')}</div>`;
  });
  C.app.innerHTML = `<div class="wrap"><header class="hdr"><a class="link" style="color:#fff;padding:0" href="#cozinha">‹ Cozinha</a><div class="t1" style="margin-top:6px">Rancho</div>
    <div class="t2">1º pedido: 7 dias antes do embarque. Complemento: 2ª sexta do embarque, até 16h. O app avisa no celular de 2 dias antes até você marcar como feito.</div></header>
    ${blocos.join('')}<div style="padding:12px 14px"><a class="btn ghost full" href="#rotinas">Marcar nas Rotinas</a></div></div>`;
}
