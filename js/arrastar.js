// Arrastar e soltar arquivos do PC em qualquer tela que tenha botão de anexar.
// Solta em cima do botão (ou do cartão dele) → o arquivo vai para aquele botão, como se tivesse escolhido.
// Solta em outro lugar da tela → vai para o único botão que aceita aquele tipo de arquivo; se houver mais de um, pede para soltar em cima.
const visivel = el => !!(el.closest('label, .drop, .card, .form') || el).getClientRects().length && !el.disabled;
const camera = i => i.hasAttribute('capture');

function aceita(inp, f) {
  const ac = (inp.accept || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!ac.length) return true;
  const nome = f.name.toLowerCase(), tipo = (f.type || '').toLowerCase();
  return ac.some(a => a.startsWith('.') ? nome.endsWith(a) : a.endsWith('/*') ? tipo.startsWith(a.slice(0, -1)) : tipo === a);
}
function entradas(raiz) {
  const ov = [...document.querySelectorAll('.visor')].filter(v => v.getClientRects().length).pop();   // com o scanner aberto, só ele
  return [...(ov || raiz).querySelectorAll('input[type=file]')].filter(visivel);
}
// Do ponto onde soltou, sobe até o primeiro bloco que tenha botão de arquivo
function alvos(el, arqs) {
  for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
    const l = [...n.querySelectorAll('input[type=file]')].filter(visivel);
    if (l.length) return l;
  }
  return entradas(document);
}
function escolher(el, arqs) {
  const serve = i => arqs.some(f => aceita(i, f));
  let l = alvos(el, arqs).filter(serve);
  if (!l.length) l = entradas(document).filter(serve);   // o bloco onde soltou não aceita: procura na tela toda
  if (l.length > 1) { const s = l.filter(i => !camera(i)); if (s.length) l = s; }   // Câmera e Galeria: vai para a galeria
  return l;
}
function marcar(on) { document.body.classList.toggle('arrastando', on); }

export function initArrastar(toast) {
  let saida;
  const temArquivo = e => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragover', e => {
    if (!temArquivo(e)) return;
    e.preventDefault(); clearTimeout(saida); marcar(true);
    document.querySelectorAll('.arr-alvo').forEach(x => x.classList.remove('arr-alvo'));
    const l = alvos(e.target, []);
    if (l.length === 1 || e.target.closest('label')) (l[0].closest('label, .drop, .card') || l[0]).classList.add('arr-alvo');
  });
  document.addEventListener('dragleave', () => { clearTimeout(saida); saida = setTimeout(() => { marcar(false); document.querySelectorAll('.arr-alvo').forEach(x => x.classList.remove('arr-alvo')); }, 120); });
  document.addEventListener('drop', e => {
    marcar(false); document.querySelectorAll('.arr-alvo').forEach(x => x.classList.remove('arr-alvo'));
    if (!temArquivo(e)) return;
    if (e.defaultPrevented) return;           // a área própria (ex.: certificados) já tratou
    e.preventDefault();                       // nunca deixa o navegador abrir o arquivo no lugar do app
    const arqs = [...e.dataTransfer.files]; if (!arqs.length) return;
    const lab = e.target.closest('label'); const noBotao = lab && lab.querySelector('input[type=file]');
    const l = noBotao ? [noBotao] : escolher(e.target, arqs);
    if (!l.length) return toast(entradas(document).length ? 'Esse tipo de arquivo não serve aqui' : 'Nesta tela não há onde anexar arquivo');
    if (l.length > 1) return toast('Solte o arquivo em cima do botão certo');
    const inp = l[0], bons = arqs.filter(f => aceita(inp, f));
    if (!bons.length) return toast('Esse tipo de arquivo não serve neste botão');
    const dt = new DataTransfer(); (inp.multiple ? bons : bons.slice(0, 1)).forEach(f => dt.items.add(f));
    inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
    if (!inp.multiple && bons.length > 1) toast('Este botão aceita um arquivo por vez: usei o primeiro');
  });
}
