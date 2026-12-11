import { NextResponse } from 'next/server';
import { callGemini, safeParseJson } from '@/lib/gemini';

interface InspectResult {
  isClear: boolean;
  matchesEquipment: boolean;
  detectedCode: string;
  condition: 'ปกติ' | 'ควรตรวจซ้ำ' | 'พบรอยชำรุด';
  summary: string;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const imageBase64 = String(body.imageBase64 || '').trim();
    const mimeType = String(body.mimeType || 'image/jpeg').trim();
    const expectedIds: string[] = Array.isArray(body.expectedIds)
      ? body.expectedIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const categories: string[] = Array.isArray(body.categories)
      ? body.categories.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];

    if (!imageBase64) {
      return NextResponse.json({ ok: false, error: 'ไม่พบข้อมูลรูปภาพ' }, { status: 400 });
    }

    const prompt = `คุณคือผู้ช่วยตรวจสอบภาพการคืนอุปกรณ์คลังสินค้าห้องเย็นของบริษัท
อุปกรณ์ที่คาดว่าจะคืน: รหัส [${expectedIds.join(', ') || '-'}] หมวดหมู่ [${categories.join(', ') || '-'}]

กรุณาตรวจสอบรูปถ่ายนี้แล้วตอบเป็น JSON เท่านั้น ตามโครงสร้างนี้:
{
  "isClear": true หรือ false (รูปชัดเจนและเห็นตัวอุปกรณ์จริง ไม่ใช่รูปมืด/เบลอมาก/ถ่ายพื้นเปล่า),
  "matchesEquipment": true หรือ false (ดูสอดคล้องกับประเภทอุปกรณ์หรือสติกเกอร์รหัสที่คาดหวัง),
  "detectedCode": "รหัสหรือเลขสติกเกอร์ที่อ่านเห็นบนตัวเครื่อง ถ้ามองไม่เห็นให้ใส่ค่าว่าง",
  "condition": "ปกติ" หรือ "ควรตรวจซ้ำ" หรือ "พบรอยชำรุด",
  "summary": "สรุปผลการตรวจเป็นภาษาไทยสั้นๆ กระชับ 1 ประโยค เพื่อให้แอดมินอ่านเข้าใจทันที"
}`;

    const ai = await callGemini({
      prompt,
      imageBase64,
      imageMimeType: mimeType,
      jsonMode: true,
    });

    if (!ai.ok) {
      return NextResponse.json(
        { ok: false, error: ai.error, missingKey: ai.missingKey },
        { status: ai.missingKey ? 503 : 500 }
      );
    }

    const parsed = safeParseJson<InspectResult>(ai.text);
    if (!parsed) {
      return NextResponse.json({
        ok: true,
        result: {
          isClear: true,
          matchesEquipment: true,
          detectedCode: '',
          condition: 'ควรตรวจซ้ำ',
          summary: ai.text.slice(0, 180),
        },
      });
    }

    return NextResponse.json({ ok: true, result: parsed });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
