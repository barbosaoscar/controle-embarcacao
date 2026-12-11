// Datas de embandeiramento da Marinha Mercante (NORMAM-112/DPC, Cap. 5 — antiga NORMAM-22).
// Grande gala e Efemérides: bandeiras do Código Internacional de Sinais (CIS) em arco + Bandeira Nacional nos topes.
// Pequena gala: Bandeira Nacional também nos topes dos mastros. Funeral: Bandeira Nacional a meia-adriça.

const COMO = {
  grande: 'Bandeiras do CIS em arco + Bandeira Nacional nos topes dos mastros',
  efemeride: 'Bandeiras do CIS em arco + Bandeira Nacional nos topes dos mastros',
  pequena: 'Bandeira Nacional também nos topes dos mastros',
  funeral: 'Bandeira Nacional a meia-adriça',
};
const TIPO = { grande: 'Grande gala', pequena: 'Pequena gala', efemeride: 'Efeméride da Marinha Mercante', funeral: 'Em funeral' };

const FIXAS = [
  ['01-01', 'pequena', 'Confraternização Universal'],
  ['04-21', 'pequena', 'Tiradentes'],
  ['05-01', 'pequena', 'Dia do Trabalho'],
  ['06-25', 'efemeride', 'Dia Internacional do Marítimo'],
  ['09-07', 'grande', 'Independência do Brasil'],
  ['11-02', 'funeral', 'Finados'],
  ['11-15', 'grande', 'Proclamação da República'],
  ['11-19', 'pequena', 'Dia da Bandeira'],
  ['12-25', 'pequena', 'Natal'],
  ['12-28', 'efemeride', 'Dia da Marinha Mercante'],
];

// Dia Marítimo Mundial: a IMO define a data todo ano (normalmente a última quinta-feira de setembro) e a DPC divulga.
function diaMaritimoMundial(ano, cfg) {
  const fixado = cfg?.[String(ano)];
  if (fixado) return fixado;
  const d = new Date(ano, 8, 30);
  while (d.getDay() !== 4) d.setDate(d.getDate() - 1);
  return `${ano}-09-${String(d.getDate()).padStart(2, '0')}`;
}

// lista do ano: [{ iso, tipo, tipoNome, nome, como, confirmar }]
export function embandeiramentos(ano, cfg) {
  const l = FIXAS.map(([md, tipo, nome]) => ({ iso: `${ano}-${md}`, tipo, nome }));
  l.push({ iso: diaMaritimoMundial(ano, cfg), tipo: 'efemeride', nome: 'Dia Marítimo Mundial', confirmar: !cfg?.[String(ano)] });
  return l.map(x => ({ ...x, tipoNome: TIPO[x.tipo], como: COMO[x.tipo] })).sort((a, b) => a.iso.localeCompare(b.iso));
}

export function embandeiramentosEntre(de, ate, cfg) {
  const anos = new Set([de.slice(0, 4), ate.slice(0, 4)]);
  return [...anos].flatMap(a => embandeiramentos(+a, cfg)).filter(x => x.iso >= de && x.iso <= ate);
}
