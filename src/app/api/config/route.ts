import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = supabaseAdmin();
    const { data } = await db
      .from('app_settings')
      .select('value')
      .eq('key', 'require_driver_login')
      .maybeSingle();

    return NextResponse.json({
      ok: true,
      requireDriverLogin: data?.value === 'true',
    });
  } catch {
    return NextResponse.json({ ok: true, requireDriverLogin: false });
  }
}
