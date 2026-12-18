'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { supabaseBrowser } from '@/lib/supabase';

const CATEGORIES = [
  'Data Logger', 'ถังไก่', 'รองเท้าบูท', 'แฮนด์ลิฟ',
  'ชุดกาวน์', 'ฟรอล์ย', 'แผงกั้นอุณหภูมิ', 'รถเข็น', 'ผ้าคลุมไก่', 'อุปกรณ์อื่นๆ',
];

async function compressAdminImage(file: File, maxDim = 1280, quality = 0.8): Promise<File> {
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

function getCurrentBangkokMonth(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }).slice(0, 7);
}

function getLogMonthKey(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }).slice(0, 7);
}

function shiftMonth(ym: string, delta: number): string {
  const baseYm = ym === 'ALL' || !ym ? getCurrentBangkokMonth() : ym;
  const [y, m] = baseYm.split('-').map(Number);
  const d = new Date(y, (m - 1) + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatThaiMonth(ym: string): string {
  if (ym === 'ALL' || !ym) return 'ทุกเดือน';
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });
}

function getCurrentBangkokDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
}

function getLogDateKey(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
}

function shiftDate(ymd: string, deltaDays: number): string {
  const base = ymd || getCurrentBangkokDate();
  const [y, m, day] = base.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, (day || 1) + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatThaiShortDate(ymd: string): string {
  if (!ymd) return '-';
  const d = new Date(`${ymd}T00:00:00`);
  if (isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function AdminPage() {
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authErr, setAuthErr] = useState('');

  const [tab, setTab] = useState<'items' | 'logs' | 'ai' | 'users'>('items');
  // AI Chat with Data & Predictive Maintenance states
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiChatLoading, setAiChatLoading] = useState(false);
  const [aiMessages, setAiMessages] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([
    { role: 'ai', text: 'พิมพ์ถามข้อมูลคลังได้ทันที เช่น ของค้างคืน สรุปยอดยืมรายเดือน หรือรายการส่งซ่อม' },
  ]);
  const [maintLoading, setMaintLoading] = useState(false);
  const [maintSummary, setMaintSummary] = useState('');
  const [maintRows, setMaintRows] = useState<Array<{
    id: string; category: string; model: string; status: string;
    borrowCount: number; totalDays: number; repairCount: number;
    lastUsedAt: string; risk: string; reason: string;
  }>>([]);
  const [items, setItems] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [alertEmails, setAlertEmails] = useState('');
  const [usersList, setUsersList] = useState<any[]>([]);
  const [currentUserId, setCurrentUserId] = useState('');
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserForm, setNewUserForm] = useState({ email: '', password: '', fullName: '', phone: '' });
  const [search, setSearch] = useState('');
  const [itemsView, setItemsView] = useState<'grid' | 'table'>('grid');
  const [itemCategoryFilter, setItemCategoryFilter] = useState('ทั้งหมด');
  const [itemStatusFilter, setItemStatusFilter] = useState('ทั้งหมด');
  const [cardSlide, setCardSlide] = useState<Record<string, number>>({});
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{ title: string; subtitle: string; url: string; isQr?: boolean } | null>(null);
  const [detailLog, setDetailLog] = useState<any | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [logCategory, setLogCategory] = useState('ทั้งหมด');
  const [logAction, setLogAction] = useState('ทั้งหมด');
  const [logFilterMode, setLogFilterMode] = useState<'day' | 'range' | 'month' | 'all'>('month');
  const [logDate, setLogDate] = useState<string>(() => getCurrentBangkokDate());
  const [logDateFrom, setLogDateFrom] = useState<string>(() => shiftDate(getCurrentBangkokDate(), -6));
  const [logDateTo, setLogDateTo] = useState<string>(() => getCurrentBangkokDate());
  const [logMonth, setLogMonth] = useState<string>(() => getCurrentBangkokMonth());
  const [selectedLogIds, setSelectedLogIds] = useState<Record<number, boolean>>({});
  const [confirmDeleteSelectedLogs, setConfirmDeleteSelectedLogs] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [liveAlert, setLiveAlert] = useState<{ title: string; detail: string; action: string } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const lastLogIdRef = useRef<number>(0);
  const soundEnabledRef = useRef<boolean>(true);

  // Add/Edit modal
  const [editItem, setEditItem] = useState<any | null>(null);
  const [repairItem, setRepairItem] = useState<any | null>(null);
  const [repairNote, setRepairNote] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [formItem, setFormItem] = useState({ id: '', category: CATEGORIES[0], model: '', status: 'ว่าง', borrower_name: '', borrower_phone: '', vehicle_no: '', due_date: '', note: '', device_photo_url: '' });
  const [devPhotoFile, setDevPhotoFile] = useState<File | null>(null);

  // Alert settings modal
  const [showAlerts, setShowAlerts] = useState(false);
  const [newAlertEmail, setNewAlertEmail] = useState('');
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  // Print A4 QR modal
  const [showPrint, setShowPrint] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const sb = supabaseBrowser();
    sb.auth.getSession().then(({ data }) => {
      if (data.session?.access_token) {
        setToken(data.session.access_token);
        loadAdminData(data.session.access_token);
      }
    });
    const { data: authListener } = sb.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        setToken(session.access_token);
      } else if (_event === 'SIGNED_OUT') {
        setToken('');
      }
    });
    return () => {
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    const pollTimer = setInterval(() => {
      loadAdminData(token, true);
    }, 5000);

    const sb = supabaseBrowser();
    const channel = sb
      .channel('admin-live-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'logs' }, () => {
        loadAdminData(token, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, () => {
        loadAdminData(token, true);
      })
      .subscribe();

    return () => {
      clearInterval(pollTimer);
      sb.removeChannel(channel);
    };
  }, [token]);

  useEffect(() => {
    if (items.length === 0 || typeof window === 'undefined') return;
    const origin = window.location.origin;
    let cancelled = false;
    (async () => {
      const qrs: Record<string, string> = {};
      for (const it of items) {
        qrs[it.id] = await QRCode.toDataURL(`${origin}/?code=${encodeURIComponent(it.id)}&openExternalBrowser=1`, { width: 260, margin: 1 });
      }
      if (!cancelled) setQrMap(qrs);
    })();
    return () => { cancelled = true; };
  }, [items]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  function playNotifyBeep() {
    if (!soundEnabledRef.current || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    } catch {
      // Ignore audio autoplay restrictions
    }
  }

  function notify(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3200);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthErr('');
    const { data, error } = await supabaseBrowser().auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      setAuthErr(error?.message || 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
      return;
    }
    setToken(data.session.access_token);
    loadAdminData(data.session.access_token);
  }

  async function loadMaintenance(jwt = token) {
    if (!jwt) return;
    setMaintLoading(true);
    try {
      const res = await fetch('/api/ai/maintenance', { headers: { Authorization: `Bearer ${jwt}` }, cache: 'no-store' });
      const json = await res.json();
      if (json.ok) {
        setMaintRows(json.rows || []);
        setMaintSummary(json.summary || '');
      }
    } catch {
      // ignore
    } finally {
      setMaintLoading(false);
    }
  }

  async function askAdminAi(qText?: string) {
    const q = (qText ?? aiQuestion).trim();
    if (!q || aiChatLoading || !token) return;
    setAiQuestion('');
    setAiMessages((prev) => [...prev, { role: 'user', text: q }]);
    setAiChatLoading(true);
    try {
      const res = await fetch('/api/ai/admin-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ question: q }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setAiMessages((prev) => [...prev, { role: 'ai', text: `ไม่สามารถตอบได้: ${json.error || 'เกิดข้อผิดพลาด'}` }]);
        return;
      }
      setAiMessages((prev) => [...prev, { role: 'ai', text: json.answer }]);
    } catch (err: any) {
      setAiMessages((prev) => [...prev, { role: 'ai', text: `เชื่อมต่อ AI ไม่สำเร็จ: ${err?.message || 'error'}` }]);
    } finally {
      setAiChatLoading(false);
    }
  }

  async function handleLogout() {
    await supabaseBrowser().auth.signOut();
    setToken('');
  }

  async function loadAdminData(jwt = token, silent = false) {
    if (!jwt) return;
    try {
      const res = await fetch('/api/admin/items', { headers: { Authorization: `Bearer ${jwt}` }, cache: 'no-store' });
      const json = await res.json();
      if (json.ok) {
        const nextLogs: any[] = json.logs || [];
        const newest = nextLogs[0];
        if (newest && typeof newest.id === 'number') {
          if (lastLogIdRef.current > 0 && newest.id > lastLogIdRef.current) {
            const newItemsCount = nextLogs.filter((l) => l.id > lastLogIdRef.current).length;
            setLiveAlert({
              title: `อัปเดตล่าสุด: ${newest.action} ${newest.item_id}${newItemsCount > 1 ? ` (+${newItemsCount - 1} รายการ)` : ''}`,
              detail: `${newest.person_name || '-'}${newest.vehicle_no ? ` • ${newest.vehicle_no}` : ''}`,
              action: newest.action,
            });
            playNotifyBeep();
            setTimeout(() => setLiveAlert(null), 6500);
          }
          lastLogIdRef.current = newest.id;
        }
        setItems(json.items || []);
        setLogs(nextLogs);
        setAlertEmails(json.alertEmails || '');
        if (!silent) {
          const uRes = await fetch('/api/admin/users', { headers: { Authorization: `Bearer ${jwt}` } });
          const uJson = await uRes.json();
          if (uJson.ok) {
            setUsersList(uJson.users || []);
            setCurrentUserId(uJson.currentUserId || '');
          }
        }
      } else if (!silent) {
        notify('โหลดข้อมูลไม่สำเร็จ: ' + (json.error || res.status));
      }
    } catch (err: any) {
      if (!silent) notify('เชื่อมต่อ API ไม่ได้: ' + (err?.message || 'error'));
    }
  }

  async function uploadDevPhoto(file: File, id: string) {
    const compressed = await compressAdminImage(file);
    const sb = supabaseBrowser();
    const ext = compressed.name.split('.').pop() || 'jpg';
    const path = `devices/${id}_${Date.now()}.${ext}`;
    const { error } = await sb.storage.from('equipment-photos').upload(path, compressed, { upsert: true });
    if (error) throw new Error(error.message);
    return sb.storage.from('equipment-photos').getPublicUrl(path).data.publicUrl;
  }

  async function saveNewItem(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
    let photoUrl = '';
    if (devPhotoFile) photoUrl = await uploadDevPhoto(devPhotoFile, formItem.id);
    const res = await fetch('/api/admin/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...formItem, device_photo_url: photoUrl }),
    });
    const json = await res.json();
    if (!json.ok) { notify(json.error); return; }
    setShowAdd(false);
    setDevPhotoFile(null);
    loadAdminData();
    notify('เพิ่มอุปกรณ์เรียบร้อย');
    } catch (err: any) {
      notify(err?.message || 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  async function saveEditItem(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
    let photoUrl = formItem.device_photo_url;
    if (devPhotoFile) photoUrl = await uploadDevPhoto(devPhotoFile, formItem.id);
    const res = await fetch('/api/admin/items', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...formItem, origId: editItem.id, device_photo_url: photoUrl }),
    });
    const json = await res.json();
    if (!json.ok) { notify(json.error); return; }
    setEditItem(null);
    setDevPhotoFile(null);
    loadAdminData();
    notify('บันทึกการแก้ไขแล้ว');
    } catch (err: any) {
      notify(err?.message || 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(id: string) {
    const res = await fetch(`/api/admin/items?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (json.ok) { setEditItem(null); loadAdminData(); notify('ลบอุปกรณ์แล้ว'); }
  }

  async function handleInspect(id: string, inspectAction: 'pass' | 'repair', note = '') {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/items', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ origId: id, inspectAction, note }),
      });
      const json = await res.json();
      if (!json.ok) { notify(json.error || 'บันทึกการตรวจรับไม่สำเร็จ'); return; }
      setRepairItem(null);
      setRepairNote('');
      loadAdminData();
      notify(inspectAction === 'pass' ? `ตรวจรับ ${id} ปกติ (พร้อมใช้งาน)` : `แจ้งซ่อม ${id} เรียบร้อย`);
    } finally {
      setSaving(false);
    }
  }

  async function openPrintA4() {
    const origin = window.location.origin;
    const picks: Record<string, boolean> = {};
    const qrs: Record<string, string> = {};
    for (const it of items) {
      picks[it.id] = true;
      qrs[it.id] = qrMap[it.id] || await QRCode.toDataURL(`${origin}/?code=${encodeURIComponent(it.id)}&openExternalBrowser=1`, { width: 260, margin: 1 });
    }
    setSelectedIds(picks);
    setQrMap(qrs);
    setShowPrint(true);
  }

  function getEmailArray(raw = alertEmails) {
    return raw.split(/[\r\n,;]+/).map((s) => s.trim()).filter((s) => s && s.includes('@'));
  }

  async function persistEmails(nextList: string[], newlyAdded?: string) {
    const joined = Array.from(new Set(nextList)).join(', ');
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ alertEmails: joined, newlyAddedEmail: newlyAdded || '' }),
    });
    const json = await res.json();
    if (!json.ok) { notify(json.error || 'บันทึกไม่สำเร็จ'); return; }
    setAlertEmails(json.alertEmails || '');
    if (newlyAdded) {
      if (json.welcomeSent) notify(`เพิ่ม ${newlyAdded} และส่งเมลยืนยันการเชื่อมต่อแล้ว`);
      else if (json.welcomeError) notify(`บันทึก ${newlyAdded} แล้ว (ส่งเมลยืนยันไม่ได้: ${json.welcomeError})`);
      else notify(`บันทึก ${newlyAdded} เข้าระบบแล้ว`);
    } else {
      notify('อัปเดตรายชื่ออีเมลแจ้งเตือนแล้ว');
    }
  }

  async function handleAddAlertEmail(e: React.FormEvent) {
    e.preventDefault();
    const target = newAlertEmail.trim();
    if (!target || !target.includes('@')) { notify('กรุณากรอกอีเมลให้ถูกต้อง'); return; }
    const current = getEmailArray();
    if (current.includes(target)) { notify('อีเมลนี้อยู่ในรายการแล้ว'); return; }
    setNewAlertEmail('');
    await persistEmails([...current, target], target);
  }

  async function handleRemoveAlertEmail(target: string) {
    const next = getEmailArray().filter((e) => e !== target);
    await persistEmails(next);
  }

  async function deleteSingleLog(id: number) {
    const res = await fetch(`/api/admin/logs?id=${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (json.ok) {
      setLogs((prev) => prev.filter((l) => l.id !== id));
      setSelectedLogIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      notify('ลบรายการประวัติแล้ว');
    } else {
      notify(json.error || 'ลบไม่สำเร็จ');
    }
  }

  async function deleteSelectedLogs() {
    const ids = Object.entries(selectedLogIds)
      .filter(([, checked]) => checked)
      .map(([id]) => Number(id));
    if (ids.length === 0) return;
    const res = await fetch(`/api/admin/logs?ids=${ids.join(',')}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (json.ok) {
      const idSet = new Set(ids);
      setLogs((prev) => prev.filter((l) => !idSet.has(l.id)));
      setSelectedLogIds({});
      setConfirmDeleteSelectedLogs(false);
      notify(`ลบประวัติที่เลือก ${ids.length} รายการเรียบร้อย`);
    } else {
      notify(json.error || 'ลบประวัติที่เลือกไม่สำเร็จ');
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(newUserForm),
    });
    const json = await res.json();
    if (!json.ok) { notify(json.error || 'สร้างผู้ใช้ไม่สำเร็จ'); return; }
    setShowAddUser(false);
    setNewUserForm({ email: '', password: '', fullName: '', phone: '' });
    loadAdminData();
    notify('เพิ่มผู้ดูแลระบบ (Admin) เรียบร้อยแล้ว');
  }

  async function handleDeleteUser(id: string) {
    const res = await fetch(`/api/admin/users?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (json.ok) { setUsersList((prev) => prev.filter((u) => u.id !== id)); notify('ลบบัญชีผู้ใช้แล้ว'); }
    else notify(json.error || 'ลบไม่สำเร็จ');
  }

  async function deleteAllLogs() {
    const res = await fetch('/api/admin/logs?all=true', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (json.ok) { setLogs([]); setSelectedLogIds({}); setConfirmClearLogs(false); notify('ล้างประวัติทั้งหมดเรียบร้อย'); }
    else notify(json.error || 'ล้างประวัติไม่สำเร็จ');
  }

  async function testAlertNow() {
    const res = await fetch('/api/cron/overdue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ alertEmails }),
    });
    const json = await res.json();
    notify(json.sent ? `ส่งแจ้งเตือน ${json.count} รายการไปยัง ${json.recipients} แล้ว` : (json.reason || json.error || 'ไม่สำเร็จ'));
  }

  const logCategories = Array.from(new Set([...CATEGORIES, ...logs.map((l) => l.category).filter(Boolean)]));

  function getActivePeriodLabel(): string {
    if (logFilterMode === 'day') return `วันที่ ${formatThaiShortDate(logDate)}`;
    if (logFilterMode === 'range') {
      if (logDateFrom && logDateTo) return `${formatThaiShortDate(logDateFrom)} – ${formatThaiShortDate(logDateTo)}`;
      if (logDateFrom) return `ตั้งแต่ ${formatThaiShortDate(logDateFrom)}`;
      if (logDateTo) return `ถึง ${formatThaiShortDate(logDateTo)}`;
      return 'ช่วงวันที่';
    }
    if (logFilterMode === 'month') return formatThaiMonth(logMonth);
    return 'ทั้งหมด';
  }

  function getActivePeriodSuffix(): string {
    if (logFilterMode === 'day') return logDate || 'day';
    if (logFilterMode === 'range') return `${logDateFrom || 'start'}_to_${logDateTo || 'end'}`;
    if (logFilterMode === 'month') return logMonth === 'ALL' ? 'all' : logMonth;
    return 'all';
  }

  const filteredLogs = logs.filter((l) => {
    if (logFilterMode === 'day') {
      if (logDate && getLogDateKey(l.created_at) !== logDate) return false;
    } else if (logFilterMode === 'range') {
      const dk = getLogDateKey(l.created_at);
      if (!dk) return false;
      if (logDateFrom && dk < logDateFrom) return false;
      if (logDateTo && dk > logDateTo) return false;
    } else if (logFilterMode === 'month') {
      if (logMonth !== 'ALL' && getLogMonthKey(l.created_at) !== logMonth) return false;
    }
    if (logCategory !== 'ทั้งหมด' && l.category !== logCategory) return false;
    if (logAction !== 'ทั้งหมด' && l.action !== logAction) return false;
    if (logSearch.trim()) {
      const q = logSearch.trim().toLowerCase();
      const hay = `${l.tx_code || ''} ${l.action || ''} ${l.item_id || ''} ${l.category || ''} ${l.person_name || ''} ${l.phone || ''} ${l.vehicle_no || ''} ${l.note || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const selectedLogCount = filteredLogs.filter((l) => selectedLogIds[l.id]).length;
  const allFilteredLogsSelected = filteredLogs.length > 0 && selectedLogCount === filteredLogs.length;

  function toggleAllFilteredLogs() {
    if (allFilteredLogsSelected) {
      setSelectedLogIds((prev) => {
        const next = { ...prev };
        filteredLogs.forEach((l) => delete next[l.id]);
        return next;
      });
    } else {
      setSelectedLogIds((prev) => {
        const next = { ...prev };
        filteredLogs.forEach((l) => { next[l.id] = true; });
        return next;
      });
    }
  }

  function escHtml(v: unknown): string {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatThaiDateTime(iso?: string): string {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  function formatDueThai(ymd?: string): string {
    if (!ymd) return '-';
    const d = new Date(String(ymd).slice(0, 10) + 'T00:00:00');
    if (isNaN(d.getTime())) return String(ymd);
    return d.toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function exportExcel() {
    const monthTitle = getActivePeriodLabel();
    const printedAt = formatThaiDateTime(new Date().toISOString());
    const countBorrow = filteredLogs.filter((l) => l.action === 'ยืม').length;
    const countReturn = filteredLogs.filter((l) => l.action === 'คืน').length;
    const countPass = filteredLogs.filter((l) => l.action === 'ตรวจรับปกติ').length;
    const countFail = filteredLogs.filter((l) => l.action === 'ตรวจรับชำรุด' || l.action === 'ส่งซ่อม').length;

    const actionStyle = (act: string) => {
      if (act === 'ยืม') return 'background:#ccfbf1;color:#0f766e;font-weight:bold;';
      if (act === 'คืน') return 'background:#fef3c7;color:#b45309;font-weight:bold;';
      if (act === 'ตรวจรับปกติ') return 'background:#dcfce7;color:#15803d;font-weight:bold;';
      return 'background:#fee2e2;color:#b91c1c;font-weight:bold;';
    };

    const bodyRows = filteredLogs
      .map((l, idx) => {
        const bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
        const photoCell = l.photo_url
          ? `<a href="${escHtml(l.photo_url)}" style="color:#047857;font-weight:bold;text-decoration:underline;">ดูรูปภาพ</a>`
          : '-';
        return `
          <tr style="background:${bg};">
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;">${idx + 1}</td>
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;white-space:nowrap;">${escHtml(formatThaiDateTime(l.created_at))}</td>
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;${actionStyle(l.action)}">${escHtml(l.action || '-')}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;font-weight:bold;mso-number-format:'\@';">${escHtml(l.item_id || '-')}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;">${escHtml(l.category || '-')}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;">${escHtml(l.person_name || '-')}</td>
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;mso-number-format:'\@';">${escHtml(l.phone || '-')}</td>
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;mso-number-format:'\@';">${escHtml(l.vehicle_no || '-')}</td>
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;">${l.borrow_days ? escHtml(l.borrow_days) + ' วัน' : '-'}</td>
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;white-space:nowrap;">${escHtml(formatDueThai(l.due_date))}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;">${escHtml(l.note || '-')}</td>
            <td style="text-align:center;border:1px solid #cbd5e1;padding:6px;">${photoCell}</td>
          </tr>`;
      })
      .join('');

    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <style>
          body { font-family: 'Tahoma', 'Sarabun', sans-serif; font-size: 11pt; color: #0f172a; }
          table { border-collapse: collapse; width: 100%; }
        </style>
      </head>
      <body>
        <table>
          <tr>
            <td colspan="12" style="background:#065f46;color:#ffffff;font-size:15pt;font-weight:bold;padding:12px 10px;border:1px solid #065f46;">
              รายงานประวัติการเบิก-คืนอุปกรณ์คลังสินค้า — WC Phattaraporn
            </td>
          </tr>
          <tr>
            <td colspan="12" style="background:#ecfdf5;color:#065f46;font-size:10.5pt;font-weight:bold;padding:8px 10px;border:1px solid #a7f3d0;">
              ช่วงข้อมูล: ${escHtml(monthTitle)} &nbsp;|&nbsp; ส่งออกเมื่อ: ${escHtml(printedAt)} น. &nbsp;|&nbsp; รวมทั้งหมด: ${filteredLogs.length} รายการ (ยืม ${countBorrow} • คืน ${countReturn} • ตรวจรับปกติ ${countPass} • ชำรุด/ซ่อม ${countFail})
            </td>
          </tr>
          <tr><td colspan="12" style="height:8px;"></td></tr>
          <tr style="background:#047857;color:#ffffff;font-weight:bold;text-align:center;">
            <th style="border:1px solid #065f46;padding:8px;width:48px;">ลำดับ</th>
            <th style="border:1px solid #065f46;padding:8px;width:130px;">วัน-เวลา (ไทย)</th>
            <th style="border:1px solid #065f46;padding:8px;width:95px;">รายการ</th>
            <th style="border:1px solid #065f46;padding:8px;width:125px;">รหัสอุปกรณ์</th>
            <th style="border:1px solid #065f46;padding:8px;width:110px;">หมวดหมู่</th>
            <th style="border:1px solid #065f46;padding:8px;width:155px;">ผู้ดำเนินการ</th>
            <th style="border:1px solid #065f46;padding:8px;width:105px;">เบอร์โทร</th>
            <th style="border:1px solid #065f46;padding:8px;width:115px;">ทะเบียนรถ</th>
            <th style="border:1px solid #065f46;padding:8px;width:72px;">จำนวนวัน</th>
            <th style="border:1px solid #065f46;padding:8px;width:95px;">กำหนดคืน</th>
            <th style="border:1px solid #065f46;padding:8px;width:240px;">หมายเหตุ</th>
            <th style="border:1px solid #065f46;padding:8px;width:90px;">รูปหลักฐาน</th>
          </tr>
          ${bodyRows}
        </table>
      </body>
      </html>`;

    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const suffix = getActivePeriodSuffix();
    a.download = `WC_Equipment_Report_${suffix}.xls`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-[#053b2c] via-[#065f46] to-[#0f766e]">
        <form onSubmit={handleLogin} className="w-full max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden border border-white/20">
          <div className="bg-gradient-to-r from-[#053b2c] to-[#047857] px-6 py-6 text-center space-y-2.5">
            <div className="inline-flex bg-white px-3.5 py-2 rounded-2xl shadow-md">
              <img src="/logo.jpg" alt="WC Phattaraporn" className="h-10 w-auto object-contain" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white tracking-tight">ศูนย์จัดการอุปกรณ์คลัง</h1>
              <p className="text-xs text-emerald-100/80">WC Phattaraporn • สำหรับเจ้าหน้าที่</p>
            </div>
          </div>
          <div className="p-6 space-y-3.5">
            {authErr && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-3 rounded-xl font-medium">{authErr}</div>}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">อีเมลเจ้าหน้าที่</label>
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@wc.co.th" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm transition" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">รหัสผ่าน</label>
              <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm transition" />
            </div>
            <button type="submit" className="w-full py-3 rounded-xl bg-gradient-to-r from-[#065f46] to-[#059669] hover:from-[#053b2c] hover:to-[#047857] text-white font-bold text-sm shadow-md shadow-emerald-900/20 transition">
              เข้าสู่ระบบ
            </button>
            <Link href="/" className="block text-center text-xs font-semibold text-slate-500 hover:text-emerald-700 pt-1 transition">
              ← กลับหน้าเบิก-คืน พขร.
            </Link>
          </div>
        </form>
      </div>
    );
  }

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const overdueItems = items.filter((i) => i.status === 'กำลังใช้งาน' && i.due_date && i.due_date < today);
  const filteredItems = items.filter((i) => {
    const late = i.status === 'กำลังใช้งาน' && i.due_date && i.due_date < today;
    if (itemCategoryFilter !== 'ทั้งหมด' && i.category !== itemCategoryFilter) return false;
    if (itemStatusFilter === 'เกินกำหนด' && !late) return false;
    if (itemStatusFilter !== 'ทั้งหมด' && itemStatusFilter !== 'เกินกำหนด' && i.status !== itemStatusFilter) return false;
    if (search && !`${i.id} ${i.category} ${i.model} ${i.borrower_name} ${i.vehicle_no}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="min-h-screen app-surface">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-[#053b2c] text-white text-xs font-semibold px-4 py-3 rounded-2xl shadow-xl border border-emerald-400/30 no-print">
          {toastMsg}
        </div>
      )}

      {liveAlert && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-white border border-emerald-300 rounded-2xl p-4 shadow-2xl flex items-start gap-3 no-print">
          <span className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${liveAlert.action === 'คืน' ? 'bg-amber-500' : 'bg-emerald-500'} animate-ping`} />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-slate-900">{liveAlert.title}</div>
            <div className="text-[11px] text-slate-600 truncate mt-0.5">{liveAlert.detail}</div>
          </div>
          <button type="button" onClick={() => setLiveAlert(null)} className="text-xs text-slate-400 hover:text-slate-700 font-bold">✕</button>
        </div>
      )}

      <header className="bg-gradient-to-r from-[#053b2c] via-[#065f46] to-[#047857] text-white sticky top-0 z-30 shadow-lg shadow-emerald-950/15 no-print">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-white px-2 py-1 rounded-xl shadow-sm shrink-0">
              <img src="/logo.jpg" alt="WC Phattaraporn" className="h-8 w-auto object-contain" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-white text-sm sm:text-base tracking-tight truncate">ศูนย์จัดการอุปกรณ์คลังสินค้า</div>
              <div className="text-[11px] text-emerald-100/80 hidden sm:block">WC Phattaraporn • ระบบติดตามและตรวจสอบสถานะ</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition backdrop-blur ${soundEnabled ? 'bg-emerald-400/20 text-emerald-50 border border-emerald-300/30 hover:bg-emerald-400/30' : 'bg-white/10 text-emerald-100/70 border border-white/15 hover:bg-white/15'}`}
              title="เปิด/ปิดเสียงแจ้งเตือนอัปเดตเรียลไทม์"
            >
              <span className={`w-2 h-2 rounded-full ${soundEnabled ? 'bg-emerald-300 animate-pulse' : 'bg-slate-400'}`} />
              <span className="hidden md:inline">เรียลไทม์ {soundEnabled ? '• เปิดเสียง' : '• ปิดเสียง'}</span>
              <span className="md:hidden">{soundEnabled ? 'เสียงเปิด' : 'ปิดเสียง'}</span>
            </button>
            <button onClick={() => setShowAlerts(true)} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white transition">แจ้งเตือนเมล</button>
            <button onClick={() => loadAdminData()} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white transition">รีเฟรช</button>
            <Link href="/" className="px-3 py-1.5 rounded-xl bg-white text-[#065f46] hover:bg-emerald-50 text-xs font-bold shadow-sm transition">หน้า พขร.</Link>
            <button onClick={handleLogout} className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-200 hover:bg-rose-500/20 hover:text-white transition">ออก</button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-5 no-print">
        {/* Executive KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => { setTab('items'); setItemStatusFilter('ทั้งหมด'); }}
            className={`group text-left card-elevated p-4 rounded-2xl transition hover:-translate-y-0.5 ${tab === 'items' && itemStatusFilter === 'ทั้งหมด' ? 'ring-2 ring-emerald-600' : ''}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">อุปกรณ์ทั้งหมด</span>
              <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 mt-2 tabular-nums">{items.length}</div>
          </button>
          <button
            type="button"
            onClick={() => { setTab('items'); setItemStatusFilter('ว่าง'); }}
            className={`group text-left card-elevated p-4 rounded-2xl transition hover:-translate-y-0.5 ${tab === 'items' && itemStatusFilter === 'ว่าง' ? 'ring-2 ring-emerald-500' : ''}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-700">พร้อมใช้งาน</span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-emerald-600 mt-2 tabular-nums">{items.filter((i) => i.status === 'ว่าง').length}</div>
          </button>
          <button
            type="button"
            onClick={() => { setTab('items'); setItemStatusFilter('กำลังใช้งาน'); }}
            className={`group text-left card-elevated p-4 rounded-2xl transition hover:-translate-y-0.5 ${tab === 'items' && itemStatusFilter === 'กำลังใช้งาน' ? 'ring-2 ring-teal-500' : ''}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-teal-700">กำลังใช้งาน</span>
              <span className="w-2.5 h-2.5 rounded-full bg-teal-500" />
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-teal-700 mt-2 tabular-nums">{items.filter((i) => i.status === 'กำลังใช้งาน').length}</div>
          </button>
          <button
            type="button"
            onClick={() => { setTab('items'); setItemStatusFilter('รอตรวจรับ'); }}
            className={`group text-left card-elevated p-4 rounded-2xl transition hover:-translate-y-0.5 ${tab === 'items' && itemStatusFilter === 'รอตรวจรับ' ? 'ring-2 ring-amber-500' : ''}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-700">รอตรวจรับ</span>
              <span className={`w-2.5 h-2.5 rounded-full bg-amber-500 ${items.filter((i) => i.status === 'รอตรวจรับ').length > 0 ? 'animate-pulse' : ''}`} />
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-amber-600 mt-2 tabular-nums">{items.filter((i) => i.status === 'รอตรวจรับ').length}</div>
          </button>
          <button
            type="button"
            onClick={() => { setTab('items'); setItemStatusFilter('เกินกำหนด'); }}
            className={`col-span-2 sm:col-span-1 group text-left card-elevated p-4 rounded-2xl transition hover:-translate-y-0.5 ${tab === 'items' && itemStatusFilter === 'เกินกำหนด' ? 'ring-2 ring-rose-500' : ''}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-600">เกินกำหนดคืน</span>
              <span className={`w-2.5 h-2.5 rounded-full bg-rose-500 ${overdueItems.length > 0 ? 'animate-pulse' : ''}`} />
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-rose-600 mt-2 tabular-nums">{overdueItems.length}</div>
          </button>
        </div>

        {/* Segmented Main Navigation */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 card-elevated p-1.5 rounded-2xl">
          <button onClick={() => setTab('items')} className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${tab === 'items' ? 'bg-[#065f46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>
            รายการอุปกรณ์ <span className={`ml-1 text-[11px] px-1.5 py-0.5 rounded-full ${tab === 'items' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>{items.length}</span>
          </button>
          <button onClick={() => setTab('logs')} className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${tab === 'logs' ? 'bg-[#065f46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>
            ประวัติยืม-คืน <span className={`ml-1 text-[11px] px-1.5 py-0.5 rounded-full ${tab === 'logs' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>{logs.length}</span>
          </button>
          <button onClick={() => { setTab('ai'); if (maintRows.length === 0) loadMaintenance(); }} className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${tab === 'ai' ? 'bg-[#065f46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>
            วิเคราะห์ &amp; สรุป
          </button>
          <button onClick={() => setTab('users')} className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${tab === 'users' ? 'bg-[#065f46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>
            จัดการผู้ใช้ <span className={`ml-1 text-[11px] px-1.5 py-0.5 rounded-full ${tab === 'users' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>{usersList.length}</span>
          </button>
        </div>

        {tab === 'items' && (
          <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหารหัส, ผู้ยืม, ทะเบียน..." className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm w-full sm:w-56 focus:outline-none focus:ring-2 focus:ring-emerald-400" />
                <select value={itemCategoryFilter} onChange={(e) => setItemCategoryFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white">
                  <option value="ทั้งหมด">ทุกหมวดหมู่</option>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={itemStatusFilter} onChange={(e) => setItemStatusFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white">
                  <option value="ทั้งหมด">ทุกสถานะ</option>
                  <option value="ว่าง">ว่าง</option>
                  <option value="กำลังใช้งาน">กำลังใช้งาน</option>
                  <option value="รอตรวจรับ">รอตรวจรับ</option>
                  <option value="เกินกำหนด">เกินกำหนด</option>
                  <option value="ส่งซ่อม">ส่งซ่อม</option>
                </select>
                <div className="flex bg-emerald-50 p-1 rounded-xl border border-emerald-200 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setItemsView('grid')}
                    className={`px-3 py-1.5 rounded-lg transition ${itemsView === 'grid' ? 'bg-emerald-500 text-white shadow-sm' : 'text-emerald-900'}`}
                  >
                    บล็อกการ์ด
                  </button>
                  <button
                    type="button"
                    onClick={() => setItemsView('table')}
                    className={`px-3 py-1.5 rounded-lg transition ${itemsView === 'table' ? 'bg-emerald-500 text-white shadow-sm' : 'text-emerald-900'}`}
                  >
                    ตาราง
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={openPrintA4} className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold hover:bg-slate-50 transition">พิมพ์สติกเกอร์ QR (A4)</button>
                <button onClick={() => { setFormItem({ id: '', category: CATEGORIES[0], model: '', status: 'ว่าง', borrower_name: '', borrower_phone: '', vehicle_no: '', due_date: '', note: '', device_photo_url: '' }); setShowAdd(true); }} className="px-3.5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold hover:bg-emerald-600 shadow-sm transition">+ เพิ่มอุปกรณ์</button>
              </div>
            </div>

            {itemsView === 'grid' ? (
              filteredItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">ไม่พบอุปกรณ์ที่ตรงกับเงื่อนไข</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredItems.map((i) => {
                    const late = i.status === 'กำลังใช้งาน' && i.due_date && i.due_date < today;
                    const slideIdx = cardSlide[i.id] ?? 0;
                    const qrSrc = qrMap[i.id] || '';
                    const topBar = late ? 'bg-red-500' : i.status === 'ว่าง' ? 'bg-emerald-500' : i.status === 'รอตรวจรับ' ? 'bg-amber-500' : i.status === 'ส่งซ่อม' ? 'bg-rose-500' : 'bg-teal-500';
                    const lastReturnLog = i.status === 'รอตรวจรับ' ? logs.find((l) => l.item_id === i.id && l.action === 'คืน') : null;
                    return (
                      <div key={i.id} className="rounded-2xl border border-emerald-200/80 bg-white shadow-sm hover:shadow-md transition-shadow overflow-hidden flex flex-col">
                        <div className={`h-1.5 w-full ${topBar}`} />
                        {/* Swipeable / Clickable Media Slider */}
                        <div
                          className="relative h-52 bg-gradient-to-b from-slate-50 to-white border-b border-emerald-100 overflow-hidden select-none"
                          onTouchStart={(e) => setTouchStartX(e.touches[0].clientX)}
                          onTouchEnd={(e) => {
                            if (touchStartX === null) return;
                            const diff = touchStartX - e.changedTouches[0].clientX;
                            if (diff > 35) setCardSlide((p) => ({ ...p, [i.id]: 1 }));
                            else if (diff < -35) setCardSlide((p) => ({ ...p, [i.id]: 0 }));
                            setTouchStartX(null);
                          }}
                        >
                          <div
                            className="flex h-full transition-transform duration-300 ease-out"
                            style={{ transform: `translateX(-${slideIdx * 100}%)` }}
                          >
                            {/* Slide 1: Equipment Photo */}
                            <div className="w-full h-full shrink-0 flex items-center justify-center p-3">
                              {i.device_photo_url ? (
                                <img
                                  src={i.device_photo_url}
                                  alt={i.id}
                                  onClick={() => setPreviewMedia({ title: i.id, subtitle: `${i.category} • ${i.model}`, url: i.device_photo_url })}
                                  className="max-h-full max-w-full object-contain rounded-xl cursor-zoom-in"
                                />
                              ) : (
                                <div className="flex flex-col items-center justify-center text-slate-400 gap-1.5">
                                  <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-500">
                                    <svg className="w-7 h-7" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0022.5 18.75V5.25A2.25 2.25 0 0020.25 3H3.75A2.25 2.25 0 001.5 5.25v13.5A2.25 2.25 0 003.75 21z" />
                                    </svg>
                                  </div>
                                  <span className="text-[11px] font-medium">ยังไม่มีรูปอุปกรณ์</span>
                                </div>
                              )}
                            </div>

                            {/* Slide 2: QR Code */}
                            <div className="w-full h-full shrink-0 flex flex-col items-center justify-center p-3 bg-white">
                              {qrSrc ? (
                                <>
                                  <img
                                    src={qrSrc}
                                    alt={`QR ${i.id}`}
                                    onClick={() => setPreviewMedia({ title: `QR Code: ${i.id}`, subtitle: `${i.category} • ${i.model}`, url: qrSrc, isQr: true })}
                                    className="w-36 h-36 object-contain cursor-zoom-in rounded-lg border border-slate-100 p-1"
                                  />
                                  <span className="text-[11px] font-mono font-bold text-slate-600 mt-1">{i.id}</span>
                                </>
                              ) : (
                                <span className="text-xs text-slate-400">กำลังสร้าง QR...</span>
                              )}
                            </div>
                          </div>

                          {/* Left / Right Slide Buttons */}
                          <button
                            type="button"
                            onClick={() => setCardSlide((p) => ({ ...p, [i.id]: slideIdx === 0 ? 1 : 0 }))}
                            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/95 border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 hover:bg-emerald-50 font-bold text-sm"
                            title="สไลด์ก่อนหน้า"
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            onClick={() => setCardSlide((p) => ({ ...p, [i.id]: slideIdx === 0 ? 1 : 0 }))}
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/95 border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 hover:bg-emerald-50 font-bold text-sm"
                            title="สไลด์ถัดไป"
                          >
                            ›
                          </button>

                          {/* Slide Mode Pills */}
                          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1 bg-white/95 backdrop-blur px-1.5 py-0.5 rounded-full border border-slate-200 shadow-sm text-[10px] font-bold">
                            <button
                              type="button"
                              onClick={() => setCardSlide((p) => ({ ...p, [i.id]: 0 }))}
                              className={`px-2.5 py-0.5 rounded-full transition ${slideIdx === 0 ? 'bg-emerald-500 text-white' : 'text-slate-600 hover:text-slate-900'}`}
                            >
                              รูปภาพ
                            </button>
                            <button
                              type="button"
                              onClick={() => setCardSlide((p) => ({ ...p, [i.id]: 1 }))}
                              className={`px-2.5 py-0.5 rounded-full transition ${slideIdx === 1 ? 'bg-emerald-500 text-white' : 'text-slate-600 hover:text-slate-900'}`}
                            >
                              QR Code
                            </button>
                          </div>
                        </div>

                        {/* Card Content */}
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">{i.category}</span>
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${late ? 'bg-red-100 text-red-700' : i.status === 'ว่าง' ? 'bg-emerald-100 text-emerald-800' : i.status === 'รอตรวจรับ' ? 'bg-amber-100 text-amber-800' : i.status === 'ส่งซ่อม' ? 'bg-rose-100 text-rose-800' : 'bg-teal-100 text-teal-800'}`}>
                                {late ? 'เกินกำหนด!' : i.status}
                              </span>
                            </div>
                            <div>
                              <div className="font-mono font-extrabold text-slate-900 text-base tracking-tight">{i.id}</div>
                              <div className="text-xs text-slate-500 truncate">{i.model || '-'}</div>
                            </div>
                            {i.borrower_name ? (
                              <div className={`p-3 rounded-xl border text-xs space-y-1 ${late ? 'bg-red-50/70 border-red-200' : 'bg-slate-50 border-slate-200/80'}`}>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-bold text-slate-800 truncate">{i.borrower_name}</span>
                                  {i.borrower_phone && (
                                    <a href={`tel:${i.borrower_phone}`} className="text-emerald-700 font-bold hover:underline shrink-0">{i.borrower_phone}</a>
                                  )}
                                </div>
                                <div className="flex items-center justify-between text-[11px] text-slate-600">
                                  <span>ทะเบียน: <strong>{i.vehicle_no || '-'}</strong></span>
                                  {i.due_date && (
                                    <span className={late ? 'text-red-700 font-bold' : ''}>คืน: {i.due_date}</span>
                                  )}
                                </div>
                              </div>
                            ) : i.status === 'รอตรวจรับ' ? (
                              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-amber-900">รอแอดมินตรวจรับ</span>
                                  {(lastReturnLog?.photo_url || i.photo_url) && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewMedia({ title: `รูปตอนคืน: ${i.id}`, subtitle: lastReturnLog ? `คืนโดย ${lastReturnLog.person_name}` : 'หลักฐานการคืน', url: lastReturnLog?.photo_url || i.photo_url })}
                                      className="text-amber-800 font-bold underline"
                                    >
                                      ดูรูปตอนคืน
                                    </button>
                                  )}
                                </div>
                                {lastReturnLog && (
                                  <div className="text-[11px] text-amber-800">คืนโดย: <strong>{lastReturnLog.person_name}</strong></div>
                                )}
                                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleInspect(i.id, 'pass')}
                                    className="py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-[11px] hover:bg-emerald-700"
                                  >
                                    ✓ ตรวจผ่าน (ว่าง)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => { setRepairItem(i); setRepairNote(''); }}
                                    className="py-1.5 rounded-lg bg-rose-600 text-white font-bold text-[11px] hover:bg-rose-700"
                                  >
                                    ✕ ชำรุด (ซ่อม)
                                  </button>
                                </div>
                              </div>
                            ) : i.status === 'ส่งซ่อม' ? (
                              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1.5">
                                <div className="font-bold">ส่งซ่อม: {i.note || 'รอซ่อมบำรุง'}</div>
                                <button
                                  type="button"
                                  onClick={() => handleInspect(i.id, 'pass')}
                                  className="w-full py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-[11px] hover:bg-emerald-700"
                                >
                                  ซ่อมเสร็จแล้ว (ตั้งเป็นว่าง)
                                </button>
                              </div>
                            ) : (
                              <div className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-100 text-xs text-emerald-800 font-medium text-center">
                                พร้อมใช้งานในคลัง
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => setCardSlide((p) => ({ ...p, [i.id]: slideIdx === 0 ? 1 : 0 }))}
                              className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100 transition"
                            >
                              {slideIdx === 0 ? 'ดู QR Code' : 'ดูรูปอุปกรณ์'}
                            </button>
                            <button
                              type="button"
                              onClick={() => { setEditItem(i); setFormItem({ ...i, due_date: i.due_date || '' }); }}
                              className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold hover:bg-slate-50 transition"
                            >
                              แก้ไข
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead><tr className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200"><th className="p-3">อุปกรณ์</th><th className="p-3">สถานะ</th><th className="p-3">ผู้ยืม / เบอร์โทร / ทะเบียน</th><th className="p-3">กำหนดคืน</th><th className="p-3">จัดการ</th></tr></thead>
                  <tbody className="divide-y">
                    {filteredItems.map((i) => {
                      const late = i.status === 'กำลังใช้งาน' && i.due_date && i.due_date < today;
                      return (
                        <tr key={i.id}>
                          <td className="p-3 flex items-center gap-2">
                            {i.device_photo_url && <img src={i.device_photo_url} alt={i.id} className="w-9 h-9 rounded-lg object-cover border" />}
                            <div><strong>{i.id}</strong> ({i.category})<div className="text-xs text-slate-500">{i.model}</div></div>
                          </td>
                          <td className="p-3"><span className={`px-2 py-0.5 rounded-full text-xs font-bold ${late ? 'bg-red-100 text-red-700' : i.status === 'ว่าง' ? 'bg-emerald-100 text-emerald-800' : 'bg-teal-100 text-teal-800'}`}>{late ? 'เกินกำหนด!' : i.status}</span></td>
                          <td className="p-3 text-xs">{i.borrower_name ? <><strong>{i.borrower_name}</strong> • <a href={`tel:${i.borrower_phone}`} className="text-emerald-700 font-bold">{i.borrower_phone}</a><div>{i.vehicle_no}</div></> : '-'}</td>
                          <td className="p-3 text-xs">{i.due_date || '-'}</td>
                          <td className="p-3"><button onClick={() => { setEditItem(i); setFormItem({ ...i, due_date: i.due_date || '' }); }} className="px-2.5 py-1 rounded-lg border text-xs font-bold">แก้ไข</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'logs' && (
          <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-4">
            {/* Multi-Mode Date / Range / Month Filter Bar */}
            <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 shadow-sm">
                  {(
                    [
                      ['day', 'รายวัน'],
                      ['range', 'ช่วงวันที่'],
                      ['month', 'รายเดือน'],
                      ['all', 'ทั้งหมด'],
                    ] as const
                  ).map(([mKey, label]) => (
                    <button
                      key={mKey}
                      type="button"
                      onClick={() => setLogFilterMode(mKey)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                        logFilterMode === mKey
                          ? 'bg-[#065f46] text-white shadow-sm'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
                  <span>กำลังดู: {getActivePeriodLabel()}</span>
                  <span className="text-emerald-600">({filteredLogs.length} รายการ)</span>
                </div>
              </div>

              {logFilterMode === 'day' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLogDate((d) => shiftDate(d, -1))}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition"
                  >
                    ‹ วันก่อน
                  </button>
                  <input
                    type="date"
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value || getCurrentBangkokDate())}
                    className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setLogDate((d) => shiftDate(d, 1))}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition"
                  >
                    วันถัดไป ›
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogDate(getCurrentBangkokDate())}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      logDate === getCurrentBangkokDate()
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    วันนี้
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogDate(shiftDate(getCurrentBangkokDate(), -1))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      logDate === shiftDate(getCurrentBangkokDate(), -1)
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    เมื่อวาน
                  </button>
                </div>
              )}

              {logFilterMode === 'range' && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-500">ตั้งแต่</span>
                    <input
                      type="date"
                      value={logDateFrom}
                      onChange={(e) => setLogDateFrom(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-500">ถึง</span>
                    <input
                      type="date"
                      value={logDateTo}
                      onChange={(e) => setLogDateTo(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const t = getCurrentBangkokDate();
                      setLogDateFrom(shiftDate(t, -6));
                      setLogDateTo(t);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 text-xs font-bold text-slate-700 transition"
                  >
                    7 วันล่าสุด
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const t = getCurrentBangkokDate();
                      setLogDateFrom(shiftDate(t, -29));
                      setLogDateTo(t);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 text-xs font-bold text-slate-700 transition"
                  >
                    30 วันล่าสุด
                  </button>
                </div>
              )}

              {logFilterMode === 'month' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLogMonth((m) => shiftMonth(m, -1))}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition"
                  >
                    ‹ เดือนก่อน
                  </button>
                  <input
                    type="month"
                    value={logMonth === 'ALL' ? '' : logMonth}
                    onChange={(e) => setLogMonth(e.target.value || getCurrentBangkokMonth())}
                    className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setLogMonth((m) => shiftMonth(m, 1))}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition"
                  >
                    เดือนถัดไป ›
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogMonth(getCurrentBangkokMonth())}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      logMonth === getCurrentBangkokMonth()
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    เดือนนี้
                  </button>
                </div>
              )}
            </div>

            {/* Period Summary KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-2xl bg-teal-50/70 border border-teal-100 flex items-center justify-between">
                <div className="text-xs font-semibold text-teal-800">ยืม</div>
                <div className="text-xl font-bold text-teal-900 tabular-nums">{filteredLogs.filter((l) => l.action === 'ยืม').length}</div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-100 flex items-center justify-between">
                <div className="text-xs font-semibold text-amber-800">คืน</div>
                <div className="text-xl font-bold text-amber-900 tabular-nums">{filteredLogs.filter((l) => l.action === 'คืน').length}</div>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-100 flex items-center justify-between">
                <div className="text-xs font-semibold text-emerald-800">ตรวจรับปกติ</div>
                <div className="text-xl font-bold text-emerald-900 tabular-nums">{filteredLogs.filter((l) => l.action === 'ตรวจรับปกติ').length}</div>
              </div>
              <div className="p-3 rounded-2xl bg-rose-50/70 border border-rose-100 flex items-center justify-between">
                <div className="text-xs font-semibold text-rose-800">ชำรุด / ซ่อม</div>
                <div className="text-xl font-bold text-rose-900 tabular-nums">{filteredLogs.filter((l) => l.action === 'ตรวจรับชำรุด' || l.action === 'ส่งซ่อม').length}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <input
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="ค้นหารหัสอุปกรณ์, ชื่อผู้ยืม, เบอร์, ทะเบียน..."
                  className="px-3 py-2 rounded-xl border text-sm w-full sm:w-64"
                />
                <select
                  value={logCategory}
                  onChange={(e) => setLogCategory(e.target.value)}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                >
                  <option value="ทั้งหมด">ทุกหมวดหมู่</option>
                  {logCategories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={logAction}
                  onChange={(e) => setLogAction(e.target.value)}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                >
                  <option value="ทั้งหมด">ทุกประเภทรายการ</option>
                  <option value="ยืม">ยืม</option>
                  <option value="คืน">คืน</option>
                  <option value="ตรวจรับปกติ">ตรวจรับปกติ</option>
                  <option value="ตรวจรับชำรุด">ตรวจรับชำรุด</option>
                </select>
                {(logSearch || logCategory !== 'ทั้งหมด' || logAction !== 'ทั้งหมด') && (
                  <button
                    type="button"
                    onClick={() => { setLogSearch(''); setLogCategory('ทั้งหมด'); setLogAction('ทั้งหมด'); }}
                    className="px-3 py-2 rounded-xl border text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    ล้างตัวกรอง
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedLogCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSelectedLogs(true)}
                    className="px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
                  >
                    ลบที่เลือก ({selectedLogCount})
                  </button>
                )}
                {logs.length > 0 && (
                  <button onClick={() => setConfirmClearLogs(true)} className="px-3 py-2 rounded-xl border border-red-200 text-red-600 text-xs font-bold hover:bg-red-50">ล้างประวัติทั้งหมด</button>
                )}
                <button type="button" onClick={() => window.print()} className="px-3 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold no-print">พิมพ์ / PDF</button>
                <button onClick={exportExcel} className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm no-print">ส่งออก Excel</button>
              </div>
            </div>
            <div className="text-xs font-semibold text-slate-500">
              แสดง {filteredLogs.length} รายการ ({getActivePeriodLabel()}) • ประวัติทั้งหมดในระบบ {logs.length} รายการ
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200">
                    <th className="p-3 w-8">
                      <input
                        type="checkbox"
                        checked={allFilteredLogsSelected}
                        onChange={toggleAllFilteredLogs}
                        aria-label="เลือกทั้งหมด"
                      />
                    </th>
                    <th className="p-3">เวลา</th>
                    <th className="p-3">รายการ</th>
                    <th className="p-3">อุปกรณ์ / หมวดหมู่</th>
                    <th className="p-3">ผู้ดำเนินการ / เบอร์โทร</th>
                    <th className="p-3">รายละเอียด</th>
                    <th className="p-3 text-right">ลบ</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-xs text-slate-400">
                        ไม่พบประวัติยืม-คืนที่ตรงกับเงื่อนไข
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((l) => (
                      <tr key={l.id} className={`transition hover:bg-emerald-50/40 ${selectedLogIds[l.id] ? 'bg-rose-50/60' : 'bg-white'}`}>
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={!!selectedLogIds[l.id]}
                            onChange={(e) => setSelectedLogIds((prev) => ({ ...prev, [l.id]: e.target.checked }))}
                          />
                        </td>
                        <td className="p-3 text-xs whitespace-nowrap">{new Date(l.created_at).toLocaleString('th-TH')}</td>
                        <td className="p-3 text-xs font-bold">
                          <span className={`px-2 py-0.5 rounded-full ${l.action === 'ยืม' ? 'bg-teal-100 text-teal-800' : 'bg-emerald-100 text-emerald-800'}`}>
                            {l.action}
                          </span>
                        </td>
                        <td className="p-3 text-xs">
                          <div><strong>{l.item_id}</strong> ({l.category})</div>
                          {l.note && <div className="text-[11px] text-slate-500 max-w-xs truncate mt-0.5">{l.note}</div>}
                        </td>
                        <td className="p-3 text-xs">{l.person_name} {l.phone ? `• ${l.phone}` : ''}<div>{l.vehicle_no}</div></td>
                        <td className="p-3 text-xs">
                          <button
                            type="button"
                            onClick={() => setDetailLog(l)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold whitespace-nowrap transition"
                          >
                            รายละเอียด{l.photo_url ? ' + รูป' : ''}
                          </button>
                        </td>
                        <td className="p-3 text-right">
                          <button onClick={() => deleteSingleLog(l.id)} className="px-2 py-1 rounded-lg border border-red-200 text-red-600 text-xs font-semibold hover:bg-red-50">ลบ</button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Feature 2: AI Chat with Data */}
            <div className="lg:col-span-6 bg-white rounded-2xl border border-emerald-100 p-4 space-y-3 shadow-sm">
              <div>
                <h2 className="font-bold text-emerald-950 text-sm sm:text-base">ถาม-ตอบข้อมูลคลัง</h2>
                <p className="text-xs text-slate-500">พิมพ์คำถามที่ต้องการตรวจสอบ ระบบจะสรุปจากข้อมูลคลังล่าสุดให้ทันที</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'สรุปอุปกรณ์เกินกำหนดคืนทั้งหมดพร้อมเบอร์โทร',
                  'เดือนนี้ใครคืน Data Logger บ่อยหรือช้าที่สุด',
                  'สรุปรายการส่งซ่อมและอุปกรณ์ที่รอตรวจรับตอนนี้',
                  'ตอนนี้เหลือ Data Logger ว่างกี่ตัว รหัสอะไรบ้าง',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => askAdminAi(q)}
                    disabled={aiChatLoading}
                    className="px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold text-emerald-800 transition"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 h-80 overflow-y-auto space-y-2.5">
                {aiMessages.map((m, idx) => (
                  <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-800'
                    }`}>
                      {m.text}
                    </div>
                  </div>
                ))}
                {aiChatLoading && (
                  <div className="text-xs text-emerald-700 font-semibold animate-pulse">กำลังดึงและสรุปข้อมูล...</div>
                )}
              </div>
              <form
                onSubmit={(e) => { e.preventDefault(); askAdminAi(); }}
                className="flex gap-2"
              >
                <input
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="พิมพ์คำถาม เช่น สรุปยอดยืมสัปดาห์นี้..."
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
                <button
                  type="submit"
                  disabled={aiChatLoading || !aiQuestion.trim()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs sm:text-sm font-bold shrink-0"
                >
                  ถาม AI
                </button>
              </form>
            </div>

            {/* Feature 3: AI Predictive Maintenance */}
            <div className="lg:col-span-6 bg-white rounded-2xl border border-emerald-100 p-4 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-emerald-950 text-sm sm:text-base">ตรวจเช็กรอบบำรุงรักษา &amp; แบตเตอรี่</h2>
                  <p className="text-xs text-slate-500">จัดลำดับความเสี่ยงจากจำนวนรอบยืม วันใช้งานสะสม และประวัติส่งซ่อม</p>
                </div>
                <button
                  type="button"
                  onClick={() => loadMaintenance()}
                  disabled={maintLoading}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-800 shrink-0"
                >
                  {maintLoading ? 'กำลังวิเคราะห์...' : 'วิเคราะห์ใหม่'}
                </button>
              </div>

              {maintSummary && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 whitespace-pre-wrap">
                  <div className="font-bold text-emerald-800 mb-1">สรุปคำแนะนำ:</div>
                  {maintSummary}
                </div>
              )}

              <div className="overflow-x-auto max-h-96 overflow-y-auto border border-slate-100 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-emerald-50 text-emerald-900">
                    <tr>
                      <th className="p-2.5">รหัส / หมวด</th>
                      <th className="p-2.5 text-center">ยืม/วัน</th>
                      <th className="p-2.5 text-center">ซ่อม</th>
                      <th className="p-2.5">ความเสี่ยง &amp; คำแนะนำ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {maintRows.length === 0 ? (
                      <tr><td colSpan={4} className="p-6 text-center text-slate-400">{maintLoading ? 'กำลังประมวลผล...' : 'กด "วิเคราะห์ใหม่" เพื่อดูผล'}</td></tr>
                    ) : (
                      maintRows.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="p-2.5">
                            <div className="font-mono font-bold text-slate-900">{r.id}</div>
                            <div className="text-[11px] text-slate-500">{r.category}</div>
                          </td>
                          <td className="p-2.5 text-center font-semibold">
                            {r.borrowCount} ครั้ง<div className="text-[10px] text-slate-500">{r.totalDays} วัน</div>
                          </td>
                          <td className="p-2.5 text-center font-bold text-rose-600">{r.repairCount}</td>
                          <td className="p-2.5">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold mb-1 ${
                              r.risk === 'สูง' ? 'bg-rose-100 text-rose-700' :
                              r.risk === 'ปานกลาง' ? 'bg-amber-100 text-amber-800' :
                              'bg-emerald-100 text-emerald-700'
                            }`}>
                              ความเสี่ยง: {r.risk}
                            </span>
                            <div className="text-[11px] text-slate-700">{r.reason}</div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="card-elevated rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-500">บัญชีผู้ดูแลระบบ (Admin) ทั้งหมด ({usersList.length})</span>
              <button onClick={() => setShowAddUser(true)} className="px-3 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold">+ เพิ่ม Admin ใหม่</button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200">
                    <th className="p-3">ชื่อ-นามสกุล</th>
                    <th className="p-3">อีเมล</th>
                    <th className="p-3">เบอร์โทร</th>
                    <th className="p-3">สิทธิ์</th>
                    <th className="p-3 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {usersList.map((u) => (
                    <tr key={u.id}>
                      <td className="p-3 font-semibold">{u.full_name}</td>
                      <td className="p-3 text-xs">{u.email}</td>
                      <td className="p-3 text-xs">{u.phone || '-'}</td>
                      <td className="p-3 text-xs">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${u.role === 'admin' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                          {u.role === 'admin' ? 'เจ้าหน้าที่ (Admin)' : 'พขร. (Driver)'}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        {u.id === currentUserId ? (
                          <span className="text-xs text-slate-400">บัญชีปัจจุบัน</span>
                        ) : (
                          <button onClick={() => handleDeleteUser(u.id)} className="px-2.5 py-1 rounded-lg border border-red-200 text-red-600 text-xs font-bold hover:bg-red-50">ลบ</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Preview Photo / QR Modal */}
      {previewMedia && (
        <div onClick={() => setPreviewMedia(null)} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 no-print">
          <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl max-w-sm w-full p-4 space-y-3 text-center">
            <div>
              <div className="font-bold text-slate-900">{previewMedia.title}</div>
              <div className="text-xs text-slate-500">{previewMedia.subtitle}</div>
            </div>
            <img src={previewMedia.url} alt={previewMedia.title} className="w-full max-h-80 object-contain mx-auto rounded-xl border bg-white p-2" />
            <div className="flex gap-2 justify-center">
              {previewMedia.isQr && (
                <a
                  href={previewMedia.url}
                  download={`${previewMedia.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                >
                  ดาวน์โหลด QR
                </a>
              )}
              <button type="button" onClick={() => setPreviewMedia(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">ปิด</button>
            </div>
          </div>
        </div>
      )}

      {/* Inspect Repair Modal */}
      {repairItem && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={(e) => { e.preventDefault(); handleInspect(repairItem.id, 'repair', repairNote); }}
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3"
          >
            <h3 className="font-bold text-rose-700">บันทึกอุปกรณ์ชำรุด ({repairItem.id})</h3>
            <input
              value={repairNote}
              onChange={(e) => setRepairNote(e.target.value)}
              placeholder="ระบุอาการชำรุด (เช่น สายขาด, แบตเสื่อม)"
              className="w-full px-3 py-2 border rounded-xl text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRepairItem(null)} className="px-4 py-2 border rounded-xl text-xs font-bold">ยกเลิก</button>
              <button type="submit" className="px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold">ยืนยันส่งซ่อม</button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Modals */}
      {(showAdd || editItem) && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print">
          <form onSubmit={editItem ? saveEditItem : saveNewItem} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3">
            <h3 className="font-bold">{editItem ? `แก้ไข ${editItem.id}` : 'เพิ่มอุปกรณ์ใหม่'}</h3>
            <div className="grid grid-cols-2 gap-2">
              <input required value={formItem.id} onChange={(e) => setFormItem({ ...formItem, id: e.target.value })} placeholder="รหัสอุปกรณ์" className="px-3 py-2 border rounded-xl text-sm uppercase" />
              <select value={formItem.category} onChange={(e) => setFormItem({ ...formItem, category: e.target.value })} className="px-3 py-2 border rounded-xl text-sm bg-white">
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <input required value={formItem.model} onChange={(e) => setFormItem({ ...formItem, model: e.target.value })} placeholder="ชื่อ / รุ่น" className="w-full px-3 py-2 border rounded-xl text-sm" />
            {editItem && (
              <select value={formItem.status} onChange={(e) => setFormItem({ ...formItem, status: e.target.value })} className="w-full px-3 py-2 border rounded-xl text-sm bg-white">
                <option value="ว่าง">ว่าง</option><option value="กำลังใช้งาน">กำลังใช้งาน</option><option value="รอตรวจรับ">รอตรวจรับ</option><option value="ส่งซ่อม">ส่งซ่อม</option>
              </select>
            )}
            <input type="file" accept="image/*" onChange={(e) => setDevPhotoFile(e.target.files?.[0] || null)} className="w-full text-xs border rounded-xl p-2" />
            <div className="flex justify-between pt-2">
              {editItem ? <button type="button" onClick={() => deleteItem(editItem.id)} className="px-3 py-2 text-xs font-bold text-red-600">ลบ</button> : <span />}
              <div className="flex gap-2">
                <button type="button" onClick={() => { setShowAdd(false); setEditItem(null); }} className="px-4 py-2 border rounded-xl text-xs font-bold">ยกเลิก</button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-emerald-500 text-white rounded-xl text-xs font-bold disabled:opacity-50">{saving ? 'กำลังบันทึก...' : 'บันทึก'}</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Alert Email Settings Modal */}
      {showAlerts && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-slate-900">จัดการอีเมลแจ้งเตือนค้างคืน</h3>
              <button type="button" onClick={() => setShowAlerts(false)} className="text-xs text-slate-500 px-2 py-1 border rounded-lg">ปิด</button>
            </div>
            <form onSubmit={handleAddAlertEmail} className="flex gap-2">
              <input
                type="email"
                required
                value={newAlertEmail}
                onChange={(e) => setNewAlertEmail(e.target.value)}
                placeholder="กรอกอีเมลที่ต้องการเพิ่ม"
                className="flex-1 px-3 py-2 border rounded-xl text-sm"
              />
              <button type="submit" className="px-3.5 py-2 bg-emerald-500 text-white rounded-xl text-xs font-bold shrink-0">+ เพิ่ม &amp; ยืนยัน</button>
            </form>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              <div className="text-xs font-semibold text-slate-500">รายชื่ออีเมลที่บันทึกไว้ในระบบ ({getEmailArray().length}):</div>
              {getEmailArray().length === 0 ? (
                <div className="text-xs text-slate-400 py-3 text-center bg-slate-50 rounded-xl border border-dashed">ยังไม่มีอีเมลแจ้งเตือน</div>
              ) : (
                getEmailArray().map((em) => (
                  <div key={em} className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                    <span className="font-semibold text-emerald-950 truncate">{em}</span>
                    <button type="button" onClick={() => handleRemoveAlertEmail(em)} className="text-red-600 font-bold ml-2 shrink-0">ลบ</button>
                  </div>
                ))
              )}
            </div>
            <button type="button" onClick={testAlertNow} className="w-full py-2.5 border border-red-200 text-red-600 rounded-xl text-xs font-bold hover:bg-red-50">ทดสอบส่งอีเมลแจ้งเตือนค้างคืนตอนนี้</button>
          </div>
        </div>
      )}

      {/* Confirm Delete Selected Logs Modal */}
      {confirmDeleteSelectedLogs && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4">
            <h3 className="font-bold text-red-700">ยืนยันลบประวัติที่เลือก?</h3>
            <p className="text-xs text-slate-600">ประวัติที่เลือกจำนวน {selectedLogCount} รายการ จะถูกลบออกจากฐานข้อมูลอย่างถาวร</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmDeleteSelectedLogs(false)} className="px-4 py-2 border rounded-xl text-xs font-bold">ยกเลิก</button>
              <button type="button" onClick={deleteSelectedLogs} className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold">ยืนยันลบที่เลือก</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear Logs Modal */}
      {confirmClearLogs && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4">
            <h3 className="font-bold text-red-700">ยืนยันการล้างประวัติยืม-คืนทั้งหมด?</h3>
            <p className="text-xs text-slate-600">ประวัติการยืม-คืนทั้งหมด ({logs.length} รายการ) จะถูกลบออกจากฐานข้อมูลอย่างถาวร</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearLogs(false)} className="px-4 py-2 border rounded-xl text-xs font-bold">ยกเลิก</button>
              <button type="button" onClick={deleteAllLogs} className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold">ยืนยันลบทั้งหมด</button>
            </div>
          </div>
        </div>
      )}

      {/* Print A4 QR Stickers Modal */}
      {showPrint && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b flex justify-between items-center no-print">
              <strong>พิมพ์สติกเกอร์ QR (A4)</strong>
              <div className="flex gap-2">
                <button onClick={() => { const p: Record<string, boolean> = {}; items.forEach((i) => p[i.id] = true); setSelectedIds(p); }} className="px-2.5 py-1 border rounded-lg text-xs">เลือกทั้งหมด</button>
                <button onClick={() => setSelectedIds({})} className="px-2.5 py-1 border rounded-lg text-xs">ไม่เลือกเลย</button>
                <button onClick={() => window.print()} className="px-3 py-1 bg-emerald-500 text-white rounded-lg text-xs font-bold">สั่งพิมพ์ A4</button>
                <button onClick={() => setShowPrint(false)} className="px-2.5 py-1 border rounded-lg text-xs">ปิด</button>
              </div>
            </div>
            <div className="p-4 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3 print-grid">
              {items.map((it) => {
                const picked = !!selectedIds[it.id];
                return (
                  <div
                    key={it.id}
                    onClick={() => setSelectedIds((prev) => ({ ...prev, [it.id]: !prev[it.id] }))}
                    className={`relative border-2 border-dashed rounded-xl p-3 text-center cursor-pointer ${picked ? 'border-slate-400 bg-white' : 'border-slate-200 opacity-40 sticker-unselected'}`}
                  >
                    <input type="checkbox" checked={picked} readOnly className="absolute top-2 right-2 no-print" />
                    <div className="text-[10px] font-bold text-emerald-800 bg-emerald-100 inline-block px-2 py-0.5 rounded-full mb-1">{it.category}</div>
                    {qrMap[it.id] && <img src={qrMap[it.id]} alt={it.id} className="w-32 h-32 mx-auto" />}
                    <div className="font-mono font-bold text-sm mt-1">{it.id}</div>
                    <div className="text-[11px] text-slate-500 truncate">{it.model}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* Add User Modal */}
      {showAddUser && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print">
          <form onSubmit={handleCreateUser} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3">
            <h3 className="font-bold text-slate-900">เพิ่มผู้ดูแลระบบ (Admin) ใหม่</h3>
            <input required value={newUserForm.fullName} onChange={(e) => setNewUserForm({ ...newUserForm, fullName: e.target.value })} placeholder="ชื่อ-นามสกุล *" className="w-full px-3 py-2 border rounded-xl text-sm" />
            <input required type="email" value={newUserForm.email} onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })} placeholder="อีเมลสำหรับเข้าสู่ระบบ *" className="w-full px-3 py-2 border rounded-xl text-sm" />
            <input required type="password" minLength={6} value={newUserForm.password} onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })} placeholder="รหัสผ่าน (6 ตัวอักษรขึ้นไป) *" className="w-full px-3 py-2 border rounded-xl text-sm" />
            <input type="tel" value={newUserForm.phone} onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })} placeholder="เบอร์โทร (ถ้ามี)" className="w-full px-3 py-2 border rounded-xl text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddUser(false)} className="px-4 py-2 border rounded-xl text-xs font-bold">ยกเลิก</button>
              <button type="submit" className="px-4 py-2 bg-emerald-500 text-white rounded-xl text-xs font-bold">สร้างบัญชี Admin</button>
            </div>
          </form>
        </div>
      )}
      {/* Log Detail Modal */}
      {detailLog && (() => {
        const rawNote = String(detailLog.note || '');
        const extrasMatch = rawNote.match(/ของเสริม:\s*([^•]+)/);
        const parsedExtras = extrasMatch
          ? extrasMatch[1].split(',').map((s: string) => s.trim()).filter(Boolean)
          : (detailLog.item_id === 'อุปกรณ์เสริม' && detailLog.category
              ? String(detailLog.category).split(',').map((s: string) => s.trim()).filter(Boolean)
              : []);
        const formattedDue = detailLog.due_date
          ? (() => {
              const d = new Date(`${detailLog.due_date}T00:00:00`);
              return isNaN(d.getTime())
                ? detailLog.due_date
                : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
            })()
          : '-';
        const actionBadgeCls =
          detailLog.action === 'ยืม'
            ? 'bg-teal-100 text-teal-800'
            : detailLog.action === 'ตรวจรับชำรุด'
            ? 'bg-rose-100 text-rose-800'
            : 'bg-emerald-100 text-emerald-800';

        return (
          <div
            className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 no-print"
            onClick={() => setDetailLog(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-emerald-50/60">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${actionBadgeCls}`}>
                      {detailLog.action}
                    </span>
                    {detailLog.tx_code && (
                      <span className="font-mono text-xs font-semibold text-slate-500">{detailLog.tx_code}</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {new Date(detailLog.created_at).toLocaleString('th-TH')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailLog(null)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs font-bold"
                >
                  ปิด
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-sm">
                {/* รายการอุปกรณ์ */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-500">รายการอุปกรณ์</div>
                  <div className="flex flex-wrap gap-2">
                    {detailLog.item_id && detailLog.item_id !== 'อุปกรณ์เสริม' && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold">
                        <span className="font-mono">{detailLog.item_id}</span>
                        {detailLog.category && <span className="text-emerald-700 font-normal">({detailLog.category})</span>}
                      </span>
                    )}
                    {parsedExtras.map((ex: string, i: number) => (
                      <span
                        key={i}
                        className="inline-flex items-center px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-xs font-bold"
                      >
                        {ex}
                      </span>
                    ))}
                    {detailLog.item_id === 'อุปกรณ์เสริม' && parsedExtras.length === 0 && (
                      <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">
                        {detailLog.category || 'อุปกรณ์เสริม'}
                      </span>
                    )}
                  </div>
                </div>

                {/* ข้อมูลผู้ดำเนินการและกำหนดคืน */}
                <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-100 rounded-xl p-3.5 text-xs">
                  <div>
                    <div className="text-slate-400">ผู้ดำเนินการ</div>
                    <div className="font-bold text-slate-800 mt-0.5">{detailLog.person_name || '-'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">เบอร์โทร</div>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {detailLog.phone ? (
                        <a href={`tel:${detailLog.phone}`} className="text-emerald-700 underline">
                          {detailLog.phone}
                        </a>
                      ) : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">ทะเบียนรถ</div>
                    <div className="font-bold text-slate-800 mt-0.5">{detailLog.vehicle_no || '-'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">กำหนดคืน</div>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {formattedDue}
                      {detailLog.borrow_days ? ` (${detailLog.borrow_days} วัน)` : ''}
                    </div>
                  </div>
                </div>

                {/* หมายเหตุ */}
                {rawNote && (
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-slate-500">รายละเอียด / หมายเหตุ</div>
                    <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-100 text-xs text-slate-700 whitespace-pre-wrap">
                      {rawNote}
                    </div>
                  </div>
                )}

                {/* รูปถ่ายหลักฐาน */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-slate-500">รูปถ่ายหลักฐาน</div>
                    {detailLog.photo_url && (
                      <a
                        href={detailLog.photo_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-emerald-700 hover:text-emerald-800 underline"
                      >
                        เปิดรูปขนาดเต็ม ↗
                      </a>
                    )}
                  </div>
                  {detailLog.photo_url ? (
                    <a href={detailLog.photo_url} target="_blank" rel="noopener noreferrer" className="block">
                      <img
                        src={detailLog.photo_url}
                        alt={`หลักฐาน ${detailLog.item_id}`}
                        className="w-full max-h-80 object-contain rounded-xl border border-slate-200 bg-slate-50"
                      />
                    </a>
                  ) : (
                    <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                      ไม่มีรูปถ่ายแนบในรายการนี้
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
