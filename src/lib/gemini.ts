export interface GeminiCallOptions {
  prompt: string;
  systemInstruction?: string;
  imageBase64?: string;
  imageMimeType?: string;
  jsonMode?: boolean;
}

export interface GeminiResult {
  ok: boolean;
  text: string;
  error?: string;
  missingKey?: boolean;
}

export async function callGemini(opts: GeminiCallOptions): Promise<GeminiResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      text: '',
      missingKey: true,
      error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Environment Variables ของ Vercel',
    };
  }

  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: opts.prompt }];
  if (opts.imageBase64) {
    const cleanBase64 = opts.imageBase64.includes(',')
      ? opts.imageBase64.split(',')[1]
      : opts.imageBase64;
    parts.push({
      inline_data: {
        mime_type: opts.imageMimeType || 'image/jpeg',
        data: cleanBase64,
      },
    });
  }

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: opts.jsonMode ? 0.1 : 0.3,
      ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  if (opts.systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: opts.systemInstruction }],
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 22000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Gemini API error (${res.status})`;
      return { ok: false, text: '', error: msg };
    }

    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('')
        .trim() || '';

    if (!text) {
      return { ok: false, text: '', error: 'AI ไม่ได้ส่งข้อความตอบกลับ' };
    }
    return { ok: true, text };
  } catch (err: any) {
    const msg =
      err?.name === 'AbortError'
        ? 'การเชื่อมต่อ AI หมดเวลา กรุณาลองใหม่'
        : err?.message || 'เชื่อมต่อ Gemini API ไม่สำเร็จ';
    return { ok: false, text: '', error: msg };
  } finally {
    clearTimeout(timeout);
  }
}

export function safeParseJson<T>(raw: string): T | null {
  try {
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}
