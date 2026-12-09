import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const runtime = 'nodejs';

export async function GET() {
  const apkPath = path.join(process.cwd(), 'public', 'download', 'apnanil.apk');
  const available = fs.existsSync(apkPath);
  return NextResponse.json({
    available,
    url: available ? '/download/apnanil.apk' : null,
  });
}
