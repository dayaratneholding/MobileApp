import { getHcmJson, postHcmJson, putHcmJson } from '../client/hcmClient';
import { postMobileAppJson } from '../client/mobileAppClient';
import { ApiError } from '../client/client';
import type { AuthSession } from '../../types/api';

export type GatePassEmployeeDetail = {
  eGatePassSerialID: number;
  comSerialID: number;
  eeSerialID: number;
  fullName: string;
};

export type CreateGatePassBody = {
  eeSerialID: number;
  comSerialID: number;
  departureTime: string;
  returnTime: string;
  date: string;
  vehicleNumber: string;
  reason: string;
  remark: string;
  approvedBy: number;
  approvedDate: string | null;
  confirmedBy: number;
  confirmedDate: string | null;
  eGatePassStatus: number;
  planDepartureDate: string;
  planDepartureTime: string;
  returnstatus: number;
  employeeGatePassDetail: GatePassEmployeeDetail[];
  mnuSerialID: number;
};

export type CompanyVehicle = {
  comVehicleSerialID: number;
  vehicleNumber: string;
  vehicleDesc?: string;
  active?: boolean;
};

function readText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/** HCM DateOnly. System.Text.Json accepts "yyyy-MM-dd", not a year/month/day object. */
export function dateOnly(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** HCM TimeSpan. System.Text.Json accepts "HH:mm:ss", not a ticks object. */
export function timeSpan(value: Date): string {
  const hours = String(value.getHours()).padStart(2, '0');
  const minutes = String(value.getMinutes()).padStart(2, '0');
  const seconds = String(value.getSeconds()).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

export async function listCompanyVehicles(): Promise<CompanyVehicle[]> {
  const result = await getHcmJson<unknown>('/CompanyVehicle');
  const source = Array.isArray(result)
    ? result
    : result && typeof result === 'object' && Array.isArray((result as { data?: unknown }).data)
      ? (result as { data: unknown[] }).data
      : [];

  const vehicles: CompanyVehicle[] = [];
  for (const item of source) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const vehicleNumber = readText(record.vehicleNumber ?? record[' ']);
    if (!vehicleNumber || record.active === false) continue;
    const description = readText(record.vehicleDesc);
    vehicles.push({
      comVehicleSerialID: Number(record.comVehicleSerialID) || 0,
      vehicleNumber,
      vehicleDesc: description || undefined,
      active: true,
    });
  }
  return vehicles;
}

export type EmployeeGatePass = {
  id: number;
  eGatePassSerialID: number;
  eeSerialID: number;
  eeid: number;
  employeeLabel: string;
  date: string;
  planDepartureDate: string;
  planDepartureTime: string;
  departureTime: string;
  returnTime: string;
  vehicleNumber: string;
  reason: string;
  remark: string;
  returnStatus: string;
  status: number | null;
  statusName: string;
  approvedBy: string;
  confirmedBy: string;
};

export type EmployeeGatePassPage = {
  items: EmployeeGatePass[];
  currentPage: number;
  totalPages: number;
  totalCount: number;
  hasNextPage: boolean;
};

const GATE_PASS_STATUS_NAMES: Record<number, string> = {
  1: 'Pending',
  2: 'Approved',
  3: 'Confirmed',
  4: 'Departed',
  5: 'Returned',
  6: 'Duty Off',
  7: 'Rejected',
};

function readNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function field(record: Record<string, unknown>, name: string): unknown {
  if (name in record) return record[name];
  const match = Object.keys(record).find((key) => key.toLowerCase() === name.toLowerCase());
  return match ? record[match] : undefined;
}

type ClockTime = { hours: number; minutes: number; seconds: number };

function clockFromSeconds(totalSeconds: number): ClockTime {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return {
    hours: Math.floor(seconds / 3600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
  };
}

/** EmployeeGatePass TimeSpan: "HH:mm:ss", "d.HH:mm:ss", ticks, or { hours, minutes }. */
function parseTimeSpan(value: unknown): ClockTime | null {
  if (value == null || value === '') return null;

  if (typeof value === 'number' && Number.isFinite(value)) {
    const seconds = value > 10_000_000 ? value / 10_000_000 : value;
    return clockFromSeconds(seconds);
  }

  if (typeof value === 'string') {
    const text = value.trim();
    const span = text.match(/^(?:(\d+)\.)?(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (span) {
      return {
        hours: (Number(span[1] ?? 0) * 24 + Number(span[2])) % 24,
        minutes: Number(span[3]),
        seconds: Number(span[4] ?? 0),
      };
    }
    const clock = text.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (clock) {
      return { hours: Number(clock[1]), minutes: Number(clock[2]), seconds: Number(clock[3] ?? 0) };
    }
    return null;
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.hours != null || record.minutes != null || record.seconds != null) {
      return {
        hours: (readNumber(record.days) * 24 + readNumber(record.hours)) % 24,
        minutes: readNumber(record.minutes),
        seconds: readNumber(record.seconds),
      };
    }
    if (record.ticks != null) return parseTimeSpan(readNumber(record.ticks));
  }

  return null;
}

function formatClock(time: ClockTime | null): string {
  if (!time) return '—';
  return `${pad2(time.hours)}:${pad2(time.minutes)}`;
}

export function formatGatePassTime(value: unknown): string {
  return formatClock(parseTimeSpan(value));
}

export function formatGatePassDate(value: unknown): string {
  const key = apiDate(value);
  if (!key) return '—';
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString();
}

function readStatus(value: unknown): { status: number | null; name: string } {
  if (typeof value === 'number' && GATE_PASS_STATUS_NAMES[value]) {
    return { status: value, name: GATE_PASS_STATUS_NAMES[value] };
  }
  if (typeof value === 'string') {
    const numeric = Number(value);
    if (GATE_PASS_STATUS_NAMES[numeric]) {
      return { status: numeric, name: GATE_PASS_STATUS_NAMES[numeric] };
    }
    const key = value.replace(/\s+/g, '').toLowerCase();
    const match = Object.entries(GATE_PASS_STATUS_NAMES).find(
      ([, name]) => name.replace(/\s+/g, '').toLowerCase() === key,
    );
    if (match) return { status: Number(match[0]), name: match[1] };
  }
  return { status: null, name: '' };
}

function readReturnStatus(value: unknown): string {
  if (value === 1 || value === '1' || value === 'Returned') return 'Returned';
  if (
    value === 2 ||
    value === '2' ||
    value === 'DutyoffNoReturn' ||
    value === 'DutyOff' ||
    value === 'Duty Off'
  ) {
    return 'Duty Off';
  }
  return '—';
}

function readDisplayText(value: unknown): string {
  const text = readText(value);
  return text || '—';
}

function parseEmployeeGatePass(item: unknown, index: number): EmployeeGatePass {
  const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
  const employee =
    field(record, 'employee') && typeof field(record, 'employee') === 'object'
      ? (field(record, 'employee') as Record<string, unknown>)
      : {};
  const parsedStatus = readStatus(field(record, 'eGatePassStatus'));
  const statusName = readText(field(record, 'eGatePassStatusName'));
  const serial = readNumber(field(record, 'eGatePassSerialID') ?? field(record, 'id'));
  const personName = (value: unknown) => {
    const text = readText(value);
    return text && !/^\d+$/.test(text) ? text : '';
  };
  const employeeName =
    personName(field(record, 'fullName')) ||
    personName(field(record, 'nameWithInitials')) ||
    personName(field(record, 'employeeName')) ||
    personName(field(record, 'eeName')) ||
    personName(field(employee, 'fullName')) ||
    personName(field(employee, 'nameWithInitials')) ||
    personName(field(employee, 'callName')) ||
    personName(field(record, 'eeidwithname'));

  return {
    id: readNumber(field(record, 'id')) || serial || index + 1,
    eGatePassSerialID: serial,
    eeSerialID: readNumber(field(record, 'eeSerialID')),
    eeid: readNumber(field(record, 'eeid') ?? field(employee, 'eeid')),
    employeeLabel: employeeName || '—',
    date: formatGatePassDate(field(record, 'date')),
    planDepartureDate: formatGatePassDate(field(record, 'planDepartureDate')),
    planDepartureTime: formatGatePassTime(field(record, 'planDepartureTime')),
    departureTime: formatGatePassTime(field(record, 'departureTime')),
    returnTime: formatGatePassTime(field(record, 'returnTime')),
    vehicleNumber: readDisplayText(field(record, 'vehicleNumber')),
    reason: readDisplayText(field(record, 'reason')),
    remark: readDisplayText(field(record, 'remark')),
    returnStatus: readReturnStatus(field(record, 'returnstatus')),
    status: parsedStatus.status,
    statusName: statusName || parsedStatus.name || 'Unknown',
    approvedBy: readDisplayText(field(record, 'approvedName') ?? field(record, 'approvedBy')),
    confirmedBy: readDisplayText(field(record, 'confirmName') ?? field(record, 'confirmedBy')),
  };
}

function failureMessage(record: Record<string, unknown>, fallback: string): string {
  const messages = record.messages;
  const first = Array.isArray(messages) ? messages.find((item) => typeof item === 'string') : '';
  return typeof first === 'string' && first ? first : fallback;
}

function parseEmployeeGatePassPage(result: unknown): EmployeeGatePassPage {
  if (Array.isArray(result)) {
    const rows = [...result].sort((left, right) => gatePassSortKey(right).localeCompare(gatePassSortKey(left)));
    return {
      items: rows.map(parseEmployeeGatePass),
      currentPage: 1,
      totalPages: 1,
      totalCount: rows.length,
      hasNextPage: false,
    };
  }

  const root = result && typeof result === 'object' ? (result as Record<string, unknown>) : {};
  if (root.succeeded === false) {
    throw new ApiError(failureMessage(root, 'Could not load gate passes.'));
  }

  const nested =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : null;

  if (nested?.succeeded === false) {
    throw new ApiError(failureMessage(nested, 'Could not load gate passes.'));
  }

  const rows = Array.isArray(nested?.data)
    ? nested.data
    : Array.isArray(root.data)
      ? root.data
      : [];
  rows.sort((left, right) => gatePassSortKey(right).localeCompare(gatePassSortKey(left)));
  const page = nested ?? root;

  return {
    items: rows.map(parseEmployeeGatePass),
    currentPage: readNumber(page.currentPage) || 1,
    totalPages: readNumber(page.totalPages) || 1,
    totalCount: readNumber(page.totalCount) || rows.length,
    hasNextPage: page.hasNextPage === true,
  };
}

function gatePassSortKey(item: unknown): string {
  const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
  const serial = readNumber(field(record, 'eGatePassSerialID') ?? field(record, 'id'));
  return `${apiDate(field(record, 'date')) ?? ''}-${pad2(serial)}`;
}

function isStringToIntError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /string/i.test(message) && /int32/i.test(message);
}

export async function listEmployeeGatePasses(query: {
  eeSerialID: number;
  pageNumber?: number;
  pageSize?: number;
}): Promise<EmployeeGatePassPage> {
  const pageNumber = query.pageNumber ?? 1;
  const pageSize = query.pageSize ?? 20;

  try {
    const result = await getHcmJson<unknown>('/EGatePass/employee/paged', {
      EESerialID: query.eeSerialID,
      PageNumber: pageNumber,
      PageSize: pageSize,
      SortColumn: 'eGatePassSerialID',
      SortDirection: 'desc',
    });
    return parseEmployeeGatePassPage(result);
  } catch (error) {
    if (!isStringToIntError(error)) throw error;
  }

  const all = parseEmployeeGatePassPage(await getHcmJson<unknown>('/EGatePass'));
  const mine = all.items.filter((item) => item.eeSerialID === query.eeSerialID);
  const start = (pageNumber - 1) * pageSize;

  return {
    items: mine.slice(start, start + pageSize),
    currentPage: pageNumber,
    totalPages: Math.max(1, Math.ceil(mine.length / pageSize)),
    totalCount: mine.length,
    hasNextPage: start + pageSize < mine.length,
  };
}

export async function listCompanyGatePasses(): Promise<EmployeeGatePass[]> {
  return parseEmployeeGatePassPage(await getHcmJson<unknown>('/EGatePass')).items;
}

export const GatePassApprovalRole = {
  HOD: 1,
  Admin: 2,
} as const;

export type GatePassAccess = {
  eeSerialID: number;
  isHod: boolean;
  isAdmin: boolean;
};

export type GatePassDecision = 'confirm' | 'approve' | 'reject';

type ApprovalMember = {
  eeSerialID: number;
  userID: string;
  userName: string;
  deptSerialID: number;
  role: 'hod' | 'admin' | null;
};

function asRecords(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object') {
    const data = (result as { data?: unknown }).data;
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object' && Array.isArray((data as { data?: unknown }).data)) {
      return (data as { data: unknown[] }).data;
    }
  }
  return [];
}

