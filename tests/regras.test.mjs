// Rodar na pasta do projeto:  npm test   (ou: node --test tests/*.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { PADRAO, configurar, precoMedioKg, custoPeca, lucroPeca } from '../custos-regras.js';
import { taxaShopee } from '../taxas.js';
import { datas, proximas } from '../calendario-regras.js';
import { ritmo, classificar, tipo3d, nota, parecidosDe, concorrentes, concorrencia, tendencia, acharModelo, modelosParecidos, potencial } from '../analisador/radar-regras.js';

const dia = (base, n) => new Date(Date.parse(base) + n*864e5).toISOString().slice(0,10);
// série de leituras: vendas acumuladas, uma por dia
const serie = (inicio, vendasPorDia) => { let v = 1000; return vendasPorDia.map((x,i) => ({ d:dia(inicio,i), v:(v += x) })); };

test('custos: mesma conta da Calculadora', () => {
  const c = configurar({ precoKg:100, potenciaW:200, embalagem:1, mao:2, outros:0.5, manut:0.5, perdaPct:10 });
  const r = custoPeca({ gramas:50, horas:2 }, c);
  // material 5,00 + energia 0,2kW*2h*0,97=0,388 + depreciação 2000/5000*2=0,80 + extras 4,00 = 10,188; perda 10% = 1,0188
  assert.ok(Math.abs(r.material - 5) < 1e-9);
  assert.ok(Math.abs(r.energia - 0.388) < 1e-9);
  assert.ok(Math.abs(r.depreciacao - 0.8) < 1e-9);
  assert.ok(Math.abs(r.total - 11.2068) < 1e-9);
});
test('custos: sem preço digitado usa a média dos carretéis do mesmo tipo', () => {
  const fil = [{ precoKg:80, tipo:'PLA' }, { precoKg:120, tipo:'PLA' }, { precoKg:200, tipo:'PETG' }, { precoKg:0, tipo:'PLA' }];
  assert.equal(precoMedioKg(fil, 'PLA'), 100);
  assert.equal(precoMedioKg(fil), (80+120+200)/3);
  assert.equal(custoPeca({ gramas:1000, horas:0, tipo:'PETG' }, configurar({ mao:0, maquina:0 }), fil).material, 200);
});
test('custos: campo vazio ou inválido volta ao valor inicial', () => {
  const c = configurar({ kwh:'', potenciaW:'abc', vidaH:0, mao:-5 });
  assert.equal(c.kwh, PADRAO.kwh); assert.equal(c.potenciaW, PADRAO.potenciaW);
  assert.equal(c.vidaH, PADRAO.vidaH); assert.equal(c.mao, 0);
});
test('lucro: tira a taxa da Shopee e o custo', () => {
  const t = taxaShopee(50, 'shopee');
  const { lucro, margem } = lucroPeca(50, 10, t);
  assert.ok(Math.abs(lucro - (50*(1 - t.perc/100) - t.fixa - 10)) < 1e-9);
  assert.ok(margem < 100 && margem > 0);
  assert.equal(lucroPeca(0, 5).margem, null);
});

test('calendário: Dia das Mães é o 2º domingo de maio', () => {
  const m = datas(2027).find(d => d[0] === 'Dia das Mães')[1];
  assert.equal(m.getDay(), 0); assert.equal(m.getMonth(), 4); assert.ok(m.getDate() >= 8 && m.getDate() <= 14);
});
test('calendário: próximas datas, ordem e rótulos', () => {
  const p = proximas(new Date(2026, 11, 29), 3);
  assert.equal(p.length, 3);
  assert.ok(p[0].faltam <= p[1].faltam && p[1].faltam <= p[2].faltam);
  assert.equal(p[0].rotulo, 'Produzir agora');            // Volta às aulas: 34 dias
  assert.ok(p.every(d => d.nichos.length > 0));
  assert.equal(proximas(new Date(2027, 4, 9), 1)[0].faltam, 0);   // no próprio dia ainda conta
  assert.equal(proximas(new Date(2027, 4, 9), 1)[0].rotulo, 'Última chamada');
});

test('ritmo e classificação continuam iguais', () => {
  const i = { vendas:1000, h:serie('2026-12-01', Array(8).fill(4)) };   // 4/dia = 120/mês
  const r = ritmo(i);
  assert.ok(Math.abs(r.mes - 120*7/7*1) < 1);
  assert.equal(classificar({ ...i, vendas:300 }, { min:100, max:150, recentes:true }), 'confirmado');
});

