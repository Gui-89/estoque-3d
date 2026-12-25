// Contas e textos do Montador de Kits (sem tela nem Firebase, para dar para testar)
import { FAIXAS, taxaShopee, automatico } from './taxas.js';

const r2 = v => Math.round(v*100)/100;

export function taxasDoPreco(preco, cfg){
  return automatico(cfg.modo) ? taxaShopee(preco, cfg.modo) : { perc:cfg.perc || 0, fixa:cfg.fixa || 0 };
}
// Quanto sobra de um preço, já sem comissão, taxa fixa e afiliado
export function liquido(preco, cfg){
  const t = taxasDoPreco(preco, cfg);
  return preco - preco*(t.perc + (cfg.afiliado || 0))/100 - t.fixa;
}
// Logo acima de uma faixa a comissão sobe tanto que um preço menor deixa mais dinheiro
export function semArmadilha(preco, cfg){
  if(!automatico(cfg.modo)) return preco;
  let melhor = preco;
  for(const f of FAIXAS)
    if(f.ate < preco && liquido(f.ate, cfg) >= liquido(melhor, cfg)) melhor = f.ate;
  return melhor;
}
export const precoDoKit = (soma, desconto, cfg) => semArmadilha(r2(soma*(1 - desconto/100)), cfg);

// itens = [{p: produto, q: quantidade}]
export const somaAvulsa = itens => r2(itens.reduce((s,{p,q}) => s + p.precoVenda*q, 0));
export const lucroAvulso = (itens, cfg) => itens.reduce((s,{p,q}) => s + q*(liquido(p.precoVenda, cfg) - p.custoProducao), 0);
export const maiorEmbalagem = itens => Math.max(0, ...itens.map(({p}) => Number(p.calcData?.embalagem) || 0));
// Custo do kit: troca a embalagem de cada peça por uma única embalagem
export function custoKit(itens, embalagem){
  return r2(itens.reduce((s,{p,q}) => {
    const d = p.calcData || {};
    return s + q*Math.max(0, p.custoProducao - (Number(d.embalagem) || 0)*(1 + (Number(d.perda) || 0)/100));
  }, 0) + embalagem);
}

const qtdPecas = itens => itens.reduce((s,i) => s + i.q, 0);
export function titulo(itens){
  const nomes = itens.map(({p,q}) => (q > 1 ? `${q}x ` : '') + p.nome).join(' + ');
  const t = `Kit ${qtdPecas(itens)} peças: ${nomes} - Impressão 3D`;
  return t.length <= 100 ? t : t.slice(0,97).trimEnd() + '...';
}
// extra(p) devolve { medidas, material, cores } do produto
export function descricao(itens, extra, prazo){
  const linhas = itens.map(({p,q}) => {
    const x = extra(p);
    const det = [x.medidas && `${x.medidas.join(' x ')} mm`, x.material && `material ${x.material}`, x.cores && `cor ${x.cores}`].filter(Boolean).join(', ');
    return `• ${q}x ${p.nome}${det ? ` (${det})` : ''}`;
  });
  return [
    `Kit com ${qtdPecas(itens)} peças feitas em impressão 3D.`, '',
    'O QUE VEM NO KIT', ...linhas, '',
    'BOM SABER',
    '• Pequenas linhas de camada são características da impressão 3D.',
    '• A cor pode variar um pouco conforme a tela.',
    `• Prazo de preparo: ${prazo} dia(s) útil(eis).`,
    '• Ficou com alguma dúvida? Chame no chat.', '',
    'GLM Universe'
  ].join('\n');
}
// Produto para salvar no estoque, no mesmo formato da aba Precificar
export function produtoDoKit(itens, { nome, desc, preco, custo, embalagem, cfg }){
  const receita = new Map();
  const d = { tempo:0, mao:0, outros:0, manut:0 };
  itens.forEach(({p,q}) => {
    (p.receita || []).forEach(r => {
      const a = receita.get(r.filId) || { ...r, gramas:0 };
      a.gramas = r2(a.gramas + r.gramas*q); receita.set(r.filId, a);
    });
    for(const k of Object.keys(d)) d[k] = r2(d[k] + q*(Number(p.calcData?.[k]) || (k === 'tempo' ? parseFloat(p.tempo) || 0 : 0)));
  });
  const base = itens[0].p.calcData || {}, t = taxasDoPreco(preco, cfg);
  const lucro = liquido(preco, cfg) - custo, lista = [...receita.values()];
  return {
    nome, desc, unidade:'g', receita:lista, gasto:r2(lista.reduce((s,r) => s + r.gramas, 0)),
    tempo:d.tempo > 0 ? `${d.tempo}h` : '—', precoVenda:preco, custoProducao:custo,
    margemLucro:custo > 0 ? Math.round((lucro/custo)*100) : 0, margemReal:preco > 0 ? Number((lucro/preco*100).toFixed(1)) : 0,
    calcData:{ ...d, potencia:base.potencia || 0, energia:base.energia || 0.97, perda:base.perda || 0, maquina:base.maquina || 2000, vida:base.vida || 5000,
      embalagem, margem:custo > 0 ? Math.round((lucro/custo)*100) : 0, taxaModo:cfg.modo, taxaPerc:t.perc, taxaFixa:r2(t.fixa) },
    img:itens[0].p.img || '', kit:itens.map(({p,q}) => ({ id:p._id, nome:p.nome, q }))
  };
}
