// Limpeza noturna das conversas dos GRUPOS ARQUIVADOS (regra do CEO 16/10 e 21/10/2026).
// Funcoes puras (sem WhatsApp, sem rede), para poder testar. O server.mjs so as chama.
// Nunca apaga o grupo, nunca sai do grupo, nunca toca em grupo nao arquivado, nunca mexe no D1/R2/crm.

export const EXCECAO_PADRAO = /atendimento|apoio|\badms?\b|reuni[aã]o|ensinament/i;

// "HH:MM" (America/Sao_Paulo). Invalido ou vazio -> padrao.
export function parseHorario(valor, padrao = '00:00') {
  const m = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(String(valor ?? ''));
  const [h, mi] = m ? [Number(m[1]), Number(m[2])] : padrao.split(':').map(Number);
  return { hour: h, minute: mi };
}

// Janela de 10 minutos a partir do horario configurado (a verificacao roda a cada 60 s).
export function dentroDaJanela(parts, at, janelaMin = 10) {
  const agora = Number(parts.hour) * 60 + Number(parts.minute);
  const ini = at.hour * 60 + at.minute;
  const fim = ini + janelaMin;
  return agora >= ini && agora < fim;
}

// Decide se a rotina noturna roda agora. Falha fechada: precisa das DUAS chaves e do WhatsApp aberto.
export function deveRodarAgora({ env = {}, parts, state = {}, status, rodando = false }) {
  if (env.CRM_ALLOW_DESTRUCTIVE_MAINTENANCE !== '1' || env.CRM_NIGHTLY_MAINTENANCE !== '1') return false;
  if (status !== 'open' || rodando) return false;
  const data = `${parts.year}-${parts.month}-${parts.day}`;
  if (state.lastDate === data) return false;
  return dentroDaJanela(parts, parseHorario(env.CRM_ARCHIVED_CLEAR_AT, '00:00'));
}

// Excecoes: grupos que NUNCA sao limpos. Padrao + CRM_ARCHIVED_CLEAR_KEEP (jids ou trechos do nome, separados por virgula).
export function ehExcecao(nome, jid, env = {}) {
  const n = String(nome || '');
  if (EXCECAO_PADRAO.test(n)) return true;
  const extras = String(env.CRM_ARCHIVED_CLEAR_KEEP || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return extras.some(x => String(jid || '').toLowerCase() === x || n.toLowerCase().includes(x));
}

// Planeja a rodada (sem mutar nada). Retorna { elegiveis, pulados }.
//  grupos: objetos { id, subject }   chats: mapa jid -> { archived, name }
//  msgsDe(jid): mensagens guardadas na ponte (so para detectar disparo recente)
//  osRecentes(jid): true se ha O.S. arquivada recente nesse grupo
//  motivoProtecao(grupo, jid): texto do motivo se o grupo e protegido (cliente/etiqueta), senao null
export function planejarLimpeza({ grupos, chats = {}, env = {}, agoraSeg = Math.floor(Date.now() / 1000), msgsDe = () => [], osRecentes = () => false, motivoProtecao = () => null }) {
  const max = Math.max(1, Number(env.CRM_ARCHIVED_CLEAR_MAX || 200));
  const elegiveis = [], pulados = [];
  for (const g of grupos) {
    const jid = g?.id;
    const nome = g?.subject || chats[jid]?.name || '';
    if (!String(jid || '').endsWith('@g.us')) continue;
    if (chats[jid]?.archived !== true) continue; // grupo nao arquivado: nunca toca
    if (ehExcecao(nome, jid, env)) { pulados.push({ id: jid, name: nome, motivo: 'excecao' }); continue; }
    // Protecoes extras (regra do CEO 09/11): grupo de cliente ou com a etiqueta 'Grupos com clientes' nunca e limpo.
    const prot = motivoProtecao(g, jid);
    if (prot) { pulados.push({ id: jid, name: nome, motivo: prot }); continue; }
    const msgs = (msgsDe(jid) || []).filter(m => !m.deleted);
    // Victoria disparando servico nesse grupo (mensagem nossa nas ultimas 2 h) -> nao limpa hoje
    if (osRecentes(jid) || msgs.some(m => m.fromMe && agoraSeg - Number(m.timestamp) < 2 * 3600)) { pulados.push({ id: jid, name: nome, motivo: 'disparo_recente' }); continue; }
    if (elegiveis.length >= max) { pulados.push({ id: jid, name: nome, motivo: 'limite_da_rodada' }); continue; }
    elegiveis.push({ id: jid, name: nome, mensagensNaPonte: msgs.length, ultimaAtividade: chats[jid]?.conversationTimestamp ?? null });
  }
  return { elegiveis, pulados };
}

// Resumo curto para log/alerta. ack = o servidor do WhatsApp aceitou o pedido de limpar (nao prova que o celular aplicou).
export function resumir(resultados) {
  const r = { grupos: resultados.length, aceitos: 0, falhas: 0, pulados: 0, motivosPulo: {} };
  for (const x of resultados) {
    if (x.skipped) { r.pulados++; r.motivosPulo[x.skipped] = (r.motivosPulo[x.skipped] || 0) + 1; }
    else if (x.error) r.falhas++;
    else if (x.ack) r.aceitos++;
  }
  return r;
}

export const precisaAlertar = resumo => resumo.falhas > 0 || (resumo.grupos > 0 && resumo.aceitos === 0 && resumo.pulados < resumo.grupos);
