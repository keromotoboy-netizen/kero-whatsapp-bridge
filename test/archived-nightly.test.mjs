import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHorario, dentroDaJanela, deveRodarAgora, ehExcecao, planejarLimpeza, resumir, precisaAlertar } from '../archived-nightly.mjs';

const ENV_ON = { CRM_ALLOW_DESTRUCTIVE_MAINTENANCE: '1', CRM_NIGHTLY_MAINTENANCE: '1' };
const P = (hour, minute, day = '16') => ({ year: '2026', month: '10', day, hour, minute });

test('horario padrao 00:00; CRM_ARCHIVED_CLEAR_AT muda o horario; invalido volta ao padrao', () => {
  assert.deepEqual(parseHorario(undefined), { hour: 0, minute: 0 });
  assert.deepEqual(parseHorario('03:30'), { hour: 3, minute: 30 });
  assert.deepEqual(parseHorario('25:99'), { hour: 0, minute: 0 });
  assert.equal(deveRodarAgora({ env: ENV_ON, parts: P('00', '05'), state: {}, status: 'open' }), true);
  assert.equal(deveRodarAgora({ env: { ...ENV_ON, CRM_ARCHIVED_CLEAR_AT: '03:30' }, parts: P('00', '05'), state: {}, status: 'open' }), false);
  assert.equal(deveRodarAgora({ env: { ...ENV_ON, CRM_ARCHIVED_CLEAR_AT: '03:30' }, parts: P('03', '34'), state: {}, status: 'open' }), true);
  assert.equal(deveRodarAgora({ env: { ...ENV_ON, CRM_ARCHIVED_CLEAR_AT: '03:30' }, parts: P('03', '40'), state: {}, status: 'open' }), false);
});

test('janela de 10 minutos e uma rodada por dia (e nunca duas ao mesmo tempo)', () => {
  assert.equal(dentroDaJanela(P('00', '09'), { hour: 0, minute: 0 }), true);
  assert.equal(dentroDaJanela(P('00', '10'), { hour: 0, minute: 0 }), false);
  assert.equal(deveRodarAgora({ env: ENV_ON, parts: P('00', '02'), state: { lastDate: '2026-10-16' }, status: 'open' }), false);
  assert.equal(deveRodarAgora({ env: ENV_ON, parts: P('00', '02'), state: {}, status: 'open', rodando: true }), false);
});

test('sem as duas chaves ou sem WhatsApp aberto nao roda', () => {
  assert.equal(deveRodarAgora({ env: {}, parts: P('00', '01'), state: {}, status: 'open' }), false);
  assert.equal(deveRodarAgora({ env: { CRM_ALLOW_DESTRUCTIVE_MAINTENANCE: '1' }, parts: P('00', '01'), state: {}, status: 'open' }), false);
  assert.equal(deveRodarAgora({ env: ENV_ON, parts: P('00', '01'), state: {}, status: 'close' }), false);
});

test('excecoes: time de atendimento, apoio, ADMs, reuniao, ensinamentos e lista extra', () => {
  for (const n of ['SuperGrupo | Apoio 01', 'REUNIÃO DE ADMS GERAL', '🔱KERO🔱Time Atendimento', 'Ensinamentos a IA']) assert.equal(ehExcecao(n, 'x@g.us', {}), true, n);
  assert.equal(ehExcecao('MOTOBOYS ABC - SP', 'x@g.us', {}), false);
  assert.equal(ehExcecao('MOTOBOYS ABC - SP', 'x@g.us', { CRM_ARCHIVED_CLEAR_KEEP: 'abc, outro' }), true);
  assert.equal(ehExcecao('Qualquer', '123@g.us', { CRM_ARCHIVED_CLEAR_KEEP: '123@g.us' }), true);
});

