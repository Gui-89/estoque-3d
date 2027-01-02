// Regras das Compras Públicas: o que parece imprimível em 3D, prazo, links e pontuação.
// Sem rede e sem Firebase: roda igual no coletor (Node) e na tela (navegador), e dá para testar.

export const sem = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const escapar = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// O termo vale no começo de uma palavra ("suporte" acha "suportes", mas não "insuportável")
const acha = (termo, texto) => new RegExp('(^|[^a-z0-9])' + escapar(termo)).test(texto);

// Termos que quase só aparecem em compra de coisa impressa em 3D
export const FORTES = [
  'impressao 3d', 'impressora 3d', 'impresso em 3d', 'impressa em 3d', 'filamento', 'prototipo', 'prototipagem',
  'maquete', 'braille', 'modelo anatomico', 'tatil'
];

// Objetos comuns de compra pequena que uma impressora 3D de mesa produz.
// Só entram termos que raramente significam outra coisa (nada de "tampa", "adaptador" ou "vaso", que pegam tomada e louça).
export const TERMOS = [
  'suporte', 'organizador', 'porta-', 'placa de identificacao', 'placa de sinalizacao', 'placa de porta',
  'sinalizacao', 'trofeu', 'medalha', 'chaveiro', 'brinde', 'cracha', 'gancho', 'puxador',
  'engrenagem', 'peca de reposicao', 'pecas de reposicao', 'identificador', 'cavalete', 'expositor',
  'miniatura', 'gabarito', 'mascote', 'jogo pedagogico', 'material didatico', 'alfabeto', 'bloco de montar',
  'cachepo', 'luminaria', 'abajur', 'saboneteira', 'letreiro', 'totem', 'numero de porta', 'porta-objetos'
];

// Uma linha de item com estes termos não é coisa de impressora 3D (suporte técnico, software, remédio...)
export const RUIDO_ITEM = [
  'suporte tecnico', 'suporte ao usuario', 'suporte operacional', 'suporte de software', 'suporte a ',
  'software', 'licenca', 'assinatura', 'medicamento', 'comprimido', 'injetavel', 'combustivel', 'gasolina', 'diesel',
  'alimenticio', 'merenda', 'pneu', 'veiculo', 'locacao', 'seguro', 'consultoria', 'treinamento', 'capacitacao',
  'vacina', 'hospitalar', 'cirurgico', 'agua mineral', 'gas glp', 'passagem', 'hospedagem', 'manutencao de',
  'computador', 'notebook', 'monitor de video', 'servidor', 'impressora a laser', 'toner', 'cartucho', 'papel a4',
  'laboratorio', 'laboratorial', 'reagente', 'solucao', 'tampao', 'sonda', 'enfermaria', 'paciente', 'odontologic',
  'abertura de porta', 'fechadura', 'confeccao de chave', 'limpeza', 'prestacao de servico', 'mao de obra', 'pedestal'
];

// Objeto de compra que nem vale buscar os itens (obra, remédio, comida, frota...)
export const RUIDO_OBJETO = [
  'obra', 'engenharia', 'reforma', 'construcao', 'pavimentacao', 'medicamento', 'combustivel', 'genero alimenticio',
  'alimentos', 'merenda', 'pneu', 'veiculo', 'locacao de', 'seguro', 'consultoria', 'software', 'licenca',
  'passagem', 'hospedagem', 'vacina', 'material hospitalar', 'insumos hospitalares', 'gas glp', 'combustiveis',
  'servicos medicos', 'exames', 'limpeza urbana', 'coleta de lixo'
];

export const termosDe = texto => {
  const t = sem(texto);
  return { fortes: FORTES.filter(x => acha(x, t)), comuns: TERMOS.filter(x => acha(x, t)) };
};

// O nome do item vem antes dos atributos ("Adaptador quantidade pólos: 2 p + t..."): só o nome conta para o termo comum
export function cabecaDe(descricao) {
  const d = String(descricao || '');
  const i = d.indexOf(':');
  return (i < 0 ? d : d.slice(0, i).replace(/\s+\S+$/, '')).slice(0, 90);
}