test('tendência: acelerando, esfriando, estável e dados insuficientes', () => {
  const acelera = { h:serie('2026-12-01', [...Array(8).fill(2), ...Array(8).fill(5)]) };
  const t1 = tendencia(acelera); assert.equal(t1.sinal, 'acelerando'); assert.ok(t1.variacao > 100);
  const esfria = { h:serie('2026-12-01', [...Array(8).fill(6), ...Array(8).fill(2)]) };
  const t2 = tendencia(esfria); assert.equal(t2.sinal, 'esfriando'); assert.ok(t2.variacao < -50);
  const estavel = { h:serie('2026-12-01', Array(16).fill(4)) };
  assert.equal(tendencia(estavel).sinal, 'estavel');
  assert.equal(tendencia({ h:serie('2026-12-01', Array(6).fill(5)) }), null);               // poucos dias
  assert.equal(tendencia({ h:serie('2026-12-01', Array(16).fill(0)) }), null);              // sem vendas: só ruído
  const caiu = serie('2026-12-01', Array(16).fill(3)); caiu.at(-1).v = 10;
  assert.equal(tendencia({ h:caiu }), null);                                                // total diminuiu
  const nova = tendencia({ h:serie('2026-12-01', [...Array(9).fill(0), ...Array(7).fill(3)]) });
  assert.equal(nova.sinal, 'acelerando'); assert.equal(nova.variacao, null);                // saiu do zero
});

const anuncios = [
  { id:'1', nome:'Suporte Controle Video Game Parede Impressão 3D', preco:40, vendas:900, nota:4.9, loja:'Loja A', link:'https://x/1' },
  { id:'2', nome:'Suporte Parede Controle Video Game PS5 Xbox', preco:35, vendas:400, nota:4.4, loja:'Loja B', link:'https://x/2' },
  { id:'3', nome:'Suporte Controle Video Game Mesa', preco:50, vendas:100, nota:4.7, loja:'Loja B', link:'https://x/3' },
  { id:'4', nome:'Vaso Decorativo Geométrico', preco:30, vendas:50, nota:4.8, loja:'Loja C', link:'https://x/4' }
];
test('concorrência: parecidos, vendedores, preço e líderes', () => {
  const item = anuncios[0];
  assert.deepEqual(parecidosDe(item, anuncios).map(o => o.id).sort(), ['2','3']);
  assert.equal(concorrentes(item, anuncios), 2);
  const c = concorrencia(item, anuncios);
  assert.equal(c.n, 2); assert.equal(c.vendedores, 2);
  assert.equal(c.preco.min, 35); assert.equal(c.preco.max, 50); assert.equal(c.preco.mediana, 42.5);
  assert.equal(c.lideres[0].esteAnuncio, true); assert.equal(c.lideres[1].loja, 'Loja B');
  assert.equal(concorrencia(anuncios[3], anuncios).n, 0);
});
test('nota usa a mesma contagem de concorrentes', () => {
  const n = nota(anuncios[0], { itens:anuncios, lucroHora:5, max:150 });
  assert.equal(n.conc, 2);
});

const modelos = [
  { id:'m1', nome:'suporte_controle_parede', tempoMin:150, gramas:45 },
  { id:'m2', nome:'vaso geometrico', tempoMin:200, gramas:80 },
  { id:'m3', nome:'suporte controle video game', tempoMin:0, gramas:0 },          // não fatiado: não serve para a conta
  { id:'m4', nome:'chaveiro', tempoMin:20, gramas:5 }
];
test('modelo da Oficina: acha só se for fatiado e parecido', () => {
  assert.equal(acharModelo(anuncios[0], modelos)?.id, 'm1');
  assert.equal(acharModelo(anuncios[3], modelos)?.id, 'm2');
  assert.equal(acharModelo({ id:'9', nome:'Chaveiro Personalizado 3D' }, modelos), null);   // 1 palavra só: não arrisca
  assert.equal(modelosParecidos(anuncios[0], modelos, 2).length, 2);
});
test('potencial por mês', () => {
  const p = potencial({ mes:100, lucro:8, horas:2 }, 10);
  assert.equal(p.pecas, 10); assert.equal(p.horasMaquina, 20); assert.equal(p.lucroMes, 80);
  assert.equal(potencial({ mes:null, lucro:8, horas:2 }), null);
  assert.equal(potencial({ mes:100, lucro:8, horas:0 }), null);
});
test('tipo3d não mudou', () => { assert.equal(tipo3d('Camiseta algodão'), 'não parece'); assert.equal(tipo3d('Vaso impressão 3d'), 'feito em 3D'); });
