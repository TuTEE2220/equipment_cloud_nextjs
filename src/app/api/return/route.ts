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

    const returnerName = String(body.returnerName || '').trim();
    const photoUrl = String(body.photoUrl || '').trim();
    const aiNote = String(body.aiNote || '').trim();

    if (!itemIds.length || !returnerName || !photoUrl) {
      return NextResponse.json({ ok: false, error: 'กรุณาติ๊กเลือกรายการ กรอกชื่อผู้คืน และแนบรูปถ่ายอุปกรณ์' }, { status: 400 });
    }

    const db = supabaseAdmin();
    const { data: foundItems, error: findErr } = await db.from('items').select('*').in('id', itemIds);
    if (findErr) return NextResponse.json({ ok: false, error: findErr.message }, { status: 500 });

    const foundMap = new Map((foundItems || []).map((it: any) => [it.id, it]));
    for (const id of itemIds) {
      const it: any = foundMap.get(id);
      if (!it) return NextResponse.json({ ok: false, error: `ไม่พบรหัสอุปกรณ์ ${id}` }, { status: 404 });
      if (it.status !== 'กำลังใช้งาน') {
        return NextResponse.json({ ok: false, error: `อุปกรณ์ ${id} ไม่ได้อยู่ในสถานะกำลังใช้งาน` }, { status: 409 });
      }
    }

    const dataLoggerIds: string[] = [];
    const generalIds: string[] = [];
    for (const id of itemIds) {
      const it: any = foundMap.get(id);
      if (String(it.category || '').toLowerCase().includes('data logger')) {
        dataLoggerIds.push(id);
      } else {
        generalIds.push(id);
      }
    }

    const nowIso = new Date().toISOString();
    const dlNote = aiNote ? `รอเจ้าหน้าที่ตรวจรับ • ${aiNote}` : 'รอเจ้าหน้าที่ตรวจรับ';
    const genNote = aiNote ? `คืนอัตโนมัติ (พร้อมใช้งาน) • ${aiNote}` : 'คืนอัตโนมัติ (พร้อมใช้งาน)';

    if (dataLoggerIds.length > 0) {
      const { error: updErr } = await db
        .from('items')
        .update({
          status: 'รอตรวจรับ',
          borrower_name: '',
          borrower_phone: '',
          vehicle_no: '',
          borrowed_at: null,
          borrow_days: null,
          due_date: null,
          photo_url: photoUrl,
          note: dlNote,
          updated_at: nowIso,
        })
        .in('id', dataLoggerIds);
      if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
    }

    if (generalIds.length > 0) {
      const { error: updErr } = await db
        .from('items')
        .update({
          status: 'ว่าง',
          borrower_name: '',
          borrower_phone: '',
          vehicle_no: '',
          borrowed_at: null,
          borrow_days: null,
          due_date: null,
          photo_url: photoUrl,
          note: genNote,
          updated_at: nowIso,
        })
        .in('id', generalIds);
      if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
    }

    const baseTs = Date.now().toString().slice(-6);
    const logRows = itemIds.map((id, idx) => {
      const it: any = foundMap.get(id);
      const isDl = dataLoggerIds.includes(id);
      return {
        tx_code: itemIds.length > 1 ? `TX-${baseTs}-${idx + 1}` : `TX-${baseTs}`,
        action: 'คืน',
        item_id: id,
        category: it.category,
        person_name: returnerName,
        phone: it.borrower_phone || '',
        vehicle_no: it.vehicle_no || '',
        borrow_days: it.borrow_days || null,
        due_date: it.due_date || null,
        photo_url: photoUrl,
        note: isDl ? dlNote : genNote,
      };
    });

    await db.from('logs').insert(logRows);

    return NextResponse.json({
      ok: true,
      receipt: {
        action: 'คืน',
        items: itemIds.map((id) => {
          const it: any = foundMap.get(id);
          return { id, category: it.category, model: it.model || '' };
        }),
        extras: [],
        personName: returnerName,
        vehicleNo: (foundMap.get(itemIds[0]) as any)?.vehicle_no || '-',
        photoUrl,
        hasDataLogger: dataLoggerIds.length > 0,
        aiSummary: aiNote,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
