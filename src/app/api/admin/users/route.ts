import { NextResponse } from 'next/server';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';

export async function GET(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const db = supabaseAdmin();
  const [{ data, error }, { data: setting }] = await Promise.all([
    db.auth.admin.listUsers({ perPage: 200 }),
    db.from('app_settings').select('value').eq('key', 'require_driver_login').maybeSingle(),
  ]);

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  const users = (data?.users || []).map((u: any) => ({
    id: u.id,
    email: u.email,
    full_name: u.user_metadata?.full_name || '-',
    phone: u.user_metadata?.phone || '',
    role: u.user_metadata?.role || 'admin',
    created_at: u.created_at,
    last_sign_in_at: u.last_sign_in_at,
  }));

  return NextResponse.json({
    ok: true,
    currentUserId: user.id,
    requireDriverLogin: setting?.value === 'true',
    users,
  });
}

export async function POST(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const email = String(body.email || '').trim();
  const password = String(body.password || '').trim();
  const fullName = String(body.fullName || '').trim();
  const phone = String(body.phone || '').trim();
  const role = String(body.role || 'driver').trim();

  if (!email || password.length < 6 || !fullName) {
    return NextResponse.json({ ok: false, error: 'กรุณากรอกอีเมล ชื่อ และรหัสผ่านอย่างน้อย 6 ตัวอักษร' }, { status: 400 });
  }

  const db = supabaseAdmin();
  const { error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, phone, role },
  });

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const val = body.requireDriverLogin ? 'true' : 'false';
  const db = supabaseAdmin();
  const { error } = await db
    .from('app_settings')
    .upsert({ key: 'require_driver_login', value: val, updated_at: new Date().toISOString() });

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, requireDriverLogin: val === 'true' });
}

export async function DELETE(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = String(searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ ok: false, error: 'Missing user id' }, { status: 400 });
  if (id === user.id) return NextResponse.json({ ok: false, error: 'ไม่สามารถลบบัญชีที่กำลังใช้งานอยู่ได้' }, { status: 400 });

  const db = supabaseAdmin();
  const { error } = await db.auth.admin.deleteUser(id);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
