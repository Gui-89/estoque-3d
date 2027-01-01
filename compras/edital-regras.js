// Análise de edital e preço mínimo (piso de lance). Sem rede e sem Firebase: dá para testar.

// Pontos que o fornecedor precisa conferir antes de propor
export const PONTOS = [
  { id: 'descricao',  rotulo: 'Descrição do produto',  ajuda: 'Medidas, material, cor, norma exigida. Dá para fazer igual?' },
  { id: 'local',      rotulo: 'Local de entrega',      ajuda: 'Cidade/endereço e quem paga o frete' },
  { id: 'prazoEntrega', rotulo: 'Prazo de entrega',    ajuda: 'Dias para entregar depois do empenho/ordem de compra' },
  { id: 'prazoPagamento', rotulo: 'Prazo de pagamento', ajuda: 'Em quantos dias o órgão paga, e contra o quê' },
  { id: 'exclusividade', rotulo: 'Quem pode participar', ajuda: 'Exclusiva para MEI/ME/EPP? Cota reservada?' },
  { id: 'habilitacao', rotulo: 'Documentos de habilitação', ajuda: 'Certidões, SICAF, atestados, declarações' },
  { id: 'amostra',    rotulo: 'Amostra ou catálogo',   ajuda: 'Se pedem amostra, prazo e quem paga' },
  { id: 'garantia',   rotulo: 'Garantia e penalidades', ajuda: 'Garantia do produto, multas por atraso' },
  { id: 'julgamento', rotulo: 'Critério e prazos da disputa', ajuda: 'Menor preço por item ou por lote, validade da proposta, dias de disputa' }
];

export function promptEdital(compra) {
  const itens = (compra.itens || []).slice(0, 15)
    .map(i => `- item ${i.n}: ${i.desc} | qtd ${i.qtd} ${i.un || ''} | valor unit. estimado ${i.vu || 'sem'}`).join('\n');
  return `Você revisa editais brasileiros de compra pública (Lei 14.133/2021) para uma pequena empresa que fabrica peças em impressão 3D (FDM, PLA/PETG, peças até 25 cm).
Leia o documento anexo e extraia SÓ o que está escrito nele. Se um ponto não aparece, use status "nao_encontrado". Não invente prazos nem valores.

Compra: ${compra.objeto}
Órgão: ${compra.orgao} (${compra.municipio}/${compra.uf})
Itens da compra que parecem imprimíveis:
${itens || '(sem itens)'}

Responda APENAS um JSON neste formato (textos curtos, em português):
{
 "resumo": "2 frases: o que compram e se vale a pena propor",
 "pontos": {
   ${PONTOS.map(p => `"${p.id}": { "valor": "o que o edital diz (ou null)", "status": "ok|atencao|nao_encontrado", "obs": "por que importa ou o risco" }`).join(',\n   ')}
 },
 "riscos": ["até 5 armadilhas: certificação INMETRO, exigência de marca, frete por conta, entrega parcelada, garantia longa..."],
 "precisaAmostra": true|false,
 "exclusivoMEI_ME_EPP": true|false|null,
 "valorReferencia": número ou null,
 "veredito": "PROPOR|AVALIAR|EVITAR",
 "motivoVeredito": "uma frase"
}
Use "atencao" quando algo pode dar prejuízo ou exigir documento difícil de obter.`;
}

const VERED = ['PROPOR', 'AVALIAR', 'EVITAR'];
const STAT = ['ok', 'atencao', 'nao_encontrado'];

// Aceita o JSON que a IA devolveu (mesmo incompleto) e devolve sempre a mesma forma
export function normalizarEdital(j) {
  const bruto = j && typeof j === 'object' ? j : {};
  const pontos = {};
  for (const p of PONTOS) {
    const x = bruto.pontos?.[p.id] || {};
    pontos[p.id] = {
      valor: x.valor === undefined || x.valor === '' ? null : x.valor,
      status: STAT.includes(x.status) ? x.status : 'nao_encontrado',
      obs: String(x.obs || '').slice(0, 300)
    };
  }
  const veredito = VERED.includes(String(bruto.veredito).toUpperCase()) ? String(bruto.veredito).toUpperCase() : 'AVALIAR';
  const ref = Number(bruto.valorReferencia);
  return {
    resumo: String(bruto.resumo || '').slice(0, 500),
    pontos,
    riscos: (Array.isArray(bruto.riscos) ? bruto.riscos : []).slice(0, 6).map(r => String(r).slice(0, 200)),
    precisaAmostra: bruto.precisaAmostra === true,
    exclusivo: bruto.exclusivoMEI_ME_EPP === true ? true : bruto.exclusivoMEI_ME_EPP === false ? false : null,
    valorReferencia: Number.isFinite(ref) && ref > 0 ? ref : null,
    veredito,
    motivoVeredito: String(bruto.motivoVeredito || '').slice(0, 250),
    // Se muita coisa ficou sem resposta, o veredito não vale: melhor avisar
    lacunas: Object.values(pontos).filter(p => p.status === 'nao_encontrado').length
  };
}

// Preço mínimo por unidade: custo + frete, com a margem que você quer, já descontando impostos sobre a venda
export function pisoDeLance({ custo, vu, impostoPct = 0, fretePct = 0, margemPct = 0 }) {
  const c = Number(custo);
  if (!(c > 0)) return null;
  const imp = Math.min(Math.max(Number(impostoPct) || 0, 0), 60) / 100;
  const margem = Math.max(Number(margemPct) || 0, 0) / 100;
  const frete = c * (Math.max(Number(fretePct) || 0, 0) / 100);
  const piso = ((c + frete) * (1 + margem)) / (1 - imp);
  const ref = Number(vu) > 0 ? Number(vu) : null;
  const folga = ref ? (ref - piso) / ref * 100 : null; // quanto dá para baixar o lance sem ficar abaixo do piso
  return { piso: Math.round(piso * 100) / 100, ref, folgaPct: folga === null ? null : Math.round(folga * 10) / 10, cabe: ref ? ref >= piso : null };
}

// Lucro se ganhar pelo valor de referência e pelo piso
export function lucroNoLote({ custo, piso, vu, qtd, impostoPct = 0, fretePct = 0 }) {
  const c = Number(custo) || 0, q = Number(qtd) || 0;
  const liquido = p => p * (1 - (Number(impostoPct) || 0) / 100) - c * (1 + (Number(fretePct) || 0) / 100);
  return { noReferencia: vu ? liquido(vu) * q : null, noPiso: piso ? liquido(piso) * q : null };
}

// Plataforma onde a disputa acontece, pelo endereço do sistema de origem
const PLATAFORMAS = [
  [/compras\.gov\.br|gov\.br\/compras|comprasnet|cnetmobile|estaleiro\.serpro|comprasgovernamentais/i, 'Compras.gov.br'],
  [/bll\.org\.br|bllcompras/i, 'BLL Compras'],
  [/bnc\.org\.br/i, 'BNC'],
  [/bbmnet/i, 'BBMNET'],
  [/portaldecompraspublicas/i, 'Portal de Compras Públicas'],
  [/licitanet/i, 'Licitanet'],
  [/licitacoes-e|bb\.com\.br/i, 'Licitações-e (BB)']
];
export function plataformaDe(url) {
  if (!url) return '';
  try {
    const u = new URL(url), host = u.hostname;
    return (PLATAFORMAS.find(([r]) => r.test(host + u.pathname)) || [])[1] || host.replace(/^www\./, '');
  } catch { return ''; }
}
