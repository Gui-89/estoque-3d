// Contas da Oficina (sem tela e sem Firebase, para dar para testar)
export const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
export const gramasDe = f => (f.unidade === 'kg' ? f.qtd*1000 : f.qtd) || 0;

const rgb = h => /^#[0-9a-f]{6}$/i.test(h || '') ? [1,3,5].map(i => parseInt(h.slice(i,i+2),16)) : null;
export const corParecida = (a, b) => { const x = rgb(a), y = rgb(b); return !!x && !!y && Math.hypot(x[0]-y[0], x[1]-y[1], x[2]-y[2]) < 60; };

// Há filamento para imprimir? precisa = [{tipo, cor, gramas}]
export function temFilamento(precisa, estoque, copias = 1){
  return precisa.filter(p => p.gramas > 0).map(p => {
    const falta = p.gramas*copias;
    const doTipo = estoque.filter(f => !p.tipo || !f.tipo || norm(f.tipo) === norm(p.tipo));
    const daCor = doTipo.filter(f => corParecida(f.hex, p.cor));
    const usar = daCor.length ? daCor : doTipo;
    const total = usar.reduce((s,f) => s + gramasDe(f), 0);
    const maior = Math.max(0, ...usar.map(gramasDe));
    const situacao = total < falta ? 'falta' : maior < falta ? 'emendar' : daCor.length ? 'ok' : 'conferir';
    return { tipo:p.tipo, cor:p.cor, precisa:falta, tem:total, situacao };
  });
}

// O que imprimir: primeiro os pedidos abertos (pelo prazo), depois o estoque baixo (pelo lucro por hora)
export function sugestoes(produtos, pedidos, minimo = 2){
  const porHora = p => {
    const horas = parseFloat(p.tempo) || Number(p.calcData?.tempo) || 0;
    const taxa = (p.precoVenda || 0)*(Number(p.calcData?.taxaPerc) || 0)/100 + (Number(p.calcData?.taxaFixa) || 0);
    return horas && p.precoVenda ? (p.precoVenda - (p.custoProducao || 0) - taxa)/horas : 0;
  };
  const abertos = new Map();
  pedidos.filter(p => p.status !== 'concluido' && p.produtoId).forEach(p => {
    const a = abertos.get(p.produtoId) || { qtd:0, prazo:'' };
    a.qtd += Number(p.qtdPedida) || 1;
    if(p.dataEntrega && (!a.prazo || p.dataEntrega < a.prazo)) a.prazo = p.dataEntrega;
    abertos.set(p.produtoId, a);
  });
  return produtos.map(p => {
    const ped = abertos.get(p._id), estoque = p.qtd || 0;
    const paraPedido = ped ? Math.max(0, ped.qtd - estoque) : 0;
    if(!paraPedido && estoque > minimo) return null;
    return { produto:p, copias: paraPedido || Math.max(1, minimo + 1 - estoque), pedido:!!paraPedido, prazo: paraPedido ? ped.prazo : '', porHora:porHora(p), estoque };
  }).filter(Boolean).sort((a,b) => (b.pedido - a.pedido) || (a.pedido && (a.prazo || '9999').localeCompare(b.prazo || '9999')) || (b.porHora - a.porHora));
}
