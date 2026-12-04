import React, { useState } from 'react';
import { BatteryCharging, Check, Copy, Download, RefreshCw, Smartphone, Usb } from 'lucide-react';
import type { AgentConnectionInfo, SystemSnapshot, TelemetrySource } from '../types/telemetry';
import { formatBytes, formatBytesPerSec, formatFrequency } from '../utils/format';

interface OppoA38ViewProps {
  snapshot: SystemSnapshot;
  agent: AgentConnectionInfo;
  activeSource: TelemetrySource;
  onSwitchSource: (source: TelemetrySource) => void;
  onRotateToken: () => Promise<void>;
}

const OPPO_A38_SPECS = [
  { label: 'Device Model', value: 'OPPO A38 (CPH2579)' },
  { label: 'System-on-Chip', value: 'MediaTek Helio G85 (MT6769Z · 12 nm)' },
  { label: 'CPU Clusters', value: '2× 2.0 GHz Cortex-A75 + 6× 1.8 GHz Cortex-A55' },
  { label: 'Graphics Processor', value: 'ARM Mali-G52 MC2 · 1000 MHz' },
  { label: 'Memory & Storage', value: '4 GB / 6 GB LPDDR4X · 128 GB eMMC 5.1' },
  { label: 'Display Panel', value: '6.56" IPS LCD · 720×1612 (HD+) · 90 Hz' },
  { label: 'Battery & Charging', value: '5000 mAh Li-Po · 33W SUPERVOOC' },
  { label: 'Operating System', value: 'Android 13 / 14 · ColorOS' },
];

