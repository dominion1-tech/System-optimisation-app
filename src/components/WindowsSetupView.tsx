import React, { useState } from 'react';
import { Check, Copy, Download, RefreshCw } from 'lucide-react';
import type { AgentConnectionInfo, TelemetrySource } from '../types/telemetry';

interface WindowsSetupViewProps {
  agent: AgentConnectionInfo;
  activeSource: TelemetrySource;
  onSwitchSource: (source: TelemetrySource) => void;
  onRotateToken: () => Promise<void>;
}

const ELECTRON_MAIN_SNIPPET = `// electron-main.cjs — Package CoreWatch as a native Windows .exe desktop app
const { app, BrowserWindow } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

let serverProc;

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'CoreWatch — Windows System Monitor',
    backgroundColor: '#0B0F17',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadURL('http://127.0.0.1:3000');
}

app.whenReady().then(() => {
  serverProc = spawn('node', [path.join(__dirname, 'server.ts')], {
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: 'ignore',
  });
  setTimeout(createWindow, 800);
});

app.on('window-all-closed', () => {
  if (serverProc) serverProc.kill();
  if (process.platform !== 'darwin') app.quit();
});`;

export const WindowsSetupView: React.FC<WindowsSetupViewProps> = ({
  agent,
  activeSource,
  onSwitchSource,
  onRotateToken,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const oneLinerCmd = `irm "${origin}/api/agent/script/ps1" -OutFile "$env:TEMP\\corewatch-agent.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\\corewatch-agent.ps1"`;
  const localRunCmd = `git clone <your-repo> && cd corewatch && npm install && npm run build && npm start`;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Clipboard blocked in some iframe contexts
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

  return (
    <div className="space-y-6">
      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Windows 10 / 11 Real-Time Telemetry & Desktop Build
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
              Stream live hardware counters from your Windows PC directly into this dashboard using PowerShell CIM/WMI sensors, or run CoreWatch locally as a standalone Windows desktop application.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <a
              href="/api/agent/script/ps1"
              download="corewatch-agent.ps1"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Windows Agent (.ps1)</span>
            </a>
          </div>
        </div>

        {/* Agent Connection State */}
        <div className="py-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Windows Agent Status
            </p>
            <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
              {agent.connected
                ? `Connected to ${agent.hostname} (${agent.osName})`
                : agent.hostname
                  ? `Last connected to ${agent.hostname} · Waiting for next heartbeat`
                  : 'Waiting for Windows PowerShell agent connection'}
            </p>
            <p className="mt-0.5 text-xs font-mono text-slate-500 dark:text-slate-400">
              Pairing Token: {agent.pairingToken}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleRotate}
              disabled={rotating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
              <span>Rotate Token</span>
            </button>

            <div className="flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800/80">
              <button
                onClick={() => onSwitchSource('local-host')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  activeSource === 'local-host'
                    ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Host Server
              </button>
              <button
                onClick={() => onSwitchSource('windows-agent')}
                disabled={!agent.hostname}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                  activeSource === 'windows-agent'
                    ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Windows Agent
              </button>
            </div>
          </div>
        </div>

        {/* Option 1: Live PowerShell Stream */}
        <div className="pt-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              01. Stream Your Windows PC Now (PowerShell)
            </h3>
            <button
              onClick={() => copyText('ps-cmd', oneLinerCmd)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              {copiedId === 'ps-cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'ps-cmd' ? 'Copied' : 'Copy Command'}</span>
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Open Windows Terminal or PowerShell on your Windows 10/11 machine and run this command. It queries native Win32_Processor, Win32_VideoController, Win32_LogicalDisk, and Get-Process counters every second without installing third-party drivers.
          </p>
          <pre className="p-3.5 rounded-md bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto border border-slate-800">
            <code>{oneLinerCmd}</code>
          </pre>
        </div>
      </section>

      {/* Option 2: Native Windows Desktop Packaging */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            02. Run Natively on Windows via Node.js
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            CoreWatch&apos;s backend automatically detects <code className="text-xs px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">win32</code> and switches to native Windows PowerShell CIM/WMI collectors for CPU, RAM, NTFS drives, GPU adapters, and Windows processes.
          </p>
          <div className="flex items-center justify-between pt-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Windows Terminal Startup
            </span>
            <button
              onClick={() => copyText('local-cmd', localRunCmd)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              {copiedId === 'local-cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'local-cmd' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-3.5 rounded-md bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto border border-slate-800">
            <code>{localRunCmd}</code>
          </pre>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Native Windows Collectors Included
            </h4>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">CPU & Cores</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300">\Processor(*)\% Processor Time</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Memory & Pagefile</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300">Win32_OperatingSystem</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">GPU & VRAM</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300">Win32_VideoController</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">NTFS / ReFS Drives</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300">Win32_LogicalDisk</dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              03. Package as a Windows .exe (Electron)
            </h3>
            <button
              onClick={() => copyText('electron-code', ELECTRON_MAIN_SNIPPET)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              {copiedId === 'electron-code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'electron-code' ? 'Copied' : 'Copy File'}</span>
            </button>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Wrap this application in Electron (<code className="text-xs px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">electron-builder --win nsis</code>) or Tauri to distribute an installable Windows system monitor executable with zero browser chrome.
          </p>
          <pre className="p-3.5 rounded-md bg-slate-950 text-slate-100 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-64 border border-slate-800">
            <code>{ELECTRON_MAIN_SNIPPET}</code>
          </pre>
        </div>
      </section>
    </div>
  );
};
