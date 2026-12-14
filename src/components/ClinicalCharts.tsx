import React, { useState } from 'react';

interface SeriesPoint {
  label: string;
  value: number | null;
  secondaryValue?: number | null;
}

export function VitalTrendChart({
  title,
  unit,
  data,
  color = '#2563EB',
  secondaryColor = '#0D9488',
  minBound,
  maxBound,
  baselineValue,
  height = 170,
  emptyMessage = 'No sensor readings available for this window.',
}: {
  title: string;
  unit: string;
  data: SeriesPoint[];
  color?: string;
  secondaryColor?: string;
  minBound?: number;
  maxBound?: number;
  baselineValue?: number | null;
  height?: number;
  emptyMessage?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const validPoints = data.filter((d) => typeof d.value === 'number') as { label: string; value: number; secondaryValue?: number | null }[];

  if (validPoints.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-sm font-semibold text-[#101B2D] dark:text-slate-100">{title}</h4>
          <span className="text-xs font-mono-tabular text-slate-400">{unit}</span>
        </div>
        <div className="h-[130px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          {emptyMessage}
        </div>
      </div>
    );
  }

  const width = 520;
  const padL = 36;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = validPoints.flatMap((p) => (typeof p.secondaryValue === 'number' ? [p.value, p.secondaryValue] : [p.value]));
  if (typeof baselineValue === 'number') allVals.push(baselineValue);
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const minV = minBound !== undefined ? Math.min(minBound, rawMin) : rawMin - Math.max(1, (rawMax - rawMin) * 0.15);
  const maxV = maxBound !== undefined ? Math.max(maxBound, rawMax) : rawMax + Math.max(1, (rawMax - rawMin) * 0.15);
  const range = Math.max(0.5, maxV - minV);

  const getX = (i: number) => padL + (validPoints.length === 1 ? plotW / 2 : (i / (validPoints.length - 1)) * plotW);
  const getY = (v: number) => padT + plotH - ((v - minV) / range) * plotH;

  const linePath = validPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.value).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${getX(validPoints.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${getX(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const hasSecondary = validPoints.some((p) => typeof p.secondaryValue === 'number');
  const secPath = hasSecondary
    ? validPoints
        .filter((p) => typeof p.secondaryValue === 'number')
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.secondaryValue as number).toFixed(1)}`)
        .join(' ')
    : '';

  const activePoint = hoverIdx !== null && validPoints[hoverIdx] ? validPoints[hoverIdx] : validPoints[validPoints.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-3">
          <h4 className="text-sm font-semibold text-[#101B2D] dark:text-slate-100">{title}</h4>
          {typeof baselineValue === 'number' && (
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
              Baseline: {baselineValue.toFixed(1)} {unit}
            </span>
          )}
        </div>
        <div className="text-right font-mono-tabular text-xs">
          <span className="font-semibold text-[#101B2D] dark:text-white">
            {activePoint.value.toFixed(1)}
            {typeof activePoint.secondaryValue === 'number' ? ` / ${activePoint.secondaryValue.toFixed(0)}` : ''} {unit}
          </span>
          <span className="text-slate-400 ml-2">{activePoint.label}</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.5, 1].map((t) => {
          const yPos = padT + t * plotH;
          const val = maxV - t * range;
          return (
            <g key={t}>
              <line x1={padL} y1={yPos} x2={width - padR} y2={yPos} className="stroke-slate-100 dark:stroke-slate-800" strokeWidth="1" />
              <text x={padL - 6} y={yPos + 3} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
                {val.toFixed(range < 5 ? 1 : 0)}
              </text>
            </g>
          );
        })}

        {typeof baselineValue === 'number' && (
          <line
            x1={padL}
            y1={getY(baselineValue)}
            x2={width - padR}
            y2={getY(baselineValue)}
            stroke="#64748B"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        )}

        <path d={areaPath} fill={color} fillOpacity="0.08" />
        <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {secPath && <path d={secPath} fill="none" stroke={secondaryColor} strokeWidth="1.75" strokeDasharray="3 2" />}

        {validPoints.map((p, i) => {
          const cx = getX(i);
          const cy = getY(p.value);
          const isActive = hoverIdx === i;
          return (
            <g key={i}>
              <rect
                x={cx - plotW / Math.max(2, validPoints.length * 2)}
                y={padT}
                width={plotW / Math.max(1, validPoints.length)}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(i)}
              />
              {isActive && (
                <>
                  <line x1={cx} y1={padT} x2={cx} y2={padT + plotH} className="stroke-slate-300 dark:stroke-slate-600" strokeWidth="1" />
                  <circle cx={cx} cy={cy} r="4" fill={color} stroke="#FFFFFF" strokeWidth="1.5" />
                </>
              )}
            </g>
          );
        })}

        <text x={padL} y={height - 6} className="fill-slate-400 text-[9px] font-mono">
          {validPoints[0].label}
        </text>
        <text x={width - padR} y={height - 6} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
          {validPoints[validPoints.length - 1].label}
        </text>
      </svg>
    </div>
  );
}

export function EcgWaveformChart({
  samples,
  samplingRateHz = 250,
  leadOff = false,
  signalQuality = 100,
  height = 220,
}: {
  samples: number[];
  samplingRateHz?: number;
  leadOff?: boolean;
  signalQuality?: number;
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (leadOff || samples.length === 0) {
    return (
      <div
        style={{ height }}
        className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 flex flex-col items-center justify-center text-center p-6"
      >
        <p className="text-sm font-semibold text-amber-400">
          {leadOff ? 'AD8232 Electrode Lead-Off Detected' : 'No ECG Waveform Recording Available'}
        </p>
        <p className="text-xs text-slate-400 mt-1 max-w-md">
          {leadOff
            ? 'Check RA, LA, and RL electrode skin contact. System does not synthesize waveforms when leads are disconnected.'
            : 'Connect the AD8232 battery-isolated module or trigger a demonstration trace to inspect live ECG captures.'}
        </p>
      </div>
    );
  }

  const width = 900;
  const pad = 16;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;
  const minV = Math.min(...samples, -0.5);
  const maxV = Math.max(...samples, 1.4);
  const range = Math.max(0.5, maxV - minV);

  const getX = (i: number) => pad + (i / Math.max(1, samples.length - 1)) * plotW;
  const getY = (v: number) => pad + plotH - ((v - minV) / range) * plotH;

  const d = samples.map((v, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(v).toFixed(1)}`).join(' ');

  // Clinical ECG paper grid lines
  const gridVerts = Array.from({ length: 26 }, (_, i) => pad + (i / 25) * plotW);
  const gridHoriz = Array.from({ length: 9 }, (_, i) => pad + (i / 8) * plotH);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#07131D] p-3 relative">
      <div className="flex items-center justify-between text-xs font-mono-tabular text-slate-300 mb-2 px-1">
        <span>AD8232 Lead-I Trace · {samplingRateHz} Hz · {samples.length} samples</span>
        <span>
          {hoverIdx !== null
            ? `t=${(hoverIdx / samplingRateHz).toFixed(3)}s · ${samples[hoverIdx]?.toFixed(3)} mV`
            : `Signal Quality: ${signalQuality}%`}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto cursor-crosshair select-none"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          setHoverIdx(Math.min(samples.length - 1, Math.floor(relX * samples.length)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {gridVerts.map((x, idx) => (
          <line key={`v-${idx}`} x1={x} y1={pad} x2={x} y2={height - pad} stroke="#0F293A" strokeWidth={idx % 5 === 0 ? '1' : '0.5'} />
        ))}
        {gridHoriz.map((y, idx) => (
          <line key={`h-${idx}`} x1={pad} y1={y} x2={width - pad} y2={y} stroke="#0F293A" strokeWidth={idx % 2 === 0 ? '1' : '0.5'} />
        ))}
        <path d={d} fill="none" stroke="#10B981" strokeWidth="1.8" strokeLinejoin="round" />
        {hoverIdx !== null && (
          <circle cx={getX(hoverIdx)} cy={getY(samples[hoverIdx])} r="4" fill="#34D399" stroke="#07131D" strokeWidth="1.5" />
        )}
      </svg>
    </div>
  );
}
