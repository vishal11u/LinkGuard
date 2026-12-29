import { useEffect, useRef, useState } from 'react';

// Crisp offline SVG pixel-matrix digits (5×7 bitmap), fresh 2027 shield mark,
// pixel warning shield, and vibrant multi-color checkerboard accent strip.

const PIXEL_DIGITS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
};

interface PixelScoreProps {
  value: number;
  paused?: boolean;
  pixelSize?: number;
  color?: string;
  className?: string;
  animate?: boolean;
  durationMs?: number;
}

export function PixelScore({
  value,
  paused = false,
  pixelSize = 6,
  color = 'currentColor',
  className = '',
  animate = true,
  durationMs = 520,
}: PixelScoreProps) {
  const target = Math.max(0, Math.min(100, Math.round(value)));
  const [displayValue, setDisplayValue] = useState<number>(target);
  const currentRef = useRef<number>(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (paused) {
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const startVal = currentRef.current;
    if (!animate || prefersReducedMotion || startVal === target) {
      currentRef.current = target;
      setDisplayValue(target);
      return;
    }

    // Scale duration slightly by distance so small deltas feel snappy
    const delta = Math.abs(target - startVal);
    const effectiveDuration = Math.max(220, Math.min(durationMs, 180 + delta * 5.2));
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / effectiveDuration);
      const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      const next = Math.round(startVal + (target - startVal) * eased);

      if (next !== currentRef.current) {
        currentRef.current = next;
        setDisplayValue(next);
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplayValue(target);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target, paused, animate, durationMs]);

  const shown = paused ? 0 : displayValue;
  const text = paused ? '--' : shown < 10 ? `0${shown}` : String(shown);
  const chars = text.split('');
  const digitCols = 5;
  const digitRows = 7;
  const gapCols = 1;
  const totalCols = chars.length * digitCols + (chars.length - 1) * gapCols;
  const width = totalCols * pixelSize;
  const height = digitRows * pixelSize;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${totalCols} ${digitRows}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={paused ? 'Score paused' : `Risk score ${target} out of 100`}
      className={className}
    >
      {chars.map((ch, charIdx) => {
        const grid = PIXEL_DIGITS[ch] ?? PIXEL_DIGITS['-'];
        const offsetX = charIdx * (digitCols + gapCols);
        return grid.flatMap((row, r) =>
          row.split('').map((cell, c) =>
            cell === '1' ? (
              <rect
                key={`${charIdx}-${r}-${c}`}
                x={offsetX + c}
                y={r}
                width={0.94}
                height={0.94}
                rx={0.14}
                fill={color}
                style={{ transition: 'fill 260ms ease' }}
              />
            ) : null
          )
        );
      })}
    </svg>
  );
}

const SHIELD_MARK_GRID = [
  '001111111100',
  '011222222110',
  '122222222221',
  '122222232221',
  '122222332221',
  '122323322221',
  '122333222221',
  '122232222221',
  '012222222210',
  '001222222100',
  '000112211000',
  '000001100000',
];

export function PixelShieldMark({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
    >
      {SHIELD_MARK_GRID.flatMap((row, r) =>
        row.split('').map((cell, c) => {
          if (cell === '0') return null;
          const fill = cell === '1' ? '#0F172A' : cell === '2' ? '#0EA5E9' : '#BEF264';
          return <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill={fill} />;
        })
      )}
    </svg>
  );
}

const WARNING_SHIELD_GRID = [
  '0001111111000',
  '0112222222110',
  '1222222222221',
  '1222211122221',
  '1222211122221',
  '1222211122221',
  '1222211122221',
  '1222222222221',
  '0122211122210',
  '0122211122210',
  '0012222222100',
  '0001122211000',
  '0000011100000',
];

export function PixelShieldAlert({ size = 48, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 13 13"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
    >
      {WARNING_SHIELD_GRID.flatMap((row, r) =>
        row.split('').map((cell, c) => {
          if (cell === '0') return null;
          return (
            <rect
              key={`${r}-${c}`}
              x={c}
              y={r}
              width={1}
              height={1}
              fill={cell === '1' ? '#0F172A' : '#FFFFFF'}
            />
          );
        })
      )}
    </svg>
  );
}

const FRESH_2027_COLORS = ['#0EA5E9', '#10B981', '#6366F1', '#F43F5E', '#BEF264', '#0F172A'];

export function PixelAccentStrip({
  height = 8,
  animated = false,
}: {
  height?: number;
  animated?: boolean;
}) {
  const rowA = [0, 1, 2, 3, 4, 5, 0, 2, 1, 4, 3, 5];
  const rowB = [5, 4, 0, 2, 3, 1, 4, 5, 2, 0, 1, 3];
  const cols = animated ? 192 : 96;

  return (
    <div
      className="w-full shrink-0 border-t border-slate-900/15 dark:border-white/15 overflow-hidden"
      style={{ height }}
      aria-hidden="true"
    >
      <div className={animated ? 'lg-strip-animated h-full' : 'w-full h-full'}>
        <svg
          width="100%"
          height={height}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          viewBox={`0 0 ${cols} 2`}
          className="block"
        >
          {Array.from({ length: cols }).map((_, i) => (
            <g key={i}>
              <rect
                x={i}
                y={0}
                width={1}
                height={1}
                fill={FRESH_2027_COLORS[rowA[i % rowA.length]]}
              />
              <rect
                x={i}
                y={1}
                width={1}
                height={1}
                fill={FRESH_2027_COLORS[rowB[i % rowB.length]]}
              />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
