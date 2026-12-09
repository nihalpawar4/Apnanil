import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_PACKAGE_ID,
  APK_DOWNLOAD_FILENAME,
  APK_DOWNLOAD_URL,
} from '@/lib/pwaInstall';

export const runtime = 'nodejs';

export async function GET() {
  const apkPath = path.join(process.cwd(), 'public', 'download', 'apnanil.apk');
  try {
    if (fs.existsSync(apkPath)) {
      const stat = fs.statSync(apkPath);
      return NextResponse.json({
        available: true,
        packageId: ANDROID_PACKAGE_ID,
        url: APK_DOWNLOAD_URL,
        filename: APK_DOWNLOAD_FILENAME,
        bytes: stat.size,
      });
    }
  } catch {
    // Fallback cleanly if filesystem check fails
  }

  return NextResponse.json({
    available: false,
    packageId: ANDROID_PACKAGE_ID,
    url: null,
  });
}
