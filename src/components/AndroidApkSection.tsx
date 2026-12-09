'use client';

import React, { useEffect, useState } from 'react';
import { Download, Smartphone, CheckCircle2, Clock } from 'lucide-react';
import {
  ANDROID_PACKAGE_ID,
  APK_DOWNLOAD_FILENAME,
  APK_DOWNLOAD_URL,
  ApkAvailability,
  BeforeInstallPromptEvent,
  checkAndroidApkAvailability,
  triggerPwaInstallPrompt,
} from '@/lib/pwaInstall';

interface AndroidApkSectionProps {
  deferredPrompt: BeforeInstallPromptEvent | null;
  onPromptUsed: () => void;
  onShowGuide: () => void;
  showSecondaryPwaButton?: boolean;
}

export const AndroidApkSection: React.FC<AndroidApkSectionProps> = ({
  deferredPrompt,
  onPromptUsed,
  onShowGuide,
  showSecondaryPwaButton = true,
}) => {
  const [apkStatus, setApkStatus] = useState<ApkAvailability>({
    checking: true,
    available: false,
    sizeLabel: null,
  });
  const [downloadToast, setDownloadToast] = useState(false);

  useEffect(() => {
    let active = true;
    checkAndroidApkAvailability().then((status) => {
      if (active) setApkStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadClick = () => {
    setDownloadToast(true);
    window.setTimeout(() => setDownloadToast(false), 3200);
  };

  return (
    <div className="space-y-2.5 max-w-full min-w-0">
      {/* Status / Readiness Pill */}
      <div className="flex items-center justify-center">
        {apkStatus.available ? (
          <span className="px-3 py-1 rounded-full bg-[#E7F8EE] text-[#177A48] text-[11px] font-bold inline-flex items-center gap-1.5 text-center max-w-full flex-wrap justify-center">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Android APK Ready{apkStatus.sizeLabel ? ` (${apkStatus.sizeLabel})` : ''} ·{' '}
              {ANDROID_PACKAGE_ID}
            </span>
          </span>
        ) : (
          <span className="px-3 py-1 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11px] font-bold inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {apkStatus.checking ? 'Checking APK...' : 'APK Build Pending'}
            </span>
          </span>
        )}
      </div>

      {downloadToast && (
        <div className="rounded-[14px] bg-[#E7F8EE] border border-[#177A48]/20 px-3 py-2 text-[12px] font-bold text-[#177A48] text-center">
          Downloading ApnaNil APK...
        </div>
      )}

      {apkStatus.available ? (
        <>
          <a
            href={APK_DOWNLOAD_URL}
            download={APK_DOWNLOAD_FILENAME}
            onClick={handleDownloadClick}
            className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
          >
            <Download className="w-4 h-4 shrink-0" />
            Download Android APK
          </a>

          <p className="text-[11px] text-[#84889C] text-center leading-snug px-1">
            Open the downloaded APK and allow &lsquo;Install from this source&rsquo; if prompted
          </p>

          {showSecondaryPwaButton && (
            <button
              type="button"
              onClick={() =>
                triggerPwaInstallPrompt({
                  deferredPrompt,
                  onPromptUsed,
                  onShowGuide,
                })
              }
              className="w-full h-10 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#0E0E12] text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5 text-[#3A42F8] shrink-0" />
              Install Web App (PWA)
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() =>
            triggerPwaInstallPrompt({
              deferredPrompt,
              onPromptUsed,
              onShowGuide,
            })
          }
          className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          Install Web App (Add to Home Screen)
        </button>
      )}
    </div>
  );
};