function readRole(value: unknown): 'hod' | 'admin' | null {
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (text === '1' || text.includes('hod') || text.includes('confirm')) return 'hod';
    if (text === '2' || text.includes('admin') || text.includes('approv')) return 'admin';
    const asNumber = Number(text);
    if (asNumber === GatePassApprovalRole.HOD) return 'hod';
    if (asNumber === GatePassApprovalRole.Admin) return 'admin';
    return null;
  }
  const asNumber = Number(value);
  if (asNumber === GatePassApprovalRole.HOD) return 'hod';
  if (asNumber === GatePassApprovalRole.Admin) return 'admin';
  return null;
}

export async function listGatePassApprovalMembers(): Promise<ApprovalMember[]> {
  const result = await getHcmJson<unknown>('/GatePassApprovalMember');
  return asRecords(result).map((item) => {
    const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const userID = readText(field(record, 'userID') ?? field(record, 'userId'));
    const userName = readText(field(record, 'userName') ?? field(record, 'nameWithInitials') ?? field(record, 'fullName'));
    return {
      eeSerialID: readNumber(field(record, 'eeSerialID')),
      userID,
      userName,
      deptSerialID: readNumber(field(record, 'deptSerialID')),
      role: readRole(field(record, 'role')),
    };
  });
}

export function resolveGatePassAccess(
  members: ApprovalMember[],
  session: AuthSession,
): GatePassAccess {
  const eeSerialID = session.eESerialID ?? 0;
  const userID = session.userID.trim().toLowerCase();
  const mine = members.filter(
    (member) =>
      (eeSerialID > 0 && member.eeSerialID === eeSerialID) ||
      (userID.length > 0 && member.userID.toLowerCase() === userID),
  );
  const memberEeSerialID = mine.find((member) => member.eeSerialID > 0)?.eeSerialID ?? eeSerialID;

  return {
    eeSerialID: memberEeSerialID,
    isHod: mine.some((member) => member.role === 'hod'),
    isAdmin: mine.some((member) => member.role === 'admin'),
  };
}

