import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const runtime = 'nodejs';

export async function GET() {
  const dir = path.join(process.cwd(), 'public', 'download');
  try {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir);
      const exactLower = files.find((f) => f === 'apnanil.apk');
      const exactTitle = files.find((f) => f === 'ApnaNil.apk');
      const anyApk = files.find((f) => f.toLowerCase().endsWith('.apk'));
      const matched = exactLower || exactTitle || anyApk;
      if (matched) {
        return NextResponse.json({
          available: true,
          url: `/download/${matched}`,
        });
      }
    }
  } catch {
    // Fallback cleanly if filesystem read fails
  }
  return NextResponse.json({
    available: false,
    url: null,
  });
}
