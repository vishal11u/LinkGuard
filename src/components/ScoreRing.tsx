import { RiskLevel } from '../types/linkguard';

interface ScoreRingProps {
  score: number;
  level: RiskLevel;
  paused?: boolean;
  size?: number;
}

export function ScoreRing({ score, level, paused = false, size = 104 }: ScoreRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = paused ? circumference : circumference * (1 - clamped / 100);

  const strokeColor = paused
    ? 'stroke-slate-400 dark:stroke-slate-500'
    : level === 'high'
    ? 'stroke-red-600 dark:stroke-red-500'
    : level === 'caution'
    ? 'stroke-amber-500 dark:stroke-amber-400'
    : 'stroke-emerald-600 dark:stroke-emerald-500';

  const numberColor = paused
    ? 'text-slate-500 dark:text-slate-400'
    : level === 'high'
    ? 'text-red-600 dark:text-red-400'
    : level === 'caution'
    ? 'text-amber-600 dark:text-amber-400'
    : 'text-emerald-600 dark:text-emerald-400';

  return (
    <div
      className="relative flex shrink-0 items-center justify-center lg-ring-enter"
      style={{ width: size, height: size }}
      aria-label={`Risk score ${paused ? 'paused' : `${clamped} out of 100`}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={`${strokeColor} transition-[stroke-dashoffset,stroke] duration-300 ease-out`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`font-mono text-2xl font-semibold tracking-tight tabular-nums ${numberColor}`}>
          {paused ? '--' : clamped}
        </span>
        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
          {paused ? 'Paused' : 'of 100'}
        </span>
      </div>
    </div>
  );
}
