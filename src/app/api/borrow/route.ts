import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawIds: string[] = Array.isArray(body.itemIds)
      ? body.itemIds
      : body.itemId
      ? [body.itemId]
      : [];

    const itemIds = Array.from(
      new Set(rawIds.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean))
    );

    const borrowerName = String(body.borrowerName || '').trim();
    const borrowerPhone = String(body.borrowerPhone || '').trim();
    const vehicleNo = String(body.vehicleNo || '').trim();
    const borrowDays = Math.max(1, Number(body.borrowDays) || 1);
    const borrowedAt = body.borrowedAt ? new Date(body.borrowedAt).toISOString() : new Date().toISOString();
    const dueDate = String(body.dueDate || '').trim();
    const photoUrl = String(body.photoUrl || '').trim();
    const aiNote = String(body.aiNote || '').trim();

    if (!itemIds.length || !borrowerName || !borrowerPhone || !vehicleNo || !dueDate || !photoUrl) {
      return NextResponse.json({ ok: false, error: 'กรุณากรอกข้อมูลและถ่ายรูปอุปกรณ์ให้ครบถ้วน' }, { status: 400 });
    }

    const db = supabaseAdmin();
    const { data: foundItems, error: findErr } = await db.from('items').select('*').in('id', itemIds);
    if (findErr) return NextResponse.json({ ok: false, error: findErr.message }, { status: 500 });

    const foundMap = new Map((foundItems || []).map((it: any) => [it.id, it]));
    for (const id of itemIds) {
      const it: any = foundMap.get(id);
      if (!it) return NextResponse.json({ ok: false, error: `ไม่พบรหัสอุปกรณ์ ${id}` }, { status: 404 });
      if (it.status !== 'ว่าง') {
        return NextResponse.json({ ok: false, error: `อุปกรณ์ ${id} ถูกยืมอยู่โดย ${it.borrower_name}` }, { status: 409 });
      }
    }

    const nowIso = new Date().toISOString();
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
        note: aiNote ? `ยืม ${borrowDays} วัน • ${aiNote}` : `ยืม ${borrowDays} วัน`,
        updated_at: nowIso,
      })
      .in('id', itemIds)
      .eq('status', 'ว่าง');

    if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });

    const baseTs = Date.now().toString().slice(-6);
    const logRows = itemIds.map((id, idx) => {
      const it: any = foundMap.get(id);
      return {
        tx_code: itemIds.length > 1 ? `TX-${baseTs}-${idx + 1}` : `TX-${baseTs}`,
        action: 'ยืม',
        item_id: id,
        category: it.category,
        person_name: borrowerName,
        phone: borrowerPhone,
        vehicle_no: vehicleNo,
        borrow_days: borrowDays,
        due_date: dueDate,
        photo_url: photoUrl,
        note: aiNote ? `ยืม ${borrowDays} วัน (กำหนดคืน ${dueDate}) • ${aiNote}` : `ยืม ${borrowDays} วัน (กำหนดคืน ${dueDate})`,
      };
    });

    await db.from('logs').insert(logRows);

    return NextResponse.json({
      ok: true,
      receipt: {
        action: 'ยืม',
        items: itemIds.map((id) => {
          const it: any = foundMap.get(id);
          return { id, category: it.category, model: it.model };
        }),
        personName: borrowerName,
        phone: borrowerPhone,
        vehicleNo,
        borrowDays,
        dueDate,
        aiSummary: aiNote,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
