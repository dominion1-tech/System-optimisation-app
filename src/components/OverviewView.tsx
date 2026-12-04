import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { SystemSnapshot } from '../types/telemetry';
import {
  formatBytes,
  formatBytesPerSec,
  formatFrequency,
  formatUptime,
  getLoadSeverity,
} from '../utils/format';
import { TelemetryChart, type ChartPoint } from './TelemetryChart';

export type NavTab =
  | 'overview'
  | 'cpu'
  | 'memory'
  | 'network'
  | 'processes'
  | 'oppo'
  | 'windows';

interface OverviewViewProps {
  snapshot: SystemSnapshot;
  cpuHistory: ChartPoint[];
  memHistory: ChartPoint[];
  onNavigate: (tab: NavTab) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  cpuHistory,
  memHistory,
  onNavigate,
}) => {
  const cpuSeverity = getLoadSeverity(snapshot.cpu.totalUsagePercent);
  const memSeverity = getLoadSeverity(snapshot.memory.usagePercent);
  const primaryVolume = snapshot.storage[0];
  const diskSeverity = getLoadSeverity(primaryVolume?.usagePercent ?? 0);

  return (
    <div className="space-y-6">
      {/* 4-column top KPI strip */}
      <section aria-label="Primary system metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              CPU Utilization
            </span>
            <span className={`text-xs font-medium ${cpuSeverity.textClass}`}>
              {snapshot.source === 'browser-device' ? 'Web Sandbox' : cpuSeverity.label}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {snapshot.source === 'browser-device'
                ? `${snapshot.cpu.logicalCores} Cores`
                : `${snapshot.cpu.totalUsagePercent.toFixed(1)}%`}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {formatFrequency(snapshot.cpu.currentSpeedMhz)}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${cpuSeverity.barClass}`}
              style={{ width: `${Math.min(100, snapshot.cpu.totalUsagePercent)}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 truncate">
            {snapshot.cpu.logicalCores} logical cores · {snapshot.cpu.model}
          </p>
        </div>

        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {snapshot.source === 'browser-device' ? 'JS Heap / Memory' : 'Physical Memory'}
            </span>
            <span className={`text-xs font-medium ${memSeverity.textClass}`}>
              {memSeverity.label}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {snapshot.memory.usagePercent.toFixed(1)}%
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {formatBytes(snapshot.memory.usedBytes)} / {formatBytes(snapshot.memory.totalBytes)}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${memSeverity.barClass}`}
              style={{ width: `${Math.min(100, snapshot.memory.usagePercent)}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Available {formatBytes(snapshot.memory.availableBytes)} · Cached {formatBytes(snapshot.memory.cachedBytes)}
          </p>
        </div>

        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {snapshot.battery ? 'Battery & Link' : 'Network I/O'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {snapshot.battery
                ? snapshot.battery.charging
                  ? 'Charging'
                  : 'Discharging'
                : `${snapshot.network.interfaces.filter((i) => !i.internal).length} active`}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {snapshot.battery
                ? `${snapshot.battery.levelPercent.toFixed(0)}%`
                : formatBytesPerSec(snapshot.network.rxBytesPerSec)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {snapshot.battery
                ? snapshot.battery.temperatureCelsius !== null
                  ? `${snapshot.battery.temperatureCelsius.toFixed(1)} °C`
                  : 'Battery'
                : 'RX'}
            </span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>
              {snapshot.battery
                ? `RX ${formatBytesPerSec(snapshot.network.rxBytesPerSec)}`
                : `TX ${formatBytesPerSec(snapshot.network.txBytesPerSec)}`}
            </span>
            <span>
              {snapshot.deviceProfile?.rttMs !== undefined
                ? `${snapshot.deviceProfile.rttMs} ms RTT`
                : `${snapshot.network.rxPacketsPerSec + snapshot.network.txPacketsPerSec} pkt/s`}
            </span>
          </div>
        </div>

        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Primary Volume
            </span>
            <span className={`text-xs font-medium ${diskSeverity.textClass}`}>
              {primaryVolume ? `${primaryVolume.usagePercent.toFixed(1)}% used` : 'N/A'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {primaryVolume ? formatBytes(primaryVolume.availableBytes) : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">free</span>
          </div>
          <div className="mt-3 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${diskSeverity.barClass}`}
              style={{ width: `${Math.min(100, primaryVolume?.usagePercent ?? 0)}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
            Mount {primaryVolume?.mount ?? '/'} · {snapshot.processSummary.total} processes
          </p>
        </div>
      </section>

      {/* Focal Anchor: Real-Time Performance Time-Series */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Processor Activity
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {snapshot.source === 'browser-device'
                  ? 'Kernel CPU % requires Termux or ADB on OPPO A38'
                  : 'Total CPU load vs kernel system execution (60-sample window)'}
              </p>
            </div>
            <button
              onClick={() => onNavigate('cpu')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Inspect Cores</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <TelemetryChart
            data={cpuHistory}
            maxValue={100}
            primaryLabel="Total CPU"
            secondaryLabel="Kernel"
            primaryColor="#3B82F6"
            secondaryColor="#F59E0B"
            formatValue={(v) => `${v.toFixed(1)}%`}
          />
        </div>

        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Memory Allocation
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Committed physical RAM percentage across active processes
              </p>
            </div>
            <button
              onClick={() => onNavigate('memory')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Memory & Disks</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <TelemetryChart
            data={memHistory}
            maxValue={100}
            primaryLabel="RAM Used"
            primaryColor="#10B981"
            formatValue={(v) => `${v.toFixed(1)}%`}
          />
        </div>
      </section>

      {/* Host Identity + Top Processes Split */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Host Specifications
          </h2>
          <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Hostname</dt>
              <dd className="font-mono text-slate-900 dark:text-slate-100 truncate">
                {snapshot.host.hostname}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Operating System</dt>
              <dd className="text-right text-slate-900 dark:text-slate-100 truncate">
                {snapshot.host.osName}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Architecture</dt>
              <dd className="font-mono text-slate-900 dark:text-slate-100">
                {snapshot.host.arch} · {snapshot.host.platform}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Kernel Release</dt>
              <dd className="font-mono text-slate-900 dark:text-slate-100 truncate">
                {snapshot.host.kernelVersion}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">System Uptime</dt>
              <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatUptime(snapshot.host.uptimeSeconds)}
              </dd>
            </div>
            {snapshot.battery ? (
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Battery</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {snapshot.battery.levelPercent.toFixed(0)}% · {snapshot.battery.charging ? 'Charging' : 'On Battery'}
                </dd>
              </div>
            ) : (
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">CPU Thermal</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {snapshot.cpu.temperatureCelsius !== null
                    ? `${snapshot.cpu.temperatureCelsius.toFixed(1)} °C`
                    : 'Sensor unavailable'}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <div className="lg:col-span-2 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Active Processes
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {snapshot.processSummary.running} running · {snapshot.processSummary.sleeping} sleeping · {snapshot.processSummary.total} total
              </p>
            </div>
            <button
              onClick={() => onNavigate('processes')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>All Processes</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">PID</th>
                  <th className="py-2 px-3 font-medium">Process</th>
                  <th className="py-2 px-3 font-medium">User</th>
                  <th className="py-2 px-3 font-medium text-right">CPU</th>
                  <th className="py-2 pl-3 font-medium text-right">Memory</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {snapshot.processes.slice(0, 6).map((proc) => (
                  <tr
                    key={`${proc.pid}-${proc.name}`}
                    className="h-10 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2 pr-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                      {proc.pid}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                      {proc.name}
                    </td>
                    <td className="py-2 px-3 text-xs text-slate-600 dark:text-slate-400">
                      {proc.user}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {proc.cpuPercent.toFixed(1)}%
                    </td>
                    <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatBytes(proc.memoryBytes)}
                    </td>
                  </tr>
                ))}
                {snapshot.processes.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      No process telemetry returned by the active host.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
