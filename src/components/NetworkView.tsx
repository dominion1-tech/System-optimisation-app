import React from 'react';
import type { SystemSnapshot } from '../types/telemetry';
import { formatBytes, formatBytesPerSec } from '../utils/format';
import { TelemetryChart, type ChartPoint } from './TelemetryChart';

interface NetworkViewProps {
  snapshot: SystemSnapshot;
  netHistory: ChartPoint[];
}

export const NetworkView: React.FC<NetworkViewProps> = ({ snapshot, netHistory }) => {
  const { network } = snapshot;

  return (
    <div className="space-y-6">
      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Network Throughput
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Aggregate receive and transmit rates across non-loopback adapters
            </p>
          </div>
          <div className="flex items-baseline gap-6 font-mono tabular-nums">
            <div>
              <span className="block text-xs text-slate-500 dark:text-slate-400">Receive (RX)</span>
              <span className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                {formatBytesPerSec(network.rxBytesPerSec)}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500 dark:text-slate-400">Transmit (TX)</span>
              <span className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                {formatBytesPerSec(network.txBytesPerSec)}
              </span>
            </div>
          </div>
        </div>

        <div className="pt-5">
          <TelemetryChart
            data={netHistory}
            height={210}
            primaryLabel="Inbound (RX)"
            secondaryLabel="Outbound (TX)"
            primaryColor="#3B82F6"
            secondaryColor="#10B981"
            formatValue={(v) => formatBytesPerSec(v)}
          />
        </div>

        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-6 text-sm">
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">RX Packets / sec</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {network.rxPacketsPerSec} pkt/s
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">TX Packets / sec</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {network.txPacketsPerSec} pkt/s
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">External Adapters</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {network.interfaces.filter((i) => !i.internal).length}
            </span>
          </div>
          <div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Total Adapters</span>
            <span className="mt-1 block font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {network.interfaces.length}
            </span>
          </div>
        </div>
      </section>

      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Network Adapters
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Interface addresses, MAC identifiers, and cumulative transfer counters
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Interface</th>
                <th className="py-2.5 px-3 font-medium">IPv4 Address</th>
                <th className="py-2.5 px-3 font-medium">MAC</th>
                <th className="py-2.5 px-3 font-medium text-right">RX Rate</th>
                <th className="py-2.5 px-3 font-medium text-right">TX Rate</th>
                <th className="py-2.5 pl-3 font-medium text-right">Total RX / TX</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {network.interfaces.map((iface) => (
                <tr key={iface.name} className="h-11 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 pr-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {iface.name}
                    {iface.internal && (
                      <span className="ml-2 text-xs font-sans font-normal text-slate-400">
                        Loopback
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                    {iface.ipv4 ?? '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                    {iface.mac ?? '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBytesPerSec(iface.rxBytesPerSec)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBytesPerSec(iface.txBytesPerSec)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                    {formatBytes(iface.totalRxBytes)} / {formatBytes(iface.totalTxBytes)}
                  </td>
                </tr>
              ))}
              {network.interfaces.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    No network interfaces detected.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
