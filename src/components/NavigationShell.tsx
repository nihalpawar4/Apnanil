'use client';

import React from 'react';
import {
  Home,
  MessageSquare,
  ClipboardCheck,
  BookOpenCheck,
  Archive,
  Settings,
  LucideIcon,
} from 'lucide-react';
import { AppTab } from '@/types';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { ApnaNilLogo } from './ApnaNilLogo';

interface NavigationShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenSettings: () => void;
  onOpenAvatarPicker: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'tests', label: 'Tests', icon: ClipboardCheck },
  { id: 'pyqs', label: 'PYQs', icon: BookOpenCheck },
  { id: 'ai', label: 'AI', icon: MessageSquare },
  { id: 'vault', label: 'Vault', icon: Archive },
];

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeTab,
  onSelectTab,
  onOpenSettings,
  onOpenAvatarPicker,
}) => {
  const keyboardOpen = useKeyboardOpen();

  return (
    <>
      <aside
        aria-label="Primary Workspace Rail"
        className="hidden md:flex fixed left-0 top-0 bottom-0 w-[84px] z-30 flex-col items-center justify-between py-5 glass-card !rounded-none !border-l-0 !border-t-0 !border-b-0"
      >
        <button
          type="button"
          onClick={onOpenAvatarPicker}
          aria-label="Customize avatar"
          className="ui-press"
        >
          <ApnaNilLogo size={40} />
        </button>

        <nav className="flex flex-col items-center gap-2 w-full px-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full py-2.5 rounded-[18px] flex flex-col items-center justify-center gap-1 transition-all ui-press ${
                  active
                    ? 'bg-blue-500/[0.12] dark:bg-[#2997FF]/[0.18] text-[#2563EB] dark:text-[#2997FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#4E5468] dark:text-[#A1A1A6] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.2 : 1.75} />
                <span className="text-[10.5px] font-semibold tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="App Settings"
          className="w-11 h-11 rounded-full glass-inset hover:opacity-90 flex items-center justify-center text-[#4E5468] dark:text-[#A1A1A6] transition-colors ui-press"
        >
          <Settings className="w-[18px] h-[18px]" strokeWidth={1.75} />
        </button>
      </aside>

      <nav
        aria-label="Mobile Navigation"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity duration-150 ${
          keyboardOpen ? 'hidden pointer-events-none' : ''
        }`}
      >
        <div className="max-w-[440px] mx-auto glass-pill rounded-[30px] px-2 py-2 grid grid-cols-5 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-[22px] transition-all ui-press ${
                  active
                    ? 'bg-blue-500/[0.12] dark:bg-[#2997FF]/[0.18] text-[#2563EB] dark:text-[#2997FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <Icon
                  className={`w-[18px] h-[18px] mb-0.5 ${
                    active ? 'text-[#2563EB] dark:text-[#2997FF] drop-shadow-[0_0_8px_rgba(37,99,235,0.28)] dark:drop-shadow-[0_0_8px_rgba(41,151,255,0.4)]' : ''
                  }`}
                  strokeWidth={active ? 2.2 : 1.75}
                />
                <span className="text-[10.5px] font-semibold tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
