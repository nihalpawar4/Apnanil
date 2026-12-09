export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

export async function triggerApkOrPwaInstall(params: {
  deferredPrompt: BeforeInstallPromptEvent | null;
  onPromptUsed: () => void;
  onShowGuide: () => void;
}): Promise<void> {
  const { deferredPrompt, onPromptUsed, onShowGuide } = params;

  try {
    const res = await fetch('/api/apk-status');
    if (res.ok) {
      const data = (await res.json()) as { available?: boolean; url?: string };
      if (data.available && data.url) {
        const a = document.createElement('a');
        a.href = data.url;
        a.download = 'apnanil.apk';
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
    }
  } catch {
    // Fall back to PWA install cleanly
  }

  if (deferredPrompt) {
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    onPromptUsed();
    return;
  }

  onShowGuide();
}
