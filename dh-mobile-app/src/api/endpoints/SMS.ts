import { SMS_ACCOUNT } from '../../config/sms';
import type { SMSInstantPayload } from '../../types/SMS';

const SMS_ERRORS: Record<string, string> = {
  '201': 'The SMS gateway could not send the message.',
  '208': 'The SMS text was rejected.',
  '209': 'The sender id is not approved.',
  '210': 'The SMS username or password is not valid.',
  '215': 'The mobile number was rejected.',
  '218': 'The SMS account number is not valid.',
  '220': 'The SMS text is empty.',
  '221': 'The SMS text was rejected.',
  '222': 'The SMS language is not valid.',
  '223': 'The SMS text is empty.',
  '224': 'The SMS start time is already in the past.',
  '225': 'The SMS start time is not valid.',
  '226': 'The SMS end time is not valid.',
  '227': 'The SMS end time must be within 48 hours of the start time.',
  '228': 'The SMS end time must be after the start time.',
  '229': 'The SMS tax setting is not valid.',
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mobitelDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function smsNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 10) return `94${digits.slice(1)}`;
  return digits;
}

function smsReturn(xml: string): string {
  const match = xml.match(/<(?:\w+:)?return>([\s\S]*?)<\/(?:\w+:)?return>/i);
  return (match?.[1] ?? '').trim();
}

export async function sendSMS(payload: SMSInstantPayload): Promise<string> {
  const endpointUrl = 'https://msmsent.mobitel.lk:443/BulkSMS_v2/SendBulk';
  const number = smsNumber(payload.number_list ?? '');
  const soapEnvelope = `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:web="http://web.dev.mobitel/">
  <soapenv:Header/>
  <soapenv:Body>
    <web:SendInstantSMS>
      <SMSDetails>
        <account_no>${escapeXml(payload.account_no)}</account_no>
        <username>${escapeXml(payload.username)}</username>
        <password>${escapeXml(payload.password)}</password>
        <send_id>${escapeXml(payload.send_id)}</send_id>
        <language>${payload.language}</language>
        <sms_content>${escapeXml(payload.sms_content)}</sms_content>
        <bulk_start_date>${mobitelDate(payload.bulk_start_date)}</bulk_start_date>
        <bulk_end_date>${mobitelDate(payload.bulk_end_date)}</bulk_end_date>
        <campaign_name>${escapeXml(payload.campaign_name)}</campaign_name>
        <number_list>${escapeXml(number)}</number_list>
        <enableTax>${payload.enableTax}</enableTax>
        <callBackUrl>${escapeXml(payload.callBackUrl ?? '')}</callBackUrl>
      </SMSDetails>
    </web:SendInstantSMS>
  </soapenv:Body>
</soapenv:Envelope>`;

  const response = await fetch(endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: '""',
    },
    body: soapEnvelope,
  });

  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Mobitel SMS gateway error (${response.status}).`);
  }

  const result = smsReturn(body);
  if (SMS_ERRORS[result]) {
    throw new Error(SMS_ERRORS[result]);
  }
  if (!result || /^\d{3}$/.test(result)) {
    throw new Error('The SMS gateway did not accept the message.');
  }
  return result;
}

export async function sendPayslipOtp(phone: string, otp: string): Promise<void> {
  if (
    !SMS_ACCOUNT.username ||
    SMS_ACCOUNT.username === 'your_username' ||
    !SMS_ACCOUNT.password ||
    SMS_ACCOUNT.password === 'your_password' ||
    !SMS_ACCOUNT.account_no ||
    SMS_ACCOUNT.account_no === 'your_account_no' ||
    !SMS_ACCOUNT.send_id ||
    SMS_ACCOUNT.send_id === 'YourSenderID'
  ) {
    throw new Error('The SMS account is not configured yet.');
  }

  const start = new Date();
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  await sendSMS({
    username: SMS_ACCOUNT.username,
    password: SMS_ACCOUNT.password,
    account_no: SMS_ACCOUNT.account_no,
    send_id: SMS_ACCOUNT.send_id,
    language: 1,
    sms_content: `Your payslip OTP is ${otp}`,
    bulk_start_date: start,
    bulk_end_date: end,
    campaign_name: 'PayslipOTP',
    number_list: phone,
    enableTax: 2,
    callBackUrl: null,
  });
}
