import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const itemId = String(body.itemId || '').trim().toUpperCase();
    const returnerName = String(body.returnerName || '').trim();
    const condition = String(body.condition || 'ปกติ').trim();
    const photoUrl = String(body.photoUrl || '').trim();

    if (!itemId || !returnerName || !photoUrl) {
      return NextResponse.json({ ok: false, error: 'กรุณากรอกชื่อผู้คืนและถ่ายรูปอุปกรณ์' }, { status: 400 });
    }

    const db = supabaseAdmin();
    const { data: item, error: findErr } = await db.from('items').select('*').eq('id', itemId).maybeSingle();
    if (findErr) return NextResponse.json({ ok: false, error: findErr.message }, { status: 500 });
    if (!item) return NextResponse.json({ ok: false, error: `ไม่พบรหัสอุปกรณ์ ${itemId}` }, { status: 404 });
    if (item.status !== 'กำลังใช้งาน') {
      return NextResponse.json({ ok: false, error: 'อุปกรณ์นี้ไม่ได้อยู่ในสถานะกำลังใช้งาน' }, { status: 409 });
    }

    const nextStatus = condition === 'ชำรุดส่งซ่อม' ? 'ส่งซ่อม' : 'ว่าง';
    const { error: updErr } = await db
      .from('items')
      .update({
        status: nextStatus,
        borrower_name: '',
        borrower_phone: '',
        vehicle_no: '',
        borrowed_at: null,
        borrow_days: null,
        due_date: null,
        photo_url: photoUrl,
        note: condition,
        updated_at: new Date().toISOString(),
      })
      .eq('id', itemId);

    if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });

    const txCode = `TX-${Date.now().toString().slice(-6)}`;
    await db.from('logs').insert({
      tx_code: txCode,
      action: 'คืน',
      item_id: itemId,
      category: item.category,
      person_name: returnerName,
      phone: item.borrower_phone || '',
      vehicle_no: item.vehicle_no || '',
      borrow_days: item.borrow_days || null,
      due_date: item.due_date || null,
      photo_url: photoUrl,
      note: condition,
    });

    return NextResponse.json({
      ok: true,
      receipt: {
        action: 'คืน',
        itemId,
        category: item.category,
        model: item.model,
        personName: returnerName,
        vehicleNo: item.vehicle_no || '-',
        condition,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
