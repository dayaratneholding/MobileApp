import { postGatePassNotice } from '../../api/endpoints/chat';
import { listGatePassApprovers, type GatePassApprover } from '../../api/endpoints/gatePass';
import { getAllUsers, type CoreUser } from '../../api/endpoints/users';

/** Core user that receives gate pass chats. UserID from the core user table. */
const GATE_PASS_CHAT_USER_ID = 'gatepass';

export type GatePassChatNotice = {
  audience: 'hod' | 'admin';
  eeSerialID: number;
  employeeName: string;
  date: string;
  departureTime: string;
  reason: string;
};

function sameEmployee(left: number | null | undefined, right: number): boolean {
  return right > 0 && left != null && Number(left) === right;
}

function chatLogin(person: GatePassApprover, directory: CoreUser[]): string {
  const stored = person.userID.trim();
  if (stored && stored.toLowerCase() !== GATE_PASS_CHAT_USER_ID) return stored;

  const fromEmployee = person.eeSerialID
    ? directory.find(
        (user) =>
          sameEmployee(user.eeSerialID, person.eeSerialID ?? 0) &&
          user.userID.trim().toLowerCase() !== GATE_PASS_CHAT_USER_ID,
      )
    : undefined;
  return fromEmployee?.userID.trim() ?? '';
}

async function chatUserIds(people: GatePassApprover[]): Promise<string[]> {
  const needsDirectory = people.some((person) => !person.userID.trim() && person.eeSerialID);
  const directory = needsDirectory ? await getAllUsers().catch(() => []) : [];
  const ids = new Set<string>();

  for (const person of people) {
    const userID = chatLogin(person, directory);
    if (userID) ids.add(userID);
  }

  return Array.from(ids);
}

export async function notifyGatePassChat(notice: GatePassChatNotice): Promise<void> {
  const lists = await listGatePassApprovers(notice.audience, notice.eeSerialID);
  const inDepartment = await chatUserIds(lists.department);
  const memberIds = inDepartment.length > 0 ? inDepartment : await chatUserIds(lists.all);
  if (memberIds.length === 0) {
    throw new Error(
      notice.audience === 'hod'
        ? 'No HOD users were found for this employee.'
        : 'No admin users were found for this employee.',
    );
  }

  const who = notice.employeeName && notice.employeeName !== '—' ? notice.employeeName : `employee ${notice.eeSerialID}`;
  const ask =
    notice.audience === 'hod'
      ? 'Please confirm this gate pass.'
      : 'Please approve this gate pass.';
  const body = [
    ask,
    `Employee: ${who}`,
    `Date: ${notice.date || '—'}`,
    `Departure: ${notice.departureTime || '—'}`,
    `Reason: ${notice.reason || '—'}`,
  ].join('\n');

  await postGatePassNotice(notice.audience === 'hod' ? 'confirm' : 'approve', memberIds, body);
}
