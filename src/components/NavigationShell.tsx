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
        className="hidden md:flex fixed left-0 top-0 bottom-0 w-[84px] z-30 flex-col items-center justify-between py-5 bg-white/85 backdrop-blur-md border-r border-black/[0.05]"
      >
        <button
          type="button"
          onClick={onOpenAvatarPicker}
          aria-label="Customize avatar"
          className="active:scale-95 transition-transform"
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
                className={`w-full py-2.5 rounded-[18px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'bg-[#0B0B0F] text-white'
                    : 'text-[#84889C] hover:bg-[#F4F5FA] hover:text-[#0E0E12]'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.1 : 1.75} />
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
          className="w-11 h-11 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] flex items-center justify-center text-[#2B2D38] transition-colors"
        >
          <Settings className="w-[18px] h-[18px]" strokeWidth={1.75} />
        </button>
      </aside>

      <nav
        aria-label="Mobile Navigation"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 px-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))] transition-opacity duration-150 ${
          keyboardOpen ? 'hidden pointer-events-none' : ''
        }`}
      >
        <div className="max-w-[460px] mx-auto bg-white/95 backdrop-blur-md border border-black/[0.05] shadow-floating rounded-[24px] px-1.5 py-1.5 grid grid-cols-5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center justify-center py-1.5 rounded-[16px] transition-colors ${
                  active
                    ? 'bg-[#F4F5FA] text-[#0E0E12]'
                    : 'text-[#84889C] hover:text-[#2B2D38]'
                }`}
              >
                <Icon
                  className={`w-[18px] h-[18px] mb-0.5 ${
                    active ? 'text-[#3A42F8]' : ''
                  }`}
                  strokeWidth={active ? 2.1 : 1.75}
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
