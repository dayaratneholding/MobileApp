import { postGatePassNotice } from '../../api/endpoints/chat';
import { getEmployeeByEeSerialId } from '../../api/endpoints/employee';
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

function looksLikeEmployeeId(name: string): boolean {
  const text = name.trim();
  return !text || text === '—' || /^\d+$/.test(text) || /^employee\s+\d+$/i.test(text);
}

async function employeeDisplayName(employeeName: string, eeSerialID: number): Promise<string> {
  const given = employeeName.trim();
  if (!looksLikeEmployeeId(given)) return given;

  try {
    const employee = await getEmployeeByEeSerialId(eeSerialID);
    const name = employee.fullName || employee.nameWithInitials || employee.callName || '';
    if (name.trim()) return name.trim();
  } catch {
    // The pass can still be sent with the serial id if the employee record is unavailable.
  }

  return given && given !== '—' ? given : `employee ${eeSerialID}`;
}

function noticeBody(heading: string, employeeName: string, notice: GatePassChatNotice): string {
  return [
    heading,
    `Employee: ${employeeName}`,
    `Date: ${notice.date || '—'}`,
    `Departure: ${notice.departureTime || '—'}`,
    `Reason: ${notice.reason || '—'}`,
  ].join('\n');
}

async function departmentConfirmGroup(eeSerialID: number): Promise<{ department: string; memberIds: string[] }> {
  const [employee, lists] = await Promise.all([
    getEmployeeByEeSerialId(eeSerialID).catch(() => null),
    listGatePassApprovers('hod', eeSerialID),
  ]);
  const inDepartment = await chatUserIds(lists.department);
  const memberIds = inDepartment.length > 0 ? inDepartment : await chatUserIds(lists.all);
  if (memberIds.length === 0) {
    throw new Error('No HOD users were found.');
  }

  const department = lists.departmentName.trim() || employee?.deptName?.trim() || '';
  if (!department) {
    throw new Error('This employee has no department, so the confirm chat could not be sent.');
  }

  return { department, memberIds };
}

export async function notifyGatePassChat(notice: GatePassChatNotice): Promise<void> {
  const who = await employeeDisplayName(notice.employeeName, notice.eeSerialID);

  if (notice.audience === 'hod') {
    const target = await departmentConfirmGroup(notice.eeSerialID);
    await postGatePassNotice(
      'confirm',
      target.memberIds,
      noticeBody('Please confirm this gate pass.', who, notice),
      target.department,
    );
    return;
  }

  const lists = await listGatePassApprovers('admin', notice.eeSerialID);
  const memberIds = await chatUserIds(lists.all);
  if (memberIds.length === 0) {
    throw new Error('No admin users were found for this employee.');
  }

  await postGatePassNotice('approve', memberIds, noticeBody('Please approve this gate pass.', who, notice));
}

export async function notifyGatePassRejected(notice: GatePassChatNotice): Promise<void> {
  const who = await employeeDisplayName(notice.employeeName, notice.eeSerialID);
  const target = await departmentConfirmGroup(notice.eeSerialID);
  await postGatePassNotice(
    'confirm',
    target.memberIds,
    noticeBody('This gate pass was rejected.', who, notice),
    target.department,
  );
}
