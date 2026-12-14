import { NextResponse } from 'next/server';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';
import { callGemini } from '@/lib/gemini';

export async function POST(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await req.json();
    const question = String(body.question || '').trim();
    if (!question) {
      return NextResponse.json({ ok: false, error: 'กรุณาพิมพ์คำถามที่ต้องการตรวจสอบ' }, { status: 400 });
    }

    const db = supabaseAdmin();
    const [{ data: items, error: itemsErr }, { data: logs, error: logsErr }] = await Promise.all([
      db.from('items').select('id, category, model, status, borrower_name, borrower_phone, vehicle_no, borrowed_at, borrow_days, due_date, note').order('id'),
      db.from('logs').select('tx_code, action, item_id, category, person_name, phone, vehicle_no, borrow_days, due_date, note, created_at').order('created_at', { ascending: false }).limit(250),
    ]);

    if (itemsErr || logsErr) {
      return NextResponse.json({ ok: false, error: itemsErr?.message || logsErr?.message }, { status: 500 });
    }

    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    const allItems = items || [];
    const allLogs = logs || [];

    const statusCounts: Record<string, number> = {};
    const overdueItems: Array<Record<string, unknown>> = [];
    for (const it of allItems) {
      statusCounts[it.status] = (statusCounts[it.status] || 0) + 1;
      if (it.status === 'กำลังใช้งาน' && it.due_date && String(it.due_date).slice(0, 10) < todayStr) {
        overdueItems.push({
          id: it.id,
          category: it.category,
          borrower_name: it.borrower_name,
          vehicle_no: it.vehicle_no,
          borrower_phone: it.borrower_phone,
          due_date: it.due_date,
        });
      }
    }

    const contextPayload = {
      today: todayStr,
      totalItems: allItems.length,
      statusCounts,
      overdueCount: overdueItems.length,
      overdueItems,
      items: allItems,
      recentLogs: allLogs.slice(0, 150),
    };

    const ai = await callGemini({
      systemInstruction:
        'คุณคือผู้ช่วยวิเคราะห์ข้อมูลคลังอุปกรณ์ของ WC Phattaraporn ตอบคำถามเป็นภาษาไทยที่กระชับ ชัดเจน และอ้างอิงเฉพาะข้อมูลจริงที่ได้รับเท่านั้น ห้ามแต่งตัวเลขหรือชื่อคนขึ้นเอง หากไม่พบข้อมูลให้แจ้งตรงๆ ตอบเป็นข้อความธรรมดาอ่านง่าย ห้ามใช้เครื่องหมาย ** หรือสัญลักษณ์ Markdown',
      prompt: `ข้อมูลคลังอุปกรณ์ปัจจุบัน (JSON):\n${JSON.stringify(contextPayload)}\n\nคำถามจากแอดมิน: ${question}`,
    });

    if (!ai.ok) {
      return NextResponse.json(
        { ok: false, error: ai.error, missingKey: ai.missingKey },
        { status: ai.missingKey ? 503 : 500 }
      );
    }

    return NextResponse.json({ ok: true, answer: ai.text.replace(/\*\*/g, '') });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
