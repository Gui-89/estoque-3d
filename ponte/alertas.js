// Avisos do Radar no celular (Telegram):
//  🎯 um anúncio entrou nos critérios (ritmo confirmado em 7 dias ou mais)
//  📉 um favorito seu está esfriando
// Precisa de "telegram" no config.json (veja o LEIA-ME). Sem isso, fica desligado e o resto da ponte segue normal.
import { ritmo, classificar, tipo3d, tendencia } from './regras-radar.js';

const DIA = 864e5;
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const chave = (tipo, id) => `${tipo}_${String(id).replace(/[^\w-]/g, '_')}`;

// Decide o que avisar. Sem Firebase e sem rede, para dar para testar.
//  itens: anúncios coletados (todos os nichos) · favoritos: [{ id, ...dados guardados }]
//  avisados: Map(chave -> { em }) do que já foi avisado · cfg: { min, max, recentes, quedaPct }
export function decidir({ itens, favoritos, avisados, cfg, agora = Date.now() }){
  const vivos = new Map((itens || []).map(i => [i.id, i]));
  const alertas = [];
  for(const i of vivos.values()){
    const k = chave('entrou', i.id);
    if(avisados.has(k) || tipo3d(i.nome) === 'não parece' || classificar(i, cfg) !== 'confirmado') continue;
    const mes = ritmo(i).mes ?? 0;
    alertas.push({ chave:k, tipo:'entrou', nome:i.nome,
      texto:`🎯 Entrou nos critérios do Radar\n${i.nome}\n~${Math.round(mes)}/mês · ${brl(i.preco)} · ★ ${Number(i.nota || 0).toFixed(1)} · ${i.loja || ''}\n${i.link || ''}`.trim() });
  }
  for(const f of favoritos || []){
    const i = vivos.get(f.id) || f;                 // anúncio vivo se ainda estiver coletado; senão o que foi guardado
    const k = chave('esfriou', f.id), ja = avisados.get(k);
    if(ja && agora - ja.em < 14*DIA) continue;
    const t = tendencia(i);
    if(!t || t.sinal !== 'esfriando' || t.variacao === null || t.variacao > -(cfg.quedaPct ?? 30)) continue;
    alertas.push({ chave:k, tipo:'esfriou', nome:i.nome,
      texto:`📉 Favorito esfriando (${Math.round(t.variacao)}%)\n${i.nome}\n${t.semana.toFixed(0)}/semana contra ${t.anterior.toFixed(0)}/semana antes\n${i.link || ''}`.trim() });
  }
  return alertas;
}

export async function enviarTelegram(config, texto){
  const t = config.telegram;
  if(!t?.token || !t?.chatId) return false;
  const r = await fetch(`https://api.telegram.org/bot${t.token}/sendMessage`, {
    method:'POST', headers:{ 'content-type':'application/json' },
    body: JSON.stringify({ chat_id:t.chatId, text:texto, disable_web_page_preview:true })
  });
  if(!r.ok) throw new Error('o Telegram respondeu ' + r.status);
  return true;
}

export function iniciarAlertas({ db, config, log }){
  if(!config.telegram?.token || !config.telegram?.chatId){ log('Avisos do Radar desligados (falta "telegram" no config.json)'); return; }
  const cfg = { min:config.radar?.min ?? 100, max:config.radar?.max ?? 150, recentes:config.radar?.recentes ?? true, quedaPct:config.radar?.quedaPct ?? 30 };
  let nichos = [], favoritos = [], prontos = 0, timer = null, rodando = false;
  const agendar = () => { clearTimeout(timer); timer = setTimeout(avaliar, 30000); };   // espera a coleta terminar de gravar
  const erro = nome => e => log(`Avisos do Radar: erro ao ler ${nome}:`, e.message);
  db.collection('radar_nichos').onSnapshot(s => { nichos = s.docs.map(d => d.data()); prontos |= 1; agendar(); }, erro('radar_nichos'));
  db.collection('radar_favoritos').onSnapshot(s => { favoritos = s.docs.map(d => ({ id:d.id, ...d.data() })); prontos |= 2; agendar(); }, erro('radar_favoritos'));

  async function avaliar(){
    if(rodando || prontos !== 3) return;
    rodando = true;
    try{
      const itens = [...new Map(nichos.flatMap(n => n.itens || []).map(i => [i.id, i])).values()];
      const col = db.collection('radar_alertas');
      const snap = await col.get();
      const avisados = new Map(snap.docs.map(d => [d.id, d.data()]));
      const alertas = decidir({ itens, favoritos, avisados, cfg });
      const agora = Date.now();
      if(!avisados.has('_inicio')){
        // Primeira vez: não despeja de uma vez o que já existia; marca como visto e avisa só das novidades daqui para frente
        for(const a of alertas) await col.doc(a.chave).set({ tipo:a.tipo, nome:a.nome, em:agora, silencioso:true });
        await col.doc('_inicio').set({ em:agora });
        await enviarTelegram(config, `✅ Avisos do Radar ligados.\n${alertas.filter(a => a.tipo === 'entrou').length} anúncio(s) já estavam nos critérios e ${alertas.filter(a => a.tipo === 'esfriou').length} favorito(s) já estavam esfriando; vou avisar só das novidades.`);
        log('Avisos do Radar ligados');
        return;
      }
      const lote = alertas.slice(0, 8), resto = alertas.slice(8);
      for(const a of lote){
        await enviarTelegram(config, a.texto);
        await col.doc(a.chave).set({ tipo:a.tipo, nome:a.nome, em:Date.now() });
        await new Promise(r => setTimeout(r, 400));
      }
      if(resto.length){
        await enviarTelegram(config, `📡 Radar: mais ${resto.length} novidade(s). Abra o Print Scout para ver.`);
        for(const a of resto) await col.doc(a.chave).set({ tipo:a.tipo, nome:a.nome, em:Date.now() });
      }
      if(alertas.length) log(`Avisos do Radar: ${alertas.length} enviado(s)`);
    }catch(e){ log('Avisos do Radar: erro:', e.message); }
    finally{ rodando = false; }
  }
}
