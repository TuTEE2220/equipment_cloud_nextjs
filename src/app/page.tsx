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
  borrower_name: string;
  borrower_phone: string;
  vehicle_no: string;
  borrowed_at: string | null;
  borrow_days: number | null;
  due_date: string | null;
  device_photo_url: string;
}

function nowLocalInput() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function compressImage(file: File, maxDim = 1280, quality = 0.78): Promise<File> {
  if (!file.type.startsWith('image/') || file.size < 250 * 1024) return file;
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
      if (!ctx) { resolve(file); return; }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) { resolve(file); return; }
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => { URL.revokeObjectURL(objUrl); resolve(file); };
    img.src = objUrl;
  });
}

function calcDueDate(baseStr: string, days: number) {
  const d = baseStr ? new Date(baseStr) : new Date();
  d.setDate(d.getDate() + Math.max(1, days));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function DriverScanPage() {
  const [step, setStep] = useState<'scan' | 'form' | 'receipt'>('scan');
  const [scanMode, setScanMode] = useState<'single' | 'batch'>('single');
  const [cart, setCart] = useState<EquipmentItem[]>([]);
  const [manualCode, setManualCode] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [camActive, setCamActive] = useState(false);
  const [isLineBrowser, setIsLineBrowser] = useState(false);
  const [loading, setLoading] = useState(false);

  const [receipt, setReceipt] = useState<any>(null);

  // Borrow form fields
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerPhone, setBorrowerPhone] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [borrowedAt, setBorrowedAt] = useState(nowLocalInput());
  const [borrowDays, setBorrowDays] = useState('1');
  const parsedBorrowDays = Math.min(30, Math.max(1, parseInt(borrowDays, 10) || 1));

  // Return form fields
  const [returnerName, setReturnerName] = useState('');

  // Shared photo file
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');

  // AI Group-Photo Equipment Recognition (works on both Borrow & Return)
  const [aiInspecting, setAiInspecting] = useState(false);
  const [aiInspectResult, setAiInspectResult] = useState<{
    isClear: boolean;
    detectedItems: Array<{ name: string; count: number }>;
    detectedCode: string;
    condition: string;
    summary: string;
  } | null>(null);
  const [aiInspectErr, setAiInspectErr] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
      if (saved.name) setBorrowerName(saved.name);
      if (saved.phone) setBorrowerPhone(saved.phone);
      if (saved.vehicle) setVehicleNo(saved.vehicle);
    } catch { /* ignore */ }

    const code = url.searchParams.get('code');
    if (code) lookupItem(code, 'single');
    return () => stopLiveCam();
  }, []);

  function openInExternalBrowser() {
    const ua = navigator.userAgent || '';
    const url = new URL(window.location.href);
    url.searchParams.set('openExternalBrowser', '1');
    if (/Android/i.test(ua)) {
      const intentUrl = `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;end`;
      window.location.href = intentUrl;
    } else {
      window.location.href = url.toString();
    }
  }

  function extractCode(raw: string) {
    const t = raw.trim();
    const m = t.match(/[?&]code=([^&#]+)/i);
    return (m && m[1] ? decodeURIComponent(m[1]) : t).trim().toUpperCase();
  }

  function stopLiveCam() {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamActive(false);
  }

  async function startLiveCam(modeOverride?: 'single' | 'batch') {
    const activeMode = modeOverride || scanMode;
    if (camActive) { stopLiveCam(); return; }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusMsg('เบราว์เซอร์ไม่รองรับกล้องสด กรุณาพิมพ์รหัสอุปกรณ์ด้านล่าง');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      streamRef.current = stream;
      setCamActive(true);
      setStatusMsg('ส่องกล้องไปที่ QR Code ระบบจะอ่านอัตโนมัติ');

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const BarcodeDet = (window as any).BarcodeDetector;
      const detector = BarcodeDet ? new BarcodeDet({ formats: ['qr_code', 'code_128'] }) : null;

      timerRef.current = setInterval(async () => {
        const v = videoRef.current;
        if (!v || v.readyState < 2 || !ctx) return;
        const scale = Math.min(1, 720 / Math.max(v.videoWidth || 640, v.videoHeight || 480));
        canvas.width = Math.round((v.videoWidth || 640) * scale);
        canvas.height = Math.round((v.videoHeight || 480) * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);

        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imgData.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
        if (qr?.data) {
          stopLiveCam();
          lookupItem(extractCode(qr.data), activeMode);
          return;
        }
        if (detector) {
          try {
            const codes = await detector.detect(canvas);
            if (codes?.[0]?.rawValue) {
              stopLiveCam();
              lookupItem(extractCode(codes[0].rawValue), activeMode);
            }
          } catch {}
        }
      }, 220);
    } catch {
      stopLiveCam();
      setStatusMsg('เปิดกล้องไม่ได้ กรุณากดอนุญาตสิทธิ์กล้อง หรือพิมพ์รหัสอุปกรณ์ด้านล่าง');
    }
  }

  async function decodeFromImage(file?: File) {
    if (!file) return;
    setStatusMsg('กำลังอ่าน QR จากรูปภาพ...');
    const img = new Image();
    img.src = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas');
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const qr = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
      URL.revokeObjectURL(img.src);
      if (qr?.data) lookupItem(extractCode(qr.data), scanMode);
      else setStatusMsg('ไม่พบ QR ในรูป กรุณาลองใหม่หรือพิมพ์รหัสอุปกรณ์');
    };
  }

  function prepareFormFromItems(selected: EquipmentItem[]) {
    setCart(selected);
    setBorrowedAt(nowLocalInput());
    setBorrowDays('1');
    setReturnerName(selected[0]?.borrower_name || '');
    setPhotoFile(null);
    setPhotoPreview('');
    setAiInspectResult(null);
    setAiInspectErr('');
    setStatusMsg('');
    setStep('form');
  }

  async function lookupItem(rawCode: string, modeOverride?: 'single' | 'batch') {
    const mode = modeOverride || scanMode;
    const code = extractCode(rawCode);
    if (!code) return;
    stopLiveCam();
    setLoading(true);
    setStatusMsg('');
    try {
      const res = await fetch(`/api/items/${encodeURIComponent(code)}`);
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setStatusMsg(json.error || 'ไม่พบอุปกรณ์');
        return;
      }
      const found: EquipmentItem = json.item;

      if (mode === 'single') {
        prepareFormFromItems([found]);
        return;
      }

      // Batch (Cart) Mode
      if (found.status === 'ส่งซ่อม') {
        setStatusMsg(`อุปกรณ์ ${found.id} อยู่ระหว่างส่งซ่อม ไม่สามารถเพิ่มลงตะกร้าได้`);
        return;
      }
      if (cart.some((x) => x.id === found.id)) {
        setStatusMsg(`อุปกรณ์ ${found.id} อยู่ในตะกร้าแล้ว`);
        return;
      }
      if (cart.length > 0 && cart[0].status !== found.status) {
        setStatusMsg(`ไม่สามารถผสมรายการ "${cart[0].status}" กับ "${found.status}" ในตะกร้าเดียวกันได้`);
        return;
      }

      setCart((prev) => [...prev, found]);
      setManualCode('');
      setStatusMsg(`เพิ่ม ${found.id} (${found.category}) ลงตะกร้าแล้ว — สแกนชิ้นต่อไปหรือกดกรอกข้อมูล`);
    } catch (e: any) {
      setStatusMsg(e?.message || 'เชื่อมต่อไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }

  async function uploadToStorage(file: File, prefix: string, tag: string) {
    const compressed = await compressImage(file);
    const sb = supabaseBrowser();
    const ext = compressed.name.split('.').pop() || 'jpg';
    const path = `${prefix}/${tag}_${Date.now()}.${ext}`;
    const { error } = await sb.storage.from('equipment-photos').upload(path, compressed, { upsert: true });
    if (error) throw new Error('อัปโหลดรูปไม่สำเร็จ: ' + error.message);
    const { data } = sb.storage.from('equipment-photos').getPublicUrl(path);
    return data.publicUrl;
  }

  async function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
    const compressed = await compressImage(file, 1024, 0.78);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        resolve({ base64: res, mimeType: compressed.type || 'image/jpeg' });
      };
      reader.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
      reader.readAsDataURL(compressed);
    });
  }

  async function runAiPhotoCheck(file: File, mode: 'borrow' | 'return') {
    setAiInspecting(true);
    setAiInspectResult(null);
    setAiInspectErr('');
    try {
      const { base64, mimeType } = await fileToBase64(file);
      const res = await fetch('/api/ai/inspect-return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          imageBase64: base64,
          mimeType,
          expectedIds: cart.map((c) => c.id),
          categories: cart.map((c) => c.category),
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
      return `AI พบในรูป: ${itemsText} (${aiInspectResult.condition})`;
    }
    return `[AI: ${aiInspectResult.condition}] ${aiInspectResult.summary}`;
  }

  function handleSelectPhoto(file: File | undefined, mode: 'borrow' | 'return') {
    if (!file) return;
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    runAiPhotoCheck(file, mode);
  }

  async function handleBorrowSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!cart.length || !photoFile) {
      setStatusMsg('กรุณากรอกข้อมูลและถ่ายรูปอุปกรณ์ให้ครบ');
      return;
    }
    setLoading(true);
    try {
      const photoUrl = await uploadToStorage(photoFile, 'borrow', cart.map((c) => c.id).join('_').slice(0, 40));
      const dueDate = calcDueDate(borrowedAt, parsedBorrowDays);
      const res = await fetch('/api/borrow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIds: cart.map((c) => c.id),
          borrowerName,
          borrowerPhone,
          vehicleNo,
          borrowedAt,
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
        localStorage.setItem('wc_driver_profile', JSON.stringify({ name: borrowerName, phone: borrowerPhone, vehicle: vehicleNo }));
      } catch { /* ignore */ }
      setReceipt(json.receipt);
      setCart([]);
      setPhotoFile(null);
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      setPhotoPreview('');
      setAiInspectResult(null);
      setAiInspectErr('');
      setStep('receipt');
    } catch (err: any) {
      setStatusMsg(err?.message || 'เกิดข้อผิดพลาด');
    } finally {
      setLoading(false);
    }
  }

  async function handleReturnSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!cart.length || !photoFile) {
      setStatusMsg('กรุณาถ่ายรูปอุปกรณ์ตอนคืน');
      return;
    }
    setLoading(true);
    try {
      const photoUrl = await uploadToStorage(photoFile, 'return', cart.map((c) => c.id).join('_').slice(0, 40));
      const res = await fetch('/api/return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIds: cart.map((c) => c.id),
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
      setReceipt(json.receipt);
      setCart([]);
      setPhotoFile(null);
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      setPhotoPreview('');
      setAiInspectResult(null);
      setAiInspectErr('');
      setStep('receipt');
    } catch (err: any) {
      setStatusMsg(err?.message || 'เกิดข้อผิดพลาด');
    } finally {
      setLoading(false);
    }
  }

  const primaryItem = cart[0] || null;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-white/95 border-b border-emerald-200 sticky top-0 z-20">
        <div className="max-w-xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/logo.jpg" alt="WC Phattaraporn" className="h-9 sm:h-10 w-auto object-contain rounded shrink-0" />
            <div className="min-w-0">
              <div className="font-bold text-emerald-900 text-sm sm:text-base truncate">ระบบยืม-คืนอุปกรณ์</div>
              <div className="text-[11px] text-slate-500 truncate">สแกน QR เพื่อยืมหรือคืนทันที</div>
            </div>
          </div>
          <Link href="/admin" className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0">
            สำหรับเจ้าหน้าที่
          </Link>
        </div>
      </header>

      <main className="max-w-lg w-full mx-auto px-4 py-6 flex-1 space-y-4">
        {isLineBrowser && (
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-2.5 shadow-sm">
            <div className="text-sm font-bold text-amber-950">กำลังเปิดผ่านเบราว์เซอร์ใน LINE (กล้องอาจใช้งานไม่ได้)</div>
            <p className="text-xs text-amber-900">
              กรุณากดปุ่มด้านล่างเพื่อเปิดด้วย Chrome / Safari หรือกดปุ่ม <strong>จุด 3 จุด / แชร์</strong> มุมขวา แล้วเลือก <strong>เปิดในเบราว์เซอร์เริ่มต้น</strong>
            </p>
            <button
              type="button"
              onClick={openInExternalBrowser}
              className="w-full py-2.5 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
            >
              เปิดในเบราว์เซอร์ภายนอก (Chrome / Safari)
            </button>
          </div>
        )}
        {step === 'scan' && (
          <>
            <div className="bg-white rounded-2xl border border-emerald-200 p-5 shadow-sm space-y-4">
              {/* Mode Toggle */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-emerald-50 rounded-xl border border-emerald-200">
                <button
                  type="button"
                  onClick={() => { setScanMode('single'); setStatusMsg(''); }}
                  className={`py-2 rounded-lg text-xs font-bold transition ${scanMode === 'single' ? 'bg-emerald-500 text-white shadow-sm' : 'text-emerald-900'}`}
                >
                  สแกนทีละชิ้น (ด่วน)
                </button>
                <button
                  type="button"
                  onClick={() => { setScanMode('batch'); setStatusMsg(''); }}
                  className={`py-2 rounded-lg text-xs font-bold transition ${scanMode === 'batch' ? 'bg-emerald-500 text-white shadow-sm' : 'text-emerald-900'}`}
                >
                  ยืม/คืนหลายชิ้น ({cart.length})
                </button>
              </div>

              <div className="flex items-center justify-between">
                <h1 className="font-bold text-slate-900 text-sm sm:text-base">
                  {scanMode === 'batch' ? 'สแกนหลายชิ้นใส่ตะกร้า (กรอกข้อมูลครั้งเดียว)' : 'สแกน QR Code บนตัวอุปกรณ์'}
                </h1>
                {camActive && (
                  <button onClick={stopLiveCam} className="text-xs px-3 py-1 rounded-lg border border-slate-300 font-semibold">
                    ปิดกล้อง
                  </button>
                )}
              </div>

              {camActive ? (
                <div className="relative bg-slate-900 rounded-2xl h-64 overflow-hidden">
                  <video ref={videoRef} className="w-full h-full object-cover" playsInline muted autoPlay />
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="relative w-44 h-44 border-2 border-emerald-400 rounded-2xl shadow-[0_0_0_999px_rgba(15,23,42,0.42)]">
                      <div className="live-laser absolute left-3 right-3 h-0.5 bg-emerald-400" />
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => startLiveCam()}
                  className="w-full py-7 px-4 rounded-2xl border-2 border-dashed border-emerald-500 bg-gradient-to-br from-emerald-50 to-green-100 hover:from-emerald-100 hover:to-green-200 text-center transition"
                >
                  <div className="text-base font-bold text-emerald-900">เปิดกล้องสแกน QR ทันที</div>
                  <div className="text-xs text-emerald-700 mt-1">
                    {scanMode === 'batch' ? 'สแกนเพิ่มทีละชิ้นลงตะกร้าได้เลย ไม่ต้องกดถ่าย' : 'ส่องกล้องไปที่สติกเกอร์ ระบบจะสแกนอัตโนมัติไม่ต้องกดถ่าย'}
                  </div>
                </button>
              )}

              <div className="text-center">
                <label className="inline-block px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 cursor-pointer hover:bg-slate-50">
                  หรืออัปโหลดรูปภาพ QR จากเครื่อง
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => decodeFromImage(e.target.files?.[0])} />
                </label>
              </div>

              {statusMsg && <div className="text-xs text-center font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">{statusMsg}</div>}

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <input
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && lookupItem(manualCode)}
                  placeholder={scanMode === 'batch' ? 'พิมพ์รหัสเพื่อเพิ่มลงตะกร้า เช่น DL-001' : 'หรือพิมพ์รหัสอุปกรณ์ เช่น DL-001'}
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => lookupItem(manualCode)}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {scanMode === 'batch' ? '+ เพิ่ม' : 'ตกลง'}
                </button>
              </div>
            </div>

            {/* Cart Panel (Visible when in batch mode or cart has items) */}
            {(scanMode === 'batch' || cart.length > 0) && (
              <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-sm text-emerald-950">
                    ตะกร้าอุปกรณ์ ({cart.length} ชิ้น)
                    {cart[0] && <span className="ml-2 text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">{cart[0].status === 'ว่าง' ? 'กำลังยืม' : 'กำลังคืน'}</span>}
                  </div>
                  {cart.length > 0 && (
                    <button type="button" onClick={() => setCart([])} className="text-xs text-red-600 font-semibold">ล้างตะกร้า</button>
                  )}
                </div>

                {cart.length === 0 ? (
                  <div className="text-xs text-slate-400 text-center py-4 border border-dashed rounded-xl">
                    ยังไม่มีรายการในตะกร้า — สแกน QR หรือพิมพ์รหัสเพื่อเพิ่มได้เลย
                  </div>
                ) : (
                  <div className="space-y-2">
                    {cart.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                        <div>
                          <strong className="text-emerald-950">{c.id}</strong> • {c.category}
                          <div className="text-slate-500">{c.model}</div>
                        </div>
                        <button type="button" onClick={() => setCart((prev) => prev.filter((x) => x.id !== c.id))} className="text-red-600 font-bold px-2 py-1">ลบ</button>
                      </div>
                    ))}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button type="button" onClick={() => startLiveCam('batch')} className="py-2.5 rounded-xl border border-emerald-400 text-emerald-800 font-bold text-xs">
                        + สแกนเพิ่มอีกชิ้น
                      </button>
                      <button type="button" onClick={() => prepareFormFromItems(cart)} className="py-2.5 rounded-xl bg-emerald-500 text-white font-bold text-xs shadow-sm">
                        ถัดไป: กรอกข้อมูล ({cart.length})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {step === 'form' && primaryItem && (
          <div className="bg-white rounded-2xl border border-emerald-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900">
                {primaryItem.status === 'ว่าง'
                  ? `กรอกข้อมูลการยืม (${cart.length} ชิ้น)`
                  : primaryItem.status === 'กำลังใช้งาน'
                  ? `บันทึกการคืนอุปกรณ์ (${cart.length} ชิ้น)`
                  : 'อุปกรณ์ส่งซ่อม'}
              </h2>
              <button onClick={() => setStep('scan')} className="text-xs px-3 py-1.5 rounded-lg border border-slate-300 font-semibold">
                {scanMode === 'batch' ? 'กลับไปเพิ่ม/แก้ตะกร้า' : 'สแกนใหม่'}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
              {cart.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    {c.device_photo_url && (
                      <img src={c.device_photo_url} alt={c.id} className="w-9 h-9 rounded-lg object-cover border border-emerald-200" />
                    )}
                    <div>
                      <span className="font-bold text-emerald-950">{c.id}</span> • {c.category}
                      <div className="text-slate-600">{c.model}</div>
                    </div>
                  </div>
                  <span className="font-bold px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-800">{c.status}</span>
                </div>
              ))}
            </div>

            {statusMsg && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">{statusMsg}</div>}

            {primaryItem.status === 'ว่าง' && (
              <form onSubmit={handleBorrowSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">1. ชื่อผู้ยืม *</label>
                    <input required value={borrowerName} onChange={(e) => setBorrowerName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" placeholder="ชื่อ-นามสกุล พขร." />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">2. เบอร์โทรติดต่อ *</label>
                    <input required type="tel" value={borrowerPhone} onChange={(e) => setBorrowerPhone(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" placeholder="08x-xxx-xxxx" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">3. เลขทะเบียนรถ *</label>
                  <input required value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" placeholder="เช่น 70-4821 กทม." />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">4. วัน-เวลายืม *</label>
                    <input required type="datetime-local" value={borrowedAt} onChange={(e) => setBorrowedAt(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">ยืมกี่วัน *</label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setBorrowDays(String(Math.max(1, parsedBorrowDays - 1)))}
                        className="w-9 h-9 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base shrink-0"
                        aria-label="ลดจำนวนวัน"
                      >−</button>
                      <input
                        required
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={borrowDays}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, '').slice(0, 2);
                          setBorrowDays(raw);
                        }}
                        onBlur={() => {
                          const n = parseInt(borrowDays, 10);
                          setBorrowDays(String(Math.min(30, Math.max(1, isNaN(n) ? 1 : n))));
                        }}
                        className="w-full min-w-0 px-2 py-2 rounded-xl border border-slate-300 text-sm text-center font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => setBorrowDays(String(Math.min(30, parsedBorrowDays + 1)))}
                        className="w-9 h-9 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-base shrink-0"
                        aria-label="เพิ่มจำนวนวัน"
                      >+</button>
                    </div>
                  </div>
                </div>
                <div className="text-xs bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-xl p-2.5">
                  กำหนดคืน: <strong>{calcDueDate(borrowedAt, parsedBorrowDays)}</strong> (หากเกินกำหนด เจ้าหน้าที่จะติดต่อกลับ)
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    5. รูปถ่ายอุปกรณ์ทั้งหมดที่ยืม (ถ่ายรูปรวมได้เลย เช่น เท็ม + ถังไก่) *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="cursor-pointer flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-sm transition">
                      <span>ถ่ายรูปใหม่</span>
                      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { handleSelectPhoto(e.target.files?.[0], 'borrow'); e.target.value = ''; }} />
                    </label>
                    <label className="cursor-pointer flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white hover:bg-emerald-50 border-2 border-emerald-400 text-emerald-800 text-xs font-bold transition">
                      <span>เลือกรูปจากอัลบั้ม</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { handleSelectPhoto(e.target.files?.[0], 'borrow'); e.target.value = ''; }} />
                    </label>
                  </div>
                  {photoPreview && <img src={photoPreview} alt="preview" className="w-full h-44 object-cover rounded-xl border border-emerald-200" />}
                  {aiInspecting && (
                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-800 font-semibold animate-pulse">
                      AI กำลังตรวจสอบว่าในรูปมีอุปกรณ์อะไรบ้าง...
                    </div>
                  )}
                  {aiInspectResult && !aiInspecting && (
                    <div className={`p-3 rounded-xl border text-xs space-y-2 ${
                      aiInspectResult.isClear
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}>
                      <div className="font-bold">AI ตรวจพบในรูป:</div>
                      {aiInspectResult.detectedItems.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {aiInspectResult.detectedItems.map((d, i) => (
                            <span key={i} className="px-2.5 py-1 rounded-full bg-white border border-emerald-300 text-emerald-900 font-bold text-[11px]">
                              {d.name} × {d.count}
                            </span>
                          ))}
                        </div>
                      )}
                      {aiInspectResult.summary && <p className="text-[11px]">{aiInspectResult.summary}</p>}
                    </div>
                  )}
                  {aiInspectErr && !aiInspecting && (
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                      หมายเหตุ AI: {aiInspectErr} (ยังกดยืนยันการยืมได้ตามปกติ)
                    </div>
                  )}
                </div>
                <button type="submit" disabled={loading} className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm disabled:opacity-50">
                  {loading ? 'กำลังบันทึก...' : `ยืนยันการยืมทั้งหมด (${cart.length} ชิ้น)`}
                </button>
              </form>
            )}

            {primaryItem.status === 'กำลังใช้งาน' && (
              <form onSubmit={handleReturnSubmit} className="space-y-3">
                <div className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div>ผู้ยืม: <strong>{primaryItem.borrower_name}</strong> ({primaryItem.borrower_phone || '-'})</div>
                  <div>ทะเบียน: <strong>{primaryItem.vehicle_no}</strong> • กำหนดคืน: <strong>{primaryItem.due_date}</strong></div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">1. ชื่อผู้คืน *</label>
                  <input required value={returnerName} onChange={(e) => setReturnerName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    2. รูปถ่ายอุปกรณ์ตอนคืน (ถ่ายรูปรวมได้เลย เช่น เท็ม + ถังไก่) *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="cursor-pointer flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-sm transition">
                      <span>ถ่ายรูปใหม่</span>
                      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { handleSelectPhoto(e.target.files?.[0], 'return'); e.target.value = ''; }} />
                    </label>
                    <label className="cursor-pointer flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white hover:bg-emerald-50 border-2 border-emerald-400 text-emerald-800 text-xs font-bold transition">
                      <span>เลือกรูปจากอัลบั้ม</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { handleSelectPhoto(e.target.files?.[0], 'return'); e.target.value = ''; }} />
                    </label>
                  </div>
                  {photoPreview && <img src={photoPreview} alt="preview" className="w-full h-44 object-cover rounded-xl border border-emerald-200" />}
                  {aiInspecting && (
                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-800 font-semibold animate-pulse">
                      AI กำลังตรวจสอบว่าในรูปมีอุปกรณ์อะไรบ้าง...
                    </div>
                  )}
                  {aiInspectResult && !aiInspecting && (
                    <div className={`p-3 rounded-xl border text-xs space-y-2 ${
                      aiInspectResult.isClear && aiInspectResult.condition === 'ปกติ'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}>
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span>AI ตรวจพบในรูป ({aiInspectResult.condition})</span>
                        {aiInspectResult.detectedCode && (
                          <span className="px-2 py-0.5 rounded-full bg-white/80 text-[10px] font-mono">รหัส: {aiInspectResult.detectedCode}</span>
                        )}
                      </div>
                      {aiInspectResult.detectedItems.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {aiInspectResult.detectedItems.map((d, i) => (
                            <span key={i} className="px-2.5 py-1 rounded-full bg-white border border-emerald-300 text-emerald-900 font-bold text-[11px]">
                              {d.name} × {d.count}
                            </span>
                          ))}
                        </div>
                      )}
                      {aiInspectResult.summary && <p className="text-[11px]">{aiInspectResult.summary}</p>}
                    </div>
                  )}
                  {aiInspectErr && !aiInspecting && (
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                      หมายเหตุ AI: {aiInspectErr} (ยังกดยืนยันการคืนได้ตามปกติ)
                    </div>
                  )}
                </div>
                <button type="submit" disabled={loading} className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm disabled:opacity-50">
                  {loading ? 'กำลังบันทึก...' : `ยืนยันการคืนทั้งหมด (${cart.length} ชิ้น)`}
                </button>
              </form>
            )}

            {primaryItem.status !== 'ว่าง' && primaryItem.status !== 'กำลังใช้งาน' && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-center space-y-2">
                <div className="text-sm font-bold text-amber-900">อุปกรณ์นี้อยู่ในสถานะ: {primaryItem.status}</div>
                <p className="text-xs text-amber-800">
                  {primaryItem.status === 'รอตรวจรับ'
                    ? 'รายการนี้ถูกคืนแล้ว กำลังรอเจ้าหน้าที่ตรวจรับเข้าคลัง จึงยังไม่สามารถยืมซ้ำได้'
                    : 'อุปกรณ์นี้ยังไม่พร้อมใช้งาน กรุณาติดต่อเจ้าหน้าที่'}
                </p>
              </div>
            )}
          </div>
        )}

        {step === 'receipt' && receipt && (
          <div className="bg-white rounded-2xl border border-emerald-200 p-6 shadow-sm text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-2xl font-bold">✓</div>
            <h2 className="text-lg font-bold text-emerald-900">
              {receipt.action === 'ยืม' ? `บันทึกการยืมสำเร็จ (${receipt.items.length} ชิ้น)` : `บันทึกการคืนสำเร็จ (${receipt.items.length} ชิ้น)`}
            </h2>
            <div className="text-left text-sm bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5">
              <div><strong>รายการอุปกรณ์:</strong></div>
              <ul className="list-disc list-inside text-xs text-slate-700 space-y-0.5">
                {receipt.items.map((it: any) => (
                  <li key={it.id}><strong>{it.id}</strong> ({it.category} • {it.model})</li>
                ))}
              </ul>
              <div className="pt-1"><strong>ผู้ดำเนินการ:</strong> {receipt.personName}</div>
              <div><strong>ทะเบียนรถ:</strong> {receipt.vehicleNo}</div>
              {receipt.dueDate && <div><strong>กำหนดคืน:</strong> {receipt.dueDate}</div>}
              {receipt.aiSummary && (
                <div className="mt-1.5 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <strong>ตรวจพบในรูป:</strong> {receipt.aiSummary}
                </div>
              )}
              {receipt.action === 'คืน' && <div className="text-amber-700 font-semibold">สถานะ: ส่งคืนแล้ว (รอเจ้าหน้าที่ตรวจรับ)</div>}
            </div>
            <button onClick={() => { setStep('scan'); setManualCode(''); setCart([]); setStatusMsg(''); setPhotoFile(null); if (photoPreview) URL.revokeObjectURL(photoPreview); setPhotoPreview(''); }} className="w-full py-2.5 rounded-xl bg-emerald-500 text-white font-bold text-sm">
              เสร็จสิ้น / สแกนรายการถัดไป
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