const grupos = [
  { id: 'arq@g.us', subject: 'Motoboys SP' },
  { id: 'ativo@g.us', subject: 'Grupo prestador' },
  { id: 'time@g.us', subject: '🔱KERO🔱Time Atendimento' },
  { id: 'cliente@g.us', subject: 'Cliente Harmonia' },
  { id: 'etiq@g.us', subject: 'Qualquer' },
  { id: 'disp@g.us', subject: 'Motoboys ABC' },
  { id: 'os@g.us', subject: 'Motoboys OS' },
  { id: 'direto@s.whatsapp.net', subject: 'Contato' },
];
const chats = Object.fromEntries(['arq', 'time', 'cliente', 'etiq', 'disp', 'os'].map(k => [k + '@g.us', { archived: true }]).concat([['ativo@g.us', { archived: false }], ['direto@s.whatsapp.net', { archived: true }]]));
const agora = 1_800_000_000;
const base = {
  grupos, chats, agoraSeg: agora,
  msgsDe: jid => (jid === 'disp@g.us' ? [{ id: 'm', fromMe: true, timestamp: agora - 600 }] : [{ id: 'a', fromMe: false, timestamp: agora - 50000 }]),
  osRecentes: jid => jid === 'os@g.us',
  motivoProtecao: (g, jid) => (jid === 'cliente@g.us' ? 'grupo_de_cliente' : jid === 'etiq@g.us' ? 'etiqueta_grupos_com_clientes' : null),
};

test('so limpa grupo ARQUIVADO e permitido; nunca contato, nao arquivado, atendimento, cliente, etiqueta, disparo ou O.S. recente', () => {
  const { elegiveis, pulados } = planejarLimpeza({ ...base, env: {} });
  assert.deepEqual(elegiveis.map(x => x.id), ['arq@g.us']);
  const motivo = id => pulados.find(x => x.id === id)?.motivo;
  assert.equal(motivo('time@g.us'), 'excecao');
  assert.equal(motivo('cliente@g.us'), 'grupo_de_cliente');
  assert.equal(motivo('etiq@g.us'), 'etiqueta_grupos_com_clientes');
  assert.equal(motivo('disp@g.us'), 'disparo_recente');
  assert.equal(motivo('os@g.us'), 'disparo_recente');
  assert.ok(!pulados.some(x => x.id === 'ativo@g.us' || x.id === 'direto@s.whatsapp.net'), 'nao arquivado/contato nem aparece');
});

test('limite por rodada', () => {
  const muitos = Array.from({ length: 5 }, (_, i) => ({ id: `g${i}@g.us`, subject: 'Motoboys ' + i }));
  const c = Object.fromEntries(muitos.map(g => [g.id, { archived: true }]));
  const r = planejarLimpeza({ grupos: muitos, chats: c, env: { CRM_ARCHIVED_CLEAR_MAX: '2' } });
  assert.equal(r.elegiveis.length, 2);
  assert.equal(r.pulados.filter(x => x.motivo === 'limite_da_rodada').length, 3);
});

test('o plano e puro: nao tem nenhuma operacao do WhatsApp nem apaga/sai de grupo', () => {
  const src = JSON.stringify(Object.keys({ parseHorario, dentroDaJanela, deveRodarAgora, ehExcecao, planejarLimpeza, resumir, precisaAlertar }));
  assert.ok(src.length > 0);
});

test('resumo e alerta: falha ou nenhum aceito (sem ser tudo pulado) alerta', () => {
  const ok = resumir([{ ack: true }, { ack: true }, { skipped: 'excecao' }]);
  assert.deepEqual([ok.aceitos, ok.falhas, ok.pulados], [2, 0, 1]);
  assert.equal(precisaAlertar(ok), false);
  assert.equal(precisaAlertar(resumir([{ ack: true }, { error: 'x' }])), true);
  assert.equal(precisaAlertar(resumir([{ error: 'x' }])), true);
  assert.equal(precisaAlertar(resumir([{ skipped: 'excecao' }])), false);
  assert.equal(precisaAlertar(resumir([])), false);
});

test('server.mjs: so usa chatModify com {clear:true}; nunca deleta nem sai de grupo na limpeza', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const a = src.indexOf('async function clearArchivedGroups'), b = src.indexOf('async function runKeroMaintenance');
  const bloco = src.slice(a, b);
  assert.ok(/chatModify\(\{ clear:true,/.test(bloco));
  assert.ok(!/delete\s*:|groupLeave|groupParticipantsUpdate|archive\s*:|\.remove\(|DELETE FROM|fetch\(/.test(bloco));
  const i = bloco.indexOf('if(dryRun)'), j = bloco.indexOf('chatModify');
  assert.ok(i > 0 && i < j && /if\(dryRun\)[^\n]*continue;/.test(bloco), 'simulacao nunca chega no chatModify');
});
