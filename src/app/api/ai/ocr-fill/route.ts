import { NextResponse } from 'next/server';
import { callGemini, safeParseJson } from '@/lib/gemini';

interface OcrResult {
  vehicleNo: string;
  personName: string;
  phone: string;
  note: string;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const imageBase64 = String(body.imageBase64 || '').trim();
    const mimeType = String(body.mimeType || 'image/jpeg').trim();

    if (!imageBase64) {
      return NextResponse.json({ ok: false, error: 'ไม่พบข้อมูลรูปภาพ' }, { status: 400 });
    }

    const prompt = `อ่านข้อความจากรูปป้ายทะเบียนรถ บัตรพนักงาน หรือใบงานขนส่งนี้ แล้วดึงเฉพาะข้อมูลที่พบจริง ตอบกลับเป็น JSON เท่านั้น:
{
  "vehicleNo": "เลขทะเบียนรถและจังหวัด (เช่น 70-4821 กทม.) ถ้าไม่พบให้ใส่ค่าว่าง",
  "personName": "ชื่อ-นามสกุลพนักงานขับรถ ถ้าไม่พบให้ใส่ค่าว่าง",
  "phone": "เบอร์โทรศัพท์มือถือ ถ้าไม่พบให้ใส่ค่าว่าง",
  "note": "สรุปสั้นๆ ภาษาไทยว่าพบข้อมูลอะไรบ้าง"
}
ห้ามเดาหรือแต่งข้อมูลที่ไม่มีอยู่ในรูป`;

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

    const parsed = safeParseJson<OcrResult>(ai.text);
    if (!parsed) {
      return NextResponse.json({ ok: false, error: 'ไม่สามารถอ่านข้อมูลจากรูปนี้ได้ กรุณาถ่ายให้ชัดขึ้น' }, { status: 422 });
    }

    return NextResponse.json({ ok: true, result: parsed });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
