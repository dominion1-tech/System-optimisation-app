import React, { useId, useMemo, useState } from 'react';
import { formatTimeShort } from '../utils/format';

export interface ChartPoint {
  timestamp: number;
  primary: number;
  secondary?: number;
}

interface TelemetryChartProps {
  data: ChartPoint[];
  maxValue?: number;
  unitLabel?: string;
  primaryLabel: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  height?: number;
  formatValue?: (val: number) => string;
}

export const TelemetryChart: React.FC<TelemetryChartProps> = ({
  data,
  maxValue,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#3B82F6',
  secondaryColor = '#10B981',
  height = 180,
  formatValue = (v) => `${v.toFixed(1)}%`,
}) => {
  const gradientId = useId().replace(/:/g, '');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const width = 640;
  const padTop = 10;
  const padBottom = 18;
  const padLeft = 4;
  const padRight = 4;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const computedMax = useMemo(() => {
    if (typeof maxValue === 'number' && maxValue > 0) return maxValue;
    let peak = 1;
    for (const pt of data) {
      if (pt.primary > peak) peak = pt.primary;
      if (typeof pt.secondary === 'number' && pt.secondary > peak) peak = pt.secondary;
    }
    return peak * 1.15;
  }, [data, maxValue]);

  const points = useMemo(() => {
    const len = data.length;
    if (len === 0) return [];
    const stepX = len > 1 ? plotW / (len - 1) : plotW;
    return data.map((pt, idx) => {
      const x = padLeft + (len === 1 ? plotW : idx * stepX);
      const yPrimary =
        padTop + plotH - Math.min(1, Math.max(0, pt.primary / computedMax)) * plotH;
      const ySecondary =
        typeof pt.secondary === 'number'
          ? padTop + plotH - Math.min(1, Math.max(0, pt.secondary / computedMax)) * plotH
          : undefined;
      return {
        x,
        yPrimary,
        ySecondary,
        raw: pt,
      };
    });
  }, [data, computedMax, plotW, plotH]);

  const primaryLine = points.map((p) => `${p.x.toFixed(1)},${p.yPrimary.toFixed(1)}`).join(' ');
  const primaryArea =
    points.length > 0
      ? `${points[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} ${primaryLine} ${points[
          points.length - 1
        ].x.toFixed(1)},${(padTop + plotH).toFixed(1)}`
      : '';

  const secondaryLine =
    secondaryLabel && points.every((p) => typeof p.ySecondary === 'number')
      ? points.map((p) => `${p.x.toFixed(1)},${(p.ySecondary ?? 0).toFixed(1)}`).join(' ')
      : '';

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    let closest = 0;
    let minDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].x - relX);
      if (d < minDist) {
        minDist = d;
        closest = i;
      }
    }
    setHoverIndex(closest);
  };

  const activePoint =
    hoverIndex !== null && points[hoverIndex] ? points[hoverIndex] : points[points.length - 1];

  return (
    <div className="w-full">
      <div className="flex items-center justify-between gap-4 mb-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-2.5 h-0.5 rounded-sm"
              style={{ backgroundColor: primaryColor }}
            />
            <span>{primaryLabel}</span>
            {activePoint && (
              <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                {formatValue(activePoint.raw.primary)}
              </span>
            )}
          </span>
          {secondaryLabel && activePoint && typeof activePoint.raw.secondary === 'number' && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block w-2.5 h-0.5 rounded-sm"
                style={{ backgroundColor: secondaryColor }}
              />
              <span>{secondaryLabel}</span>
              <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                {formatValue(activePoint.raw.secondary)}
              </span>
            </span>
          )}
        </div>
        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {activePoint ? formatTimeShort(activePoint.raw.timestamp) : '--:--:--'}
        </span>
      </div>

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block select-none overflow-visible"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIndex(null)}
          role="img"
          aria-label={`${primaryLabel} real-time chart`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primaryColor} stopOpacity="0.22" />
              <stop offset="100%" stopColor={primaryColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="1"
                strokeDasharray={ratio === 0 || ratio === 1 ? undefined : '3 3'}
              />
            );
          })}

          {points.length > 1 && (
            <>
              <polygon points={primaryArea} fill={`url(#${gradientId})`} />
              <polyline
                fill="none"
                stroke={primaryColor}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={primaryLine}
              />
              {secondaryLine && (
                <polyline
                  fill="none"
                  stroke={secondaryColor}
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={secondaryLine}
                />
              )}
            </>
          )}

          {hoverIndex !== null && points[hoverIndex] && (
            <>
              <line
                x1={points[hoverIndex].x}
                x2={points[hoverIndex].x}
                y1={padTop}
                y2={padTop + plotH}
                stroke="currentColor"
                className="text-slate-400 dark:text-slate-500"
                strokeWidth="1"
              />
              <circle
                cx={points[hoverIndex].x}
                cy={points[hoverIndex].yPrimary}
                r="3.5"
                fill={primaryColor}
              />
              {typeof points[hoverIndex].ySecondary === 'number' && (
                <circle
                  cx={points[hoverIndex].x}
                  cy={points[hoverIndex].ySecondary}
                  r="3"
                  fill={secondaryColor}
                />
              )}
            </>
          )}

          <text
            x={padLeft}
            y={height - 2}
            className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
          >
            {data.length > 0 ? formatTimeShort(data[0].timestamp) : ''}
          </text>
          <text
            x={width - padRight}
            y={height - 2}
            textAnchor="end"
            className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
          >
            {formatValue(computedMax)} max
          </text>
        </svg>
      </div>
    </div>
  );
};
