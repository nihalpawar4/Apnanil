'use client';

import { useState, useEffect } from 'react';

/**
 * Detects virtual keyboard presence on Android Chrome / TWA (interactiveWidget=resizes-content
 * or resizes-visual) and iOS Safari using visualViewport geometry plus touch focus fallback.
 */
export function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let baseInnerHeight = window.innerHeight;
    const isTouchDevice =
      'ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0;

    const isTextInputElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      if (el.tagName === 'TEXTAREA') return true;
      if (el.tagName === 'INPUT') {
        const t = (el as HTMLInputElement).type?.toLowerCase() || 'text';
        return ![
          'button',
          'submit',
          'reset',
          'checkbox',
          'radio',
          'file',
          'range',
          'color',
          'hidden',
        ].includes(t);
      }
      return false;
    };

    let inputFocused = isTextInputElement(document.activeElement);

    const checkKeyboard = () => {
      const vv = window.visualViewport;
      const curInner = window.innerHeight;

      // Track baseline viewport height when keyboard is closed
      if (!inputFocused && curInner > baseInnerHeight) {
        baseInnerHeight = curInner;
      }

      const vvHeight = vv ? vv.height : curInner;
      const dropFromCurrentInner = curInner - vvHeight;
      const dropFromBase = baseInnerHeight - vvHeight;

      if (dropFromCurrentInner > 140 || dropFromBase > 140) {
        setKeyboardOpen(true);
        return;
      }

      if (isTouchDevice && inputFocused) {
        setKeyboardOpen(true);
        return;
      }

      setKeyboardOpen(false);
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isTextInputElement(e.target)) {
        inputFocused = true;
        checkKeyboard();
      }
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        inputFocused = isTextInputElement(document.activeElement);
        checkKeyboard();
      }, 90);
    };

    const onOrientationChange = () => {
      window.setTimeout(() => {
        baseInnerHeight = window.innerHeight;
        checkKeyboard();
      }, 220);
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', checkKeyboard);
    window.addEventListener('resize', checkKeyboard);
    window.addEventListener('orientationchange', onOrientationChange);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);

    return () => {
      vv?.removeEventListener('resize', checkKeyboard);
      window.removeEventListener('resize', checkKeyboard);
      window.removeEventListener('orientationchange', onOrientationChange);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  return keyboardOpen;
}
