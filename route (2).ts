import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const itemId = String(body.itemId || '').trim().toUpperCase();
    const borrowerName = String(body.borrowerName || '').trim();
    const borrowerPhone = String(body.borrowerPhone || '').trim();
    const vehicleNo = String(body.vehicleNo || '').trim();
    const borrowDays = Math.max(1, Number(body.borrowDays) || 1);
    const borrowedAt = body.borrowedAt ? new Date(body.borrowedAt).toISOString() : new Date().toISOString();
    const dueDate = String(body.dueDate || '').trim();
    const photoUrl = String(body.photoUrl || '').trim();

    if (!itemId || !borrowerName || !borrowerPhone || !vehicleNo || !dueDate || !photoUrl) {
      return NextResponse.json({ ok: false, error: 'กรุณากรอกข้อมูลและถ่ายรูปอุปกรณ์ให้ครบถ้วน' }, { status: 400 });
    }

    const db = supabaseAdmin();
    const { data: item, error: findErr } = await db.from('items').select('*').eq('id', itemId).maybeSingle();
    if (findErr) return NextResponse.json({ ok: false, error: findErr.message }, { status: 500 });
    if (!item) return NextResponse.json({ ok: false, error: `ไม่พบรหัสอุปกรณ์ ${itemId}` }, { status: 404 });
    if (item.status !== 'ว่าง') {
      return NextResponse.json({ ok: false, error: `อุปกรณ์ ${itemId} ถูกยืมอยู่โดย ${item.borrower_name}` }, { status: 409 });
    }

    const { error: updErr } = await db
      .from('items')
      .update({
        status: 'กำลังใช้งาน',
        borrower_name: borrowerName,
        borrower_phone: borrowerPhone,
        vehicle_no: vehicleNo,
        borrowed_at: borrowedAt,
        borrow_days: borrowDays,
        due_date: dueDate,
        photo_url: photoUrl,
        note: `ยืม ${borrowDays} วัน`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', itemId)
      .eq('status', 'ว่าง');

    if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });

    const txCode = `TX-${Date.now().toString().slice(-6)}`;
    await db.from('logs').insert({
      tx_code: txCode,
      action: 'ยืม',
      item_id: itemId,
      category: item.category,
      person_name: borrowerName,
      phone: borrowerPhone,
      vehicle_no: vehicleNo,
      borrow_days: borrowDays,
      due_date: dueDate,
      photo_url: photoUrl,
      note: `ยืม ${borrowDays} วัน (กำหนดคืน ${dueDate})`,
    });

    return NextResponse.json({
      ok: true,
      receipt: {
        action: 'ยืม',
        itemId,
        category: item.category,
        model: item.model,
        personName: borrowerName,
        phone: borrowerPhone,
        vehicleNo,
        borrowDays,
        dueDate,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
