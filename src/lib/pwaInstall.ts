export const ANDROID_PACKAGE_ID = 'app.vercel.apnanil.twa';
export const APK_DOWNLOAD_URL = '/download/apnanil.apk';
export const APK_DOWNLOAD_FILENAME = 'ApnaNil-GATE2027.apk';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface ApkAvailability {
  checking: boolean;
  available: boolean;
  sizeLabel: string | null;
}

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function formatApkBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

/**
 * Lightweight HEAD /download/apnanil.apk check to prevent dead 404 links
 * and surface live file size + package readiness.
 */
export async function checkAndroidApkAvailability(): Promise<ApkAvailability> {
  if (typeof window === 'undefined') {
    return { checking: true, available: false, sizeLabel: null };
  }

  try {
    const res = await fetch(APK_DOWNLOAD_URL, {
      method: 'HEAD',
      cache: 'no-store',
    });
    if (res.ok) {
      const lenHeader = res.headers.get('content-length');
      const bytes = lenHeader ? Number(lenHeader) : 0;
      const sizeLabel = bytes > 0 ? formatApkBytes(bytes) : null;
      return { checking: false, available: true, sizeLabel };
    }
  } catch {
    // Fallback to checking false without error
  }

  return { checking: false, available: false, sizeLabel: null };
}

export async function triggerPwaInstallPrompt(params: {
  deferredPrompt: BeforeInstallPromptEvent | null;
  onPromptUsed: () => void;
  onShowGuide: () => void;
}): Promise<void> {
  const { deferredPrompt, onPromptUsed, onShowGuide } = params;
  if (deferredPrompt) {
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    onPromptUsed();
    return;
  }
  onShowGuide();
}
