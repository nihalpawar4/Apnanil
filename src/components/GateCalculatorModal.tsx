'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Delete } from 'lucide-react';

interface GateCalculatorModalProps {
  open: boolean;
  onClose: () => void;
}

export const GateCalculatorModal: React.FC<GateCalculatorModalProps> = ({
  open,
  onClose,
}) => {
  const [display, setDisplay] = useState('0');
  const [expr, setExpr] = useState('');
  const [memory, setMemory] = useState(0);
  const [isDeg, setIsDeg] = useState(true);
  const [pendingPow, setPendingPow] = useState<number | null>(null);
  const [pendingOp, setPendingOp] = useState<{ left: number; op: string } | null>(
    null
  );

  const val = Number(display) || 0;
  const toRad = (v: number) => (isDeg ? (v * Math.PI) / 180 : v);
  const fromRad = (v: number) => (isDeg ? (v * 180) / Math.PI : v);

  const formatNum = (n: number) => {
    if (!Number.isFinite(n)) return 'Error';
    const rounded = Math.round(n * 1e10) / 1e10;
    return String(rounded).slice(0, 14);
  };

  const applyUnary = (fn: string) => {
    let res = val;
    if (fn === 'sin') res = Math.sin(toRad(val));
    else if (fn === 'cos') res = Math.cos(toRad(val));
    else if (fn === 'tan') res = Math.tan(toRad(val));
    else if (fn === 'asin') res = fromRad(Math.asin(val));
    else if (fn === 'acos') res = fromRad(Math.acos(val));
    else if (fn === 'atan') res = fromRad(Math.atan(val));
    else if (fn === 'log') res = Math.log10(val);
    else if (fn === 'ln') res = Math.log(val);
    else if (fn === '10x') res = Math.pow(10, val);
    else if (fn === 'ex') res = Math.exp(val);
    else if (fn === 'sqrt') res = Math.sqrt(val);
    else if (fn === 'x2') res = val * val;
    else if (fn === 'inv') res = val === 0 ? Infinity : 1 / val;
    else if (fn === 'neg') res = -val;
    else if (fn === 'fact') {
      const n = Math.floor(val);
      if (n < 0 || n > 170) res = Infinity;
      else {
        let f = 1;
        for (let i = 2; i <= n; i++) f *= i;
        res = f;
      }
    }
    setExpr(`${fn}(${display})`);
    setDisplay(formatNum(res));
  };

  const appendDigit = (d: string) => {
    if (display === '0' || display === 'Error') {
      setDisplay(d === '.' ? '0.' : d);
    } else if (d === '.' && display.includes('.')) {
      return;
    } else if (display.length < 14) {
      setDisplay(display + d);
    }
  };

  const handleBinaryOp = (op: string) => {
    if (op === '^') {
      setPendingPow(val);
      setExpr(`${display} ^`);
      setDisplay('0');
      return;
    }
    if (pendingOp) {
      const computed = computeOp(pendingOp.left, val, pendingOp.op);
      setPendingOp({ left: computed, op });
      setExpr(`${formatNum(computed)} ${op}`);
      setDisplay('0');
    } else {
      setPendingOp({ left: val, op });
      setExpr(`${display} ${op}`);
      setDisplay('0');
    }
  };

  const computeOp = (a: number, b: number, op: string): number => {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return b === 0 ? Infinity : a / b;
    return b;
  };

  const handleEquals = () => {
    if (pendingPow !== null) {
      const res = Math.pow(pendingPow, val);
      setExpr(`${pendingPow} ^ ${display}`);
      setDisplay(formatNum(res));
      setPendingPow(null);
      return;
    }
    if (pendingOp) {
      const res = computeOp(pendingOp.left, val, pendingOp.op);
      setExpr(`${pendingOp.left} ${pendingOp.op} ${display} =`);
      setDisplay(formatNum(res));
      setPendingOp(null);
    }
  };

  const handleClear = () => {
    setDisplay('0');
    setExpr('');
    setPendingOp(null);
    setPendingPow(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/40 dark:bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-3"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[390px] glass-card dark:bg-[#0D0D10]/95 rounded-[28px] p-4 shadow-floating border border-black/[0.06] dark:border-white/[0.12]"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                  GATE Scientific Calculator
                </span>
                <button
                  type="button"
                  onClick={() => setIsDeg(!isDeg)}
                  className="px-2 py-0.5 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF] text-[11px] font-bold"
                >
                  {isDeg ? 'DEG' : 'RAD'}
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close calculator"
                className="w-8 h-8 rounded-full glass-inset text-[#0E0E12] dark:text-[#F5F5F7] flex items-center justify-center ui-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Display */}
            <div className="rounded-[18px] glass-inset p-3 text-right mb-3">
              <p className="text-[11px] text-[#84889C] dark:text-[#A1A6BE] h-4 truncate tabular-nums">
                {expr}
              </p>
              <p className="text-[24px] font-extrabold text-[#0E0E12] dark:text-[#F4F5FA] tabular-nums truncate">
                {display}
              </p>
            </div>

            {/* Memory Strip */}
            <div className="grid grid-cols-5 gap-1.5 mb-2">
              {[
                { label: 'MC', fn: () => setMemory(0) },
                { label: 'MR', fn: () => setDisplay(formatNum(memory)) },
                { label: 'M+', fn: () => setMemory((m) => m + val) },
                { label: 'M-', fn: () => setMemory((m) => m - val) },
                { label: 'C', fn: handleClear },
              ].map((b) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={b.fn}
                  className={`h-8 rounded-[10px] text-[11.5px] font-bold ${
                    b.label === 'C'
                      ? 'bg-rose-500/15 dark:bg-rose-500/20 text-[#9F1764] dark:text-rose-300'
                      : 'glass-inset text-[#0E0E12] dark:text-[#F5F5F7]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            {/* Scientific Functions */}
            <div className="grid grid-cols-5 gap-1.5 mb-2">
              {[
                { label: 'sin', fn: () => applyUnary('sin') },
                { label: 'cos', fn: () => applyUnary('cos') },
                { label: 'tan', fn: () => applyUnary('tan') },
                { label: 'log', fn: () => applyUnary('log') },
                { label: 'ln', fn: () => applyUnary('ln') },
                { label: 'asin', fn: () => applyUnary('asin') },
                { label: 'acos', fn: () => applyUnary('acos') },
                { label: 'atan', fn: () => applyUnary('atan') },
                { label: '10^x', fn: () => applyUnary('10x') },
                { label: 'e^x', fn: () => applyUnary('ex') },
                { label: 'x^y', fn: () => handleBinaryOp('^') },
                { label: 'x^2', fn: () => applyUnary('x2') },
                { label: 'sqrt', fn: () => applyUnary('sqrt') },
                { label: '1/x', fn: () => applyUnary('inv') },
                { label: 'n!', fn: () => applyUnary('fact') },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={btn.fn}
                  className="h-9 rounded-[11px] bg-blue-500/10 dark:bg-white/[0.07] hover:bg-blue-500/20 dark:hover:bg-white/[0.12] text-[11.5px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]"
                >
                  {btn.label}
                </button>
              ))}
            </div>

            {/* Numeric Pad */}
            <div className="grid grid-cols-4 gap-1.5">
              {['7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendDigit(d)}
                  className="h-10 rounded-[12px] glass-inset font-bold text-[#0E0E12] dark:text-[#F5F5F7] text-[15px]"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleBinaryOp('/')}
                className="h-10 rounded-[12px] bg-blue-500/12 dark:bg-[#2997FF]/18 font-bold text-[#3A42F8] dark:text-[#2997FF]"
              >
                ÷
              </button>

              {['4', '5', '6'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendDigit(d)}
                  className="h-10 rounded-[12px] glass-inset font-bold text-[#0E0E12] dark:text-[#F5F5F7] text-[15px]"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleBinaryOp('*')}
                className="h-10 rounded-[12px] bg-blue-500/12 dark:bg-[#2997FF]/18 font-bold text-[#3A42F8] dark:text-[#2997FF]"
              >
                ×
              </button>

              {['1', '2', '3'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendDigit(d)}
                  className="h-10 rounded-[12px] glass-inset font-bold text-[#0E0E12] dark:text-[#F5F5F7] text-[15px]"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleBinaryOp('-')}
                className="h-10 rounded-[12px] bg-blue-500/12 dark:bg-[#2997FF]/18 font-bold text-[#3A42F8] dark:text-[#2997FF]"
              >
                −
              </button>

              <button
                type="button"
                onClick={() => appendDigit('0')}
                className="h-10 rounded-[12px] glass-inset font-bold text-[#0E0E12] dark:text-[#F5F5F7] text-[15px]"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => appendDigit('.')}
                className="h-10 rounded-[12px] glass-inset font-bold text-[#0E0E12] dark:text-[#F5F5F7] text-[15px]"
              >
                .
              </button>
              <button
                type="button"
                onClick={() => applyUnary('neg')}
                className="h-10 rounded-[12px] glass-inset font-bold text-[#0E0E12] dark:text-[#F5F5F7] text-[13px]"
              >
                +/−
              </button>
              <button
                type="button"
                onClick={() => handleBinaryOp('+')}
                className="h-10 rounded-[12px] bg-blue-500/12 dark:bg-[#2997FF]/18 font-bold text-[#3A42F8] dark:text-[#2997FF]"
              >
                +
              </button>

              <button
                type="button"
                onClick={() => setDisplay(formatNum(Math.PI))}
                className="h-10 rounded-[12px] glass-inset font-semibold text-[13px] text-[#0E0E12] dark:text-[#F5F5F7]"
              >
                π
              </button>
              <button
                type="button"
                onClick={() => setDisplay(formatNum(Math.E))}
                className="h-10 rounded-[12px] glass-inset font-semibold text-[13px] text-[#0E0E12] dark:text-[#F5F5F7]"
              >
                e
              </button>
              <button
                type="button"
                onClick={() =>
                  setDisplay(display.length > 1 ? display.slice(0, -1) : '0')
                }
                aria-label="Backspace"
                className="h-10 rounded-[12px] glass-inset flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7]"
              >
                <Delete className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleEquals}
                className="h-10 rounded-[12px] bg-[#0B0B0F] dark:bg-[#F5F5F7] text-white dark:text-[#000000] font-bold text-[16px] ui-press"
              >
                =
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
