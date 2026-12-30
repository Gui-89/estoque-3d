// Custo de uma peça: a MESMA conta da Calculadora do estoque, para Radar e Print Scout darem o mesmo lucro.
// Sem tela e sem Firebase, para dar para testar.
// Calculadora: material + energia + depreciação + embalagem + mão de obra + outros + manutenção, mais a perda (%).

export const PADRAO = {
  precoKg: 0,      // 0 = usar a média dos carretéis cadastrados
  kwh: 0.97,       // R$ por kWh (mesmo valor inicial da Calculadora)
  potenciaW: 150,  // consumo médio da impressora em watts: ajuste para a sua
  maquina: 2000,   // R$ da impressora (mesmo valor inicial da Calculadora)
  vidaH: 5000,     // horas de vida útil (mesmo valor inicial da Calculadora)
  embalagem: 0,    // R$ por peça
  mao: 0,          // R$ por peça
  outros: 0,       // R$ por peça
  manut: 0,        // R$ por peça
  perdaPct: 0      // % de perda sobre o custo
};

const CAMPOS = Object.keys(PADRAO);
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');

// Junta o que foi salvo com os valores iniciais; campo vazio ou inválido volta ao inicial
export function configurar(salvo = {}){
  const c = {};
  for(const k of CAMPOS){
    const v = salvo?.[k];
    const n = v === '' || v === null || v === undefined ? NaN : Number(v);
    c[k] = Number.isFinite(n) && n >= 0 ? n : PADRAO[k];
  }
  if(!(c.vidaH > 0)) c.vidaH = PADRAO.vidaH;
  return c;
}

// Preço médio do kg nos carretéis cadastrados (do mesmo tipo, se o tipo for conhecido)
export function precoMedioKg(filamentos = [], tipo = ''){
  const lista = (filamentos || []).filter(f => Number(f.precoKg) > 0 && (!tipo || !f.tipo || norm(f.tipo) === norm(tipo)));
  return lista.length ? lista.reduce((s,f) => s + Number(f.precoKg), 0)/lista.length : 0;
}

export const precoKgDe = (c, filamentos, tipo) => c.precoKg > 0 ? c.precoKg : precoMedioKg(filamentos, tipo);

// Custo de produzir UMA peça
export function custoPeca({ gramas = 0, horas = 0, tipo = '' } = {}, c = PADRAO, filamentos = []){
  const g = Math.max(0, Number(gramas) || 0), h = Math.max(0, Number(horas) || 0);
  const precoKg = precoKgDe(c, filamentos, tipo);
  const material = g/1000*precoKg;
  const energia = c.potenciaW*h/1000*c.kwh;
  const depreciacao = c.maquina/(c.vidaH || 1)*h;
  const extras = c.embalagem + c.mao + c.outros + c.manut;
  const base = material + energia + depreciacao + extras;
  const perda = base*c.perdaPct/100;
  return { material, energia, depreciacao, extras, perda, total: base + perda, precoKg };
}

// Lucro de vender por "preco" com a taxa do marketplace ({ perc, fixa }). Margem = lucro / preço.
export function lucroPeca(preco, custo, taxa = { perc:0, fixa:0 }){
  const p = Number(preco) || 0;
  const lucro = p*(1 - (taxa.perc || 0)/100) - (taxa.fixa || 0) - custo;
  return { lucro, margem: p > 0 ? lucro/p*100 : null };
}
