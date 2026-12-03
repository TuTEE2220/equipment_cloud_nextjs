import { NextResponse } from 'next/server';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';

export async function POST(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const cleaned = String(body.alertEmails || '')
    .split(/[\r\n,;]+/)
    .map((s: string) => s.trim())
    .filter((s: string) => Boolean(s && s.includes('@')))
    .join(', ');

  const db = supabaseAdmin();
  const { error } = await db
    .from('app_settings')
    .upsert({ key: 'alert_emails', value: cleaned, updated_at: new Date().toISOString() });

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, alertEmails: cleaned });
}
