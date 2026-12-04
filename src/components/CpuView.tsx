import React from 'react';
import type { SystemSnapshot } from '../types/telemetry';
import { formatFrequency, getLoadSeverity } from '../utils/format';
import { TelemetryChart, type ChartPoint } from './TelemetryChart';

interface CpuViewProps {
  snapshot: SystemSnapshot;
  cpuHistory: ChartPoint[];
}

export const CpuView: React.FC<CpuViewProps> = ({ snapshot, cpuHistory }) => {
  const { cpu } = snapshot;
  const severity = getLoadSeverity(cpu.totalUsagePercent);

  return (
    <div className="space-y-6">
      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Processor Model
            </p>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {cpu.model}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              {cpu.physicalCores} Physical · {cpu.logicalCores} Logical Processors · Base {formatFrequency(cpu.baseSpeedMhz)}
            </p>
          </div>
          <div className="flex items-baseline gap-6">
            <div>
              <span className="block text-xs text-slate-500 dark:text-slate-400">Total Load</span>
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {cpu.totalUsagePercent.toFixed(1)}%
              </span>
              <span className={`ml-2 text-xs font-medium ${severity.textClass}`}>
                {severity.label}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500 dark:text-slate-400">Clock Speed</span>
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatFrequency(cpu.currentSpeedMhz)}
              </span>
            </div>
          </div>
        </div>

        <div className="pt-5">
          <TelemetryChart
            data={cpuHistory}
            maxValue={100}
            height={220}
            primaryLabel="Total Utilization"
            secondaryLabel="Kernel / System"
            primaryColor="#3B82F6"
            secondaryColor="#F59E0B"
            formatValue={(v) => `${v.toFixed(1)}%`}
          />
        </div>

        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-6 text-sm">
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">User Space</span>
            <span className="mt-1 block font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-slate-100">
              {cpu.userPercent.toFixed(1)}%
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Kernel / System</span>
            <span className="mt-1 block font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-slate-100">
              {cpu.systemPercent.toFixed(1)}%
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Idle Capacity</span>
            <span className="mt-1 block font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-slate-100">
              {cpu.idlePercent.toFixed(1)}%
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Load Avg (1m / 5m / 15m)</span>
            <span className="mt-1 block font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-slate-100">
              {cpu.loadAverage.map((v) => v.toFixed(1)).join(' · ')}
            </span>
          </div>
        </div>
      </section>

      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Logical Core Utilization
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Per-thread execution load sampled from OS kernel counters
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {cpu.cores.length} threads active
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
          {cpu.cores.map((core) => {
            const coreSev = getLoadSeverity(core.usagePercent);
            return (
              <div
                key={core.id}
                className="py-2.5 border-b border-slate-100 dark:border-slate-800/80"
              >
                <div className="flex items-baseline justify-between text-xs mb-1.5">
                  <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                    Core {String(core.id).padStart(2, '0')}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {core.usagePercent.toFixed(1)}%
                    <span className="text-slate-400 dark:text-slate-500 ml-1.5">
                      {formatFrequency(core.speedMhz)}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${coreSev.barClass}`}
                    style={{ width: `${Math.min(100, core.usagePercent)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
