import fs from 'node:fs';
import path from 'node:path';
import { WAMessageStubType } from 'baileys';

const MEDIA_RECENTE_MS = Math.max(0, Number(process.env.CRM_MEDIA_RECENT_H || 72)) * 3600e3; // KERO-PONTE-MIDIA-20261201
const configuredMessageCap = Number(process.env.CRM_MAX_MESSAGES_PER_CHAT || 0);
const MAX_MESSAGES_PER_CHAT =
  Number.isFinite(configuredMessageCap) && configuredMessageCap > 0
    ? Math.max(500, Math.min(100000, configuredMessageCap))
    : 0;

const numberValue = value => {
  if (value == null) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value?.toNumber === 'function') return value.toNumber();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const unwrapMessage = message => {
  if (!message) return null;
  if (message.ephemeralMessage?.message) return unwrapMessage(message.ephemeralMessage.message);
  if (message.viewOnceMessage?.message) return unwrapMessage(message.viewOnceMessage.message);
  if (message.viewOnceMessageV2?.message) return unwrapMessage(message.viewOnceMessageV2.message);
  // 23/11/2026: comprovante em PDF/imagem com legenda vinha embrulhado e virava [Mensagem] (Termoprol 19/11 13:13)
  if (message.documentWithCaptionMessage?.message) return unwrapMessage(message.documentWithCaptionMessage.message);
  if (message.viewOnceMessageV2Extension?.message) return unwrapMessage(message.viewOnceMessageV2Extension.message);
  if (message.deviceSentMessage?.message) return unwrapMessage(message.deviceSentMessage.message);
  return message;
};

// 23/10/2026: mensagem marcada (responder citando): id + texto da mensagem citada
const quotedInfo = m => {
  const ctx = m && Object.values(m).find(v => v && typeof v === 'object' && v.contextInfo?.stanzaId)?.contextInfo;
  if (!ctx) return null;
  return { id: ctx.stanzaId, participant: ctx.participant || null, text: ctx.quotedMessage ? messageText(ctx.quotedMessage).slice(0, 600) : '' };
};
const messageText = message => {
  const m = unwrapMessage(message);
  if (!m) return '';
  if (m.conversation) return m.conversation;
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text;
  if (m.imageMessage) return m.imageMessage.caption || '📷 Imagem';
  if (m.videoMessage) return m.videoMessage.caption || '🎥 Vídeo';  if (m.audioMessage) return '🎵 Áudio';
  if (m.documentMessage) return '📄 ' + (m.documentMessage.fileName || 'Documento');
  if (m.stickerMessage) return '🖼️ Figurinha';
  if (m.contactMessage) return '👤 Contato';
  if (m.contactsArrayMessage) return '👥 Contatos';
  if (m.locationMessage) return '📍 Localização';
  if (m.liveLocationMessage) return '📍 Localização ao vivo';
  if (m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3) return '📊 Enquete';
  if (m.reactionMessage) return '↪️ Reação';
  // KERO 28/11 (CEO): tipos que viravam "[Mensagem]" e escondiam conteudo real (botao, template, lista, ligacao...)
  if (m.buttonsResponseMessage) return '🔘 ' + (m.buttonsResponseMessage.selectedDisplayText || m.buttonsResponseMessage.selectedButtonId || 'Botão');
  if (m.listResponseMessage) return '🔘 ' + [m.listResponseMessage.title, m.listResponseMessage.description].filter(Boolean).join(' - ');
  if (m.templateButtonReplyMessage) return '🔘 ' + (m.templateButtonReplyMessage.selectedDisplayText || 'Botão');
  if (m.interactiveResponseMessage) { let t = m.interactiveResponseMessage.body?.text || ''; try { const p = JSON.parse(m.interactiveResponseMessage.nativeFlowResponseMessage?.paramsJson || '{}'); t = t || p.id || p.title || ''; } catch { /* sem json */ } return '🔘 ' + (t || 'Resposta interativa'); }
  if (m.templateMessage) { const h = m.templateMessage.hydratedTemplate || m.templateMessage.hydratedFourRowTemplate || m.templateMessage.fourRowTemplate || {}; const t = [h.hydratedTitleText, h.hydratedContentText, h.hydratedFooterText].filter(Boolean).join(' | '); if (t) return t; }
  if (m.buttonsMessage) { const t = [m.buttonsMessage.contentText, m.buttonsMessage.footerText].filter(Boolean).join(' | '); if (t) return t; }
  if (m.interactiveMessage) { const t = [m.interactiveMessage.header?.title, m.interactiveMessage.body?.text, m.interactiveMessage.footer?.text].filter(Boolean).join(' | '); if (t) return t; }
  if (m.listMessage) { const t = [m.listMessage.title, m.listMessage.description].filter(Boolean).join(' | '); if (t) return t; }
  if (m.pollUpdateMessage) return '📊 Voto em enquete';
  if (m.call) return '📞 Ligação';
  if (m.ptvMessage) return '🎥 Vídeo (recado)';
  if (m.orderMessage) return '🛒 Pedido';
  if (m.groupInviteMessage) return '👥 Convite de grupo';
  if (m.eventMessage) return '📅 Evento';
  return '[Mensagem]';
};

