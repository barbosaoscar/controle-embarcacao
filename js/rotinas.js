// Escala 28x28 e rotinas do Imediato
export const DIA = 86400000;

export function d(s) { // 'YYYY-MM-DD' -> Date (meia-noite local)
  const [y, m, dd] = s.split('-').map(Number);
  return new Date(y, m - 1, dd);
}
export function iso(dt) {
  const y = dt.getFullYear(), m = String(dt.getMonth() + 1).padStart(2, '0'), dd = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
export function br(dt, ano = true) {
  const s = String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0');
  return ano ? s + '/' + dt.getFullYear() : s;
}
export function addDias(dt, n) { const x = new Date(dt); x.setDate(x.getDate() + n); return x; }
export function addMeses(dt, n) { const x = new Date(dt), dia = x.getDate(); x.setDate(1); x.setMonth(x.getMonth() + n); x.setDate(Math.min(dia, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; }
// próxima data de cada rotina periódica (config "periodicas": { id: 'AAAA-MM-DD' }); sem registro, vale a data-base
let PROXIMAS = {};
export function definirProximas(o) { PROXIMAS = o || {}; }
export const proximaDe = r => d(PROXIMAS[r.id] || r.base);
export function hoje() { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); }
export function difDias(a, b) { return Math.round((d(iso(b)) - d(iso(a))) / DIA); }
export const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// ---------- Escala ----------
// cfg: {ancora_embarque, dias_bordo, dias_folga}; ajustes: [{inicio, fim}]
export function embarques(cfg, ajustes = [], de, ate) {
  const ciclo = cfg.dias_bordo + cfg.dias_folga;
  const ancora = d(cfg.ancora_embarque);
  const lista = [];
  const k0 = Math.floor((de - ancora) / DIA / ciclo) - 1;
  const k1 = Math.ceil((ate - ancora) / DIA / ciclo) + 1;
  for (let k = k0; k <= k1; k++) {
    const ini = addDias(ancora, k * ciclo);
    lista.push({ inicio: ini, fim: addDias(ini, cfg.dias_bordo) });
  }
  // ajustes manuais substituem o embarque previsto que se sobrepõe
  for (const a of ajustes) {
    const ai = d(a.inicio), af = d(a.fim);
    const i = lista.findIndex(e => Math.abs(difDias(e.inicio, ai)) <= 7);
    const novo = { inicio: ai, fim: af, ajustado: true, obs: a.obs || '' };
    if (i >= 0) lista[i] = novo; else lista.push(novo);
  }
  return lista.sort((a, b) => a.inicio - b.inicio);
}

export function estadoDia(dia, lista) {
  for (const e of lista) {
    if (dia >= e.inicio && dia <= e.fim) return 'bordo';
    if (iso(dia) === iso(addDias(e.inicio, -1))) return 'viagem';
  }
  return 'folga';
}

export function embarqueAtual(lista, ref = hoje()) {
  // embarque em andamento, senão o próximo
  for (const e of lista) if (ref >= addDias(e.inicio, -1) && ref <= e.fim) return { ...e, aBordo: ref >= e.inicio };
  const prox = lista.find(e => e.inicio > ref);
  return prox ? { ...prox, aBordo: false } : null;
}

export function sextasDoEmbarque(e) {
  const s = [];
  for (let x = new Date(e.inicio); x <= e.fim; x = addDias(x, 1)) if (x.getDay() === 5) s.push(new Date(x));
  return s;
}

// ---------- Rotinas ----------
// tipos: inicio | sexta (semanas) | dia_mes (dia, prazo) | fim | mensal_bram | rancho1 | rancho2 | algum | data
export const ROTINAS = [
  // Início do embarque
  { id: 'planilha-cert-navio', titulo: 'Importar planilha da empresa: certificados do barco', tipo: 'inicio', grupo: 'Início do embarque', rota: 'navio' },
  { id: 'planilha-procedimentos', titulo: 'Importar planilha da empresa: procedimentos', tipo: 'inicio', grupo: 'Início do embarque', rota: 'manuais' },
  { id: 'limpeza-tanques', titulo: 'Conferir certificado de limpeza dos tanques (semestral) e programar', tipo: 'inicio', grupo: 'Início do embarque', rota: 'navio' },
  { id: 'recebimentos', titulo: 'Recebimentos do embarque: enviar a DTM e a planilha de pedidos', tipo: 'inicio', grupo: 'Início do embarque', rota: 'recebimentos' },
  { id: 'mensais-outra-turma', titulo: 'Enviar os formulários mensais feitos pela outra turma', tipo: 'inicio', grupo: 'Início do embarque', rota: 'mensais-turma' },
  { id: 'helm', titulo: 'Dar baixa itens HELM', tipo: 'inicio', grupo: 'Início do embarque' },
  { id: 'tbt-anterior', titulo: 'TBT novos procedimentos da turma anterior', tipo: 'inicio', grupo: 'Início do embarque' },
  { id: '2043', titulo: 'Avaliação de Saúde CZA e TAA', codigo: '2043', tipo: 'inicio', grupo: 'Início do embarque' },
  { id: '2071-1', titulo: 'Controle de Recebimento de Produtos Alimentícios', codigo: '2071', tipo: 'inicio', grupo: 'Início do embarque' },
  { id: 'itens-cozinha', titulo: 'Avaliação dos Itens de Cozinha (anexar módulo)', tipo: 'inicio', grupo: 'Início do embarque' },
  { id: 'pasta-cozinha', titulo: 'Adicionar formulários na pasta da cozinha', tipo: 'inicio', grupo: 'Início do embarque' },
  // Semanais (sexta)
  { id: '2085', titulo: 'Saúde do Manipulador de Alimentos', codigo: '2085', tipo: 'sexta', semanas: [1, 2, 3, 4], form: true },
  { id: '4425', titulo: 'Inspeção dos Camarotes e Compartimentos', codigo: '4425', tipo: 'sexta', semanas: [1, 2, 3, 4], form: true },
  { id: '6302', titulo: 'Rotinas do Serviço de Alimentação', codigo: '6302', tipo: 'sexta', semanas: [1, 2, 3, 4], form: true },
  { id: '1791', titulo: 'Peação e Elevação de Carga', codigo: '1791', tipo: 'sexta', semanas: [1, 2, 3, 4], form: true },
  { id: 'pragas', titulo: 'Controle de Pragas e Vetores', tipo: 'sexta', semanas: [1, 3] },
  { id: 'bodi', titulo: 'Atualizar o BODI', tipo: 'sexta', semanas: [1, 2, 3, 4], link: 'bodi' },
  { id: 'helm-sexta', titulo: 'Dar baixa itens HELM', tipo: 'sexta', semanas: [1, 2, 3, 4, 5] },
  { id: 'descarte', titulo: 'Solicitar descarte de resíduos no Fluig', tipo: 'sexta', semanas: [2] },
  { id: 'pratos-extras', titulo: 'Pratos extras', tipo: 'sexta', semanas: [2] },
  { id: 'gsstb', titulo: 'GSSTB', tipo: 'sexta', semanas: [3] },
  { id: 'email-cert', titulo: 'E-mail com certificados a vencer', tipo: 'segunda_fim', rota: 'navio' },   // segunda-feira da semana do desembarque
  { id: '2071-2', titulo: 'Recebimento de Produtos (2º rancho)', codigo: '2071', tipo: 'sexta', semanas: [3] },
  // Rancho
  { id: 'rancho1', titulo: '1º pedido de rancho', tipo: 'rancho1' },
  { id: 'rancho2', titulo: 'Complemento de rancho (até 16h)', tipo: 'rancho2' },
  // Mensais Petrobras e fechamento
  { id: 'pb-agua', titulo: 'Petrobras – água (e-mail)', tipo: 'dia_mes', dia: 26, grupo: 'Docs mensais Petrobras' },
  { id: 'pb-diesel', titulo: 'Petrobras – diesel (e-mail)', tipo: 'dia_mes', dia: 26, grupo: 'Docs mensais Petrobras' },
  { id: 'balanco', titulo: 'Balanço Hídrico (Drive) – até dia 03', tipo: 'dia_mes', dia: 1, grupo: 'Fechamento do mês' },
  { id: 'ibama', titulo: 'IBAMA (Drive) – até dia 03', tipo: 'dia_mes', dia: 1, grupo: 'Fechamento do mês' },
  { id: 'odm', titulo: 'Controle Mensal ODM (Unisea)', tipo: 'dia_mes', dia: 1, grupo: 'Fechamento do mês' },
  { id: 'nr12', titulo: 'Gestão de NR-12 (formulário Petrobras) – até dia 05', tipo: 'dia_mes', dia: 1, ate: 5, grupo: 'Fechamento do mês', rota: 'nr12' },
  // Formulários mensais (BRAM): o dia em que foi realizado fica guardado (vai para o formulário e a passagem de serviço)
  { id: 'bram-epi', titulo: 'Formulário mensal – Inspeção Mensal de EPI', tipo: 'mensal_bram' },
  { id: 'bram-cabo-guindaste', titulo: 'Formulário mensal – Cabo de Aço do Guindaste (1274)', codigo: '1274', tipo: 'mensal_bram' },
  { id: 'bram-cabo-turco', titulo: 'Formulário mensal – Cabo de Aço do Turco do Bote (1274)', codigo: '1274', tipo: 'mensal_bram' },
  { id: 'bram-inv-ferramentas', titulo: 'Formulário mensal – Inventário de Ferramentas Manuais', tipo: 'mensal_bram' },
  { id: 'bram-ferramentas', titulo: 'Formulário mensal – Verificação Mensal de Ferramentas e Equip. Manuais', tipo: 'mensal_bram' },
  { id: 'bram-amarracao', titulo: 'Formulário mensal – Cabos de Amarração e Reboque de Emergência', tipo: 'mensal_bram' },
  { id: 'bram-queda', titulo: 'Formulário mensal – Inspeção de Queda de Objetos', tipo: 'mensal_bram' },
  { id: 'bram-quimicos', titulo: 'Formulário mensal – Inventário do Paiol Químico (tintas e produtos químicos)', tipo: 'mensal_bram' },
  // Treinamentos mensais: mesma regra de mês (prazo no fim do mês ou no desembarque); pergunta a data e se o bote desceu
  { id: 'treino-bote', titulo: 'Treinamento mensal do bote de resgate', tipo: 'mensal_bram', grupo: 'Treinamentos mensais', bote: true },
  // Final do embarque (véspera do desembarque)
  { id: 'passagem', titulo: 'Passagem de serviço', tipo: 'fim', grupo: 'Final do embarque', rota: 'passagem' },
  { id: 'tbt-embarque', titulo: 'TBT dos procedimentos atualizados no embarque', tipo: 'segunda_fim', grupo: 'Final do embarque', rota: 'manuais' },   // segunda-feira da semana do desembarque
  { id: 'pratos-coz', titulo: 'Lançar pratos extras – cozinheiros', tipo: 'fim', grupo: 'Final do embarque' },
  { id: 'pratos-reemb', titulo: 'Lançar pratos extras para reembolso', tipo: 'fim', grupo: 'Final do embarque' },
  { id: 'email-procedimentos', titulo: 'E-mail dos procedimentos revisados no embarque', tipo: 'fim', grupo: 'Final do embarque', rota: 'encerrar' },
  { id: 'email-cert-navio', titulo: 'E-mail dos certificados do barco a vencer', tipo: 'fim', grupo: 'Final do embarque', rota: 'encerrar' },
  { id: 'pob', titulo: 'POB final do embarque no Drive', tipo: 'fim', grupo: 'Final do embarque', link: 'pob' },
  { id: 'budget', titulo: 'Solicitar reembolso do budget p/ próxima turma', tipo: 'fim', grupo: 'Final do embarque' },
  { id: 'lvs-cozinha', titulo: 'LVs da cozinha', tipo: 'fim', grupo: 'Final do embarque' },
  { id: 'grb-final', titulo: 'Lançar últimos descartes no GRB', tipo: 'fim', grupo: 'Final do embarque' },
  { id: 'certificate', titulo: 'Módulo Certificate (datas das visitas)', tipo: 'fim', grupo: 'Final do embarque' },
  { id: 'indice-cert', titulo: 'Gerar e imprimir o Índice da Pasta de Certificados', tipo: 'fim', grupo: 'Final do embarque', rota: 'navio' },
  { id: 'ibama-final', titulo: 'Atualizar planilhas IBAMA', tipo: 'fim', grupo: 'Final do embarque' },
  // Algum dia do embarque
  { id: 'bbs', titulo: 'BBS – monitorar', tipo: 'algum', rota: 'bbs' },
  { id: 'epis', titulo: 'Planilha de EPIs fornecidos', tipo: 'algum' },
  { id: 'enfermaria', titulo: 'Enfermaria (conferência + Fluig)', tipo: 'algum' },
  { id: 'manut-mnc', titulo: 'Verificar manutenções para os MNC', tipo: 'algum' },
  // Periódicas com data
  // Periódicas: a próxima data conta a partir do dia em que foi feita (Ajustável no próprio item: "alterar data")
  { id: 'fit-test', titulo: 'Fit Test (anual)', tipo: 'periodica', meses: 12, base: '2027-04-14' },   // turma B: feito 14/04/2026
  { id: 'lub-cabos', titulo: 'Lubrificação dos cabos de aço (semestral)', tipo: 'periodica', meses: 6, base: '2026-11-25' },
  { id: 'lub-graxeiras', titulo: 'Lubrificação das graxeiras (mensal)', tipo: 'periodica', meses: 1, base: '2026-12-09' },
];

// Gera as ocorrências de rotinas para um embarque
export function ocorrencias(e) {
  const occ = [];
  const sextas = sextasDoEmbarque(e);
  const vespera = addDias(e.fim, -1);
  const push = (r, data, extra = {}) => occ.push({ ...r, data, chave: r.id + '@' + iso(data), ...extra });
  for (const r of ROTINAS) {
    switch (r.tipo) {
      case 'inicio': push(r, e.inicio); break;
      case 'sexta': sextas.forEach((s, i) => { if (r.semanas.includes(i + 1)) push(r, s, { semana: i + 1, totalSemanas: sextas.length }); }); break;
      case 'rancho1': { const q = addDias(e.inicio, -7); push(r, q, { lembreteVespera: true }); break; }
      case 'rancho2': if (sextas[1]) push(r, sextas[1], { lembreteVespera: true, hora: '16h' }); break;
      case 'dia_mes':
        if (r.ate) {   // janela (ex.: dia 1 a 5): aparece no 1º dia da janela que cair no embarque
          const vistos = new Set();
          for (let x = new Date(e.inicio); x <= e.fim; x = addDias(x, 1)) { const k = x.getFullYear() * 12 + x.getMonth(); if (x.getDate() >= r.dia && x.getDate() <= r.ate && !vistos.has(k)) { vistos.add(k); push(r, new Date(x)); } }
        } else for (let x = new Date(e.inicio); x <= e.fim; x = addDias(x, 1)) if (x.getDate() === r.dia) push(r, new Date(x));
        break;
      case 'mensal_bram': {
        // uma vez por mês-calendário tocado pelo embarque; prazo: fim do mês ou desembarque
        const meses = new Set();
        for (let x = new Date(e.inicio); x <= e.fim; x = addDias(x, 1)) meses.add(x.getFullYear() + '-' + x.getMonth());
        for (const m of meses) {
          const [y, mo] = m.split('-').map(Number);
          const ultimo = new Date(y, mo + 1, 0);
          const prazo = ultimo < e.fim ? ultimo : vespera;
          push(r, prazo, { mensal: MESES[mo], grupo: r.grupo || 'Formulários mensais', bote: !!r.bote });
        }
        break;
      }
      case 'fim': push(r, vespera); break;
      case 'segunda_fim': { let x = new Date(e.fim); while (x.getDay() !== 1) x = addDias(x, -1); push(r, x, { grupo: 'Final do embarque' }); break; }
      case 'algum': push(r, vespera, { grupo: 'Algum dia do embarque' }); break;
      case 'data': { const dt = d(r.data); if (dt >= addDias(e.inicio, -1) && dt <= e.fim) push(r, dt); break; }
      case 'periodica': { const dt = proximaDe(r); if (dt <= e.fim) push(r, dt, { periodica: true, grupo: 'Periódicas' }); break; }   // atrasada continua aparecendo
    }
  }
  return occ.sort((a, b) => a.data - b.data);
}

export function diasParaDesembarque(e, ref = hoje()) { return difDias(ref, e.fim); }
export function diaDoEmbarque(e, ref = hoje()) { return difDias(e.inicio, ref) + 1; }

// Mensal BRAM: o mês que fica com a outra turma (Turma A)
export function chaveMes(dt) { return iso(new Date(dt.getFullYear(), dt.getMonth(), 1)); }
export function aplicarFeitos(occ, feitos) {
  for (const o of occ) {
    o.feito = feitos.has(o.chave);
    if (o.mensal && feitos.has('turmaA-bram@' + chaveMes(o.data))) { o.feito = true; o.turmaA = true; }
  }
  return occ;
}
