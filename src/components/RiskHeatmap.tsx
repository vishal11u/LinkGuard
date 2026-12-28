import { useState } from 'react';
import {
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { HeatmapBucket, SHORT_SLOT_LABELS } from '../engine/riskHistory';

interface RiskHeatmapProps {
  data: HeatmapBucket[];
  liveScore?: number;
  darkMode?: boolean;
  filterRiskOnly?: boolean;
  onFilterChange?: (riskOnly: boolean) => void;
}

function getHeatColor(score: number, scans: number, darkMode: boolean): string {
  if (scans === 0) return darkMode ? '#1E293B' : '#E2E8F0';
  if (score >= 70) return '#F43F5E'; // Vivid Coral — High Risk
  if (score >= 50) return '#FB923C'; // Warm Orange — Elevated
  if (score >= 30) return '#FBBF24'; // Bright Amber — Caution
  if (score >= 15) return '#34D399'; // Fresh Mint — Low Risk
  return '#10B981'; // Emerald — Safe
}

interface CustomCellProps {
  cx?: number;
  cy?: number;
  payload?: HeatmapBucket;
  dimmed?: boolean;
  darkMode?: boolean;
}

function HeatmapCellShape({ cx = 0, cy = 0, payload, dimmed = false, darkMode = false }: CustomCellProps) {
  if (!payload) return null;
  const w = 36;
  const h = 16;
  const fill = getHeatColor(payload.peakScore, payload.scans, darkMode);
  const stroke = payload.isCurrentSlot
    ? '#0EA5E9'
    : darkMode
    ? '#0F172A'
    : '#FFFFFF';

  return (
    <g>
      <rect
        x={cx - w / 2}
        y={cy - h / 2}
        width={w}
        height={h}
        fill={fill}
        fillOpacity={dimmed ? 0.16 : 1}
        stroke={stroke}
        strokeWidth={payload.isCurrentSlot ? 2 : 1.5}
        style={{ transition: 'fill 180ms ease, fill-opacity 180ms ease' }}
      />
      {payload.isCurrentSlot && (
        <rect
          x={cx - w / 2 + 2}
          y={cy - h / 2 + 2}
          width={w - 4}
          height={h - 4}
          fill="none"
          stroke={darkMode ? '#FFFFFF' : '#0F172A'}
          strokeWidth={1}
          strokeDasharray="2 2"
        />
      )}
    </g>
  );
}

interface TooltipContentProps {
  active?: boolean;
  payload?: Array<{ payload: HeatmapBucket }>;
}

function HeatmapTooltip({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;

  const badgeClass =
    d.scans === 0
      ? 'bg-slate-200 text-slate-700'
      : d.peakScore >= 70
      ? 'bg-rose-500 text-white'
      : d.peakScore >= 30
      ? 'bg-amber-400 text-slate-950'
      : 'bg-emerald-500 text-slate-950';

  const statusText =
    d.scans === 0
      ? 'No scans'
      : d.peakScore >= 70
      ? 'High Risk'
      : d.peakScore >= 30
      ? 'Caution'
      : 'Safe';

  return (
    <div className="border border-slate-950 dark:border-slate-500 bg-white dark:bg-[#0B1120] p-2.5 text-[11px] shadow-[3px_3px_0px_#0F172A] min-w-[148px]">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
        <span className="font-mono font-bold text-slate-950 dark:text-white">
          {d.dayLabel} · {d.slotLabel}
        </span>
      </div>
      <div className="pt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400">Peak score</span>
          <span className={`px-1 py-[1px] font-mono text-[10px] font-bold tabular-nums ${badgeClass}`}>
            {d.scans > 0 ? `${d.peakScore} · ${statusText}` : statusText}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
          <span className="text-slate-500 dark:text-slate-400 font-sans">Scans</span>
          <span>
            {d.scans} ({d.flagged} flagged)
          </span>
        </div>
        {d.peakScore >= 30 && (
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400 font-sans">Top trigger</span>
            <span className="font-bold">{d.topCategory}</span>
          </div>
        )}
        {d.isCurrentSlot && (
          <div className="text-[10px] font-mono font-bold text-sky-600 dark:text-sky-400 pt-0.5">
            Live current block
          </div>
        )}
      </div>
    </div>
  );
}

export function RiskHeatmap({
  data,
  liveScore,
  darkMode = false,
  filterRiskOnly: controlledFilter,
  onFilterChange,
}: RiskHeatmapProps) {
  const [internalFilter, setInternalFilter] = useState(false);
  const filterRiskOnly = controlledFilter ?? internalFilter;
  const setFilterRiskOnly = (val: boolean) => {
    setInternalFilter(val);
    onFilterChange?.(val);
  };

  const dayLabels = Array.from(
    new Map(data.map((d) => [d.dayIndex, d.dayLabel === 'Today' ? 'Now' : d.dayLabel])).entries()
  )
    .sort((a, b) => a[0] - b[0])
    .map(([, label]) => label);

  const totalScans = data.reduce((sum, d) => sum + d.scans, 0);
  const totalFlagged = data.reduce((sum, d) => sum + d.flagged, 0);
  const maxPeak = Math.max(liveScore ?? 0, ...data.map((d) => d.peakScore));

  return (
    <div className="px-4 py-3 space-y-2.5 bg-white dark:bg-[#0F172A]">
      {/* Header + Filter Switch */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            7-Day Risk Heatmap
          </h3>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
            {totalScans} scans · {totalFlagged} flagged · peak {maxPeak}
          </div>
        </div>

        <div className="inline-flex border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5">
          <button
            type="button"
            onClick={() => setFilterRiskOnly(false)}
            className={`px-2 py-0.5 font-mono text-[9px] font-bold uppercase cursor-pointer transition-colors ${
              !filterRiskOnly
                ? 'bg-slate-950 text-white dark:bg-sky-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilterRiskOnly(true)}
            className={`px-2 py-0.5 font-mono text-[9px] font-bold uppercase cursor-pointer transition-colors ${
              filterRiskOnly
                ? 'bg-rose-500 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Risk
          </button>
        </div>
      </div>

      {/* Recharts ScatterChart Matrix Heatmap (7 days × 6 time blocks) */}
      <div className="w-full h-[146px] border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 pr-2 pt-1">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 8, right: 6, bottom: 2, left: -12 }}>
            <XAxis
              type="number"
              dataKey="dayIndex"
              domain={[-0.5, 6.5]}
              ticks={[0, 1, 2, 3, 4, 5, 6]}
              tickFormatter={(idx: number) => dayLabels[idx] ?? ''}
              tick={{ fontSize: 9, fontFamily: 'JetBrains Mono, monospace', fill: darkMode ? '#94A3B8' : '#475569' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="number"
              dataKey="slotIndex"
              domain={[-0.5, 5.5]}
              ticks={[0, 1, 2, 3, 4, 5]}
              tickFormatter={(idx: number) => SHORT_SLOT_LABELS[idx] ?? ''}
              tick={{ fontSize: 9, fontFamily: 'JetBrains Mono, monospace', fill: darkMode ? '#94A3B8' : '#475569' }}
              axisLine={false}
              tickLine={false}
              width={44}
            />
            <ZAxis type="number" range={[100, 100]} />
            <Tooltip
              cursor={false}
              content={<HeatmapTooltip />}
              wrapperStyle={{ zIndex: 50, outline: 'none' }}
            />
            <Scatter
              data={data}
              isAnimationActive={false}
              shape={(props: any) => (
                <HeatmapCellShape
                  cx={props.cx}
                  cy={props.cy}
                  payload={props.payload as HeatmapBucket}
                  dimmed={filterRiskOnly && (props.payload?.peakScore ?? 0) < 30}
                  darkMode={darkMode}
                />
              )}
            >
              {data.map((entry) => (
                <Cell
                  key={`${entry.dayKey}-${entry.slotIndex}`}
                  fill={getHeatColor(entry.peakScore, entry.scans, darkMode)}
                />
              ))}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>

      {/* Compact Legend */}
      <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 bg-emerald-500" />
            Safe
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 bg-amber-400" />
            Caution
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 bg-rose-500" />
            High Risk
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-semibold">
          <span className="inline-block w-2.5 h-2.5 border-2 border-sky-500" />
          Live block
        </span>
      </div>
    </div>
  );
}