const messageType = message => {
  const m = unwrapMessage(message);
  if (!m) return 'unknown';
  return Object.keys(m).find(k => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage') || Object.keys(m)[0] || 'unknown';
};

const thumbnailDataUrl = (bytes, mimetype = 'image/jpeg') => {
  if (!bytes) return null;
  try {
    const buffer = Buffer.from(bytes);
    if (!buffer.length) return null;
    return `data:${mimetype};base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  }
};

const mediaInfo = message => {
  const m = unwrapMessage(message);
  if (!m) return null;

  if (m.imageMessage) {
    const x = m.imageMessage;
    return {
      kind: 'image',
      mimetype: x.mimetype || 'image/jpeg',
      fileName: x.fileName || null,
      width: numberValue(x.width),
      height: numberValue(x.height),
      size: numberValue(x.fileLength),
      duration: 0,
      thumbnail: thumbnailDataUrl(x.jpegThumbnail, 'image/jpeg')
    };
  }
  if (m.videoMessage) {
    const x = m.videoMessage;
    return {
      kind: 'video',
      mimetype: x.mimetype || 'video/mp4',
      fileName: x.fileName || null,
      width: numberValue(x.width),
      height: numberValue(x.height),
      size: numberValue(x.fileLength),
      duration: numberValue(x.seconds),
      thumbnail: thumbnailDataUrl(x.jpegThumbnail, 'image/jpeg')
    };
  }
  if (m.documentMessage) {
    const x = m.documentMessage;
    return {
      kind: 'document',
      mimetype: x.mimetype || 'application/octet-stream',
      fileName: x.fileName || null,
      width: 0,
      height: 0,
      size: numberValue(x.fileLength),
      duration: 0,
      thumbnail: thumbnailDataUrl(x.jpegThumbnail, 'image/jpeg')
    };
  }
  if (m.audioMessage) {
    const x = m.audioMessage;
    return {
      kind: x.ptt ? 'voice' : 'audio',
      mimetype: x.mimetype || 'audio/ogg',
      fileName: x.fileName || null,
      width: 0,
      height: 0,
      size: numberValue(x.fileLength),
      duration: numberValue(x.seconds),
      thumbnail: null
    };
  }
  if (m.stickerMessage) {
    const x = m.stickerMessage;
    return {
      kind: 'sticker',
      mimetype: x.mimetype || 'image/webp',
      fileName: null,
      width: numberValue(x.width),
      height: numberValue(x.height),
      size: numberValue(x.fileLength),
      duration: 0,
      thumbnail: thumbnailDataUrl(x.jpegThumbnail, 'image/jpeg')
    };
  }
  return null;
};

const safeNameFromJid = jid => {
  if (!jid) return 'Sem nome';
  return jid.split('@')[0]?.replace(/\D/g, '') || jid;
};

// Baileys as vezes grava o horario como Long ({low, high}); Number() disso da NaN e embaralha a ordem da lista
// de conversas (conversa nova ia parar no meio e o atendente, que le so as 25 primeiras, nao via). 23/10/2026
const tsNum = v => { if (v && typeof v === 'object') v = typeof v.toNumber === 'function' ? v.toNumber() : Number(v.low || 0) + Number(v.high || 0) * 4294967296; const n = Number(v); return Number.isFinite(n) ? n : 0; };
const chatTs = c => tsNum(c?.lastMessageTimestamp) || tsNum(c?.conversationTimestamp);
// 23/10/2026: o mapa LID->numero as vezes vem com o aparelho ("5511...:0@s.whatsapp.net") e a mesma conversa virava duas;
// o atendente lia uma e mandava na outra, e repetia perguntas. Tudo passa a usar o numero sem o ":0".
const semDevice = j => typeof j === 'string' ? j.replace(/^(\d+):\d+@s\.whatsapp\.net$/, '$1@s.whatsapp.net') : j;
export function createCrmStore(dataDir, { mirror = null, mirrorHistoryDays = 7, onMedia = null,
  keepMessagesPerChat = Math.max(0, Number(process.env.CRM_KEEP_MESSAGES_PER_CHAT || 0)) && Math.max(50, Number(process.env.CRM_KEEP_MESSAGES_PER_CHAT)) } = {}) {
  const file = path.join(path.dirname(dataDir), 'crm-state.json');
  let state = {
    version: 1, rev: 0, updatedAt: Date.now(),
    chats: {}, messages: {}, contacts: {}, groups: {},
    labels: {}, chatLabels: {}, lidMap: {}, presences: {}
  };
  let saveTimer = null;  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      state = { ...state, ...parsed };
    }
  } catch (error) {
    console.error('[crm] failed to load state', error?.message || error);
  }
  // junta as conversas que ja tinham ficado duplicadas com ":0"
  for (const k of Object.keys(state.chats || {})) {
    const base = semDevice(k); if (base === k) continue;
    const a = state.chats[k], b = state.chats[base];
    state.chats[base] = { ...(a || {}), ...(b || {}), id: base, lastMessageTimestamp: Math.max(chatTs(a), chatTs(b)) || undefined,
      lastMessage: chatTs(a) > chatTs(b) ? (a?.lastMessage || b?.lastMessage) : (b?.lastMessage || a?.lastMessage) };
    delete state.chats[k];
    const ms = [...(state.messages?.[base] || []), ...(state.messages?.[k] || [])];
    if (ms.length) { const vistos = new Set(); state.messages[base] = ms.filter(m => !vistos.has(m.id) && vistos.add(m.id)).sort((x, y) => tsNum(x.timestamp) - tsNum(y.timestamp)); }
    delete state.messages?.[k];
    if (state.chatLabels?.[k]) { state.chatLabels[base] = [...new Set([...(state.chatLabels[base] || []), ...state.chatLabels[k]])]; delete state.chatLabels[k]; }
  }
  for (const [k, v] of Object.entries(state.lidMap || {})) { const nk = semDevice(k); if (nk !== k) delete state.lidMap[k]; state.lidMap[nk] = semDevice(v); }
  for (const k of Object.keys(state.contacts || {})) { const nk = semDevice(k); if (nk !== k) { state.contacts[nk] = { ...state.contacts[k], ...(state.contacts[nk] || {}), id: nk }; delete state.contacts[k]; } }
  // CEO 31/10: limpa o nome da Kero que ficou gravado como nome de conversa de cliente/motoboy
  for (const c of Object.values(state.chats || {})) if (c?.pushName && /Kero Motoboy Atendimento/i.test(c.pushName)) delete c.pushName;
  let prunedArchived = 0;
  for (const [jid, chat] of Object.entries(state.chats || {})) {
    if (chat?.archived && state.messages[jid]) { delete state.messages[jid]; prunedArchived++; }
  }
  if (prunedArchived) console.log('[crm] archived chats pruned=' + prunedArchived);
  // KERO 20/10/2026 (CRM etapa 6, enxugar Railway): com o espelho D1 ligado, o histórico completo fica no Cloudflare
  // e o bridge guarda só as últimas N por conversa (CRM_KEEP_MESSAGES_PER_CHAT, mínimo 50). Sem espelho, não poda.
  if (mirror && keepMessagesPerChat > 0) {
    let trimmed = 0;
    for (const [jid, arr] of Object.entries(state.messages || {})) {
      if (Array.isArray(arr) && arr.length > keepMessagesPerChat) {
        arr.sort((a, b) => Number(a?.timestamp || 0) - Number(b?.timestamp || 0));
        trimmed += arr.length - keepMessagesPerChat;
        state.messages[jid] = arr.slice(-keepMessagesPerChat);
      }
    }
    if (trimmed) console.log('[crm] enxuto: mensagens antigas so no D1 =' + trimmed);
  }

  const saveNow = () => {
    try {
      state.updatedAt = Date.now();
      fs.writeFileSync(file + '.tmp', JSON.stringify(state));
      fs.renameSync(file + '.tmp', file);
    } catch (error) {
      console.error('[crm] failed to save state', error?.message || error);
    }
  };

  const touch = () => {
    state.rev = (state.rev || 0) + 1;
    state.updatedAt = Date.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 250);
  };

  const contactFor = jid => {
    const mapped = state.lidMap[jid];
    if (String(jid || '').endsWith('@lid') && mapped && String(mapped).endsWith('@s.whatsapp.net')) {
      return state.contacts[mapped] || state.contacts[jid] || {};
    }
    return state.contacts[jid] || (mapped ? state.contacts[mapped] : null) || {};
  };

  const chatName = jid => {
    const group = state.groups[jid];
    if (group?.subject) return group.subject;
    const c = contactFor(jid);
    const chat = state.chats[jid] || {};
    return c.name || c.notify || c.verifiedName || chat.name || chat.pushName || safeNameFromJid(jid);
  };

  const ensureChat = jid => {
    if (!jid || jid === 'status@broadcast') return null;
    state.chats[jid] ||= { id: jid, archived: false, unreadCount: 0 };
    return state.chats[jid];
  };

  // espelho D1 sempre usa o jid canônico (número), igual ao painel: LID e número viram uma conversa só
  mirror?.bind(jid => {
    const c = state.chats[jid] || state.chats[state.lidMap[jid]];
    if (!c) return null;
    return { jid, name: chatName(jid), archived: !!c.archived, unread: Number(c.unreadCount || 0),
      last_ts: chatTs(c) || null, last_message: c.lastMessage || null };
  });
  const upsertChat = input => {
    const jid = semDevice(input?.id);
    if (!jid || jid === 'status@broadcast') return;
    const chat = ensureChat(jid);
    const previousTs = chatTs(chat);
    const previousLastMessage = chat.lastMessage || '';
    const next = { ...input };
    delete next.conditional;
    Object.assign(chat, next);
    const incomingTs = chatTs(input);
    if (previousTs > 0 && incomingTs > 0 && incomingTs < previousTs) {
      chat.lastMessageTimestamp = previousTs;
      chat.conversationTimestamp = Math.max(previousTs, tsNum(chat.conversationTimestamp));
      if (previousLastMessage) chat.lastMessage = previousLastMessage;
    }
    if (typeof input.archived === 'boolean') chat.archived = input.archived;
    // Conversas arquivadas no WhatsApp Business não guardam mensagens no CRM (decisão CEO 20/10/2026).
    if (chat.archived) delete state.messages[jid];
    if (typeof input.unreadCount === 'number') chat.unreadCount = Math.max(0, input.unreadCount);
    mirror?.chat(canonicalJid(jid));
    touch();
  };

  const upsertContact = input => {
    if (input?.phoneNumber) input = { ...input, phoneNumber: semDevice(input.phoneNumber) };
    const jid = semDevice(input?.id);
    if (!jid) return;
    const merged = { ...(state.contacts[jid] || {}), ...input };
    state.contacts[jid] = merged;
    if (input.lid) {
      state.contacts[input.lid] = { ...(state.contacts[input.lid] || {}), ...merged, id: input.lid };
      state.lidMap[input.lid] = input.phoneNumber || jid;
    }
    if (input.phoneNumber) {
      state.contacts[input.phoneNumber] = { ...(state.contacts[input.phoneNumber] || {}), ...merged, id: input.phoneNumber };
      state.lidMap[input.phoneNumber] = input.lid || jid;
    }
    touch();
  };

  const upsertLidMapping = mapping => {
    if (!mapping?.pn || !mapping?.lid) return;
    mapping = { ...mapping, pn: semDevice(mapping.pn) };
    state.lidMap[mapping.lid] = mapping.pn;
    state.lidMap[mapping.pn] = mapping.lid;
    const pn = state.contacts[mapping.pn];
    const lid = state.contacts[mapping.lid];
    if (pn && !lid) state.contacts[mapping.lid] = { ...pn, id: mapping.lid, lid: mapping.lid, phoneNumber: mapping.pn };
    if (lid && !pn) state.contacts[mapping.pn] = { ...lid, id: mapping.pn, lid: mapping.lid, phoneNumber: mapping.pn };

    const lidChat = state.chats[mapping.lid];
    const pnChat = state.chats[mapping.pn];
    if (lidChat || pnChat) {
      const lidTs = chatTs(lidChat);
      const pnTs = chatTs(pnChat);
      const latest = lidTs > pnTs ? lidChat : pnChat;
      state.chats[mapping.pn] = {
        ...(lidChat || {}),
        ...(pnChat || {}),
        id: mapping.pn,
        unreadCount: Math.max(Number(lidChat?.unreadCount || 0), Number(pnChat?.unreadCount || 0)),
        lastMessageTimestamp: Math.max(lidTs, pnTs),
        lastMessage: latest?.lastMessage || pnChat?.lastMessage || lidChat?.lastMessage || ''
      };
    }
    touch();
  };

  const upsertGroup = input => {
    const jid = input?.id;
    if (!jid) return;
    const group = {
      id: jid,
      subject: input.subject || state.groups[jid]?.subject || jid,
      desc: input.desc || state.groups[jid]?.desc || '',
      size: input.size ?? input.participants?.length ?? state.groups[jid]?.size ?? 0,
      creation: input.creation || state.groups[jid]?.creation || 0
    };
    state.groups[jid] = { ...(state.groups[jid] || {}), ...group };
    ensureChat(jid);
    touch();
  };

  const upsertMessage = (raw, { countUnread = true } = {}) => {
    const jid = semDevice(raw?.key?.remoteJid);
    if (!jid || jid === 'status@broadcast') return;
    const id = raw?.key?.id;
    if (!id) return;
    const chat = ensureChat(jid);
    const ts = numberValue(raw.messageTimestamp) || Math.floor(Date.now() / 1000);    const unwrapped = unwrapMessage(raw.message);
    const loc = unwrapped?.liveLocationMessage || unwrapped?.locationMessage || null;
    const item = {
      id,
      jid,
      fromMe: !!raw.key.fromMe,
      participant: raw.key.participant || null,
      pushName: raw.pushName || null,
      timestamp: ts,
      text: messageText(raw.message),
      type: messageType(raw.message),
      deleted: false,
      media: mediaInfo(raw.message),
      quoted: quotedInfo(unwrapped), // 23/10: cliente marcou uma mensagem e respondeu a ela
      // 26/10 (CEO): em qual mensagem foi a reacao (a IA nao encaminha foto que a equipe ja reagiu)
      reaction: unwrapped?.reactionMessage?.key?.id ? { to: unwrapped.reactionMessage.key.id, emoji: unwrapped.reactionMessage.text || '' } : null,
      location: loc && loc.degreesLatitude != null && loc.degreesLongitude != null ? {
        latitude: Number(loc.degreesLatitude),
        longitude: Number(loc.degreesLongitude),
        accuracy: loc.accuracyInMeters == null ? null : Number(loc.accuracyInMeters),
        speed: loc.speedInMps == null ? null : Number(loc.speedInMps),
        live: !!(unwrapped?.liveLocationMessage || loc.isLive),
        sequenceNumber: numberValue(loc.sequenceNumber),
        name: loc.name || null,
        address: loc.address || null,
        caption: loc.caption || loc.comment || null
      } : null
    };

    let idx = -1;
    if (!chat.archived) {
      const arr = state.messages[jid] ||= [];
      idx = arr.findIndex(x => x.id === id);
      if (idx >= 0) arr[idx] = { ...arr[idx], ...item };
      else arr.push(item);
      arr.sort((a,b) => a.timestamp - b.timestamp);
      if (MAX_MESSAGES_PER_CHAT > 0 && arr.length > MAX_MESSAGES_PER_CHAT) {
        arr.splice(0, arr.length - MAX_MESSAGES_PER_CHAT);
      }
      if (mirror && keepMessagesPerChat > 0 && arr.length > keepMessagesPerChat) arr.splice(0, arr.length - keepMessagesPerChat);
    }

    const previousLastTs = chatTs(chat);
    if (ts >= previousLastTs) {
      chat.lastMessageTimestamp = ts;
      chat.lastMessage = item.text;
      // só a chave (sem conteúdo): o WhatsApp precisa dela para aplicar "limpar conversa" no celular
      chat.lastMessageKey = { id, remoteJid: jid, fromMe: !!raw.key.fromMe, ...(raw.key.participant ? { participant: raw.key.participant } : {}) };
    }
    if (raw.pushName && !raw.key?.fromMe && !chat.pushName) chat.pushName = raw.pushName; // CEO 31/10: mensagem NOSSA nao da nome a conversa (9 conversas estavam com o nome da Kero)
    if (countUnread && idx < 0 && !item.fromMe) chat.unreadCount = Number(chat.unreadCount || 0) + 1;
    // mídia completa de mensagem nova ao vivo vai ao R2 (chave determinística em media.r2Key)
    // KERO-PONTE-MIDIA-20261201: arquiva tambem a midia RECENTE que chegou fora do 'notify' (offline/'append'/aparelho), nao so a ao vivo. Historico antigo (replay) segue fora.
    if (onMedia && item.media && !chat.archived && (countUnread || ts * 1000 >= Date.now() - MEDIA_RECENTE_MS)) {
      const key = onMedia(raw, canonicalJid(jid), item.media);
      if (key) item.media.r2Key = key;
    }
    if (chat.archived && item.fromMe && String(jid).endsWith('@g.us') && /\d\s*KM|🔰/i.test(String(item.text || ''))) guardarOS(item);
    // histórico antigo (replay da sincronização) não vai ao D1; carga inicial é feita em lote separado
    if (mirror && !chat.archived && (countUnread || ts * 1000 >= Date.now() - mirrorHistoryDays * 86400000)) mirror.message({ ...item, jid: canonicalJid(jid) });
    else mirror?.chat(canonicalJid(jid));
    touch();
  };

  const mergeHistory = payload => {
    for (const map of payload?.lidPnMappings || []) upsertLidMapping(map);
    for (const c of payload?.contacts || []) upsertContact(c);
    for (const c of payload?.chats || []) upsertChat(c);
    for (const m of payload?.messages || []) upsertMessage(m, { countUnread: false });
  };

  const markDeleted = payload => {
    if (!payload?.keys) return;
    for (const key of payload.keys) {
      const jid = semDevice(key?.remoteJid);
      const id = key?.id;
      if (!jid || !id) continue;
      marcarOS(id);
      const arr = state.messages[jid] || [];
      const item = arr.find(x => x.id === id);
      if (item) {
        item.deleted = true;
        item.deletedAt = Date.now();
      }
      mirror?.remove(canonicalJid(jid), id);
    }
    touch();
  };

  // CEO 30/10: nos arquivados guarda SO as O.S postadas pela Kero (disparo ou a mao), por 24 h, para saber o que sobrou nos grupos.
  const guardarOS = item => {
    const l = state.osArquivadas ||= [], lim = Date.now() / 1000 - 86400;
    state.osArquivadas = l.filter(x => x.timestamp >= lim && x.id !== item.id);
    state.osArquivadas.push({ id: item.id, jid: item.jid, timestamp: item.timestamp, text: String(item.text).slice(0, 400), deleted: false });
  };
  const marcarOS = id => { const x = (state.osArquivadas || []).find(o => o.id === id); if (x) x.deleted = true; };
  const osArquivadas = () => { const lim = Date.now() / 1000 - 86400; return (state.osArquivadas || []).filter(x => x.timestamp >= lim && !x.deleted); };

  const handleMessageUpdates = updates => {
    let changed = false;
    for (const entry of updates || []) {
      const key = entry?.key;
      const update = entry?.update || {};
      const jid = semDevice(key?.remoteJid);
      const id = key?.id;
      if (!jid || !id) continue;
      const arr = state.messages[jid] || [];
      const item = arr.find(x => x.id === id);

      // WhatsApp can report SERVER_ACK(1), DELIVERY_ACK(2), READ(3), PLAYED(4)
      // asynchronously. Only store monotonic numeric status; never log message data.
      if (item && Number.isInteger(update.status) && update.status >= 0 && update.status <= 4) {
        const previous = Number.isInteger(item.deliveryStatus) ? item.deliveryStatus : -1;
        if (update.status > previous) {
          item.deliveryStatus = update.status;
          changed = true;
        }
      }

      if (update.message === null && Number(update.messageStubType) === Number(WAMessageStubType.REVOKE)) {
        marcarOS(id);
        if (item) {
          item.deleted = true;
          item.deletedAt = Date.now();
          item.deletedForEveryone = true;
          changed = true;
        }
        continue;
      }

      if (item && update.message) {
        const unwrapped = unwrapMessage(update.message);
        const loc = unwrapped?.liveLocationMessage || unwrapped?.locationMessage || null;
        if (loc && loc.degreesLatitude != null && loc.degreesLongitude != null) {
          item.location = {
            latitude: Number(loc.degreesLatitude),
            longitude: Number(loc.degreesLongitude),
            accuracy: loc.accuracyInMeters == null ? null : Number(loc.accuracyInMeters),
            speed: loc.speedInMps == null ? null : Number(loc.speedInMps),
            live: !!(unwrapped?.liveLocationMessage || loc.isLive),
            sequenceNumber: numberValue(loc.sequenceNumber),
            name: loc.name || null,
            address: loc.address || null,
            caption: loc.caption || loc.comment || null,
            updatedAt: Date.now()
          };
          changed = true;
        }
        const media = mediaInfo(update.message);
        if (media) {
          item.media = { ...(item.media || {}), ...media };
          changed = true;
        }
        const text = messageText(update.message);
        if (text && text !== '[Mensagem]') {
          item.text = text;
          item.type = messageType(update.message);
          changed = true;
        }
      }
    }
    if (changed) touch();
  };

  const upsertPresence = payload => {
    if (!payload) return;
    const now = Date.now();
    let chosen = null;
    for (const [jid, data] of Object.entries(payload.presences || {})) {
      const value = {
        lastKnownPresence: data?.lastKnownPresence || 'unavailable',
        lastSeen: data?.lastSeen == null ? null : Number(data.lastSeen),
        groupOnlineCount: data?.groupOnlineCount == null ? null : Number(data.groupOnlineCount),
        updatedAt: now
      };
      state.presences[jid] = value;
      chosen = value;
    }
    if (payload.id && chosen) state.presences[payload.id] = chosen;
    touch();
  };

  const editLabel = label => {
    if (!label?.id) return;
    if (label.deleted) delete state.labels[label.id];
    else state.labels[label.id] = { ...label };
    touch();
  };

  const labelAssociation = ({ association, type }) => {
    const chatId = association?.chatId;
    const labelId = association?.labelId;
    if (!chatId || !labelId) return;    const labels = new Set(state.chatLabels[chatId] || []);
    if (type === 'remove') labels.delete(labelId);
    else labels.add(labelId);
    state.chatLabels[chatId] = [...labels];
    touch();
  };

  const canonicalJid = jid => {
    const value = String(jid || '');
    if (value.endsWith('@lid')) {
      const mapped = state.lidMap[value];
      if (mapped && String(mapped).endsWith('@s.whatsapp.net')) return String(mapped);
    }
    return value;
  };

  const listChats = ({ archived = false, search = '', labelId = '' } = {}) => {
    const q = String(search || '').trim().toLowerCase();
    const buckets = new Map();

    for (const chat of Object.values(state.chats)) {
      const id = canonicalJid(chat.id);
      if (!id) continue;
      const bucket = buckets.get(id) || [];
      bucket.push(chat);
      buckets.set(id, bucket);
    }

    return [...buckets.entries()]
      .map(([id, members]) => {
        const canonical = state.chats[id] || members
          .slice()
          .sort((a, b) =>
            chatTs(b) -
            chatTs(a)
          )[0];
        const latest = members
          .slice()
          .sort((a, b) =>
            chatTs(b) -
            chatTs(a)
          )[0] || canonical;
        const aliases = new Set(members.map(x => x.id));
        aliases.add(id);
        const labels = [...new Set([...aliases].flatMap(alias => state.chatLabels[alias] || []))];
        const unreadCount = Math.max(0, ...members.map(x => Number(x.unreadCount || 0)));
        const contact = contactFor(id);

        return {
          id,
          name: chatName(id),
          archived: !!canonical?.archived,
          unreadCount,
          lastMessage: latest?.lastMessage || '',
          lastMessageTimestamp: chatTs(latest),
          isGroup: id.endsWith('@g.us'),
          labels,
          avatar: contact?.imgUrl && contact.imgUrl !== 'changed' ? contact.imgUrl : null,
          presence: state.presences[id] || [...aliases].map(alias => state.presences[alias]).find(Boolean) || null
        };
      })
      .filter(c => !!c.archived === !!archived)
      .filter(c => !labelId || c.labels.includes(labelId))
      .filter(c => !q || (c.name + ' ' + c.id + ' ' + c.lastMessage).toLowerCase().includes(q))
      .sort((a,b) => b.lastMessageTimestamp - a.lastMessageTimestamp);
  };

  const resolveSendJid = jid => {
    const value = String(jid || '');
    if (!value || value.endsWith('@g.us') || value.endsWith('@s.whatsapp.net')) return value;
    if (value.endsWith('@lid')) {
      const mapped = state.lidMap[value];
      if (mapped && String(mapped).endsWith('@s.whatsapp.net')) return String(mapped);
      const contact = contactFor(value);
      if (contact?.phoneNumber && String(contact.phoneNumber).endsWith('@s.whatsapp.net')) {
        return String(contact.phoneNumber);
      }
    }
    return value;
  };

  const getMessages = (jid, options = {}) => {
    const alias = state.lidMap[jid];
    const ids = [...new Set([jid, alias].filter(Boolean))];
    const byId = new Map();

    for (const id of ids) {
      for (const message of state.messages[id] || []) {
        const key = String(message?.id || '') + '|' + String(message?.fromMe ? 1 : 0);
        const current = byId.get(key);
        if (!current || Number(message?.timestamp || 0) >= Number(current?.timestamp || 0)) {
          byId.set(key, message);
        }
      }
    }

    const all = [...byId.values()].sort((a,b) => Number(a?.timestamp || 0) - Number(b?.timestamp || 0));
    const safeLimit = Math.min(500, Math.max(1, Number(options.limit || 100)));
    const before = Math.max(0, Number(options.before || 0));
    const offset = Math.max(0, Number(options.offset || 0));
    const filtered = before > 0
      ? all.filter(message => Number(message?.timestamp || 0) < before)
      : all;
    const end = Math.max(0, filtered.length - offset);
    const start = Math.max(0, end - safeLimit);
    const messages = filtered.slice(start, end);

    return {
      messages,
      total: all.length,
      hasMore: start > 0,
      nextBefore: start > 0 && messages.length ? Number(messages[0]?.timestamp || 0) : null
    };
  };

  const markReadLocal = jid => {
    const ids = [...new Set([jid, state.lidMap[jid]].filter(Boolean))];
    let changed = false;
    for (const id of ids) {
      const chat = ensureChat(id);
      if (!chat) continue;
      if (chat.unreadCount) changed = true;
      chat.unreadCount = 0;
    }
    if (changed) touch();
  };

  const snapshot = ({ archived = false, search = '', labelId = '', limit = 0, offset = 0, includeMeta = true } = {}) => {
    const allChats = listChats({ archived, search, labelId });
    const safeOffset = Math.max(0, Number(offset) || 0);
    const safeLimit = Math.max(0, Number(limit) || 0);
    const chats = safeLimit > 0
      ? allChats.slice(safeOffset, safeOffset + safeLimit)
      : allChats.slice(safeOffset);

    return {
      rev: state.rev,
      updatedAt: state.updatedAt,
      chats,
      totalChats: allChats.length,
      hasMore: safeLimit > 0 ? safeOffset + chats.length < allChats.length : false,
      labels: includeMeta ? Object.values(state.labels).filter(x => !x.deleted) : [],
      groups: includeMeta ? Object.values(state.groups).sort((a,b) => String(a.subject).localeCompare(String(b.subject))) : [],
      archivedCount: listChats({ archived: true }).length,
      unreadTotal: listChats({ archived: false }).reduce((n,c) => n + Number(c.unreadCount || 0), 0)
    };
  };

  const attach = sock => {
    sock.ev.on('messaging-history.set', mergeHistory);
    sock.ev.on('chats.upsert', chats => chats.forEach(upsertChat));
    sock.ev.on('chats.update', chats => chats.forEach(upsertChat));
    sock.ev.on('contacts.upsert', contacts => contacts.forEach(upsertContact));
    sock.ev.on('contacts.update', contacts => contacts.forEach(upsertContact));
    sock.ev.on('lid-mapping.update', upsertLidMapping);
    sock.ev.on('messages.upsert', ({ messages, type }) => messages.forEach(m => upsertMessage(m, { countUnread: type === 'notify' })));
    sock.ev.on('messages.update', handleMessageUpdates);
    sock.ev.on('messages.delete', markDeleted);
    sock.ev.on('presence.update', upsertPresence);
    sock.ev.on('groups.upsert', groups => groups.forEach(upsertGroup));
    sock.ev.on('groups.update', groups => groups.forEach(upsertGroup));
    sock.ev.on('labels.edit', editLabel);
    sock.ev.on('labels.association', labelAssociation);
  };

  const syncGroups = async sock => {
    const groups = await sock.groupFetchAllParticipating();
    Object.values(groups || {}).forEach(upsertGroup);
    return Object.keys(groups || {}).length;
  };

  return {
    osArquivadas,
    state,
    attach,
    syncGroups,
    upsertMessage,
    upsertChat,
    upsertGroup,
    upsertContact,
    upsertLidMapping,
    upsertPresence,
    snapshot,
    resolveSendJid,
    getMessages,
    markReadLocal,
    saveNow
  };
}