export async function listGatePassesForDecision(
  decision: 'confirm' | 'approve',
  eeSerialID: number,
): Promise<EmployeeGatePass[]> {
  const path = decision === 'confirm' ? '/ForConfirm' : '/ForApprove';
  let result: unknown;
  try {
    result = await postMobileAppJson<unknown>(path, { EESerialID: eeSerialID });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return [];
    throw err;
  }
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const record = result as Record<string, unknown>;
    if (field(record, 'eGatePassSerialID') != null || field(record, 'eeSerialID') != null) {
      return [parseEmployeeGatePass(record, 0)];
    }
  }
  return parseEmployeeGatePassPage(result).items;
}

function apiDate(value: unknown): string | null {
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const year = readNumber(field(record, 'year'));
    const month = readNumber(field(record, 'month'));
    const day = readNumber(field(record, 'day'));
    if (year > 1900 && month >= 1 && day >= 1) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  return null;
}

function apiTime(value: unknown): string | null {
  const time = parseTimeSpan(value);
  if (!time) return null;
  return `${pad2(time.hours)}:${pad2(time.minutes)}:${pad2(time.seconds)}`;
}

function nullableId(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function nullableReturnStatus(value: unknown): number | null {
  if (value === 1 || value === '1' || value === 'Returned') return 1;
  if (value === 2 || value === '2' || value === 'DutyoffNoReturn' || value === 'DutyOff') return 2;
  return null;
}

function mapDetails(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    return {
      eGatePassSerialID: readNumber(record.eGatePassSerialID),
      comSerialID: readNumber(record.comSerialID),
      eeSerialID: readNumber(record.eeSerialID),
      fullName: readText(record.fullName),
    };
  });
}

