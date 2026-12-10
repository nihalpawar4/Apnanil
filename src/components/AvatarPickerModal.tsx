'use client';

import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Upload, Check, Sparkles } from 'lucide-react';
import {
  CURATED_AVATARS,
  compressAvatarImageFile,
} from '@/lib/avatars';
import { ApnaNilAvatar } from './ApnaNilAvatar';
import { UserProfile } from '@/types';

interface AvatarPickerModalProps {
  open: boolean;
  profile: UserProfile;
  googlePhotoUrl?: string | null;
  onClose: () => void;
  onSaveProfile: (next: UserProfile) => void;
}

export const AvatarPickerModal: React.FC<AvatarPickerModalProps> = ({
  open,
  profile,
  googlePhotoUrl,
  onClose,
  onSaveProfile,
}) => {
  const [target, setTarget] = useState<'mentor' | 'user'>('mentor');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const currentUrl =
    target === 'mentor'
      ? profile.avatarUrl || 'monogram:AN'
      : profile.userPhotoUrl || googlePhotoUrl || 'monogram:AN';

  const applySelection = (url: string) => {
    setError(null);
    if (target === 'mentor') {
      onSaveProfile({ ...profile, avatarUrl: url });
    } else {
      onSaveProfile({ ...profile, userPhotoUrl: url });
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const compressed = await compressAvatarImageFile(file);
      applySelection(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const initials = (profile.displayName || 'AN')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] glass-sheet rounded-t-[30px] sm:rounded-[28px] p-5 pb-7 shadow-floating space-y-4 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <ApnaNilAvatar
                  src={currentUrl}
                  fallbackLabel={target === 'mentor' ? 'AN' : initials}
                  size={44}
                />
                <div>
                  <h3 className="text-[17px] font-bold text-[#0E0E12]">
                    Customize Avatars
                  </h3>
                  <p className="text-[11.5px] text-[#84889C]">
                    Syncs to Firestore profile across devices
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close avatar picker"
                className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Switcher */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-full bg-[#F4F5FA]">
              <button
                type="button"
                onClick={() => setTarget('mentor')}
                className={`h-9 rounded-full text-[12px] font-bold transition-colors ${
                  target === 'mentor'
                    ? 'bg-white text-[#0E0E12] shadow-sm'
                    : 'text-[#84889C]'
                }`}
              >
                ApnaNil AI Avatar
              </button>
              <button
                type="button"
                onClick={() => setTarget('user')}
                className={`h-9 rounded-full text-[12px] font-bold transition-colors ${
                  target === 'user'
                    ? 'bg-white text-[#0E0E12] shadow-sm'
                    : 'text-[#84889C]'
                }`}
              >
                My Profile Photo
              </button>
            </div>

            {error && (
              <p className="rounded-[14px] bg-[#FCECF4] px-3 py-2 text-[12px] text-[#9F1764] font-medium">
                {error}
              </p>
            )}

            {/* Custom Photo Upload (< 60 KB compressed WebP/JPEG) */}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleUpload}
              className="hidden"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="flex-1 h-11 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
              >
                <Upload className="w-4 h-4" />
                {uploading ? 'Compressing (256×256)...' : 'Upload Photo'}
              </button>

              {target === 'user' && googlePhotoUrl && (
                <button
                  type="button"
                  onClick={() => applySelection(googlePhotoUrl)}
                  className="h-11 px-3.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[12px] font-bold shrink-0"
                >
                  Google Photo
                </button>
              )}
            </div>

            {/* 4x2 Curated Avatar Gallery */}
            <div>
              <p className="text-[11.5px] font-semibold text-[#84889C] mb-2 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-[#3A42F8]" />
                Curated Editorial Avatars (4×2)
              </p>
              <div className="grid grid-cols-4 gap-2.5">
                {CURATED_AVATARS.map((av) => {
                  const selected = currentUrl === av.url;
                  return (
                    <button
                      key={av.id}
                      type="button"
                      onClick={() => applySelection(av.url)}
                      className={`p-2 rounded-[18px] border flex flex-col items-center gap-1.5 transition-all ${
                        selected
                          ? 'bg-[#ECECFD]/60 border-[#3A42F8] ring-1 ring-[#3A42F8]'
                          : 'bg-[#F4F5FA]/70 border-black/[0.04] hover:bg-[#ECECFD]/40'
                      }`}
                    >
                      <div className="relative">
                        <ApnaNilAvatar
                          src={av.url}
                          fallbackLabel={target === 'user' ? initials : 'AN'}
                          size={44}
                        />
                        {selected && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#3A42F8] text-white flex items-center justify-center">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <span className="text-[10.5px] font-bold text-[#0E0E12] truncate max-w-full">
                        {av.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full h-11 rounded-full bg-[#F4F5FA] text-[#0E0E12] text-[13px] font-semibold"
            >
              Done
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
