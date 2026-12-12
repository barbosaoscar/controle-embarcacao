// Computador compartilhado (ex.: PC do passadiço): sai sozinho após 15 min sem uso.
// É uma escolha deste aparelho/navegador — celular e PC pessoal continuam logados.
const CHAVE = 'cmr_compartilhado', ULT = 'cmr_ultimo_uso', LIMITE = 15 * 60e3, AVISO = 60e3;
export const compartilhado = () => { try { return localStorage.getItem(CHAVE) === '1'; } catch { return false; } };
export function setCompartilhado(on) { try { on ? localStorage.setItem(CHAVE, '1') : localStorage.removeItem(CHAVE); marcarUso(); } catch { } }
const ultimo = () => { try { return +localStorage.getItem(ULT) || 0; } catch { return 0; } };
let ultGravado = 0;
function marcarUso() { const t = Date.now(); if (t - ultGravado < 5000) return; ultGravado = t; try { localStorage.setItem(ULT, String(t)); } catch { } fecharAviso(); }
function fecharAviso() { document.getElementById('inat-aviso')?.remove(); }

// Ao abrir o app: se ficou parado mais de 15 min (navegador fechado ou PC dormindo), já sai antes de mostrar
export async function verificarAoAbrir(sb) {
  if (!compartilhado()) return;
  const u = ultimo();
  if (u && Date.now() - u > LIMITE) { const { data } = await sb.auth.getSession(); if (data.session) await sb.auth.signOut(); }
  marcarUso();
}

export function initInatividade(sb, sair, toast) {
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(e => addEventListener(e, () => compartilhado() && marcarUso(), { passive: true, capture: true }));
  const checar = async () => {
    if (!compartilhado()) return fecharAviso();
    const { data } = await sb.auth.getSession(); if (!data.session) return fecharAviso();
    const parado = Date.now() - ultimo();
    if (parado >= LIMITE) { fecharAviso(); await sair(); toast('Saiu sozinho: 15 min sem uso neste computador'); return; }
    if (parado >= LIMITE - AVISO && !document.getElementById('inat-aviso')) {
      const b = document.createElement('div'); b.id = 'inat-aviso';
      b.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center';
      b.innerHTML = `<div style="background:#fff;border-radius:16px;padding:20px;max-width:340px;text-align:center"><div style="font-weight:800;font-size:17px">Ainda está aí?</div>
        <div class="muted" style="margin:6px 0 14px">Este computador é compartilhado: o app sai sozinho em <b id="inat-s">60</b> s.</div>
        <button class="btn full" id="inat-ok">Continuar usando</button></div>`;
      document.body.appendChild(b);
      b.querySelector('#inat-ok').onclick = () => { ultGravado = 0; marcarUso(); };
    }
    const s = document.getElementById('inat-s'); if (s) s.textContent = Math.max(0, Math.ceil((LIMITE - parado) / 1000));
  };
  setInterval(checar, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checar(); });
  addEventListener('storage', e => { if (e.key === ULT) fecharAviso(); });   // uso em outra aba conta
}
