import { NextResponse } from 'next/server';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';

export async function GET(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const db = supabaseAdmin();
  const [{ data: items, error: itemsErr }, { data: logs, error: logsErr }, { data: settings }] = await Promise.all([
    db.from('items').select('*').order('id'),
    db.from('logs').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('app_settings').select('*').eq('key', 'alert_emails').maybeSingle(),
  ]);

  if (itemsErr || logsErr) {
    return NextResponse.json({ ok: false, error: itemsErr?.message || logsErr?.message }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    items: items || [],
    logs: logs || [],
    alertEmails: settings?.value || '',
  });
}

export async function POST(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const id = String(body.id || '').trim().toUpperCase();
  const category = String(body.category || 'Data Logger').trim();
  const model = String(body.model || '').trim();
  const devicePhotoUrl = String(body.device_photo_url || '').trim();
  if (!id || !model) return NextResponse.json({ ok: false, error: 'กรุณากรอกรหัสและชื่ออุปกรณ์' }, { status: 400 });

  const db = supabaseAdmin();
  const { error } = await db.from('items').insert({
    id,
    category,
    model,
    status: 'ว่าง',
    device_photo_url: devicePhotoUrl,
    note: 'พร้อมใช้งาน',
  });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const origId = String(body.origId || body.id || '').trim().toUpperCase();
  const newId = String(body.id || origId).trim().toUpperCase();
  const status = String(body.status || 'ว่าง').trim();
  const clearHolder = status !== 'กำลังใช้งาน';

  const db = supabaseAdmin();
  const { error } = await db
    .from('items')
    .update({
      id: newId,
      category: String(body.category || 'Data Logger').trim(),
      model: String(body.model || '').trim(),
      status,
      borrower_name: clearHolder ? '' : String(body.borrower_name || '').trim(),
      borrower_phone: clearHolder ? '' : String(body.borrower_phone || '').trim(),
      vehicle_no: clearHolder ? '' : String(body.vehicle_no || '').trim(),
      due_date: clearHolder ? null : body.due_date || null,
      note: String(body.note || '').trim(),
      device_photo_url: String(body.device_photo_url || '').trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', origId);

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = String(searchParams.get('id') || '').trim().toUpperCase();
  const db = supabaseAdmin();
  const { error } = await db.from('items').delete().eq('id', id).neq('status', 'กำลังใช้งาน');
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
