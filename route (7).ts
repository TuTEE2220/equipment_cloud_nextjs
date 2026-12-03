import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';

function todayBkkIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

function diffDays(dueIso: string, todayIso: string) {
  const a = new Date(`${dueIso}T00:00:00Z`).getTime();
  const b = new Date(`${todayIso}T00:00:00Z`).getTime();
  return Math.max(1, Math.round((b - a) / 86400000));
}

async function runOverdueAlert(overrideEmails?: string) {
  const db = supabaseAdmin();
  const today = todayBkkIso();

  const [{ data: items }, { data: setting }] = await Promise.all([
    db.from('items').select('*').eq('status', 'กำลังใช้งาน').lt('due_date', today),
    db.from('app_settings').select('value').eq('key', 'alert_emails').maybeSingle(),
  ]);

  const overdue = items || [];
  if (!overdue.length) {
    return { ok: true, sent: false, count: 0, reason: 'ไม่มีอุปกรณ์เกินกำหนดคืนในขณะนี้' };
  }

  const rawEmails = String(overrideEmails !== undefined ? overrideEmails : setting?.value || '');
  const recipients = rawEmails
    .split(/[\r\n,;]+/)
    .map((s: string) => s.trim())
    .filter((s: string) => Boolean(s && s.includes('@')));

  if (!recipients.length) {
    return { ok: true, sent: false, count: overdue.length, reason: 'ยังไม่ได้ตั้งค่าอีเมลผู้รับแจ้งเตือน' };
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) {
    return { ok: false, error: 'ยังไม่ได้ตั้งค่า RESEND_API_KEY บน Vercel' };
  }

  const resend = new Resend(resendKey);
  const rowsHtml = overdue
    .map((d: any) => {
      const late = diffDays(d.due_date, today);
      return `<tr>
        <td style="padding:8px;border:1px solid #cbd5e1;"><b>${d.id}</b><br/><small>${d.category} • ${d.model}</small></td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${d.borrower_name}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${d.borrower_phone || '-'}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${d.vehicle_no || '-'}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;color:#dc2626;font-weight:bold;">${d.due_date} (เกิน ${late} วัน)</td>
      </tr>`;
    })
    .join('');

  const { error } = await resend.emails.send({
    from: process.env.RESEND_FROM_EMAIL || 'Equipment System <onboarding@resend.dev>',
    to: recipients,
    subject: `[แจ้งเตือนค้างคืน] พบอุปกรณ์เกินกำหนดคืน ${overdue.length} รายการ (${today})`,
    html: `<div style="font-family:sans-serif;color:#0f172a;">
      <h2 style="color:#dc2626;">แจ้งเตือนอุปกรณ์เกินกำหนดคืน (${overdue.length} รายการ)</h2>
      <table style="border-collapse:collapse;width:100%;font-size:13px;">
        <thead><tr style="background:#dcfce7;color:#065f46;">
          <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">รหัส / อุปกรณ์</th>
          <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">ผู้ยืม</th>
          <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">เบอร์โทร</th>
          <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">ทะเบียนรถ</th>
          <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">กำหนดคืน</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`,
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true, sent: true, count: overdue.length, recipients: recipients.join(', ') };
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization');
  if (secret && auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'Unauthorized cron' }, { status: 401 });
  }
  const result = await runOverdueAlert();
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const result = await runOverdueAlert(body.alertEmails);
  return NextResponse.json(result);
}
