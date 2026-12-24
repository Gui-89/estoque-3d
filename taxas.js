// Comissão da Shopee por faixa de preço. Se a Shopee mudar, altere só esta tabela.
// Fixo até R$ 79,99: R$ 4,50 desde 01/10/2026 (Central do Vendedor). Demais valores: conferir no painel.
export const FAIXAS = [
  { ate:79.99,    perc:20, fixa:4.5 },
  { ate:99.99,    perc:14, fixa:16 },
  { ate:199.99,   perc:14, fixa:20 },
  { ate:Infinity, perc:14, fixa:26 }
];
const EXTRA_CPF = 3; // CPF com mais de 450 pedidos em 90 dias

export const automatico = modo => modo === 'shopee' || modo === 'shopee-alto';

// Taxas da Shopee para um preço de venda
export function taxaShopee(preco, modo = 'shopee'){
  const f = FAIXAS.find(x => preco < x.ate + 0.005);
  // Item muito barato: o fixo não passa de metade do preço
  return { perc:f.perc, fixa:Math.min(f.fixa, preco/2) + (modo === 'shopee-alto' ? EXTRA_CPF : 0) };
}

const acima = v => Math.ceil(v*100 - 1e-6)/100;

// Menor preço em que sobra "alvo" depois das taxas
export function precoPara(alvo, modo, perc = 0, fixa = 0){
  if(!automatico(modo)) return acima((alvo + fixa) / (perc < 100 ? 1 - perc/100 : 1));
  const extra = modo === 'shopee-alto' ? EXTRA_CPF : 0;
  const barato = (alvo + extra) / (1 - FAIXAS[0].perc/100 - 0.5);
  if(barato < FAIXAS[0].fixa*2) return acima(barato);
  let de = FAIXAS[0].fixa*2;
  for(const f of FAIXAS){
    const p = acima(Math.max(de, (alvo + f.fixa + extra) / (1 - f.perc/100)));
    if(p <= f.ate) return p;
    de = Math.round((f.ate + 0.01)*100)/100;
  }
}
