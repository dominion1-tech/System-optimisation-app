import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Download,
  HardDrive,
  ListTree,
  Menu,
  Monitor,
  Moon,
  Network,
  Pause,
  Play,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { CpuView } from './components/CpuView';
import { MemoryStorageView } from './components/MemoryStorageView';
import { NetworkView } from './components/NetworkView';
import { OppoA38View } from './components/OppoA38View';
import { OverviewView, type NavTab } from './components/OverviewView';
import { ProcessesView } from './components/ProcessesView';
import type { ChartPoint } from './components/TelemetryChart';
import { WindowsSetupView } from './components/WindowsSetupView';
import type { TelemetryEnvelope, TelemetrySource } from './types/telemetry';
import { collectBrowserDeviceSnapshot } from './utils/deviceTelemetry';
import { formatTimeShort } from './utils/format';

const MAX_HISTORY = 60;

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', shortLabel: 'Overview', icon: Activity },
  { id: 'cpu', label: 'CPU & Cores', shortLabel: 'CPU', icon: Cpu },
  { id: 'memory', label: 'Memory & Storage', shortLabel: 'Memory', icon: HardDrive },
  { id: 'network', label: 'Network', shortLabel: 'Network', icon: Network },
  { id: 'processes', label: 'Processes', shortLabel: 'Processes', icon: ListTree },
  { id: 'oppo', label: 'OPPO A38', shortLabel: 'OPPO A38', icon: Smartphone },
  { id: 'windows', label: 'Windows Setup', shortLabel: 'Windows', icon: Monitor },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [intervalMs, setIntervalMs] = useState<1000 | 2000 | 5000>(1000);
  const [paused, setPaused] = useState(false);
  const [browserDeviceMode, setBrowserDeviceMode] = useState(false);

  const [envelope, setEnvelope] = useState<TelemetryEnvelope | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cpuHistory, setCpuHistory] = useState<ChartPoint[]>([]);
  const [memHistory, setMemHistory] = useState<ChartPoint[]>([]);
  const [netHistory, setNetHistory] = useState<ChartPoint[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const appendTelemetry = useCallback((next: TelemetryEnvelope) => {
    setEnvelope(next);
    setErrorMsg(null);
    const snap = next.snapshot;

    setCpuHistory((prev) =>
      [
        ...prev,
        {
          timestamp: snap.timestamp,
          primary: snap.cpu.totalUsagePercent,
          secondary: snap.cpu.systemPercent,
        },
      ].slice(-MAX_HISTORY)
    );

    setMemHistory((prev) =>
      [
        ...prev,
        {
          timestamp: snap.timestamp,
          primary: snap.memory.usagePercent,
        },
      ].slice(-MAX_HISTORY)
    );

    setNetHistory((prev) =>
      [
        ...prev,
        {
          timestamp: snap.timestamp,
          primary: snap.network.rxBytesPerSec,
          secondary: snap.network.txBytesPerSec,
        },
      ].slice(-MAX_HISTORY)
    );
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (browserDeviceMode) {
      const sampleDevice = async () => {
        try {
          const devSnap = await collectBrowserDeviceSnapshot();
          if (cancelled) return;
          setEnvelope((prev) => {
            const nextEnv: TelemetryEnvelope = {
              activeSource: 'browser-device',
              agent: prev?.agent ?? {
                connected: false,
                lastSeen: null,
                hostname: null,
                osName: null,
                platform: null,
                pairingToken: '',
              },
              snapshot: devSnap,
            };
            return nextEnv;
          });
          setErrorMsg(null);
          setCpuHistory((prev) =>
            [...prev, { timestamp: devSnap.timestamp, primary: devSnap.cpu.totalUsagePercent, secondary: 0 }].slice(-MAX_HISTORY)
          );
          setMemHistory((prev) =>
            [...prev, { timestamp: devSnap.timestamp, primary: devSnap.memory.usagePercent }].slice(-MAX_HISTORY)
          );
          setNetHistory((prev) =>
            [...prev, { timestamp: devSnap.timestamp, primary: devSnap.network.rxBytesPerSec, secondary: 0 }].slice(-MAX_HISTORY)
          );
        } catch {
          // ignore browser API errors
        }
      };

      sampleDevice();
      if (paused) return () => { cancelled = true; };
      const timer = setInterval(sampleDevice, intervalMs);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }

    const loadInitial = async () => {
      try {
        const res = await fetch('/api/telemetry');
        if (!res.ok) throw new Error(`Telemetry HTTP ${res.status}`);
        const data = (await res.json()) as TelemetryEnvelope;
        if (!cancelled) appendTelemetry(data);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to reach telemetry backend');
        }
      }
    };

    if (!envelope) {
      loadInitial();
    }

    if (paused) return;

    const source = new EventSource(`/api/telemetry/stream?interval=${intervalMs}`);

    source.onmessage = (event) => {
      if (cancelled) return;
      try {
        const data = JSON.parse(event.data) as TelemetryEnvelope;
        appendTelemetry(data);
      } catch {
        // Ignore malformed frame
      }
    };

    source.onerror = () => {
      if (!cancelled) {
        setErrorMsg('Telemetry stream interrupted. Reconnecting...');
      }
    };

    return () => {
      cancelled = true;
      source.close();
    };
  }, [intervalMs, paused, browserDeviceMode, appendTelemetry, envelope === null]);

  const handleSwitchSource = async (nextSource: TelemetrySource) => {
    if (nextSource === 'browser-device') {
      setCpuHistory([]);
      setMemHistory([]);
      setNetHistory([]);
      setBrowserDeviceMode(true);
      return;
    }

    try {
      const res = await fetch('/api/source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: nextSource }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to switch telemetry source');
        return;
      }
      setBrowserDeviceMode(false);
      setCpuHistory([]);
      setMemHistory([]);
      setNetHistory([]);
      appendTelemetry(data as TelemetryEnvelope);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Source switch failed');
    }
  };

  const handleRotateToken = async () => {
    const res = await fetch('/api/agent/rotate-token', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { pairingToken: string };
      setEnvelope((prev) =>
        prev
          ? {
              ...prev,
              agent: {
                ...prev.agent,
                pairingToken: data.pairingToken,
              },
            }
          : prev
      );
    }
  };

  const handleExportSnapshot = () => {
    if (!envelope) return;
    const blob = new Blob([JSON.stringify(envelope.snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `corewatch-${envelope.snapshot.host.hostname}-${envelope.snapshot.timestamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const activeNavLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-4">
      <div>
        <div className="px-2 py-2 mb-6">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            CoreWatch
          </span>
        </div>

        <nav aria-label="Primary sections" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
        <div>
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            Sample Interval
          </span>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800/80">
            {([1000, 2000, 5000] as const).map((ms) => (
              <button
                key={ms}
                onClick={() => setIntervalMs(ms)}
                className={`py-1 text-xs font-mono rounded transition-colors whitespace-nowrap ${
                  intervalMs === ms
                    ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {ms / 1000}s
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Source</span>
          <button
            onClick={() => setActiveTab(envelope?.activeSource === 'windows-agent' ? 'windows' : 'oppo')}
            className="font-mono text-slate-900 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 truncate"
          >
            {envelope?.activeSource === 'windows-agent'
              ? 'Windows Agent'
              : envelope?.activeSource === 'android-agent'
                ? 'OPPO A38 Agent'
                : envelope?.activeSource === 'browser-device'
                  ? 'This Device'
                  : 'Local Host'}
          </button>
        </div>

        <button
          onClick={() => setIsDark((prev) => !prev)}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
        >
          <span>{isDark ? 'Dark Surface' : 'Light Surface'}</span>
          {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E131D] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] h-full bg-white dark:bg-[#0E131D] border-r border-slate-200 dark:border-slate-800 z-10">
            <button
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation"
              className="absolute top-4 right-4 p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-12 lg:h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E131D] flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                CoreWatch
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {activeNavLabel}
              </h1>
              {envelope && (
                <span className="hidden md:inline text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate ml-2">
                  · {envelope.snapshot.host.hostname} · {paused ? 'Paused' : `Sampled ${formatTimeShort(envelope.snapshot.timestamp)}`}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={handleExportSnapshot}
              disabled={!envelope}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>

            <button
              onClick={() => setPaused((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                paused
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white'
              }`}
            >
              {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{paused ? 'Resume' : 'Pause'}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 pb-20 lg:pb-6 max-w-[1440px] w-full mx-auto">
          {errorMsg && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-sm flex items-center justify-between gap-4"
            >
              <span>{errorMsg}</span>
              <button
                onClick={() => setErrorMsg(null)}
                className="text-xs font-medium underline whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {!envelope ? (
            <div className="space-y-6" aria-busy="true" aria-label="Loading system telemetry">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-32 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5"
                  >
                    <div className="h-3 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                    <div className="mt-4 h-7 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
                    <div className="mt-4 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded" />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="h-64 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]" />
                <div className="h-64 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]" />
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  snapshot={envelope.snapshot}
                  cpuHistory={cpuHistory}
                  memHistory={memHistory}
                  onNavigate={setActiveTab}
                />
              )}
              {activeTab === 'cpu' && (
                <CpuView snapshot={envelope.snapshot} cpuHistory={cpuHistory} />
              )}
              {activeTab === 'memory' && (
                <MemoryStorageView snapshot={envelope.snapshot} memHistory={memHistory} />
              )}
              {activeTab === 'network' && (
                <NetworkView snapshot={envelope.snapshot} netHistory={netHistory} />
              )}
              {activeTab === 'processes' && <ProcessesView snapshot={envelope.snapshot} />}
              {activeTab === 'oppo' && (
                <OppoA38View
                  snapshot={envelope.snapshot}
                  agent={envelope.agent}
                  activeSource={envelope.activeSource}
                  onSwitchSource={handleSwitchSource}
                  onRotateToken={handleRotateToken}
                />
              )}
              {activeTab === 'windows' && (
                <WindowsSetupView
                  agent={envelope.agent}
                  activeSource={envelope.activeSource}
                  onSwitchSource={handleSwitchSource}
                  onRotateToken={handleRotateToken}
                />
              )}
            </>
          )}
        </main>

        {/* Mobile Bottom Thumb-Zone Navigation (<= 15% aggregate sticky height with header) */}
        <nav
          aria-label="Mobile quick tabs"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-[#0E131D]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5"
        >
          {(['overview', 'cpu', 'memory', 'processes', 'oppo'] as const).map((tabId) => {
            const item = NAV_ITEMS.find((n) => n.id === tabId)!;
            const Icon = item.icon;
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                onClick={() => setActiveTab(tabId)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-[64px]">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
