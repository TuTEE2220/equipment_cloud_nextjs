'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import jsQR from 'jsqr';
import { supabaseBrowser } from '@/lib/supabase';

interface EquipmentItem {
  id: string;
  category: string;
  model: string;
  status: string;
  borrower_name: string | null;
  vehicle_no: string | null;
  borrowed_at: string | null;
  borrow_days: number | null;
  due_date: string | null;
  note: string | null;
}

const EXTRA_GEARS = [
  'ถังไก่',
  'แผงกั้นอุณหภูมิ',
  'ชุดกาวน์',
  'รองเท้าบูท',
  'ผ้าคลุมไก่',
  'แฮนด์ลิฟ',
  'รถเข็น',
  'ฟรอล์ย',
];

async function compressImage(file: File, maxDim = 1280, quality = 0.78): Promise<File> {
  if (!file.type.startsWith('image/') || file.size < 200 * 1024) return file;
  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(file);
    };
    img.src = objUrl;
  });
}

function calcDueDateIso(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, days));
  return d.toISOString().slice(0, 10);
}

function formatThaiDate(isoStr: string) {
  const d = new Date(isoStr + 'T00:00:00');
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}

function nowThaiTime() {
  return (
    new Date().toLocaleString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' น.'
  );
}

export default function DriverHomePage() {
  const [mode, setMode] = useState<'borrow' | 'return' | 'receipt'>('borrow');
  const [allItems, setAllItems] = useState<EquipmentItem[]>([]);
  const [fetchingItems, setFetchingItems] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');
  const [isLineBrowser, setIsLineBrowser] = useState(false);
  const [loading, setLoading] = useState(false);

  // Selections
  const [selectedBorrowIds, setSelectedBorrowIds] = useState<string[]>([]);
  const [selectedExtras, setSelectedExtras] = useState<Record<string, number>>({});
  const [selectedReturnIds, setSelectedReturnIds] = useState<string[]>([]);

  // Driver info (always visible, auto-filled from localStorage)
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerPhone, setBorrowerPhone] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [borrowDays, setBorrowDays] = useState('1');
  const [customDaysMode, setCustomDaysMode] = useState(false);
  const parsedBorrowDays = Math.min(30, Math.max(1, parseInt(borrowDays, 10) || 1));

  const [returnerName, setReturnerName] = useState('');
  const [returnSearch, setReturnSearch] = useState('');
  const [copiedLine, setCopiedLine] = useState(false);

  // Photo & AI
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [aiInspecting, setAiInspecting] = useState(false);
  const [aiInspectResult, setAiInspectResult] = useState<{
    isClear: boolean;
    detectedItems: Array<{ name: string; count: number }>;
    detectedCode: string;
    condition: string;
    summary: string;
  } | null>(null);
  const [aiInspectErr, setAiInspectErr] = useState('');

  // Optional QR Scanner Modal
  const [showQrModal, setShowQrModal] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Receipt
  const [receipt, setReceipt] = useState<any>(null);

  async function loadItems(preselectCode?: string) {
    setFetchingItems(true);
    try {
      const res = await fetch('/api/items', { cache: 'no-store' });
      const json = await res.json();
      if (json.ok) {
        const list: EquipmentItem[] = json.items || [];
        setAllItems(list);
        if (preselectCode) {
          applyScannedCode(preselectCode, list);
        }
      } else {
        setStatusMsg(json.error || 'โหลดรายการอุปกรณ์ไม่สำเร็จ');
      }
    } catch {
      setStatusMsg('ไม่สามารถเชื่อมต่อฐานข้อมูลได้ กรุณาลองใหม่');
    } finally {
      setFetchingItems(false);
    }
  }

  function applyScannedCode(rawCode: string, sourceList: EquipmentItem[] = allItems) {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;
    const found = sourceList.find((it) => it.id.toUpperCase() === clean);
    if (!found) {
      setStatusMsg(`ไม่พบรหัสอุปกรณ์ ${clean} ในระบบ`);
      return;
    }
    if (found.status === 'ว่าง') {
      setMode('borrow');
      setSelectedBorrowIds((prev) => (prev.includes(found.id) ? prev : [...prev, found.id]));
      setStatusMsg(`ติ๊กเลือก ${found.id} (${found.category}) ให้เรียบร้อยแล้ว`);
    } else if (found.status === 'กำลังใช้งาน') {
      setMode('return');
      setSelectedReturnIds((prev) => (prev.includes(found.id) ? prev : [...prev, found.id]));
      if (found.borrower_name) setReturnerName(found.borrower_name);
      setStatusMsg(`สลับไปหน้าคืน และติ๊กเลือก ${found.id} ให้เรียบร้อยแล้ว`);
    } else {
      setStatusMsg(`อุปกรณ์ ${found.id} อยู่ในสถานะ "${found.status}" ยังไม่สามารถทำรายการได้`);
    }
  }

  useEffect(() => {
    const ua = navigator.userAgent || '';
    const inLine = /Line\//i.test(ua);
    setIsLineBrowser(inLine);

    const url = new URL(window.location.href);
    if (inLine && !url.searchParams.get('openExternalBrowser')) {
      url.searchParams.set('openExternalBrowser', '1');
      window.location.replace(url.toString());
      return;
    }

    try {
      const saved = JSON.parse(localStorage.getItem('wc_driver_profile') || '{}');
      if (saved.name) {
        setBorrowerName(saved.name);
        setReturnerName(saved.name);
      }
      if (saved.phone) setBorrowerPhone(saved.phone);
      if (saved.vehicle) setVehicleNo(saved.vehicle);
    } catch {
      /* ignore */
    }

    const codeParam = url.searchParams.get('code') || '';
    loadItems(codeParam);

    return () => {
      stopCamera();
    };
  }, []);

  function stopCamera() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  async function openQrScanner() {
    setShowQrModal(true);
    setStatusMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setTimeout(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        timerRef.current = setInterval(() => {
          const v = videoRef.current;
          if (!v || v.readyState < 2 || !ctx) return;
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const qr = jsQR(imgData.data, imgData.width, imgData.height);
          if (qr?.data) {
            let code = qr.data.trim();
            try {
              const u = new URL(code);
              const q = u.searchParams.get('code');
              if (q) code = q;
            } catch {
              /* plain code */
            }
            stopCamera();
            setShowQrModal(false);
            applyScannedCode(code);
          }
        }, 300);
      }, 150);
    } catch {
      setShowQrModal(false);
      setStatusMsg('เปิดกล้องไม่ได้ — สามารถกดติ๊กเลือกอุปกรณ์จากรายการด้านล่างได้เลย');
    }
  }

  async function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
    const compressed = await compressImage(file, 1024, 0.78);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve({ base64: String(reader.result || ''), mimeType: compressed.type || 'image/jpeg' });
      };
      reader.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
      reader.readAsDataURL(compressed);
    });
  }

  async function runAiPhotoCheck(file: File, checkMode: 'borrow' | 'return') {
    setAiInspecting(true);
    setAiInspectResult(null);
    setAiInspectErr('');
    try {
      const { base64, mimeType } = await fileToBase64(file);
      const ids = checkMode === 'borrow' ? selectedBorrowIds : selectedReturnIds;
      const cats = ids
        .map((id) => allItems.find((x) => x.id === id)?.category || '')
        .filter(Boolean);
      const res = await fetch('/api/ai/inspect-return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: checkMode,
          imageBase64: base64,
          mimeType,
          expectedIds: ids,
          categories: cats,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setAiInspectErr(json.error || 'AI ตรวจรูปไม่สำเร็จ');
        return;
      }
      setAiInspectResult(json.result);
    } catch (err: any) {
      setAiInspectErr(err?.message || 'เชื่อมต่อ AI ไม่สำเร็จ');
    } finally {
      setAiInspecting(false);
    }
  }

  function buildAiNote(): string {
    if (!aiInspectResult) return '';
    const itemsText = aiInspectResult.detectedItems?.length
      ? aiInspectResult.detectedItems.map((d) => `${d.name} ${d.count}`).join(', ')
      : '';
    if (itemsText) {
      return `พบในรูป: ${itemsText} (${aiInspectResult.condition})`;
    }
    return `ตรวจรูป (${aiInspectResult.condition}): ${aiInspectResult.summary}`;
  }

  function handleSelectPhoto(file: File | undefined, checkMode: 'borrow' | 'return') {
    if (!file) return;
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setStatusMsg('');
    runAiPhotoCheck(file, checkMode);
  }

  async function uploadToStorage(file: File, folder: string, tag: string) {
    const compressed = await compressImage(file);
    const sb = supabaseBrowser();
    const ext = compressed.name.split('.').pop() || 'jpg';
    const path = `${folder}/${tag}_${Date.now()}.${ext}`;
    const { error } = await sb.storage.from('equipment-photos').upload(path, compressed, { upsert: true });
    if (error) throw new Error('อัปโหลดรูปไม่สำเร็จ: ' + error.message);
    return sb.storage.from('equipment-photos').getPublicUrl(path).data.publicUrl;
  }

  async function handleBorrowSubmit(e: React.FormEvent) {
    e.preventDefault();
    const extrasList = Object.entries(selectedExtras)
      .filter(([, q]) => q > 0)
      .map(([name, q]) => `${name} × ${q}`);

    if (selectedBorrowIds.length === 0 && extrasList.length === 0) {
      setStatusMsg('กรุณาติ๊กเลือกอุปกรณ์อย่างน้อย 1 รายการครับ');
      return;
    }
    if (!photoFile) {
      setStatusMsg('กรุณาถ่ายรูปหรือเลือกรูปจากอัลบั้มก่อนกดยืนยันครับ');
      return;
    }

    setLoading(true);
    setStatusMsg('');
    try {
      const tag = (selectedBorrowIds.join('_') || 'EXTRA').slice(0, 40);
      const photoUrl = await uploadToStorage(photoFile, 'borrow', tag);
      const dueDate = calcDueDateIso(parsedBorrowDays);
      const res = await fetch('/api/borrow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIds: selectedBorrowIds,
          extras: extrasList,
          borrowerName,
          borrowerPhone,
          vehicleNo,
          borrowedAt: new Date().toISOString(),
          borrowDays: parsedBorrowDays,
          dueDate,
          photoUrl,
          aiNote: buildAiNote(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setStatusMsg(json.error || 'บันทึกไม่สำเร็จ');
        return;
      }
      try {
        localStorage.setItem(
          'wc_driver_profile',
          JSON.stringify({ name: borrowerName, phone: borrowerPhone, vehicle: vehicleNo })
        );
      } catch {
        /* ignore */
      }
      setReceipt({ ...json.receipt, timestamp: nowThaiTime(), localPhoto: photoPreview });
      setSelectedBorrowIds([]);
      setSelectedExtras({});
      setPhotoFile(null);
      setAiInspectResult(null);
      setAiInspectErr('');
      setMode('receipt');
      loadItems();
    } catch (err: any) {
      setStatusMsg(err?.message || 'เกิดข้อผิดพลาด');
    } finally {
      setLoading(false);
    }
  }

  async function handleReturnSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedReturnIds.length === 0) {
      setStatusMsg('กรุณาติ๊กเลือกรายการที่ต้องการคืนครับ');
      return;
    }
    if (!photoFile) {
      setStatusMsg('กรุณาถ่ายรูปหรือเลือกรูปจากอัลบั้มก่อนกดยืนยันครับ');
      return;
    }

    setLoading(true);
    setStatusMsg('');
    try {
      const tag = selectedReturnIds.join('_').slice(0, 40);
      const photoUrl = await uploadToStorage(photoFile, 'return', tag);
      const res = await fetch('/api/return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIds: selectedReturnIds,
          returnerName,
          photoUrl,
          aiNote: buildAiNote(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setStatusMsg(json.error || 'บันทึกไม่สำเร็จ');
        return;
      }
      setReceipt({ ...json.receipt, timestamp: nowThaiTime(), localPhoto: photoPreview });
      setSelectedReturnIds([]);
      setPhotoFile(null);
      setAiInspectResult(null);
      setAiInspectErr('');
      setMode('receipt');
      loadItems();
    } catch (err: any) {
      setStatusMsg(err?.message || 'เกิดข้อผิดพลาด');
    } finally {
      setLoading(false);
    }
  }

  function toggleBorrowId(id: string) {
    setSelectedBorrowIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleExtraGear(gear: string) {
    setSelectedExtras((prev) => {
      const next = { ...prev };
      if (next[gear]) delete next[gear];
      else next[gear] = 1;
      return next;
    });
  }

  function stepExtraGear(gear: string, delta: number) {
    setSelectedExtras((prev) => {
      const next = { ...prev };
      const val = (next[gear] || 0) + delta;
      if (val <= 0) delete next[gear];
      else next[gear] = Math.min(20, val);
      return next;
    });
  }

  function toggleReturnId(it: EquipmentItem) {
    setSelectedReturnIds((prev) => {
      const exists = prev.includes(it.id);
      if (exists) return prev.filter((x) => x !== it.id);
      if (it.borrower_name && !returnerName.trim()) setReturnerName(it.borrower_name);
      return [...prev, it.id];
    });
  }

  const availableItems = allItems.filter((i) => i.status === 'ว่าง' && String(i.category || '').toLowerCase().includes('data logger'));
  const busyItems = allItems
    .filter((i) => i.status === 'กำลังใช้งาน')
    .filter((i) => {
      if (!returnSearch.trim()) return true;
      const q = returnSearch.trim().toLowerCase();
      return `${i.id} ${i.category} ${i.borrower_name || ''} ${i.vehicle_no || ''} ${i.note || ''}`.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const myVeh = vehicleNo.trim().toLowerCase();
      const myName = borrowerName.trim().toLowerCase();
      const aMine = (myVeh && (a.vehicle_no || '').toLowerCase().includes(myVeh)) || (myName && (a.borrower_name || '').toLowerCase().includes(myName)) ? 0 : 1;
      const bMine = (myVeh && (b.vehicle_no || '').toLowerCase().includes(myVeh)) || (myName && (b.borrower_name || '').toLowerCase().includes(myName)) ? 0 : 1;
      return aMine - bMine;
    });

  function copyReceiptForLine() {
    if (!receipt) return;
    const itemLabels = [
      ...(receipt.items || []).map((it: any) => `${it.id} (${it.category})`),
      ...(receipt.extras || []),
    ].join(', ');
    const lines = [
      receipt.action === 'ยืม' ? 'แจ้งเบิกอุปกรณ์ — WC Phattaraporn' : 'แจ้งคืนอุปกรณ์ — WC Phattaraporn',
      `ผู้ดำเนินการ: ${receipt.personName}`,
      `ทะเบียนรถ: ${receipt.vehicleNo}`,
      `รายการ: ${itemLabels || '-'}`,
      receipt.dueDate ? `กำหนดคืน: ${formatThaiDate(receipt.dueDate)} (${receipt.borrowDays} วัน)` : '',
      `เวลา: ${receipt.timestamp}`,
    ].filter(Boolean);
    navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      setCopiedLine(true);
      setTimeout(() => setCopiedLine(false), 2500);
    }).catch(() => {});
  }

  return (
    <div className="min-h-screen flex flex-col app-surface">
      <header className="bg-gradient-to-r from-[#053b2c] via-[#065f46] to-[#047857] text-white sticky top-0 z-20 shadow-lg shadow-emerald-950/15">
        <div className="max-w-lg mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-white px-2 py-1 rounded-xl shadow-sm shrink-0">
              <img src="/logo.jpg" alt="WC Phattaraporn" className="h-8 w-auto object-contain" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-white text-sm sm:text-base tracking-tight truncate">เบิก-คืนอุปกรณ์คลัง</div>
              <div className="text-[11px] text-emerald-100/80 truncate">ติ๊กเลือกรายการ → แนบรูป → กดส่ง</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openQrScanner}
              className="px-3 py-1.5 rounded-xl bg-white text-[#065f46] hover:bg-emerald-50 text-xs font-bold shadow-sm transition"
            >
              สแกน QR
            </button>
            <Link
              href="/admin"
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white transition"
            >
              แอดมิน
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-lg w-full mx-auto px-4 py-4 flex-1 space-y-4">
        {isLineBrowser && (
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 text-xs text-amber-900 space-y-1.5">
            <div className="font-bold">เปิดในแอป LINE อยู่ — แนะนำเปิดผ่าน Chrome / Safari</div>
            <button
              type="button"
              onClick={() => {
                const u = new URL(window.location.href);
                u.searchParams.set('openExternalBrowser', '1');
                window.location.href = u.toString();
              }}
              className="w-full py-2 rounded-xl bg-amber-500 text-white font-bold"
            >
              เปิดด้วยเบราว์เซอร์หลัก
            </button>
          </div>
        )}

        {statusMsg && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-900 flex items-center justify-between gap-2">
            <span>{statusMsg}</span>
            <button type="button" onClick={() => setStatusMsg('')} className="text-amber-700 font-bold px-1">
              ✕
            </button>
          </div>
        )}

        {mode !== 'receipt' && (
          <div className="grid grid-cols-2 gap-1.5 card-elevated p-1.5 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setMode('borrow');
                setStatusMsg('');
              }}
              className={`py-2.5 rounded-xl text-sm font-bold transition ${
                mode === 'borrow' ? 'bg-[#065f46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              เบิก-ยืมอุปกรณ์
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('return');
                setStatusMsg('');
              }}
              className={`py-2.5 rounded-xl text-sm font-bold transition ${
                mode === 'return' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              คืนอุปกรณ์ <span className={`ml-1 text-xs px-1.5 py-0.5 rounded-full ${mode === 'return' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>{busyItems.length}</span>
            </button>
          </div>
        )}

        {/* BORROW FORM (Google Form Tick-Box Style) */}
        {mode === 'borrow' && (
          <form onSubmit={handleBorrowSubmit} className="space-y-4">
            <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-extrabold text-emerald-950">1. ติ๊กเลือก Data Logger (เท็ม) ที่ว่าง</div>
                <span className="text-[11px] font-semibold text-emerald-700">ว่าง {availableItems.length} ตัว</span>
              </div>
              {fetchingItems ? (
                <div className="text-xs text-slate-400 text-center py-4">กำลังโหลดรายการอุปกรณ์...</div>
              ) : availableItems.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-4 bg-slate-50 rounded-xl">ไม่มี Data Logger ว่างในขณะนี้</div>
              ) : (
                <div className="grid grid-cols-1 gap-2 max-h-64 overflow-y-auto pr-0.5">
                  {availableItems.map((it) => {
                    const checked = selectedBorrowIds.includes(it.id);
                    return (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => toggleBorrowId(it.id)}
                        className={`w-full text-left px-3 py-2.5 rounded-xl border-2 transition flex items-center justify-between ${
                          checked ? 'bg-emerald-50 border-emerald-500' : 'bg-white border-slate-200 hover:border-emerald-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-md flex items-center justify-center text-xs font-extrabold shrink-0 ${
                              checked ? 'bg-emerald-500 text-white' : 'border-2 border-slate-300 bg-white'
                            }`}
                          >
                            {checked ? '✓' : ''}
                          </span>
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-sm text-slate-900 truncate">{it.id}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {it.category} {it.model ? `• ${it.model}` : ''}
                            </div>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold shrink-0">
                          ว่าง
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="text-xs font-extrabold text-emerald-950">2. ติ๊กเลือกอุปกรณ์อื่นๆ ที่หยิบไปด้วย (ถ้ามี)</div>
              <div className="grid grid-cols-2 gap-2">
                {EXTRA_GEARS.map((gear) => {
                  const qty = selectedExtras[gear] || 0;
                  const active = qty > 0;
                  return (
                    <div
                      key={gear}
                      className={`rounded-xl border-2 p-2.5 transition ${
                        active ? 'bg-emerald-50 border-emerald-500' : 'bg-white border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleExtraGear(gear)}
                        className="w-full flex items-center gap-2 text-left"
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-extrabold shrink-0 ${
                            active ? 'bg-emerald-500 text-white' : 'border-2 border-slate-300'
                          }`}
                        >
                          {active ? '✓' : ''}
                        </span>
                        <span className="text-xs font-bold text-slate-800 truncate">{gear}</span>
                      </button>
                      {active && (
                        <div className="mt-2 flex items-center justify-between bg-white rounded-lg border border-emerald-200 px-1.5 py-0.5">
                          <button
                            type="button"
                            onClick={() => stepExtraGear(gear, -1)}
                            className="w-7 h-7 rounded text-emerald-800 font-extrabold hover:bg-emerald-50"
                          >
                            −
                          </button>
                          <span className="text-xs font-extrabold text-emerald-900">{qty}</span>
                          <button
                            type="button"
                            onClick={() => stepExtraGear(gear, 1)}
                            className="w-7 h-7 rounded text-emerald-800 font-extrabold hover:bg-emerald-50"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="text-xs font-extrabold text-emerald-950">3. ข้อมูล พขร. (จำค่าเก่าให้ แต่แก้ไขได้ทันที)</div>
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">ชื่อ-นามสกุล พขร. *</label>
                  <input
                    required
                    value={borrowerName}
                    onChange={(e) => setBorrowerName(e.target.value)}
                    placeholder="ชื่อ-นามสกุล พขร."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">เบอร์โทรติดต่อ * (ซ่อนในใบเสร็จ)</label>
                    <input
                      required
                      type="tel"
                      value={borrowerPhone}
                      onChange={(e) => setBorrowerPhone(e.target.value)}
                      placeholder="08x-xxx-xxxx"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">เลขทะเบียนรถ *</label>
                    <input
                      required
                      value={vehicleNo}
                      onChange={(e) => setVehicleNo(e.target.value)}
                      placeholder="เช่น 70-4821 กทม."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-1 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">ยืมกี่วัน *</span>
                  <span className="text-emerald-800 font-semibold">
                    กำหนดคืน: {formatThaiDate(calcDueDateIso(parsedBorrowDays))}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {['1', '2', '3'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setCustomDaysMode(false);
                        setBorrowDays(d);
                      }}
                      className={`py-2 rounded-xl text-xs font-extrabold border-2 transition ${
                        !customDaysMode && borrowDays === d
                          ? 'bg-emerald-500 text-white border-emerald-500'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      {d} วัน
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCustomDaysMode(true)}
                    className={`py-2 rounded-xl text-xs font-extrabold border-2 transition ${
                      customDaysMode
                        ? 'bg-emerald-500 text-white border-emerald-500'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    อื่นๆ
                  </button>
                </div>
                {customDaysMode && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs text-slate-600">ระบุจำนวนวัน:</span>
                    <button
                      type="button"
                      onClick={() => setBorrowDays(String(Math.max(1, parsedBorrowDays - 1)))}
                      className="w-8 h-8 rounded-lg border border-slate-300 bg-slate-50 font-bold"
                    >
                      −
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={borrowDays}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setBorrowDays(e.target.value.replace(/\D/g, '').slice(0, 2))}
                      onBlur={() => {
                        const n = parseInt(borrowDays, 10);
                        setBorrowDays(String(Math.min(30, Math.max(1, isNaN(n) ? 1 : n))));
                      }}
                      className="w-16 px-2 py-1.5 rounded-xl border border-slate-300 text-sm text-center font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setBorrowDays(String(Math.min(30, parsedBorrowDays + 1)))}
                      className="w-8 h-8 rounded-lg border border-slate-300 bg-slate-50 font-bold"
                    >
                      +
                    </button>
                    <span className="text-xs text-slate-600">วัน</span>
                  </div>
                )}
              </div>
            </div>

            <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="text-xs font-extrabold text-emerald-950">4. แนบรูปถ่ายรวมอุปกรณ์ทั้งหมด *</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="cursor-pointer py-2.5 px-3 rounded-xl bg-[#065f46] hover:bg-[#053b2c] text-white text-xs font-bold text-center shadow-sm transition">
                  ถ่ายรูปใหม่
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      handleSelectPhoto(e.target.files?.[0], 'borrow');
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className="cursor-pointer py-2.5 px-3 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold text-center transition">
                  เลือกรูปจากอัลบั้ม
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleSelectPhoto(e.target.files?.[0], 'borrow');
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {photoPreview && (
                <img src={photoPreview} alt="preview" className="w-full h-44 object-cover rounded-xl border border-emerald-200" />
              )}
              {aiInspecting && (
                <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-800 font-semibold animate-pulse">
                  กำลังตรวจสอบรายการอุปกรณ์ในรูป...
                </div>
              )}
              {aiInspectResult && !aiInspecting && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1.5">
                  <div className="font-bold">รายการที่พบในรูป:</div>
                  {aiInspectResult.detectedItems.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {aiInspectResult.detectedItems.map((d, i) => (
                        <span
                          key={i}
                          className="px-2.5 py-0.5 rounded-full bg-white border border-emerald-300 text-emerald-900 font-bold text-[11px]"
                        >
                          {d.name} × {d.count}
                        </span>
                      ))}
                    </div>
                  )}
                  {aiInspectResult.summary && <p className="text-[11px]">{aiInspectResult.summary}</p>}
                </div>
              )}

            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#065f46] to-[#059669] hover:from-[#053b2c] hover:to-[#047857] text-white font-bold text-sm shadow-lg shadow-emerald-900/20 disabled:opacity-50 transition"
            >
              {loading ? 'กำลังบันทึก...' : 'ยืนยันการเบิก-ยืม'}
            </button>
          </form>
        )}

        {/* RETURN FORM */}
        {mode === 'return' && (
          <form onSubmit={handleReturnSubmit} className="space-y-4">
            <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-extrabold text-teal-950">1. ติ๊กเลือกรายการที่นำมาคืน</div>
                <span className="text-[11px] font-semibold text-teal-700">ค้างยืม {busyItems.length} รายการ</span>
              </div>
              <input
                value={returnSearch}
                onChange={(e) => setReturnSearch(e.target.value)}
                placeholder="ค้นหาชื่อ, ทะเบียนรถ หรือรหัสอุปกรณ์..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-400"
              />
              {fetchingItems ? (
                <div className="text-xs text-slate-400 text-center py-4">กำลังโหลดรายการ...</div>
              ) : busyItems.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-5 bg-slate-50 rounded-xl">ไม่มีอุปกรณ์ค้างยืมในระบบ</div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                  {busyItems.map((it) => {
                    const checked = selectedReturnIds.includes(it.id);
                    return (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => toggleReturnId(it)}
                        className={`w-full text-left p-3 rounded-xl border-2 transition ${
                          checked ? 'bg-teal-50 border-teal-500' : 'bg-white border-slate-200 hover:border-teal-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center text-xs font-extrabold shrink-0 ${
                                checked ? 'bg-teal-600 text-white' : 'border-2 border-slate-300 bg-white'
                              }`}
                            >
                              {checked ? '✓' : ''}
                            </span>
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-sm text-slate-900">
                                {it.id} <span className="font-sans text-xs font-normal text-slate-500">({it.category})</span>
                              </div>
                              <div className="text-xs text-slate-700 font-semibold">
                                {it.borrower_name || '-'} • {it.vehicle_no || '-'}
                              </div>
                              {it.note && <div className="text-[11px] text-teal-700 truncate mt-0.5">{it.note}</div>}
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[10px] font-bold shrink-0">
                            กำลังใช้
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="text-xs font-extrabold text-teal-950">2. ชื่อผู้คืน &amp; แนบรูปถ่ายตอนคืน *</div>
              <input
                required
                value={returnerName}
                onChange={(e) => setReturnerName(e.target.value)}
                placeholder="ชื่อ-นามสกุลผู้คืน"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="cursor-pointer py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold text-center shadow-sm transition">
                  ถ่ายรูปใหม่
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      handleSelectPhoto(e.target.files?.[0], 'return');
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className="cursor-pointer py-2.5 px-3 rounded-xl bg-white hover:bg-teal-50 border-2 border-teal-400 text-teal-800 text-xs font-bold text-center transition">
                  เลือกรูปจากอัลบั้ม
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleSelectPhoto(e.target.files?.[0], 'return');
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {photoPreview && (
                <img src={photoPreview} alt="preview" className="w-full h-44 object-cover rounded-xl border border-teal-200" />
              )}
              {aiInspecting && (
                <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-800 font-semibold animate-pulse">
                  กำลังตรวจสอบสภาพอุปกรณ์ในรูป...
                </div>
              )}
              {aiInspectResult && !aiInspecting && (
                <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900 space-y-1.5">
                  <div className="font-bold">ผลตรวจรูป ({aiInspectResult.condition}):</div>
                  {aiInspectResult.detectedItems.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {aiInspectResult.detectedItems.map((d, i) => (
                        <span
                          key={i}
                          className="px-2.5 py-0.5 rounded-full bg-white border border-teal-300 text-teal-900 font-bold text-[11px]"
                        >
                          {d.name} × {d.count}
                        </span>
                      ))}
                    </div>
                  )}
                  {aiInspectResult.summary && <p className="text-[11px]">{aiInspectResult.summary}</p>}
                </div>
              )}

            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-teal-700 to-emerald-600 hover:from-teal-800 hover:to-emerald-700 text-white font-bold text-sm shadow-lg shadow-teal-900/20 disabled:opacity-50 transition"
            >
              {loading ? 'กำลังบันทึก...' : 'ยืนยันการคืนอุปกรณ์'}
            </button>
          </form>
        )}

        {/* LINE-READY RECEIPT (Includes Photo, Hides Phone Number) */}
        {mode === 'receipt' && receipt && (
          <div className="card-elevated rounded-3xl border-2 border-emerald-500/40 p-5 shadow-xl space-y-3.5">
            <div className="flex items-center justify-between border-b border-emerald-100 pb-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center font-extrabold text-lg shrink-0">
                  ✓
                </span>
                <div>
                  <div className="font-extrabold text-emerald-950 text-sm">
                    {receipt.action === 'ยืม' ? 'ใบยืนยันการเบิก-ยืมอุปกรณ์' : 'ใบยืนยันการคืนอุปกรณ์'}
                  </div>
                  <div className="text-[11px] text-slate-500">{receipt.timestamp}</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                ซ่อนเบอร์แล้ว
              </span>
            </div>

            {(receipt.localPhoto || receipt.photoUrl) && (
              <img
                src={receipt.localPhoto || receipt.photoUrl}
                alt="equipment evidence"
                className="w-full h-44 object-cover rounded-xl border border-slate-200"
              />
            )}

            <div className="bg-slate-50 rounded-xl p-3.5 text-xs space-y-1.5 border border-slate-200">
              <div>
                <span className="text-slate-500">ผู้ดำเนินการ:</span>{' '}
                <strong className="text-slate-900">{receipt.personName}</strong>
              </div>
              <div>
                <span className="text-slate-500">ทะเบียนรถ:</span>{' '}
                <strong className="text-slate-900">{receipt.vehicleNo}</strong>
              </div>
              {receipt.dueDate && (
                <div>
                  <span className="text-slate-500">กำหนดคืน:</span>{' '}
                  <strong className="text-emerald-800">
                    {formatThaiDate(receipt.dueDate)} ({receipt.borrowDays} วัน)
                  </strong>
                </div>
              )}

              <div className="pt-1.5 border-t border-slate-200">
                <div className="text-slate-500 font-semibold mb-1">รายการอุปกรณ์:</div>
                <div className="flex flex-wrap gap-1.5">
                  {(receipt.items || []).map((it: any) => (
                    <span
                      key={it.id}
                      className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[11px]"
                    >
                      {it.id} ({it.category})
                    </span>
                  ))}
                  {(receipt.extras || []).map((ex: string, idx: number) => (
                    <span
                      key={idx}
                      className="px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-900 font-bold text-[11px]"
                    >
                      {ex}
                    </span>
                  ))}
                </div>
              </div>

              {receipt.aiSummary && (
                <div className="pt-1.5 text-[11px] text-emerald-800">
                  <strong>รายละเอียดจากรูป:</strong> {receipt.aiSummary}
                </div>
              )}

              {receipt.action === 'คืน' && (
                <div className="pt-1 text-[11px] font-bold text-amber-700">
                  {receipt.hasDataLogger
                    ? 'สถานะ Data Logger: ส่งคืนแล้ว (รอเจ้าหน้าที่ตรวจรับ)'
                    : 'สถานะ: คืนสำเร็จ พร้อมใช้งานทันที'}
                </div>
              )}
            </div>

            <div className="text-center text-[11px] font-semibold text-emerald-800 bg-emerald-50 rounded-xl py-2 px-3">
              แคปหน้าจอนี้ส่งเข้ากลุ่ม LINE ได้เลย (ระบบซ่อนเบอร์โทรแล้ว)
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={copyReceiptForLine}
                className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs transition"
              >
                {copiedLine ? '✓ คัดลอกแล้ว' : 'คัดลอกข้อความส่ง LINE'}
              </button>
              <button
                type="button"
                onClick={() => {
                if (photoPreview) URL.revokeObjectURL(photoPreview);
                setPhotoPreview('');
                setReceipt(null);
                setMode('borrow');
                setStatusMsg('');
              }}
                className="py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs"
              >
                เสร็จสิ้น / กลับหน้าหลัก
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Optional QR Scanner Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b flex items-center justify-between">
              <span className="font-bold text-sm text-emerald-950">สแกน QR อุปกรณ์</span>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setShowQrModal(false);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-700"
              >
                ปิด
              </button>
            </div>
            <div className="p-3 bg-black">
              <video ref={videoRef} playsInline muted className="w-full h-64 object-cover rounded-xl" />
            </div>
            <div className="p-3 text-center text-xs text-slate-500">
              ส่องกล้องไปที่ QR Code บนตัวอุปกรณ์ ระบบจะติ๊กเลือกให้อัตโนมัติ
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
