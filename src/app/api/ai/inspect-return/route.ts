import { NextResponse } from 'next/server';
import { callGemini, safeParseJson } from '@/lib/gemini';

interface DetectedItem {
  name: string;
  count: number;
}

interface InspectResult {
  isClear: boolean;
  detectedItems: DetectedItem[];
  detectedCode: string;
  condition: 'ปกติ' | 'ควรตรวจซ้ำ' | 'พบรอยชำรุด';
  summary: string;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const imageBase64 = String(body.imageBase64 || '').trim();
    const mimeType = String(body.mimeType || 'image/jpeg').trim();
    const mode = body.mode === 'borrow' ? 'borrow' : 'return';
    const expectedIds: string[] = Array.isArray(body.expectedIds)
      ? body.expectedIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const categories: string[] = Array.isArray(body.categories)
      ? body.categories.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];

    if (!imageBase64) {
      return NextResponse.json({ ok: false, error: 'ไม่พบข้อมูลรูปภาพ' }, { status: 400 });
    }

    const actionLabel = mode === 'borrow' ? 'การยืมอุปกรณ์' : 'การคืนอุปกรณ์';
    const prompt = `คุณคือผู้ช่วย AI ตรวจสอบรูปรวมอุปกรณ์คลังสินค้าห้องเย็นของบริษัท (${actionLabel})
รายการที่พขร. สแกน QR มา: รหัส [${expectedIds.join(', ') || '-'}] หมวด [${categories.join(', ') || '-'}]

หมายเหตุสำคัญ: พขร. มักจะสแกนเฉพาะตัวหลัก (เช่น Data Logger/เท็ม) แล้ววางถ่ายรูปรวมพร้อมอุปกรณ์อื่นที่หยิบไปด้วยในรูปเดียว
กรุณาดูกวาดทั้งรูปและแยกชนิดพร้อมนับจำนวนอุปกรณ์ทั้งหมดที่มองเห็นในรูป โดยใช้ชื่อหมวดหมู่มาตรฐานของบริษัทถ้าตรงกัน:
- Data Logger (เครื่องวัดอุณหภูมิ/เท็ม)
- ถังไก่ (ถังน้ำแข็ง/ถังพลาสติก/ลังเก็บความเย็น)
- รองเท้าบูท
- แฮนด์ลิฟ
- ชุดกาวน์
- ฟรอล์ย
- แผงกั้นอุณหภูมิ
- รถเข็น
- ผ้าคลุมไก่
- หรือระบุชื่ออุปกรณ์อื่นๆ ที่เห็นจริงในรูป

ตอบเป็น JSON เท่านั้น ตามโครงสร้างนี้:
{
  "isClear": true หรือ false (รูปชัดเจนและเห็นตัวอุปกรณ์จริง ไม่เบลอหรือมืดจนดูไม่ออก),
  "detectedItems": [
    { "name": "ชื่ออุปกรณ์", "count": 1 }
  ],
  "detectedCode": "รหัสหรือสติกเกอร์ที่อ่านเห็นบนตัวเครื่อง ถ้ามองไม่เห็นให้ใส่ค่าว่าง",
  "condition": "ปกติ" หรือ "ควรตรวจซ้ำ" หรือ "พบรอยชำรุด",
  "summary": "สรุปภาษาไทยสั้นๆ 1 ประโยค ว่าพบอุปกรณ์อะไรบ้างในรูปและสภาพเป็นอย่างไร (ห้ามใช้เครื่องหมาย **)"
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
          detectedItems: [],
          detectedCode: '',
          condition: 'ควรตรวจซ้ำ',
          summary: ai.text.replace(/\*\*/g, '').slice(0, 180),
        },
      });
    }

    const safeItems = Array.isArray(parsed.detectedItems)
      ? parsed.detectedItems
          .map((d) => ({
            name: String(d?.name || '').trim(),
            count: Math.max(1, Number(d?.count) || 1),
          }))
          .filter((d) => d.name)
      : [];

    return NextResponse.json({
      ok: true,
      result: {
        isClear: Boolean(parsed.isClear),
        detectedItems: safeItems,
        detectedCode: String(parsed.detectedCode || '').trim(),
        condition: parsed.condition || 'ปกติ',
        summary: String(parsed.summary || '').replace(/\*\*/g, '').trim(),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
