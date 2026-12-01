import { chatRequest } from '../client/chatClient';
import type { ChatMessage, GroupSummary, MessageReaction, SendMessageInput } from '../../types/chat';

export function listGroups(): Promise<GroupSummary[]> {
  return chatRequest<GroupSummary[]>('/groups');
}

export function createGroup(name: string, memberUserIds: string[]): Promise<GroupSummary> {
  return chatRequest<GroupSummary>('/groups', {
    method: 'POST',
    body: JSON.stringify({ name, memberUserIds }),
  });
}

export type GroupMember = {
  userID: string;
  userName: string;
  role?: 'Admin' | 'Member';
};

function readMemberText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function parseGroupMembers(body: unknown): GroupMember[] {
  const source = Array.isArray(body)
    ? body
    : body && typeof body === 'object'
      ? ((body as { members?: unknown; data?: unknown; items?: unknown }).members ??
        (body as { data?: unknown }).data ??
        (body as { items?: unknown }).items)
      : null;
  if (!Array.isArray(source)) return [];

  const members: GroupMember[] = [];
  for (const item of source) {
    if (typeof item === 'string' && item.trim()) {
      members.push({ userID: item.trim(), userName: item.trim() });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const userID = readMemberText(
      record.userID ?? record.UserID ?? record.userId ?? record.UserId ?? record.id ?? record.Id,
    );
    if (!userID) continue;
    const userName = readMemberText(
      record.userName ?? record.UserName ?? record.name ?? record.Name,
    );
    const roleText = readMemberText(record.role ?? record.Role).toLowerCase();
    const role = roleText === 'admin' || roleText === '1' ? 'Admin' : roleText === 'member' || roleText === '0' ? 'Member' : undefined;
    members.push({ userID, userName: userName || userID, role });
  }
  return members;
}

/** Null means the chat server has no member list yet. An empty array means the group has no members. */
export async function listGroupMembers(groupId: string): Promise<GroupMember[] | null> {
  try {
    const body = await chatRequest<unknown>(`/groups/${groupId}/members`);
    return parseGroupMembers(body);
  } catch {
    return null;
  }
}

export function addGroupMember(groupId: string, userId: string): Promise<void> {
  return chatRequest<void>(`/groups/${groupId}/members`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

export function updateGroup(
  groupId: string,
  name: string,
  photoUrl?: string | null,
): Promise<GroupSummary> {
  return chatRequest<GroupSummary>(`/groups/${groupId}`, {
    method: 'PATCH',
    body: JSON.stringify({ name, photoUrl: photoUrl ?? null }),
  });
}

export function removeGroupMember(groupId: string, userId: string): Promise<void> {
  return chatRequest<void>(`/groups/${groupId}/members/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function listMessages(
  groupId: string,
  before?: string,
  limit = 50,
): Promise<ChatMessage[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) {
    params.set('before', before);
  }

  return chatRequest<ChatMessage[]>(`/groups/${groupId}/messages?${params.toString()}`);
}

export function sendMessage(groupId: string, message: SendMessageInput): Promise<ChatMessage> {
  return chatRequest<ChatMessage>(`/groups/${groupId}/messages`, {
    method: 'POST',
    body: JSON.stringify(message),
  });
}

export function postGatePassNotice(
  audience: 'confirm' | 'approve',
  memberUserIds: string[],
  body: string,
  department?: string,
): Promise<GroupSummary> {
  return chatRequest<GroupSummary>('/groups/notice', {
    method: 'POST',
    body: JSON.stringify({
      audience,
      memberUserIds,
      body,
      department: department?.trim() || null,
    }),
  });
}

export function setMessageReaction(
  groupId: string,
  messageId: string,
  emoji: string,
): Promise<{ reactions: MessageReaction[] }> {
  return chatRequest<{ reactions: MessageReaction[] }>(
    `/groups/${groupId}/messages/${messageId}/reactions`,
    {
      method: 'PUT',
      body: JSON.stringify({ emoji }),
    },
  );
}

export function deleteMessage(groupId: string, messageId: string): Promise<void> {
  return chatRequest<void>(`/groups/${groupId}/messages/${messageId}`, {
    method: 'DELETE',
  });
}

export function registerChatDevice(platform: string, pushToken: string): Promise<void> {
  return chatRequest<void>('/devices', {
    method: 'POST',
    body: JSON.stringify({ platform, pushToken }),
  });
}

export function unregisterChatDevice(pushToken: string): Promise<void> {
  const params = new URLSearchParams({ pushToken });
  return chatRequest<void>(`/devices?${params.toString()}`, { method: 'DELETE' });
}

export function markGroupRead(groupId: string, messageId: string): Promise<void> {
  return chatRequest<void>(`/groups/${groupId}/read`, {
    method: 'POST',
    body: JSON.stringify({ messageId }),
  });
}
