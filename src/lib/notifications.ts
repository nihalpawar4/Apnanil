'use client';

export type AppNotificationPermission =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

const OPTIN_KEY = 'apnanil_notifications_optin';

export function isNotificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermissionState(): AppNotificationPermission {
  if (!isNotificationsSupported()) return 'unsupported';
  return window.Notification.permission;
}

export function getNotificationOptInFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(OPTIN_KEY) === '1';
  } catch {
    return false;
  }
}

export function setNotificationOptInFlag(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OPTIN_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage failures
  }
}

export async function requestAppNotifications(): Promise<AppNotificationPermission> {
  if (!isNotificationsSupported()) return 'unsupported';
  try {
    const res = await window.Notification.requestPermission();
    setNotificationOptInFlag(res === 'granted');
    return res;
  } catch {
    return window.Notification.permission;
  }
}

export async function sendAppNotification(params: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}): Promise<boolean> {
  if (!isNotificationsSupported()) return false;
  if (window.Notification.permission !== 'granted') return false;

  const icon = '/icons/icon-192.png?v=3';
  const badge = '/icons/icon-192.png?v=3';
  const targetUrl = params.url || '/';

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(params.title, {
          body: params.body,
          icon,
          badge,
          tag: params.tag || 'apnanil-task',
          data: { url: targetUrl },
        });
        return true;
      }
    }
  } catch {
    // Fall back cleanly to Web Notification constructor below
  }

  try {
    const notif = new window.Notification(params.title, {
      body: params.body,
      icon,
      tag: params.tag || 'apnanil-task',
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus restrictions
      }
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