function unwrapGatePass(result: unknown): Record<string, unknown> {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new ApiError('Gate pass was not found.');
  }
  const root = result as Record<string, unknown>;
  if (root.succeeded === false) {
    throw new ApiError(failureMessage(root, 'Gate pass was not found.'));
  }
  if (field(root, 'eGatePassSerialID') != null || field(root, 'eeSerialID') != null) return root;
  if (root.data && typeof root.data === 'object' && !Array.isArray(root.data)) {
    return root.data as Record<string, unknown>;
  }
  return root;
}

export async function decideGatePass(input: {
  eGatePassSerialID: number;
  actorEeSerialID: number;
  decision: GatePassDecision;
  remark?: string;
}): Promise<void> {
  const current = unwrapGatePass(await getHcmJson<unknown>(`/EGatePass/${input.eGatePassSerialID}`));
  const today = dateOnly(new Date());
  const status = input.decision === 'confirm' ? 3 : input.decision === 'approve' ? 2 : 7;
  const date = apiDate(field(current, 'date')) ?? apiDate(field(current, 'planDepartureDate')) ?? today;
  const details = field(current, 'employeeGatePassDetail');
  const body: Record<string, unknown> = {
    eGatePassSerialID: readNumber(field(current, 'eGatePassSerialID')) || input.eGatePassSerialID,
    eeSerialID: readNumber(field(current, 'eeSerialID')),
    comSerialID: readNumber(field(current, 'comSerialID')),
    departureTime: apiTime(field(current, 'departureTime')),
    returnTime: apiTime(field(current, 'returnTime')),
    date,
    vehicleNumber: readText(field(current, 'vehicleNumber')) || null,
    reason: readText(field(current, 'reason')) || null,
    remark:
      input.decision === 'reject' && input.remark?.trim()
        ? input.remark.trim()
        : readText(field(current, 'remark')) || null,
    approvedBy: input.decision === 'approve' ? input.actorEeSerialID : nullableId(field(current, 'approvedBy')),
    approvedDate: input.decision === 'approve' ? today : apiDate(field(current, 'approvedDate')),
    confirmedBy: input.decision === 'confirm' ? input.actorEeSerialID : nullableId(field(current, 'confirmedBy')),
    confirmedDate: input.decision === 'confirm' ? today : apiDate(field(current, 'confirmedDate')),
    eGatePassStatus: status,
    planDepartureDate: apiDate(field(current, 'planDepartureDate')),
    planDepartureTime: apiTime(field(current, 'planDepartureTime')),
    returnstatus: nullableReturnStatus(field(current, 'returnstatus')),
    mnuSerialID: readNumber(field(current, 'mnuSerialID')),
  };
  if (Array.isArray(details)) body.employeeGatePassDetail = mapDetails(details);

  const result = await putHcmJson<unknown, Record<string, unknown>>('/EGatePass/update', body);

  if (result && typeof result === 'object' && (result as { succeeded?: boolean }).succeeded === false) {
    throw new ApiError(failureMessage(result as Record<string, unknown>, 'Gate pass was not updated.'));
  }
}

