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

    const extras: string[] = Array.isArray(body.extras)
      ? body.extras.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];

    const borrowerName = String(body.borrowerName || '').trim();
    const borrowerPhone = String(body.borrowerPhone || '').trim();
    const vehicleNo = String(body.vehicleNo || '').trim();
    const borrowDays = Math.max(1, Number(body.borrowDays) || 1);
    const borrowedAt = body.borrowedAt ? new Date(body.borrowedAt).toISOString() : new Date().toISOString();
    const dueDate = String(body.dueDate || '').trim();
    const photoUrl = String(body.photoUrl || '').trim();
    const aiNote = String(body.aiNote || '').trim();

    if ((!itemIds.length && !extras.length) || !borrowerName || !borrowerPhone || !vehicleNo || !dueDate || !photoUrl) {
      return NextResponse.json({ ok: false, error: 'กรุณาติ๊กเลือกอุปกรณ์ กรอกข้อมูล และแนบรูปถ่ายให้ครบถ้วน' }, { status: 400 });
    }

    const db = supabaseAdmin();
    const nowIso = new Date().toISOString();
    const extrasText = extras.length ? `ของเสริม: ${extras.join(', ')}` : '';
    const noteParts = [`ยืม ${borrowDays} วัน`, extrasText, aiNote].filter(Boolean);
    const fullItemNote = noteParts.join(' • ');
    const fullLogNote = [`ยืม ${borrowDays} วัน (กำหนดคืน ${dueDate})`, extrasText, aiNote].filter(Boolean).join(' • ');

    const receiptItems: Array<{ id: string; category: string; model: string }> = [];
    const baseTs = Date.now().toString().slice(-6);

    if (itemIds.length > 0) {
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
          note: fullItemNote,
          updated_at: nowIso,
        })
        .in('id', itemIds)
        .eq('status', 'ว่าง');

      if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });

      const logRows = itemIds.map((id, idx) => {
        const it: any = foundMap.get(id);
        receiptItems.push({ id, category: it.category, model: it.model || '' });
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
          note: fullLogNote,
        };
      });

      await db.from('logs').insert(logRows);
    } else {
      // Driver borrowed only extra gear (e.g. ถังไก่ / แผงกั้น) without a tracked Data Logger
      await db.from('logs').insert([
        {
          tx_code: `TX-${baseTs}`,
          action: 'ยืม',
          item_id: 'อุปกรณ์เสริม',
          category: extras[0]?.split(' ')[0] || 'อุปกรณ์อื่นๆ',
          person_name: borrowerName,
          phone: borrowerPhone,
          vehicle_no: vehicleNo,
          borrow_days: borrowDays,
          due_date: dueDate,
          photo_url: photoUrl,
          note: fullLogNote,
        },
      ]);
    }

    return NextResponse.json({
      ok: true,
      receipt: {
        action: 'ยืม',
        items: receiptItems,
        extras,
        personName: borrowerName,
        vehicleNo,
        borrowDays,
        dueDate,
        photoUrl,
        aiSummary: aiNote,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