// Um item da compra parece imprimível? Devolve os termos achados ou null
export function itemRelevante(descricao, { servico = false, vu = 0 } = {}) {
  const todo = sem(descricao), cabeca = sem(cabecaDe(descricao));
  const fortes = FORTES.filter(x => acha(x, todo));
  const comuns = TERMOS.filter(x => acha(x, cabeca));
  if (!fortes.length && !comuns.length) return null;
  if (!fortes.length) {
    if (servico) return null;                       // serviço não é peça
    if (Number(vu) > 1500) return null;             // peça impressa em 3D não custa isso por unidade
    if (RUIDO_ITEM.some(r => acha(r, todo))) return null;
  }
  return { termos: [...fortes, ...comuns].map(x => x.trim()), forte: fortes.length > 0 };
}

// O objeto é de um tipo que dispensa olhar os itens? (a não ser que cite impressão 3D)
export function objetoSuspeito(objeto) {
  const t = sem(objeto);
  if (FORTES.some(x => acha(x, t))) return false;
  return RUIDO_OBJETO.some(r => acha(r, t));
}

// "2026-12-31T10:00:00" vem em horário de Brasília sem fuso: fixa o fuso para dar o mesmo dia em qualquer lugar
export function normalizarData(s) {
  if (!s) return null;
  const t = String(s).trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(t)) return new Date(t).toISOString();
  const d = new Date(t.replace(' ', 'T') + (t.length <= 10 ? 'T23:59:59' : '') + '-03:00');
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const diasRestantes = (fim, agora = Date.now()) => {
  const t = Date.parse(fim);
  return Number.isNaN(t) ? null : Math.ceil((t - agora) / 864e5);
};

export const linkPncp = (cnpj, ano, seq) => `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${seq}`;
export const soHttps = u => (/^https:\/\//i.test(String(u || '')) ? String(u) : '');

const CANCELADA = /revogad|anulad|suspens|cancelad|deserta|fracassad/i;
export const encerrada = situacaoNome => CANCELADA.test(String(situacaoNome || ''));

// Compra da lista do PNCP -> o que a tela precisa
export function resumirCompra(c, agora = Date.now()) {
  const cnpj = c.orgaoEntidade?.cnpj || '';
  const ano = c.anoCompra, seq = c.sequencialCompra;
  const fim = normalizarData(c.dataEncerramentoProposta);
  return {
    id: `${cnpj}-${ano}-${seq}`,
    pncp: c.numeroControlePNCP || '',
    cnpj, ano, seq,
    orgao: c.orgaoEntidade?.razaoSocial || '',
    unidade: c.unidadeOrgao?.nomeUnidade || '',
    uf: c.unidadeOrgao?.ufSigla || '',
    municipio: c.unidadeOrgao?.municipioNome || '',
    modalidade: c.modalidadeNome || '',
    modalidadeId: c.modalidadeId ?? null,
    situacao: c.situacaoCompraNome || '',
    objeto: String(c.objetoCompra || '').slice(0, 700),
    info: String(c.informacaoComplementar || '').slice(0, 300),
    valor: Number(c.valorTotalEstimado) || 0,
    abertura: normalizarData(c.dataAberturaProposta),
    encerramento: fim,
    dias: fim ? diasRestantes(fim, agora) : null,
    amparo: c.amparoLegal?.nome || '',
    linkPncp: cnpj && ano && seq ? linkPncp(cnpj, ano, seq) : '',
    linkOrigem: soHttps(c.linkSistemaOrigem)
  };
}

// Item do PNCP -> enxuto
export function resumirItem(i) {
  return {
    n: Number(i.numeroItem) || 0,
    desc: String(i.descricao || '').slice(0, 220),
    qtd: Number(i.quantidade) || 0,
    un: String(i.unidadeMedida || '').slice(0, 20),
    vu: Number(i.valorUnitarioEstimado) || 0,
    vt: Number(i.valorTotal) || 0,
    servico: /servi/i.test(String(i.materialOuServicoNome || ''))
  };
}

// Quanto mais coisa imprimível, mais ao alcance do valor e mais tempo para propor, melhor
export function pontuar(op, { limiteDispensa = 65492.11 } = {}) {
  let p = 0;
  p += Math.min(8, 4 * (op.fortes || 0));
  p += Math.min(6, (op.itens || []).length);
  if (/dispensa/i.test(op.modalidade)) p += 1;
  if (op.valor > 0 && op.valor <= limiteDispensa) p += 1;
  if (op.dias !== null && op.dias >= 2) p += 1;
  return p;
}