export type GatePassDraft = {
  eGatePassSerialID: number;
  date: string;
  departureTime: string;
  planDepartureTime: string;
  returnTime: string;
  returnStatus: 1 | 2 | null;
  vehicleNumber: string;
  reason: string;
  remark: string;
  extras: { eeSerialID: number; fullName: string }[];
};

function clockText(value: unknown): string {
  const text = formatGatePassTime(value);
  return text === '—' ? '' : text;
}

function readReturnCode(value: unknown): 1 | 2 | null {
  if (value === 1 || value === '1' || value === 'Returned') return 1;
  if (value === 2 || value === '2' || value === 'DutyoffNoReturn' || value === 'DutyOff' || value === 'Duty Off') {
    return 2;
  }
  return null;
}

function assertPendingGatePass(current: Record<string, unknown>) {
  const status = readStatus(field(current, 'eGatePassStatus')).status;
  if (status !== 1 || nullableId(field(current, 'confirmedBy'))) {
    throw new ApiError('This gate pass can only be edited before it is confirmed.');
  }
}

export async function loadGatePassDraft(eGatePassSerialID: number): Promise<GatePassDraft> {
  const current = unwrapGatePass(await getHcmJson<unknown>(`/EGatePass/${eGatePassSerialID}`));
  assertPendingGatePass(current);
  const mainEmployee = readNumber(field(current, 'eeSerialID'));
  const extras = mapDetails(field(current, 'employeeGatePassDetail')).filter(
    (person) => person.eeSerialID > 0 && person.eeSerialID !== mainEmployee,
  );

  return {
    eGatePassSerialID: readNumber(field(current, 'eGatePassSerialID')) || eGatePassSerialID,
    date: apiDate(field(current, 'date')) ?? apiDate(field(current, 'planDepartureDate')) ?? '',
    departureTime: clockText(field(current, 'departureTime')),
    planDepartureTime: clockText(field(current, 'planDepartureTime')),
    returnTime: clockText(field(current, 'returnTime')),
    returnStatus: readReturnCode(field(current, 'returnstatus')),
    vehicleNumber: readText(field(current, 'vehicleNumber')),
    reason: readText(field(current, 'reason')),
    remark: readText(field(current, 'remark')),
    extras: extras.map((person) => ({ eeSerialID: person.eeSerialID, fullName: person.fullName })),
  };
}

