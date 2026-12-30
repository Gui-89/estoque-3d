// Regras do Print Scout (sem tela e sem Firebase, para dar para testar).
// A IA só opina sobre o que sabe: se dá para imprimir, gramas, horas, palavras-chave e título.
// Vendas, preço e concorrência vêm do Radar (dados medidos na Shopee); custo e lucro usam a mesma conta da Calculadora.
import { configurar, custoPeca, lucroPeca } from '../custos-regras.js';
import { taxaShopee } from '../taxas.js';
import { ritmo, nota, tipo3d, termoPadrao, parecido } from './radar-regras.js';

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const um = n => Math.round(n*10)/10;
const limite = (v, a, b) => Math.max(a, Math.min(b, v));
const mediana = ord => ord.length % 2 ? ord[(ord.length-1)/2] : (ord[ord.length/2-1] + ord[ord.length/2])/2;

// Média só dos números que existem (null = sem dado, não entra na conta)
export function mediaScores(...valores){
  const v = valores.filter(x => x !== null && x !== undefined && Number.isFinite(Number(x))).map(Number);
  return v.length ? v.reduce((s,x) => s + x, 0)/v.length : 0;
}

// Custo de produzir uma peça + lucro e margem se houver preço de mercado
export function calcularCusto(prod, custosSalvos = {}, filamentos = []){
  const cfg = configurar(custosSalvos);
  const c = custoPeca({ gramas:num(prod.filamento_g), horas:num(prod.tempo_impressao_h), tipo:prod.material }, cfg, filamentos);
  const preco = num(prod.preco_medio) > 0 ? num(prod.preco_medio) : null;
  const l = preco ? lucroPeca(preco, c.total, taxaShopee(preco, 'shopee')) : null;
  return { filamento:c.material, energia:c.energia, maoObra:c.extras, depreciacao:c.depreciacao, total:c.total, precoKg:c.precoKg, preco, lucro:l ? l.lucro : null, margem:l ? l.margem : null };
}

export function veredictoDe({ notaTotal, printab, medido, resumo = '' }){
  const fim = resumo ? ` ${resumo}` : '';
  if(printab < 5) return { veredicto:'EVITAR', motivo_veredicto:`Difícil de imprimir com boa qualidade (viabilidade ${printab.toFixed(1)}/10, estimativa da IA).${fim}` };
  if(notaTotal === null) return { veredicto:'AVALIAR', motivo_veredicto:'Sem dados reais no Radar: adicione o nicho no Radar e espere 7 dias de coleta.' };
  const base = notaTotal >= 65 ? 'PRODUZIR' : notaTotal >= 40 ? 'AVALIAR' : 'EVITAR';
  if(!medido && base === 'PRODUZIR') return { veredicto:'AVALIAR', motivo_veredicto:`Nota ${notaTotal}/100 no Radar, mas o ritmo ainda está sendo medido (precisa de 3 dias).${fim}` };
  return { veredicto:base, motivo_veredicto:`Nota ${notaTotal}/100 no Radar.${fim}` };
}

// Junta as ideias da IA com o que o Radar mediu de verdade
export function enriquecer(produtos, { itens = [], custos = {}, filamentos = [] } = {}){
  const cfg = configurar(custos);
  return (produtos || []).map((p, i) => {
    const prod = { ...p, rank:p.rank || i + 1, plataforma:'Shopee', material:p.material || 'PLA',
      score_printabilidade:um(limite(num(p.score_printabilidade), 0, 10)), tempo_impressao_h:num(p.tempo_impressao_h), filamento_g:num(p.filamento_g) };
    const termo = termoPadrao(prod.nome);
    const achados = termo ? itens.filter(it => it.preco > 0 && tipo3d(it.nome) !== 'não parece' && parecido(termo, it.nome)) : [];
    if(!achados.length){
      return { ...prod, fonte_mercado:'sem-dados', radar_n:0, radar_nota:null, vendas_dia_est:null, preco_medio:null, margem_est:null, score_mercado:null, score_concorrencia:null,
        ...veredictoDe({ notaTotal:null, printab:prod.score_printabilidade, medido:false }) };
    }
    const medidos = achados.map(a => ritmo(a)).filter(r => r.dias >= 3 && r.mes !== null);
    const mes = medidos.reduce((s,r) => s + r.mes, 0);
    const preco = mediana(achados.map(a => a.preco).sort((a,b) => a - b));
    const custo = custoPeca({ gramas:prod.filamento_g, horas:prod.tempo_impressao_h, tipo:prod.material }, cfg, filamentos);
    const { lucro, margem } = lucroPeca(preco, custo.total, taxaShopee(preco, 'shopee'));
    const horas = prod.tempo_impressao_h;
    const top = [...achados].sort((a,b) => b.vendas - a.vendas)[0];
    const op = nota(top, { itens, lucroHora: horas > 0 ? lucro/horas : null, max:150 });
    const resumo = medidos.length ? `~${Math.round(mes)} vendas/mês somando ${medidos.length} anúncio(s) medido(s) de ${achados.length} parecidos.` : `${achados.length} anúncio(s) parecido(s), ritmo ainda sem medida.`;
    return { ...prod, fonte_mercado:'radar', radar_n:achados.length, radar_nota:op.total,
      vendas_dia_est: medidos.length ? mes/30 : null, preco_medio:preco, margem_est:margem,
      score_mercado:um(10*op.partes.procura/40), score_concorrencia:um(10*op.partes.concorrencia/15),
      ...veredictoDe({ notaTotal:op.total, printab:prod.score_printabilidade, medido:medidos.length > 0, resumo }) };
  });
}
