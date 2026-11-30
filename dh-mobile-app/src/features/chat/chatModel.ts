import type { ChatMessage, MessageReaction, MessageType } from '../../types/chat';

export function createMessageId(): string {
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isGatePassNoticeGroup(name?: string | null): boolean {
  const value = (name ?? '').trim().toLowerCase();
  return value === 'gate pass confirm' || value === 'gate pass approve';
}

function readString(record: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string') return value;
  }
  return '';
}

function readNullableString(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string') return value;
    if (value === null) return null;
  }
  return null;
}

const MESSAGE_TYPES: MessageType[] = ['Text', 'Image', 'Audio', 'Video', 'File'];

export function parseMessageReactions(value: unknown): MessageReaction[] {
  if (!Array.isArray(value)) return [];
  const reactions: MessageReaction[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const userId = readString(record, 'userId', 'UserId');
    const emoji = readString(record, 'emoji', 'Emoji');
    if (!userId || !emoji) continue;
    reactions.push({ userId, emoji });
  }
  return reactions;
}

export function parseChatMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const id = readString(record, 'id', 'Id');
  const groupId = readString(record, 'groupId', 'GroupId');
  if (!id || !groupId) return null;

  const typeValue = readString(record, 'type', 'Type');
  const type = MESSAGE_TYPES.find((item) => item.toLowerCase() === typeValue.toLowerCase()) ?? 'Text';

  return {
    id,
    groupId,
    senderId: readString(record, 'senderId', 'SenderId'),
    type,
    body: readNullableString(record, 'body', 'Body'),
    fileUrl: readNullableString(record, 'fileUrl', 'FileUrl'),
    fileName: readNullableString(record, 'fileName', 'FileName'),
    size: typeof record.size === 'number' ? record.size : typeof record.Size === 'number' ? record.Size : null,
    duration:
      typeof record.duration === 'number'
        ? record.duration
        : typeof record.Duration === 'number'
          ? record.Duration
          : null,
    createdAt: readString(record, 'createdAt', 'CreatedAt'),
    editedAt: readNullableString(record, 'editedAt', 'EditedAt'),
    deletedAt: readNullableString(record, 'deletedAt', 'DeletedAt'),
    reactions: parseMessageReactions(record.reactions ?? record.Reactions),
  };
}

export function mentionQuery(text: string, cursor: number): string | null {
  const before = text.slice(0, Math.max(0, cursor));
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (/[\s@]/.test(query)) return null;
  return query;
}

export function splitMentionParts(
  body: string,
  names: string[],
): { text: string; mention: boolean }[] {
  if (!body) return [];
  const known = [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort(
    (left, right) => right.length - left.length,
  );
  const parts: { text: string; mention: boolean }[] = [];
  let index = 0;

  while (index < body.length) {
    if (body[index] === '@') {
      const rest = body.slice(index + 1);
      const named = known.find((name) => {
        if (!rest.toLowerCase().startsWith(name.toLowerCase())) return false;
        const after = rest[name.length];
        return after == null || /[\s.,!?]/.test(after);
      });
      if (named) {
        parts.push({ text: body.slice(index, index + 1 + named.length), mention: true });
        index += 1 + named.length;
        continue;
      }
      const word = /^[^\s@]+/.exec(rest);
      if (word) {
        parts.push({ text: `@${word[0]}`, mention: true });
        index += 1 + word[0].length;
        continue;
      }
    }

    const next = body.indexOf('@', index + 1);
    const end = next === -1 ? body.length : next;
    parts.push({ text: body.slice(index, end), mention: false });
    index = end;
  }

  return parts;
}

export type MessageReply = {
  messageId: string;
  senderName: string;
  preview: string;
};

function oneLine(value: string, max: number): string {
  return value.replace(/[\r\n]/g, ' ').trim().slice(0, max);
}

/** The live chat API stores one text body, so the quoted message travels with the reply. */
export function encodeReply(text: string, reply: MessageReply): string {
  const senderName = oneLine(reply.senderName, 40) || 'Member';
  const preview = oneLine(reply.preview, 80) || 'Message';
  return `↩ ${senderName}: ${preview}\n↩↩${reply.messageId}\n${text}`;
}

export function readReply(body?: string | null): { reply: MessageReply | null; text: string } {
  const value = body || '';
  const match = /^↩ ([^:\n]+): ([^\n]*)\n↩↩([^\n]+)\n([\s\S]*)$/.exec(value);
  if (!match) return { reply: null, text: value };
  return {
    reply: {
      senderName: match[1].trim(),
      preview: match[2].trim() || 'Message',
      messageId: match[3].trim(),
    },
    text: match[4],
  };
}

export function messagePreview(message: ChatMessage): string {
  if (message.deletedAt) return 'Message deleted';
  if (message.type === 'Text') return readReply(message.body).text.trim() || 'Message';
  if (message.type === 'Image') return 'Photo';
  if (message.type === 'Audio') return 'Voice note';
  if (message.type === 'Video') return 'Video';
  return message.fileName || 'File';
}

const HAS_TIME_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** Chat timestamps are stored in UTC. A value with no offset is still UTC. */
export function parseChatInstant(value?: string | null): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const utc = HAS_TIME_ZONE.test(trimmed) ? trimmed : `${trimmed.replace(' ', 'T')}Z`;
  const date = new Date(utc);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatChatTime(value?: string | null): string {
  const date = parseChatInstant(value);
  if (!date) return '';

  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function sortMessages(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort(
    (a, b) => (parseChatInstant(a.createdAt)?.getTime() ?? 0) - (parseChatInstant(b.createdAt)?.getTime() ?? 0),
  );
}

export function upsertMessage(messages: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  const index = messages.findIndex((item) => item.id === incoming.id);
  if (index === -1) {
    return sortMessages([...messages, incoming]);
  }

  const next = messages.slice();
  next[index] = incoming;
  return sortMessages(next);
}