export async function updateEmployeeGatePass(input: {
  eGatePassSerialID: number;
  date: string;
  departureTime: string;
  planDepartureTime: string;
  returnTime: string | null;
  returnstatus: number;
  vehicleNumber: string;
  reason: string;
  remark: string;
  employeeGatePassDetail: GatePassEmployeeDetail[];
}): Promise<void> {
  const current = unwrapGatePass(await getHcmJson<unknown>(`/EGatePass/${input.eGatePassSerialID}`));
  assertPendingGatePass(current);
  const body: Record<string, unknown> = {
    eGatePassSerialID: readNumber(field(current, 'eGatePassSerialID')) || input.eGatePassSerialID,
    eeSerialID: readNumber(field(current, 'eeSerialID')),
    comSerialID: readNumber(field(current, 'comSerialID')),
    departureTime: input.departureTime,
    returnTime: input.returnTime,
    date: input.date,
    vehicleNumber: input.vehicleNumber || null,
    reason: input.reason || null,
    remark: input.remark || null,
    approvedBy: nullableId(field(current, 'approvedBy')),
    approvedDate: apiDate(field(current, 'approvedDate')),
    confirmedBy: nullableId(field(current, 'confirmedBy')),
    confirmedDate: apiDate(field(current, 'confirmedDate')),
    eGatePassStatus: 1,
    planDepartureDate: input.date,
    planDepartureTime: input.planDepartureTime,
    returnstatus: input.returnstatus,
    mnuSerialID: readNumber(field(current, 'mnuSerialID')),
    employeeGatePassDetail: input.employeeGatePassDetail,
  };
  const result = await putHcmJson<unknown, Record<string, unknown>>('/EGatePass/update', body);
  if (result && typeof result === 'object' && (result as { succeeded?: boolean }).succeeded === false) {
    throw new ApiError(failureMessage(result as Record<string, unknown>, 'Gate pass was not updated.'));
  }
}

