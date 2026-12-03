import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const code = decodeURIComponent(id || '').trim().toUpperCase();
  if (!code) {
    return NextResponse.json({ ok: false, error: 'กรุณาระบุรหัสอุปกรณ์' }, { status: 400 });
  }

  const db = supabaseAdmin();
  const { data, error } = await db.from('items').select('*').ilike('id', code).maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ ok: false, error: `ไม่พบรหัสอุปกรณ์ "${code}" ในระบบ` }, { status: 404 });

  return NextResponse.json({ ok: true, item: data });
}
