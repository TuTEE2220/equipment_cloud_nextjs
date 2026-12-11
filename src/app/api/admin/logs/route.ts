import { NextResponse } from 'next/server';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';

export async function DELETE(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  const idsParam = searchParams.get('ids');
  const clearAll = searchParams.get('all') === 'true';

  const db = supabaseAdmin();
  if (clearAll) {
    const { error } = await db.from('logs').delete().gt('id', 0);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (idsParam) {
    const idList = idsParam
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (idList.length === 0) {
      return NextResponse.json({ ok: false, error: 'ไม่พบรายการประวัติที่ต้องการลบ' }, { status: 400 });
    }
    const { error } = await db.from('logs').delete().in('id', idList);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, deletedCount: idList.length });
  }

  if (!id) {
    return NextResponse.json({ ok: false, error: 'กรุณาระบุรายการประวัติที่ต้องการลบ' }, { status: 400 });
  }

  const { error } = await db.from('logs').delete().eq('id', Number(id));
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
