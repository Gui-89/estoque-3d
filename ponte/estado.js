// Funções puras: juntar as mensagens da impressora e resumir o que a tela precisa

// A1 e P1 mandam só o que mudou, então cada mensagem é somada ao estado anterior
export function juntar(atual, novo){
  if(Array.isArray(novo)){
    if(!Array.isArray(atual) || !novo.every(x => x && typeof x === 'object' && 'id' in x)) return novo;
    const porId = new Map(atual.map(x => [x.id, x]));
    novo.forEach(x => porId.set(x.id, juntar(porId.get(x.id), x)));
    return [...porId.values()];
  }
  if(novo && typeof novo === 'object'){
    const out = { ...(atual && typeof atual === 'object' ? atual : {}) };
    for(const [k,v] of Object.entries(novo)) out[k] = juntar(out[k], v);
    return out;
  }
  return novo;
}

const cor = c => /^[0-9a-f]{6}/i.test(c || '') ? '#' + c.slice(0,6) : '';

export function resumir(p){
  const ativa = Number(p.ams?.tray_now ?? 255);
  const bandejas = [];
  (p.ams?.ams || []).forEach(u => (u.tray || []).forEach(t => {
    if(!t.tray_type) return;
    const n = Number(u.id)*4 + Number(t.id);
    bandejas.push({ slot:`${n+1}`, tipo:String(t.tray_type), cor:cor(t.tray_color), ativa:n === ativa });
  }));
  if(p.vt_tray?.tray_type) bandejas.push({ slot:'Ext', tipo:String(p.vt_tray.tray_type), cor:cor(p.vt_tray.tray_color), ativa:ativa === 254 });
  return {
    estado: String(p.gcode_state || 'DESCONHECIDO'),
    arquivo: String(p.subtask_name || ''),
    progresso: Number(p.mc_percent) || 0,
    restanteMin: Number(p.mc_remaining_time) || 0,
    bico: Math.round(Number(p.nozzle_temper) || 0),
    mesa: Math.round(Number(p.bed_temper) || 0),
    camada: Number(p.layer_num) || 0,
    camadas: Number(p.total_layer_num) || 0,
    erro: Number(p.print_error) || 0,
    velocidade: Number(p.spd_lvl) || 0,
    luz: (p.lights_report || []).find(l => l.node === 'chamber_light')?.mode === 'on',
    bandejas
  };
}

// Traduz um pedido do painel no comando MQTT. Devolve null se não for permitido.
export function montarComando({ acao, valor }){
  if(['pause','resume','stop'].includes(acao)) return { print:{ sequence_id:'0', command:acao, param:'' } };
  if(acao === 'speed' && [1,2,3,4].includes(valor)) return { print:{ sequence_id:'0', command:'print_speed', param:String(valor) } };
  if(acao === 'light') return { system:{ sequence_id:'0', command:'ledctrl', led_node:'chamber_light', led_mode:valor ? 'on' : 'off', led_on_time:500, led_off_time:500, loop_times:0, interval_time:0 } };
  return null;
}