export const OppoA38View: React.FC<OppoA38ViewProps> = ({
  snapshot,
  agent,
  activeSource,
  onSwitchSource,
  onRotateToken,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const termuxCmd = `curl -sL "${origin}/api/agent/script/android-sh" -o corewatch-oppo-a38.sh && sh corewatch-oppo-a38.sh`;
  const adbCmd = `irm "${origin}/api/agent/script/adb-ps1" -OutFile "$env:TEMP\\corewatch-oppo-adb.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\\corewatch-oppo-adb.ps1"`;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Clipboard blocked in restricted contexts
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      await onRotateToken();
    } finally {
      setRotating(false);
    }
  };

  const isAndroidAgent = activeSource === 'android-agent';
  const isBrowserDevice = activeSource === 'browser-device';
  const battery = snapshot.battery;
  const profile = snapshot.deviceProfile;

  return (
    <div className="space-y-6">
      {/* Device Mode Selector & Live Status */}
      <section className="p-5 sm:p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              OPPO A38 Hardware & Performance Monitor
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
              Monitor your OPPO A38 directly from its mobile browser via Web APIs, or stream full 8-core MediaTek Helio G85 frequencies, battery mV/mA/°C, thermal zones, and Android processes using Termux or USB ADB.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => onSwitchSource('browser-device')}
              className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                isBrowserDevice
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>{isBrowserDevice ? 'Monitoring This Device' : 'Monitor This Device'}</span>
            </button>

            <button
              onClick={() => onSwitchSource('local-host')}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                activeSource === 'local-host'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50/50 dark:bg-blue-950/30'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              Host Server
            </button>
          </div>
        </div>

        {/* Live Mobile Sensors Strip */}
        <div className="pt-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="py-3 border-b sm:border-b-0 sm:border-r border-slate-100 dark:border-slate-800 pr-4">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">Active Target</span>
            <span className="mt-1 block text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {profile?.model || snapshot.host.hostname}
            </span>
            <span className="mt-0.5 block text-xs font-mono text-slate-500 dark:text-slate-400">
              {snapshot.host.osName}
            </span>
          </div>

          <div className="py-3 border-b sm:border-b-0 xl:border-r border-slate-100 dark:border-slate-800 pr-4">
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <BatteryCharging className="w-3.5 h-3.5" />
              <span>Battery Telemetry</span>
            </span>
            {battery ? (
              <>
                <span className="mt-1 block text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {battery.levelPercent.toFixed(0)}% · {battery.charging ? 'Charging' : 'Discharging'}
                </span>
                <span className="mt-0.5 block text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {battery.temperatureCelsius !== null ? `${battery.temperatureCelsius.toFixed(1)} °C` : 'Temp via Termux/ADB'}
                  {battery.voltageMv !== null ? ` · ${battery.voltageMv} mV` : ''}
                  {battery.currentMa !== null ? ` · ${battery.currentMa} mA` : ''}
                </span>
              </>
            ) : (
              <>
                <span className="mt-1 block text-base font-semibold text-slate-900 dark:text-slate-100">
                  Not active
                </span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                  Tap &ldquo;Monitor This Device&rdquo; on phone
                </span>
              </>
            )}
          </div>

          <div className="py-3 border-b sm:border-b-0 sm:border-r border-slate-100 dark:border-slate-800 pr-4">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              CPU & Graphics
            </span>
            <span className="mt-1 block text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {snapshot.cpu.logicalCores} Cores
              {snapshot.cpu.currentSpeedMhz > 0
                ? ` · ${formatFrequency(snapshot.cpu.currentSpeedMhz)}`
                : ''}
            </span>
            <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400 truncate">
              {snapshot.gpu[0]?.name || profile?.gpuName || 'GPU via device'}
            </span>
          </div>

          <div className="py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Memory & Link
            </span>
            <span className="mt-1 block text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatBytes(snapshot.memory.usedBytes)} / {formatBytes(snapshot.memory.totalBytes)}
            </span>
            <span className="mt-0.5 block text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {profile?.networkType
                ? `${profile.networkType} · ${profile.downlinkMbps ?? 0} Mbps · ${profile.rttMs ?? 0} ms RTT`
                : `RX ${formatBytesPerSec(snapshot.network.rxBytesPerSec)}`}
            </span>
          </div>
        </div>

        {isBrowserDevice && (
          <p className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            Browser Device mode reads real Web APIs directly from your device (Battery API, JS Heap, Network Information, Storage Quota, and WebGL GPU). Android browsers sandbox system-wide CPU % and background app lists—connect Termux or ADB below for full kernel-level OPPO A38 telemetry.
          </p>
        )}
      </section>

      {/* Agent Stream Setup: Termux (On-Phone) & ADB (USB from PC) */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 sm:p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                01. On-Device Termux Agent (No PC Required)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Run directly inside Termux on your OPPO A38 to stream live Helio G85 big.LITTLE clock speeds, per-core load, RAM + ZRAM, battery mV/mA/°C, and processes.
              </p>
            </div>
            <a
              href="/api/agent/script/android-sh"
              download="corewatch-oppo-a38.sh"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .sh</span>
            </a>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Termux One-Line Runner
            </span>
            <button
              onClick={() => copyText('termux-cmd', termuxCmd)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              {copiedId === 'termux-cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'termux-cmd' ? 'Copied' : 'Copy Command'}</span>
            </button>
          </div>
          <pre className="p-3.5 rounded-md bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto border border-slate-800">
            <code>{termuxCmd}</code>
          </pre>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              {agent.connected && agent.platform === 'android'
                ? `Streaming live from ${agent.hostname}`
                : 'Awaiting OPPO A38 agent stream'}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleRotate}
                disabled={rotating}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                <span>Rotate Token</span>
              </button>
              <button
                onClick={() => onSwitchSource('android-agent')}
                disabled={!agent.hostname || agent.platform !== 'android'}
                className={`min-h-[44px] px-3 py-1.5 rounded font-medium disabled:opacity-40 ${
                  isAndroidAgent
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                View Agent Stream
              </button>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Usb className="w-4 h-4 text-slate-500" />
                <span>02. USB / Wireless ADB Bridge (From Windows PC)</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                No apps needed on your OPPO A38. Enable Developer Options → USB Debugging on ColorOS, plug into your Windows PC, and run this PowerShell ADB bridge.
              </p>
            </div>
            <a
              href="/api/agent/script/adb-ps1"
              download="corewatch-oppo-adb.ps1"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .ps1</span>
            </a>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              PowerShell ADB Bridge
            </span>
            <button
              onClick={() => copyText('adb-cmd', adbCmd)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              {copiedId === 'adb-cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'adb-cmd' ? 'Copied' : 'Copy Command'}</span>
            </button>
          </div>
          <pre className="p-3.5 rounded-md bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto border border-slate-800">
            <code>{adbCmd}</code>
          </pre>

          <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
            Pairing token: <code className="font-mono text-slate-700 dark:text-slate-300">{agent.pairingToken}</code>
          </p>
        </div>
      </section>

      {/* OPPO A38 Hardware Profile */}
      <section className="p-5 sm:p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            OPPO A38 Hardware Architecture Baseline
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Reference silicon, memory, display, and battery specifications for CPH2579
          </p>
        </div>
        <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8 divide-y md:divide-y-0 divide-slate-100 dark:divide-slate-800 text-sm">
          {OPPO_A38_SPECS.map((spec) => (
            <div
              key={spec.label}
              className="py-3 flex items-center justify-between gap-4 md:border-b md:border-slate-100 md:dark:border-slate-800"
            >
              <dt className="text-slate-500 dark:text-slate-400 shrink-0">{spec.label}</dt>
              <dd className="font-mono text-xs sm:text-sm text-right text-slate-900 dark:text-slate-100">
                {spec.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
};
