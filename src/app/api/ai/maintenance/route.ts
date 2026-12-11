import { NextResponse } from 'next/server';
import { supabaseAdmin, verifyAdminRequest } from '@/lib/supabase';
import { callGemini } from '@/lib/gemini';

interface MaintenanceRow {
  id: string;
  category: string;
  model: string;
  status: string;
  borrowCount: number;
  totalDays: number;
  repairCount: number;
  lastUsedAt: string;
  risk: 'สูง' | 'ปานกลาง' | 'ปกติ';
  reason: string;
}

export async function GET(req: Request) {
  const user = await verifyAdminRequest(req);
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  try {
    const db = supabaseAdmin();
    const [{ data: items, error: itemsErr }, { data: logs, error: logsErr }] = await Promise.all([
      db.from('items').select('id, category, model, status, note, updated_at').order('id'),
      db.from('logs').select('item_id, action, borrow_days, note, created_at').order('created_at', { ascending: false }).limit(500),
    ]);

    if (itemsErr || logsErr) {
      return NextResponse.json({ ok: false, error: itemsErr?.message || logsErr?.message }, { status: 500 });
    }

    const statsMap = new Map<string, { borrowCount: number; totalDays: number; repairCount: number; lastUsedAt: string }>();
    for (const l of logs || []) {
      const cur = statsMap.get(l.item_id) || { borrowCount: 0, totalDays: 0, repairCount: 0, lastUsedAt: '' };
      if (l.action === 'ยืม') {
        cur.borrowCount += 1;
        cur.totalDays += Number(l.borrow_days) || 1;
      }
      if (l.action === 'ส่งซ่อม' || String(l.note || '').includes('ชำรุด')) {
        cur.repairCount += 1;
      }
      if (!cur.lastUsedAt && l.created_at) {
        cur.lastUsedAt = String(l.created_at).slice(0, 10);
      }
      statsMap.set(l.item_id, cur);
    }

    const rows: MaintenanceRow[] = (items || []).map((it: any) => {
      const st = statsMap.get(it.id) || { borrowCount: 0, totalDays: 0, repairCount: 0, lastUsedAt: '-' };
      const isDataLogger = String(it.category || '').toLowerCase().includes('data logger');
      let risk: 'สูง' | 'ปานกลาง' | 'ปกติ' = 'ปกติ';
      const reasons: string[] = [];

      if (it.status === 'ส่งซ่อม') {
        risk = 'สูง';
        reasons.push('กำลังอยู่ระหว่างส่งซ่อม');
      }
      if (st.repairCount >= 2) {
        risk = 'สูง';
        reasons.push(`เคยชำรุด/ส่งซ่อม ${st.repairCount} ครั้ง`);
      }
      if (isDataLogger && (st.borrowCount >= 12 || st.totalDays >= 30)) {
        risk = 'สูง';
        reasons.push('ใช้งานหนัก ควรเช็กแบตเตอรี่และสอบเทียบ (Calibration)');
      } else if (isDataLogger && (st.borrowCount >= 6 || st.totalDays >= 15)) {
        if (risk !== 'สูง') risk = 'ปานกลาง';
        reasons.push('ใช้งานสะสมสูง ควรเตรียมตรวจเช็กแบตเตอรี่');
      } else if (!isDataLogger && st.borrowCount >= 15) {
        if (risk !== 'สูง') risk = 'ปานกลาง';
        reasons.push('ใช้งานหมุนเวียนบ่อย ควรตรวจสภาพทั่วไป');
      }

      return {
        id: it.id,
        category: it.category,
        model: it.model || '',
        status: it.status,
        borrowCount: st.borrowCount,
        totalDays: st.totalDays,
        repairCount: st.repairCount,
        lastUsedAt: st.lastUsedAt || '-',
        risk,
        reason: reasons.join(' • ') || 'สภาพการใช้งานปกติ',
      };
    });

    const riskOrder = { 'สูง': 0, 'ปานกลาง': 1, 'ปกติ': 2 };
    rows.sort((a, b) => riskOrder[a.risk] - riskOrder[b.risk] || b.borrowCount - a.borrowCount);

    let aiSummary = '';
    const flagged = rows.filter((r) => r.risk !== 'ปกติ').slice(0, 12);
    const ai = await callGemini({
      prompt: `จากสถิติการใช้งานอุปกรณ์คลังสินค้าต่อไปนี้ ช่วยสรุปคำแนะนำการบำรุงรักษาและการตรวจเช็กแบตเตอรี่ Data Logger เป็นภาษาไทยสั้นๆ 2-3 ประโยคสำหรับหัวหน้าคลัง:\n${JSON.stringify(
        flagged.length ? flagged : rows.slice(0, 10)
      )}`,
    });
    if (ai.ok) {
      aiSummary = ai.text;
    }

    return NextResponse.json({
      ok: true,
      summary: aiSummary,
      aiEnabled: ai.ok,
      rows,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
