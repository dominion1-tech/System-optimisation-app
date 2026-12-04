import React from 'react';
import type { SystemSnapshot } from '../types/telemetry';
import { formatBytes, formatBytesPerSec, getLoadSeverity } from '../utils/format';
import { TelemetryChart, type ChartPoint } from './TelemetryChart';

interface MemoryStorageViewProps {
  snapshot: SystemSnapshot;
  memHistory: ChartPoint[];
}

export const MemoryStorageView: React.FC<MemoryStorageViewProps> = ({
  snapshot,
  memHistory,
}) => {
  const { memory, storage, gpu } = snapshot;
  const memSeverity = getLoadSeverity(memory.usagePercent);
  const swapPct =
    memory.swapTotalBytes > 0 ? (memory.swapUsedBytes / memory.swapTotalBytes) * 100 : 0;

  return (
    <div className="space-y-6">
      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Physical Memory & Page Commit
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Active working set, kernel page cache, and virtual swap utilization
            </p>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatBytes(memory.usedBytes)} / {formatBytes(memory.totalBytes)}
            </span>
            <span className={`text-xs font-medium ${memSeverity.textClass}`}>
              {memory.usagePercent.toFixed(1)}% · {memSeverity.label}
            </span>
          </div>
        </div>

        <div className="pt-5">
          <TelemetryChart
            data={memHistory}
            maxValue={100}
            height={200}
            primaryLabel="Memory Usage"
            primaryColor="#10B981"
            formatValue={(v) => `${v.toFixed(1)}%`}
          />
        </div>

        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6 text-sm">
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Used Active</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatBytes(memory.usedBytes)}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Available</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatBytes(memory.availableBytes)}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Cached</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatBytes(memory.cachedBytes)}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Buffers</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatBytes(memory.buffersBytes)}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Swap / Virtual</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {memory.swapTotalBytes > 0
                ? `${formatBytes(memory.swapUsedBytes)} / ${formatBytes(memory.swapTotalBytes)} (${swapPct.toFixed(0)}%)`
                : 'Disabled'}
            </span>
          </div>
        </div>
      </section>

      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Storage Volumes & Disk Throughput
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Mounted filesystems and live block I/O rates
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Mount / Drive</th>
                <th className="py-2.5 px-3 font-medium">Filesystem</th>
                <th className="py-2.5 px-3 font-medium text-right">Used</th>
                <th className="py-2.5 px-3 font-medium text-right">Free</th>
                <th className="py-2.5 px-3 font-medium text-right">Total</th>
                <th className="py-2.5 px-3 font-medium w-44">Capacity</th>
                <th className="py-2.5 pl-3 font-medium text-right">I/O (R / W)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {storage.map((vol) => {
                const volSev = getLoadSeverity(vol.usagePercent);
                return (
                  <tr key={vol.mount} className="h-11 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {vol.mount}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-600 dark:text-slate-400 truncate max-w-[160px]">
                      {vol.filesystem}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatBytes(vol.usedBytes)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatBytes(vol.availableBytes)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatBytes(vol.totalBytes)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                          <div
                            className={`h-full ${volSev.barClass}`}
                            style={{ width: `${Math.min(100, vol.usagePercent)}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 w-11 text-right">
                          {vol.usagePercent.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                      {vol.readBytesPerSec !== null && vol.writeBytesPerSec !== null
                        ? `${formatBytesPerSec(vol.readBytesPerSec)} / ${formatBytesPerSec(vol.writeBytesPerSec)}`
                        : '—'}
                    </td>
                  </tr>
                );
              })}
              {storage.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    No storage volumes reported.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Graphics Adapters (GPU)
        </h3>
        {gpu.length > 0 ? (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {gpu.map((adapter, idx) => (
              <div
                key={`${adapter.name}-${idx}`}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{adapter.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    Driver {adapter.driverVersion ?? 'Unknown'}
                  </p>
                </div>
                <div className="flex items-center gap-6 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  <span>
                    VRAM {adapter.vramTotalBytes ? formatBytes(adapter.vramTotalBytes) : 'Shared'}
                  </span>
                  {adapter.utilizationPercent !== null && (
                    <span>Load {adapter.utilizationPercent.toFixed(1)}%</span>
                  )}
                  {adapter.temperatureCelsius !== null && (
                    <span>{adapter.temperatureCelsius.toFixed(1)} °C</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            No dedicated display adapter exposed in this headless runtime. Connect the Windows Agent from the Windows Setup tab to stream your PC&apos;s GPU adapter and VRAM telemetry.
          </p>
        )}
      </section>
    </div>
  );
};
