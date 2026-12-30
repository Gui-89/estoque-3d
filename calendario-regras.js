// Datas fortes de venda e o que produzir para cada uma (sem tela e sem Firebase, para dar para testar).
// Usado pela aba Negócio e pelo Radar.
const enesimo = (ano, mes, diaSemana, n) => {
  const d = new Date(ano, mes, 1);
  d.setDate(1 + (diaSemana - d.getDay() + 7) % 7 + (n-1)*7);
  return d;
};
function pascoa(a){
  const g = a%19, c = Math.floor(a/100), h = (c - Math.floor(c/4) - Math.floor((8*c+13)/25) + 19*g + 15) % 30;
  const i = h - Math.floor(h/28)*(1 - Math.floor(29/(h+1))*Math.floor((21-g)/11));
  const l = i - (a + Math.floor(a/4) + i + 2 - c + Math.floor(c/4)) % 7;
  const mes = 3 + Math.floor((l+40)/44);
  return new Date(a, mes-1, l + 28 - 31*Math.floor(mes/4));
}
export const datas = a => {
  const bf = enesimo(a,10,4,4); bf.setDate(bf.getDate()+1);
  return [
    ['Volta às aulas', new Date(a,1,1), 'organizadores, porta-lápis, chaveiros'],
    ['Páscoa', pascoa(a), 'coelhos, porta-ovos, lembrancinhas'],
    ['Dia das Mães', enesimo(a,4,0,2), 'vasos, porta-joias, luminárias'],
    ['Dia dos Namorados', new Date(a,5,12), 'itens personalizados, suportes de foto'],
    ['Dia dos Pais', enesimo(a,7,0,2), 'suportes de mesa, itens geek'],
    ['Dia das Crianças', new Date(a,9,12), 'articulados, brinquedos, action figures'],
    ['Halloween', new Date(a,9,31), 'abóboras, decoração temática'],
    ['Black Friday', bf, 'estoque dos campeões de venda'],
    ['Natal', new Date(a,11,25), 'enfeites, presépios, presentes']
  ];
};

// Palavras de busca (para o Radar) de cada data
export const NICHOS_DATA = {
  'Volta às aulas': ['organizador de mesa 3d', 'porta lapis 3d', 'chaveiro 3d'],
  'Páscoa': ['porta ovos 3d', 'coelho decorativo 3d', 'lembrancinha 3d'],
  'Dia das Mães': ['vaso decorativo 3d', 'porta joias 3d', 'luminaria 3d'],
  'Dia dos Namorados': ['porta retrato 3d personalizado', 'chaveiro personalizado 3d', 'luminaria 3d'],
  'Dia dos Pais': ['suporte para fone', 'suporte controle video game', 'decoração geek 3d'],
  'Dia das Crianças': ['articulado 3d', 'action figure 3d', 'brinquedo 3d'],
  'Halloween': ['abobora decorativa 3d', 'decoração halloween 3d'],
  'Black Friday': ['suporte para celular mesa', 'organizador de mesa 3d', 'suporte para fone'],
  'Natal': ['enfeite natal 3d', 'presepio 3d', 'arvore de natal 3d']
};

export const rotuloDe = faltam => faltam <= 20 ? ['Última chamada','badge-esgotado'] : faltam <= 60 ? ['Produzir agora','badge-low'] : ['Planejar','badge-ok'];

// As próximas datas a partir de "hoje" (Date), com dias que faltam, rótulo e palavras de busca
export function proximas(hoje = new Date(), quantas = 4){
  const h = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return [...datas(h.getFullYear()), ...datas(h.getFullYear()+1)]
    .map(([nome, dia, ideias]) => ({ nome, dia, ideias, faltam: Math.round((dia - h)/864e5), nichos: NICHOS_DATA[nome] || [] }))
    .filter(d => d.faltam >= 0).sort((a,b) => a.faltam - b.faltam).slice(0, quantas)
    .map(d => ({ ...d, rotulo: rotuloDe(d.faltam)[0], classe: rotuloDe(d.faltam)[1] }));
}
