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

// ---------- Palavras e semelhança entre anúncios ----------
const VAZIAS = new Set(('de da do das dos para pra com sem em no na nos nas por e ou a o as os um uma uns umas kit un und unid unidade unidades '
  + 'peca pecas cm mm x + envio pronta entrega promocao oferta novo nova top super frete gratis').split(' '));
const raiz = p => p.length > 3 && p.endsWith('s') ? p.slice(0,-1) : p;
export function palavras(texto){
  const vistas = new Map();   // raiz -> como foi escrita
  for(const bruta of String(texto || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)){
    const n = limpo(bruta);
    if(n.length < 2 || VAZIAS.has(n) || /^\d+$/.test(n)) continue;
    if(!vistas.has(raiz(n))) vistas.set(raiz(n), bruta);
  }
  return vistas;
}
export const termoPadrao = nome => [...palavras(nome).values()].slice(0,4).join(' ');

// Parecido = o título tem pelo menos metade das palavras da busca
export function parecido(termo, nome){
  const t = [...palavras(termo).keys()], n = palavras(nome);
  return t.length > 0 && t.filter(p => n.has(p)).length >= Math.ceil(t.length/2);
}

// ---------- Meus produtos × mercado ----------
export function mercado(itens, { termo = '', ignorar = [], loja = '' } = {}){
  const ultimo = (itens || []).reduce((m,i) => { const d = i.h?.at(-1)?.d || ''; return d > m ? d : m; }, '');
  const minha = limpo(loja).trim();
  const lista = (itens || []).filter(i => i.preco > 0 && (i.h?.at(-1)?.d || '') === ultimo && !ignorar.includes(i.id)
    && !(minha && limpo(i.loja).trim() === minha) && parecido(termo, i.nome))
    .sort((a,b) => b.vendas - a.vendas);
  if(!lista.length) return { n:0, lista };
  const precos = lista.map(i => i.preco).sort((a,b) => a - b);
  // quartis: a faixa onde está a metade "do meio" dos preços
  const q = f => { const p = (precos.length-1)*f, b = Math.floor(p); return precos[b] + ((precos[b+1] ?? precos[b]) - precos[b])*(p-b); };
  return { n:lista.length, lista, min:precos[0], max:precos.at(-1), mediana:q(.5), baixo:q(.25), alto:q(.75), top:lista.slice(0,3) };
}

export function posicaoPreco(meu, m){
  if(!m.n || !(meu > 0)) return null;
  const dif = (meu/m.mediana - 1)*100;
  return { dif, faixa: meu < m.baixo ? 'abaixo' : meu > m.alto ? 'acima' : 'dentro' };
}

// Palavras mais usadas nos títulos de quem mais vende
export function palavrasTitulo(itens, meuTitulo, limite = 12){
  const top = [...(itens || [])].sort((a,b) => b.vendas - a.vendas).slice(0,20);
  const conta = new Map();
  for(const i of top) for(const [r, escrita] of palavras(i.nome)){
    const c = conta.get(r) || { palavra:escrita, n:0 };
    c.n++; conta.set(r, c);
  }
  const meu = palavras(meuTitulo);
  return [...conta].filter(([,c]) => c.n >= 2).sort((a,b) => b[1].n - a[1].n).slice(0,limite)
    .map(([r,c]) => ({ palavra:c.palavra, n:c.n, total:top.length, falta:!meu.has(r) }));
}

// ---------- Nota de oportunidade (0 a 100) ----------
export function concorrentes(item, itens){
  const base = [...palavras(item.nome).keys()].filter(p => p !== '3d');
  return (itens || []).filter(o => {
    if(o.id === item.id) return false;
    const n = palavras(o.nome);
    return base.filter(p => n.has(p)).length >= Math.min(3, Math.max(1, base.length));
  }).length;
}

export function nota(item, { itens = [], lucroHora = null, max = 150 } = {}){
  const { mes, dias } = ritmo(item);
  const medido = dias >= 3;
  const porMes = medido ? mes : (item.vendas || 0)/3;   // sem medida: supõe 90 dias de anúncio
  const conc = concorrentes(item, itens);
  const limite = v => Math.max(0, Math.min(1, v));
  const partes = {
    procura: Math.round(40*limite(porMes/max)),
    lucro: Math.round(30*limite((lucroHora || 0)/10)),                          // R$ 10/h ou mais = máximo
    concorrencia: Math.round(15*limite(1 - conc/15)),
    avaliacao: item.nota > 0 ? Math.round(15*limite((4.9 - item.nota)/0.4)) : 7  // concorrente mal avaliado = brecha
  };
  return { total: partes.procura + partes.lucro + partes.concorrencia + partes.avaliacao, partes, conc, estimada:!medido };
}

// ---------- Fila de testes ----------
export const DIAS_TESTE = 14;
export function andamento(teste, hoje, vendidos){
  if(!teste.inicio) return { dia:0, sugestao:null };
  const dia = Math.floor((Date.parse(hoje) - Date.parse(teste.inicio))/DIA) + 1;
  const meta = teste.meta > 0 ? teste.meta : 5;
  const sugestao = vendidos >= meta ? 'manter' : dia > DIAS_TESTE ? 'descartar' : null;
  return { dia, meta, sugestao };
}

// Unidades vendidas de um produto entre duas datas; "ligar" diz a que produto cada item pertence
export function unidades(vendas, ligar, id, de, ate = '9999'){
  let n = 0;
  for(const v of vendas){
    if(v.cancelado || v.data < de || v.data > ate) continue;
    for(const i of v.itens || []){
      const a = ligar(i);
      if(a && a.p._id === id) n += i.qtd*a.un;
    }
  }
  return n;
}
