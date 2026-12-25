// Contas da aba "Vendas" (sem tela e sem Firebase, para dar para testar)
import { norm } from './oficina-regras.js';

const cent = v => Math.round(v*100)/100;
export const chaveItem = i => i.codigo ? 'c:' + i.codigo : 'n:' + norm(i.nome);

// Liga o item vendido ao produto: primeiro a ligação feita à mão, depois o nome igual
export function achar(item, produtos, vinculos = {}){
  const v = vinculos[chaveItem(item)];
  if(v){
    const p = produtos.find(x => x._id === v.id);
    if(p) return { p, un: v.un || 1 };
  }
  const nome = norm(item.nome);
  const p = nome && produtos.find(x => norm(x.nome) === nome);
  return p ? { p, un:1 } : null;
}

export function analisar(venda, produtos, vinculos){
  let custo = 0;
  const falta = [];
  for(const i of venda.itens || []){
    const a = achar(i, produtos, vinculos);
    if(!a || !a.p.custoProducao) falta.push(i.nome);
    else custo += a.p.custoProducao * a.un * i.qtd;
  }
  const liquido = cent(venda.base - venda.comissao - venda.frete);
  const semTaxa = !venda.temTaxas && venda.canal !== 'Venda direta';
  const completo = !semTaxa && !falta.length && (venda.itens || []).length > 0;
  return { liquido, custo:cent(custo), falta, semTaxa, lucro: completo ? cent(liquido - custo) : null };
}

const diasAtras = (hoje, n) => {
  const d = new Date(hoje + 'T12:00:00');
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};
export const desde = (vendas, hoje, dias) => vendas.filter(v => !v.cancelado && v.data >= diasAtras(hoje, dias-1) && v.data <= hoje);

export function porCanal(vendas, hoje){
  const linhas = {};
  for(const [periodo, dias] of [['hoje',1], ['semana',7], ['mes',30]]){
    for(const v of desde(vendas, hoje, dias)){
      const l = linhas[v.canal] ||= { canal:v.canal, hoje:{n:0,v:0}, semana:{n:0,v:0}, mes:{n:0,v:0} };
      l[periodo].n++;
      l[periodo].v = cent(l[periodo].v + v.total);
    }
  }
  return Object.values(linhas).sort((a,b) => b.mes.v - a.mes.v);
}

// Taxa cobrada pela Shopee x taxa prevista pela calculadora, por faixa de preço.
// Só pedidos com um único produto, para saber a qual preço a taxa pertence.
export function conferir(vendas, faixas, taxaShopee){
  const grupos = faixas.map((f,i) => ({ de: i ? cent(faixas[i-1].ate + 0.01) : 0, ate:f.ate, n:0, unidades:0, cobrado:0, previsto:0, frete:0 }));
  for(const v of vendas){
    if(v.cancelado || v.canal !== 'Shopee' || !v.comissao || v.itens?.length !== 1) continue;
    const { valor, qtd } = v.itens[0];
    if(!valor || !qtd) continue;
    const g = grupos.find(x => valor < x.ate + 0.005);
    const t = taxaShopee(valor, 'shopee');
    g.n++; g.unidades += qtd;
    g.cobrado += v.comissao; g.frete += v.frete;
    g.previsto += (valor*t.perc/100 + t.fixa) * qtd;
  }
  return grupos.filter(g => g.n).map(g => {
    const cobrado = cent(g.cobrado/g.unidades), previsto = cent(g.previsto/g.unidades);
    const diferenca = cent(cobrado - previsto);
    return { ...g, cobrado, previsto, diferenca, frete:cent(g.frete/g.unidades), confere: Math.abs(diferenca) <= 0.5 };
  });
}

// Itens vendidos que ainda não têm produto ligado, os mais vendidos primeiro
export function semLigacao(vendas, produtos, vinculos){
  const m = new Map();
  for(const v of vendas){
    if(v.cancelado) continue;
    for(const i of v.itens || []){
      if(achar(i, produtos, vinculos)) continue;
      const k = chaveItem(i);
      const l = m.get(k) || { chave:k, nome:i.nome, codigo:i.codigo, qtd:0 };
      l.qtd += i.qtd;
      m.set(k, l);
    }
  }
  return [...m.values()].sort((a,b) => b.qtd - a.qtd);
}

// O que vendeu em 30 dias e não tem estoque para os próximos "cobrir" dias
export function oQueImprimir(vendas, produtos, vinculos, fila, hoje, cobrir = 14){
  const vendidos = new Map();
  for(const v of desde(vendas, hoje, 30)){
    for(const i of v.itens || []){
      const a = achar(i, produtos, vinculos);
      if(a) vendidos.set(a.p._id, (vendidos.get(a.p._id) || 0) + i.qtd*a.un);
    }
  }
  return [...vendidos].map(([id, n]) => {
    const p = produtos.find(x => x._id === id);
    const estoque = Number(p.qtd) || 0;
    const naFila = fila.filter(f => f.produtoId === id).reduce((s,f) => s + (Number(f.copias) || 0), 0);
    return { p, vendidos:n, estoque, naFila, sugerir: Math.ceil(n/30*cobrir) - estoque - naFila };
  }).filter(x => x.sugerir > 0).sort((a,b) => b.vendidos - a.vendidos);
}

// ── Resumo do Dashboard ────────────────────────────────
export const somarDias = (iso, n) => diasAtras(iso, -n);

// Um ponto por dia, do mais antigo até hoje
export function serieDiaria(vendas, produtos, vinculos, hoje, dias){
  const serie = Array.from({ length:dias }, (_,i) => ({ data:somarDias(hoje, i-dias+1), total:0, n:0, lucro:0 }));
  const porData = new Map(serie.map(p => [p.data, p]));
  for(const v of desde(vendas, hoje, dias)){
    const p = porData.get(v.data);
    p.n++;
    p.total = cent(p.total + v.total);
    p.lucro = cent(p.lucro + (analisar(v, produtos, vinculos).lucro || 0));
  }
  return serie;
}

export function resumo(vendas, produtos, vinculos, hoje, dias){
  const lista = desde(vendas, hoje, dias);
  const canais = new Map(), itens = new Map();
  let total = 0, lucro = 0, base = 0, comLucro = 0;
  for(const v of lista){
    total += v.total;
    canais.set(v.canal, cent((canais.get(v.canal) || 0) + v.total));
    const a = analisar(v, produtos, vinculos);
    if(a.lucro !== null){ lucro += a.lucro; base += v.base; comLucro++; }
    for(const i of v.itens || []){
      const nome = achar(i, produtos, vinculos)?.p.nome || i.nome;
      itens.set(nome, (itens.get(nome) || 0) + i.qtd);
    }
  }
  return { n:lista.length, total:cent(total), lucro:cent(lucro), comLucro, margem: base ? lucro/base*100 : null,
    canais:[...canais], top:[...itens].sort((a,b) => b[1] - a[1]).slice(0,5) };
}
