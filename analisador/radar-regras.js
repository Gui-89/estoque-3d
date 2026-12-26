// Regras do garimpo (sem tela, para dar para testar)
const DIA = 864e5;
const limpo = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

// A Shopee informa o total vendido desde sempre; o ritmo sai da diferença entre os dias guardados
export function ritmo(i){
  const h = i.h || [];
  const dias = h.length > 1 ? (Date.parse(h.at(-1).d) - Date.parse(h[0].d))/DIA : 0;
  return dias > 0 ? { mes: Math.max(0, h.at(-1).v - h[0].v)/dias*30, dias } : { mes:null, dias:0 };
}

/* 'confirmado' = 7 dias ou mais medidos, dentro da faixa
   'quase'      = 3 a 6 dias medidos, dentro da faixa
   'observando' = ainda sem medida, mas o total permite ser um produto novo dentro da faixa
   null         = fora do critério
   "Recente" é uma estimativa: no ritmo atual, o total todo cabe em até 90 dias. */
export function classificar(i, { min = 100, max = 150, recentes = true } = {}){
  const { mes, dias } = ritmo(i);
  if(dias < 3) return i.vendas >= min && (!recentes || i.vendas <= max*3) ? 'observando' : null;
  if(mes < min || mes > max) return null;
  if(recentes && i.vendas > mes*3) return null;
  return dias >= 7 ? 'confirmado' : 'quase';
}

const NAO_IMPRIME = /\b(tecido|algodao|poliester|meias?|camisetas?|moletom|bone|bolsa|mochila|inox|aco|aluminio|metal(ico)?|ferro|madeira|mdf|bambu|vidro|ceramica|porcelana|silicone|couro|papel|adesivo|pelucia|bluetooth|usb|led|eletric[oa]|bateria|carregador|cabo|sensor|shampoo|creme|suplemento)\b/;
export function tipo3d(nome){
  const n = limpo(nome);
  if(/\b3d\b|impress|\bpla\b|\bpetg\b/.test(n)) return 'feito em 3D';
  return NAO_IMPRIME.test(n) ? 'não parece' : 'avaliar';
}

export const NICHOS_3D = ['suporte de parede 3d','organizador de mesa 3d','suporte controle video game','porta treco decorativo','vaso decorativo 3d',
  'chaveiro 3d','suporte para fone','porta cartas deck box','luminaria 3d','decoração geek 3d','suporte para celular mesa','articulado 3d'];
