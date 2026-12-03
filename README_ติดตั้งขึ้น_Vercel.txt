คู่มือติดตั้งระบบยืม-คืนอุปกรณ์ (Next.js + Supabase + Resend บน Vercel)
====================================================================

1. เตรียมคีย์ที่ต้องใช้ (Environment Variables 5 ตัว):
   - NEXT_PUBLIC_SUPABASE_URL                = URL ของโปรเจกต์ Supabase
   - NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY = sb_publishable_... (จาก Project Settings -> API Keys)
   - SUPABASE_SECRET_KEY                     = sb_secret_... (จาก Project Settings -> API Keys)
   - RESEND_API_KEY                          = สมัครฟรีที่ https://resend.com แล้วกดสร้าง API Key
   - CRON_SECRET                             = ตั้งรหัสลับอะไรก็ได้ (เช่น my-cron-2026)

2. อัปโค้ดขึ้น GitHub:
   - แตกไฟล์ ZIP นี้ลงในโฟลเดอร์เครื่องของคุณ
   - เปิด Terminal / VS Code ในโฟลเดอร์นี้ แล้วรัน:
       git init
       git add .
       git commit -m "init cloud equipment system"
     แล้ว Push ขึ้น Repository บน GitHub ของคุณ

3. นำขึ้น Vercel (ฟรี + เปิดกล้อง Android/iOS ได้ 100%):
   - เข้า https://vercel.com ล็อกอินด้วย GitHub
   - กด "Add New... -> Project" -> เลือก Repository ที่เพิ่งสร้าง
   - ในหน้าตั้งค่า เปิดหัวข้อ "Environment Variables" แล้วใส่ค่าทั้ง 5 ตัวจากข้อ 1
   - กด "Deploy" รอ ~1-2 นาที จะได้ลิงก์ https://xxxx.vercel.app พร้อมใช้งานจริงทันที!

หมายเหตุ:
- ระบบ Cron Job ใน vercel.json จะรันตรวจจับอุปกรณ์เกินกำหนดคืนและส่งอีเมลอัตโนมัติทุกเช้าเวลา 08:00 น. (01:00 UTC)
- เข้าหน้าเจ้าหน้าที่ได้ที่ https://xxxx.vercel.app/admin (ล็อกอินด้วยอีเมลแอดมินที่สร้างไว้ใน Supabase Auth)
