// CÓPIA das regras do Radar que os avisos precisam (analisador/radar-regras.js).
// A pasta "ponte" é copiada sozinha para o computador da farm, por isso não dá para importar de fora dela.
// Se mudar a regra lá, mude aqui também: o teste tests/ponte.test.mjs compara as duas.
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

// Tendência: a última semana contra a semana anterior
function valorEm(h, t){
  const pts = h.map(p => [Date.parse(p.d), p.v]);
  if(t < pts[0][0]) return null;
  for(let i = 1; i < pts.length; i++){
    if(t <= pts[i][0]){
      const [t0, v0] = pts[i-1], [t1, v1] = pts[i];
      return v0 + (v1 - v0)*(t - t0)/((t1 - t0) || 1);
    }
  }
  return pts.at(-1)[1];
}
// Devolve null enquanto faltam dados (menos de 10 dias medidos, poucas vendas ou leituras que não fecham)
export function tendencia(item, { janela = 7, minimo = 4, limite = 20 } = {}){
  const h = (item.h || []).filter(p => p && p.d && Number.isFinite(p.v)).sort((a,b) => a.d.localeCompare(b.d));
  if(h.length < 3) return null;
  const ini = Date.parse(h[0].d), fim = Date.parse(h.at(-1).d);
  if((fim - ini)/DIA < janela + 3) return null;
  const meio = fim - janela*DIA, antes = Math.max(ini, fim - 2*janela*DIA);
  const vMeio = valorEm(h, meio), vAntes = valorEm(h, antes);
  if(vMeio === null || vAntes === null) return null;
  const vendasAtual = h.at(-1).v - vMeio, vendasAnt = vMeio - vAntes;
  if(vendasAtual < 0 || vendasAnt < 0) return null;            // total diminuiu: anúncio mudou, não dá para comparar
  if(vendasAtual + vendasAnt < minimo) return null;            // pouca venda: variação seria só ruído
  const atual = vendasAtual/janela, anterior = vendasAnt/((meio - antes)/DIA);
  const variacao = anterior > 0 ? (atual/anterior - 1)*100 : null;
  const sinal = anterior === 0 ? 'acelerando' : variacao >= limite ? 'acelerando' : variacao <= -limite ? 'esfriando' : 'estavel';
  return { semana: atual*7, anterior: anterior*7, variacao, sinal };
}
