import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';

export async function POST(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const list = String(body.alertEmails || '')
    .split(/[\r\n,;]+/)
    .map((s: string) => s.trim())
    .filter((s: string) => Boolean(s && s.includes('@')));

  const uniqueList = Array.from(new Set(list));
  const cleaned = uniqueList.join(', ');

  const db = supabaseAdmin();
  const { error } = await db
    .from('app_settings')
    .upsert({ key: 'alert_emails', value: cleaned, updated_at: new Date().toISOString() });

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  let welcomeSent = false;
  let welcomeError = '';
  const newEmail = String(body.newlyAddedEmail || '').trim();

  if (newEmail && newEmail.includes('@') && process.env.RESEND_API_KEY) {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const { error: sendErr } = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || 'Equipment System <onboarding@resend.dev>',
        to: [newEmail],
        subject: 'เชื่อมต่อระบบแจ้งเตือนยืม-คืนอุปกรณ์เรียบร้อยแล้ว',
        html: `<div style="font-family:sans-serif;color:#0f172a;padding:16px;border:1px solid #bbf7d0;border-radius:12px;background:#f0fdf4;">
          <h2 style="color:#065f46;margin-top:0;">เชื่อมต่ออีเมลแจ้งเตือนสำเร็จ</h2>
          <p>อีเมล <strong>${newEmail}</strong> ถูกบันทึกเข้าระบบยืม-คืนอุปกรณ์เรียบร้อยแล้ว</p>
          <p style="font-size:13px;color:#475569;">หากมีอุปกรณ์ที่ยืมเกินกำหนดคืน ระบบจะส่งแจ้งเตือนพร้อมรายละเอียดผู้ยืมและเบอร์โทรติดต่อมายังอีเมลนี้โดยอัตโนมัติ</p>
        </div>`,
      });
      if (sendErr) welcomeError = sendErr.message;
      else welcomeSent = true;
    } catch (err: any) {
      welcomeError = err?.message || 'ส่งเมลยืนยันไม่สำเร็จ';
    }
  }

  return NextResponse.json({
    ok: true,
    alertEmails: cleaned,
    welcomeSent,
    welcomeError,
  });
}