export async function createGatePass(body: CreateGatePassBody): Promise<void> {
  const result = await postHcmJson<unknown, CreateGatePassBody>('/EGatePass', body);
  if (result && typeof result === 'object' && (result as { succeeded?: boolean }).succeeded === false) {
    const messages = (result as { messages?: unknown }).messages;
    const first = Array.isArray(messages) ? messages.find((item) => typeof item === 'string') : '';
    throw new ApiError(typeof first === 'string' && first ? first : 'Gate pass was not created.');
  }
}

export type GatePassApprover = {
  userID: string;
  userName: string;
  eeSerialID: number | null;
  deptSerialID: number | null;
};

export type GatePassApproverLists = {
  department: GatePassApprover[];
  all: GatePassApprover[];
  departmentId: number | null;
  departmentName: string;
};

function findDepartmentId(value: unknown, depth = 0): number | null {
  if (!value || typeof value !== 'object' || depth > 4) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findDepartmentId(item, depth + 1);
      if (found) return found;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  const direct = readNumber(field(record, 'deptSerialID'));
  if (direct > 0) return direct;
  for (const nested of Object.values(record)) {
    const found = findDepartmentId(nested, depth + 1);
    if (found) return found;
  }
  return null;
}

async function employeeDepartmentId(eeSerialID: number): Promise<number | null> {
  if (!eeSerialID) return null;
  const result = await getHcmJson<unknown>(`/Employees/${eeSerialID}`);
  return findDepartmentId(result);
}

async function departmentName(departmentId: number | null): Promise<string> {
  if (!departmentId) return '';
  try {
    const result = await getHcmJson<unknown>(`/Departments/${departmentId}`);
    const record = unwrapGatePass(result);
    const name = readText(field(record, 'deptName'));
    return name || `Department ${departmentId}`;
  } catch {
    return `Department ${departmentId}`;
  }
}

function toApprover(member: ApprovalMember): GatePassApprover {
  return {
    userID: member.userID,
    userName: member.userName || member.userID,
    eeSerialID: member.eeSerialID > 0 ? member.eeSerialID : null,
    deptSerialID: member.deptSerialID > 0 ? member.deptSerialID : null,
  };
}

export async function listGatePassApprovers(
  audience: 'hod' | 'admin',
  eeSerialID: number,
): Promise<GatePassApproverLists> {
  const [departmentId, members] = await Promise.all([
    employeeDepartmentId(eeSerialID).catch(() => null),
    listGatePassApprovalMembers(),
  ]);
  const name = await departmentName(departmentId);
  const wanted = audience === 'hod' ? 'hod' : 'admin';
  const inRole = members
    .filter((member) => member.role === wanted)
    .map(toApprover)
    .filter((person) => person.userID.length > 0 || person.eeSerialID);
  const withDepartment = await Promise.all(
    inRole.map(async (person) => {
      const employeeDept = person.eeSerialID
        ? await employeeDepartmentId(person.eeSerialID).catch(() => null)
        : null;
      const assigned = person.deptSerialID;
      return {
        ...person,
        deptSerialID: employeeDept ?? assigned,
        coversDepartment: (id: number) => employeeDept === id || assigned === id,
      };
    }),
  );
  const department =
    departmentId == null
      ? withDepartment
      : withDepartment.filter((person) => person.coversDepartment(departmentId));

  return {
    department,
    all: inRole,
    departmentId,
    departmentName: name,
  };
}
