import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AgentConnectionInfo,
  CoreMetric,
  GpuMetrics,
  NetworkInterfaceMetric,
  ProcessItem,
  StorageVolume,
  SystemSnapshot,
  TelemetryEnvelope,
  TelemetrySource,
} from './src/types/telemetry.ts';

dotenv.config();

const execFileAsync = promisify(execFile);
const PORT = 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface CpuTimesSample {
  user: number;
  nice: number;
  sys: number;
  idle: number;
  irq: number;
}

interface NetDevSample {
  rxBytes: number;
  txBytes: number;
  rxPackets: number;
  txPackets: number;
  timestamp: number;
}

interface DiskIoSample {
  readBytes: number;
  writeBytes: number;
  timestamp: number;
}

let prevCpuTimes: CpuTimesSample[] | null = null;
let prevNetSamples: Map<string, NetDevSample> = new Map();
let prevDiskSample: DiskIoSample | null = null;

let pairingToken = crypto.randomBytes(20).toString('hex');
let activeSource: TelemetrySource = 'local-host';
let latestAgentSnapshot: SystemSnapshot | null = null;
let lastAgentSeen: number | null = null;

const sseClients = new Set<{
  res: Response;
  intervalMs: number;
  lastSent: number;
}>();

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, round1(val)));
}

function sampleCpuMetrics(): SystemSnapshot['cpu'] {
  const cpus = os.cpus();
  const currentTimes: CpuTimesSample[] = cpus.map((c) => ({
    user: c.times.user,
    nice: c.times.nice,
    sys: c.times.sys,
    idle: c.times.idle,
    irq: c.times.irq,
  }));

  const cores: CoreMetric[] = [];
  let sumUser = 0;
  let sumSys = 0;
  let sumIdle = 0;
  let sumTotal = 0;

  for (let i = 0; i < cpus.length; i++) {
    const curr = currentTimes[i];
    const prev = prevCpuTimes?.[i];

    let userDelta = curr.user + curr.nice;
    let sysDelta = curr.sys + curr.irq;
    let idleDelta = curr.idle;

    if (prev) {
      userDelta = Math.max(0, curr.user + curr.nice - (prev.user + prev.nice));
      sysDelta = Math.max(0, curr.sys + curr.irq - (prev.sys + prev.irq));
      idleDelta = Math.max(0, curr.idle - prev.idle);
    }

    const totalDelta = userDelta + sysDelta + idleDelta;
    const userPct = totalDelta > 0 ? (userDelta / totalDelta) * 100 : 0;
    const sysPct = totalDelta > 0 ? (sysDelta / totalDelta) * 100 : 0;
    const usagePct = totalDelta > 0 ? ((userDelta + sysDelta) / totalDelta) * 100 : 0;

    sumUser += userDelta;
    sumSys += sysDelta;
    sumIdle += idleDelta;
    sumTotal += totalDelta;

    cores.push({
      id: i,
      usagePercent: clampPercent(usagePct),
      userPercent: clampPercent(userPct),
      systemPercent: clampPercent(sysPct),
      speedMhz: cpus[i].speed || 0,
    });
  }

  prevCpuTimes = currentTimes;

  const totalUsage = sumTotal > 0 ? ((sumUser + sumSys) / sumTotal) * 100 : 0;
  const totalUser = sumTotal > 0 ? (sumUser / sumTotal) * 100 : 0;
  const totalSys = sumTotal > 0 ? (sumSys / sumTotal) * 100 : 0;
  const totalIdle = sumTotal > 0 ? (sumIdle / sumTotal) * 100 : 100;

  const speeds = cpus.map((c) => c.speed).filter((s) => s > 0);
  const avgSpeed = speeds.length > 0 ? Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length) : 0;

  let temperatureCelsius: number | null = null;
  if (process.platform === 'linux') {
    try {
      const thermalDir = '/sys/class/thermal';
      if (fs.existsSync(thermalDir)) {
        const zones = fs.readdirSync(thermalDir).filter((z) => z.startsWith('thermal_zone'));
        for (const zone of zones) {
          const tempRaw = fs.readFileSync(path.join(thermalDir, zone, 'temp'), 'utf8').trim();
          const milli = Number(tempRaw);
          if (Number.isFinite(milli) && milli > 0) {
            temperatureCelsius = round1(milli > 1000 ? milli / 1000 : milli);
            break;
          }
        }
      }
    } catch {
      temperatureCelsius = null;
    }
  }

  const rawLoad = os.loadavg();
  const loadAverage: [number, number, number] = [
    round1(rawLoad[0] ?? 0),
    round1(rawLoad[1] ?? 0),
    round1(rawLoad[2] ?? 0),
  ];

  return {
    model: cpus[0]?.model?.trim() || 'Unknown Processor',
    physicalCores: Math.max(1, Math.floor(cpus.length / 2) || cpus.length),
    logicalCores: cpus.length || 1,
    baseSpeedMhz: avgSpeed,
    currentSpeedMhz: avgSpeed,
    totalUsagePercent: clampPercent(totalUsage),
    userPercent: clampPercent(totalUser),
    systemPercent: clampPercent(totalSys),
    idlePercent: clampPercent(totalIdle),
    loadAverage,
    temperatureCelsius,
    cores,
  };
}

function sampleMemoryMetrics(): SystemSnapshot['memory'] {
  const totalFallback = os.totalmem();
  const freeFallback = os.freemem();

  if (process.platform === 'linux') {
    try {
      const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
      const map = new Map<string, number>();
      for (const line of meminfo.split('\n')) {
        const match = /^([^:]+):\s+(\d+)/.exec(line);
        if (match) {
          map.set(match[1], Number(match[2]) * 1024);
        }
      }

      const total = map.get('MemTotal') ?? totalFallback;
      const free = map.get('MemFree') ?? freeFallback;
      const available = map.get('MemAvailable') ?? free;
      const buffers = map.get('Buffers') ?? 0;
      const cached = (map.get('Cached') ?? 0) + (map.get('SReclaimable') ?? 0);
      const swapTotal = map.get('SwapTotal') ?? 0;
      const swapFree = map.get('SwapFree') ?? 0;
      const used = Math.max(0, total - available);

      return {
        totalBytes: total,
        usedBytes: used,
        freeBytes: free,
        availableBytes: available,
        cachedBytes: cached,
        buffersBytes: buffers,
        swapTotalBytes: swapTotal,
        swapUsedBytes: Math.max(0, swapTotal - swapFree),
        usagePercent: total > 0 ? clampPercent((used / total) * 100) : 0,
      };
    } catch {
      // Fallback to Node os module
    }
  }

  const used = Math.max(0, totalFallback - freeFallback);
  return {
    totalBytes: totalFallback,
    usedBytes: used,
    freeBytes: freeFallback,
    availableBytes: freeFallback,
    cachedBytes: 0,
    buffersBytes: 0,
    swapTotalBytes: 0,
    swapUsedBytes: 0,
    usagePercent: totalFallback > 0 ? clampPercent((used / totalFallback) * 100) : 0,
  };
}

function sampleLinuxDiskThroughput(): { readPerSec: number | null; writePerSec: number | null } {
  if (process.platform !== 'linux') return { readPerSec: null, writePerSec: null };
  try {
    const raw = fs.readFileSync('/proc/diskstats', 'utf8');
    let readSectors = 0;
    let writeSectors = 0;
    for (const line of raw.split('\n')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 14) continue;
      const devName = parts[2];
      if (/^(loop|ram|dm-)/.test(devName)) continue;
      if (/^(sd[a-z]|vd[a-z]|nvme\d+n\d+|xvd[a-z])$/.test(devName)) {
        readSectors += Number(parts[5]) || 0;
        writeSectors += Number(parts[9]) || 0;
      }
    }
    const now = Date.now();
    const readBytes = readSectors * 512;
    const writeBytes = writeSectors * 512;

    if (!prevDiskSample) {
      prevDiskSample = { readBytes, writeBytes, timestamp: now };
      return { readPerSec: 0, writePerSec: 0 };
    }

    const dtSec = Math.max(0.1, (now - prevDiskSample.timestamp) / 1000);
    const readPerSec = Math.max(0, Math.round((readBytes - prevDiskSample.readBytes) / dtSec));
    const writePerSec = Math.max(0, Math.round((writeBytes - prevDiskSample.writeBytes) / dtSec));
    prevDiskSample = { readBytes, writeBytes, timestamp: now };
    return { readPerSec, writePerSec };
  } catch {
    return { readPerSec: null, writePerSec: null };
  }
}

async function sampleStorageMetrics(): Promise<StorageVolume[]> {
  const throughput = sampleLinuxDiskThroughput();

  if (process.platform === 'win32') {
    try {
      const psScript =
        'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,FileSystem,Size,FreeSpace | ConvertTo-Json -Compress';
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], {
        timeout: 3000,
      });
      const parsed = JSON.parse(stdout || '[]');
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list
        .filter((d) => d && d.Size > 0)
        .map((d) => {
          const total = Number(d.Size) || 0;
          const free = Number(d.FreeSpace) || 0;
          const used = Math.max(0, total - free);
          return {
            mount: String(d.DeviceID || 'C:'),
            filesystem: String(d.FileSystem || 'NTFS'),
            totalBytes: total,
            usedBytes: used,
            availableBytes: free,
            usagePercent: total > 0 ? clampPercent((used / total) * 100) : 0,
            readBytesPerSec: null,
            writeBytesPerSec: null,
          };
        });
    } catch {
      return [];
    }
  }

  try {
    const { stdout } = await execFileAsync('df', ['-kP'], { timeout: 2000 });
    const lines = stdout.trim().split('\n').slice(1);
    const volumes: StorageVolume[] = [];
    const seenMounts = new Set<string>();

    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 6) continue;
      const filesystem = parts[0];
      const totalKb = Number(parts[1]);
      const usedKb = Number(parts[2]);
      const availKb = Number(parts[3]);
      const mount = parts.slice(5).join(' ');

      if (!Number.isFinite(totalKb) || totalKb <= 0) continue;
      if (/^(tmpfs|devtmpfs|udev|shm|overlay-shm)$/.test(filesystem) && mount !== '/') continue;
      if (seenMounts.has(mount)) continue;
      seenMounts.add(mount);

      const totalBytes = totalKb * 1024;
      const usedBytes = usedKb * 1024;
      const availableBytes = availKb * 1024;

      volumes.push({
        mount,
        filesystem,
        totalBytes,
        usedBytes,
        availableBytes,
        usagePercent: totalBytes > 0 ? clampPercent((usedBytes / totalBytes) * 100) : 0,
        readBytesPerSec: mount === '/' ? throughput.readPerSec : null,
        writeBytesPerSec: mount === '/' ? throughput.writePerSec : null,
      });
    }

    if (volumes.length > 0) {
      return volumes.slice(0, 8);
    }
  } catch {
    // Fallback to statfsSync on '/'
  }

  try {
    const stat = fs.statfsSync('/');
    const totalBytes = stat.blocks * stat.bsize;
    const availableBytes = stat.bavail * stat.bsize;
    const usedBytes = Math.max(0, totalBytes - stat.bfree * stat.bsize);
    return [
      {
        mount: '/',
        filesystem: 'rootfs',
        totalBytes,
        usedBytes,
        availableBytes,
        usagePercent: totalBytes > 0 ? clampPercent((usedBytes / totalBytes) * 100) : 0,
        readBytesPerSec: throughput.readPerSec,
        writeBytesPerSec: throughput.writePerSec,
      },
    ];
  } catch {
    return [];
  }
}

function sampleNetworkMetrics(): SystemSnapshot['network'] {
  const ifaces = os.networkInterfaces();
  const procStats = new Map<
    string,
    { rxBytes: number; txBytes: number; rxPackets: number; txPackets: number }
  >();

  if (process.platform === 'linux') {
    try {
      const raw = fs.readFileSync('/proc/net/dev', 'utf8');
      const lines = raw.split('\n').slice(2);
      for (const line of lines) {
        const colonIdx = line.indexOf(':');
        if (colonIdx === -1) continue;
        const name = line.slice(0, colonIdx).trim();
        const cols = line
          .slice(colonIdx + 1)
          .trim()
          .split(/\s+/)
          .map(Number);
        if (cols.length >= 10) {
          procStats.set(name, {
            rxBytes: cols[0] || 0,
            rxPackets: cols[1] || 0,
            txBytes: cols[8] || 0,
            txPackets: cols[9] || 0,
          });
        }
      }
    } catch {
      // ignore
    }
  }

  const now = Date.now();
  const list: NetworkInterfaceMetric[] = [];
  let totalRxRate = 0;
  let totalTxRate = 0;
  let totalRxPktRate = 0;
  let totalTxPktRate = 0;

  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs || addrs.length === 0) continue;
    const v4 = addrs.find((a) => a.family === 'IPv4');
    const v6 = addrs.find((a) => a.family === 'IPv6');
    const internal = addrs.every((a) => a.internal);
    const mac = addrs.find((a) => a.mac && a.mac !== '00:00:00:00:00:00')?.mac ?? null;

    const counters = procStats.get(name);
    let rxRate = 0;
    let txRate = 0;
    let rxPktRate = 0;
    let txPktRate = 0;

    if (counters) {
      const prev = prevNetSamples.get(name);
      if (prev) {
        const dtSec = Math.max(0.1, (now - prev.timestamp) / 1000);
        rxRate = Math.max(0, Math.round((counters.rxBytes - prev.rxBytes) / dtSec));
        txRate = Math.max(0, Math.round((counters.txBytes - prev.txBytes) / dtSec));
        rxPktRate = Math.max(0, Math.round((counters.rxPackets - prev.rxPackets) / dtSec));
        txPktRate = Math.max(0, Math.round((counters.txPackets - prev.txPackets) / dtSec));
      }
      prevNetSamples.set(name, {
        ...counters,
        timestamp: now,
      });
    }

    if (!internal) {
      totalRxRate += rxRate;
      totalTxRate += txRate;
      totalRxPktRate += rxPktRate;
      totalTxPktRate += txPktRate;
    }

    list.push({
      name,
      ipv4: v4?.address ?? null,
      ipv6: v6?.address ?? null,
      mac,
      rxBytesPerSec: rxRate,
      txBytesPerSec: txRate,
      totalRxBytes: counters?.rxBytes ?? 0,
      totalTxBytes: counters?.txBytes ?? 0,
      internal,
    });
  }

  return {
    rxBytesPerSec: totalRxRate,
    txBytesPerSec: totalTxRate,
    rxPacketsPerSec: totalRxPktRate,
    txPacketsPerSec: totalTxPktRate,
    interfaces: list,
  };
}

async function sampleProcesses(): Promise<{
  processes: ProcessItem[];
  summary: SystemSnapshot['processSummary'];
}> {
  if (process.platform === 'win32') {
    try {
      const psCmd =
        'Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 60 Id,ProcessName,CPU,WorkingSet64,Responding | ConvertTo-Json -Compress';
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psCmd], {
        timeout: 3000,
      });
      const totalMem = os.totalmem() || 1;
      const parsed = JSON.parse(stdout || '[]');
      const rows = Array.isArray(parsed) ? parsed : [parsed];
      const processes: ProcessItem[] = rows.map((p) => {
        const memBytes = Number(p.WorkingSet64) || 0;
        return {
          pid: Number(p.Id) || 0,
          ppid: 0,
          name: String(p.ProcessName || 'unknown'),
          user: 'SYSTEM',
          cpuPercent: round1(Number(p.CPU) || 0),
          memoryPercent: clampPercent((memBytes / totalMem) * 100),
          memoryBytes: memBytes,
          state: p.Responding === false ? 'Stopped' : 'Running',
          command: String(p.ProcessName || ''),
        };
      });
      return {
        processes,
        summary: {
          total: processes.length,
          running: processes.filter((p) => p.state === 'Running').length,
          sleeping: processes.filter((p) => p.state !== 'Running').length,
        },
      };
    } catch {
      return { processes: [], summary: { total: 0, running: 0, sleeping: 0 } };
    }
  }

  try {
    const { stdout } = await execFileAsync(
      'ps',
      ['-eo', 'pid,ppid,user:20,%cpu,%mem,rss,stat,comm,args', '--sort=-%cpu'],
      { timeout: 2000, maxBuffer: 1024 * 1024 }
    );
    const lines = stdout.trim().split('\n').slice(1);
    const processes: ProcessItem[] = [];
    let running = 0;
    let sleeping = 0;

    for (const line of lines) {
      const match =
        /^\s*(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(
          line
        );
      if (!match) continue;
      const stat = match[7];
      const isRunning = stat.startsWith('R');
      if (isRunning) running++;
      else sleeping++;

      if (processes.length < 75) {
        processes.push({
          pid: Number(match[1]),
          ppid: Number(match[2]),
          user: match[3],
          cpuPercent: round1(Number(match[4])),
          memoryPercent: round1(Number(match[5])),
          memoryBytes: Number(match[6]) * 1024,
          state: stat.startsWith('R')
            ? 'Running'
            : stat.startsWith('S') || stat.startsWith('I')
              ? 'Sleeping'
              : stat.startsWith('Z')
                ? 'Zombie'
                : stat,
          name: match[8],
          command: (match[9] || match[8]).slice(0, 160),
        });
      }
    }

    return {
      processes,
      summary: {
        total: lines.length,
        running,
        sleeping,
      },
    };
  } catch {
    return { processes: [], summary: { total: 0, running: 0, sleeping: 0 } };
  }
}

async function sampleWindowsGpu(): Promise<GpuMetrics[]> {
  if (process.platform !== 'win32') return [];
  try {
    const psCmd =
      'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,AdapterRAM | ConvertTo-Json -Compress';
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psCmd], {
      timeout: 3000,
    });
    const parsed = JSON.parse(stdout || '[]');
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows
      .filter((g) => g && g.Name)
      .map((g) => ({
        name: String(g.Name),
        driverVersion: g.DriverVersion ? String(g.DriverVersion) : null,
        vramTotalBytes: g.AdapterRAM ? Number(g.AdapterRAM) : null,
        vramUsedBytes: null,
        utilizationPercent: null,
        temperatureCelsius: null,
      }));
  } catch {
    return [];
  }
}

function getPrettyOsName(): string {
  if (process.platform === 'win32') {
    return `Windows ${os.release()} (${os.arch()})`;
  }
  try {
    if (fs.existsSync('/etc/os-release')) {
      const content = fs.readFileSync('/etc/os-release', 'utf8');
      const match = /^PRETTY_NAME="([^"]+)"/m.exec(content);
      if (match) return match[1];
    }
  } catch {
    // ignore
  }
  return `${os.type()} ${os.release()}`;
}

async function collectLocalSnapshot(): Promise<SystemSnapshot> {
  const [storage, procData, gpu] = await Promise.all([
    sampleStorageMetrics(),
    sampleProcesses(),
    sampleWindowsGpu(),
  ]);

  return {
    timestamp: Date.now(),
    source: 'local-host',
    host: {
      hostname: os.hostname(),
      platform: process.platform,
      osName: getPrettyOsName(),
      arch: os.arch(),
      uptimeSeconds: Math.floor(os.uptime()),
      kernelVersion: os.release(),
    },
    cpu: sampleCpuMetrics(),
    memory: sampleMemoryMetrics(),
    gpu,
    storage,
    network: sampleNetworkMetrics(),
    processes: procData.processes,
    processSummary: procData.summary,
  };
}

function getAgentStatus(): AgentConnectionInfo {
  const connected = lastAgentSeen !== null && Date.now() - lastAgentSeen < 15000;
  return {
    connected,
    lastSeen: lastAgentSeen,
    hostname: latestAgentSnapshot?.host.hostname ?? null,
    osName: latestAgentSnapshot?.host.osName ?? null,
    platform: latestAgentSnapshot?.host.platform ?? null,
    pairingToken,
  };
}

async function getCurrentEnvelope(): Promise<TelemetryEnvelope> {
  const useAgent =
    (activeSource === 'windows-agent' || activeSource === 'android-agent') &&
    latestAgentSnapshot !== null;
  const effectiveSource: TelemetrySource = useAgent
    ? latestAgentSnapshot!.source
    : 'local-host';
  const snapshot = useAgent ? latestAgentSnapshot! : await collectLocalSnapshot();
  return {
    activeSource: effectiveSource,
    agent: getAgentStatus(),
    snapshot,
  };
}

function normalizeAgentPayload(raw: unknown): SystemSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const hostObj = (body.host && typeof body.host === 'object' ? body.host : {}) as Record<
    string,
    unknown
  >;
  const cpuObj = (body.cpu && typeof body.cpu === 'object' ? body.cpu : {}) as Record<
    string,
    unknown
  >;
  const memObj = (body.memory && typeof body.memory === 'object' ? body.memory : {}) as Record<
    string,
    unknown
  >;

  const totalMem = Math.max(1, Number(memObj.totalBytes) || 1);
  const usedMem = Math.max(0, Number(memObj.usedBytes) || 0);
  const freeMem = Math.max(0, Number(memObj.freeBytes) || totalMem - usedMem);

  const rawCores = Array.isArray(cpuObj.cores) ? cpuObj.cores : [];
  const cores: CoreMetric[] = rawCores.slice(0, 256).map((c, idx) => {
    const item = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
    const usage = clampPercent(Number(item.usagePercent) || 0);
    return {
      id: Number(item.id ?? idx),
      usagePercent: usage,
      userPercent: clampPercent(Number(item.userPercent) || usage * 0.75),
      systemPercent: clampPercent(Number(item.systemPercent) || usage * 0.25),
      speedMhz: Number(item.speedMhz) || Number(cpuObj.currentSpeedMhz) || 0,
    };
  });

  const rawGpus = Array.isArray(body.gpu) ? body.gpu : [];
  const gpu: GpuMetrics[] = rawGpus.slice(0, 16).map((g) => {
    const item = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
    return {
      name: String(item.name || 'Windows Display Adapter'),
      driverVersion: item.driverVersion ? String(item.driverVersion) : null,
      vramTotalBytes:
        typeof item.vramTotalBytes === 'number' && Number.isFinite(item.vramTotalBytes)
          ? item.vramTotalBytes
          : null,
      vramUsedBytes:
        typeof item.vramUsedBytes === 'number' && Number.isFinite(item.vramUsedBytes)
          ? item.vramUsedBytes
          : null,
      utilizationPercent:
        typeof item.utilizationPercent === 'number' && Number.isFinite(item.utilizationPercent)
          ? clampPercent(item.utilizationPercent)
          : null,
      temperatureCelsius:
        typeof item.temperatureCelsius === 'number' && Number.isFinite(item.temperatureCelsius)
          ? round1(item.temperatureCelsius)
          : null,
    };
  });

  const rawStorage = Array.isArray(body.storage) ? body.storage : [];
  const storage: StorageVolume[] = rawStorage.slice(0, 32).map((s) => {
    const item = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    const total = Math.max(1, Number(item.totalBytes) || 1);
    const used = Math.max(0, Number(item.usedBytes) || 0);
    return {
      mount: String(item.mount || 'C:'),
      filesystem: String(item.filesystem || 'NTFS'),
      totalBytes: total,
      usedBytes: used,
      availableBytes: Math.max(0, Number(item.availableBytes) || total - used),
      usagePercent: clampPercent(Number(item.usagePercent) || (used / total) * 100),
      readBytesPerSec:
        typeof item.readBytesPerSec === 'number' ? Math.max(0, item.readBytesPerSec) : null,
      writeBytesPerSec:
        typeof item.writeBytesPerSec === 'number' ? Math.max(0, item.writeBytesPerSec) : null,
    };
  });

  const netObj = (body.network && typeof body.network === 'object' ? body.network : {}) as Record<
    string,
    unknown
  >;
  const rawIfaces = Array.isArray(netObj.interfaces) ? netObj.interfaces : [];
  const interfaces: NetworkInterfaceMetric[] = rawIfaces.slice(0, 32).map((n) => {
    const item = (n && typeof n === 'object' ? n : {}) as Record<string, unknown>;
    return {
      name: String(item.name || 'Ethernet'),
      ipv4: item.ipv4 ? String(item.ipv4) : null,
      ipv6: item.ipv6 ? String(item.ipv6) : null,
      mac: item.mac ? String(item.mac) : null,
      rxBytesPerSec: Math.max(0, Number(item.rxBytesPerSec) || 0),
      txBytesPerSec: Math.max(0, Number(item.txBytesPerSec) || 0),
      totalRxBytes: Math.max(0, Number(item.totalRxBytes) || 0),
      totalTxBytes: Math.max(0, Number(item.totalTxBytes) || 0),
      internal: Boolean(item.internal),
    };
  });

  const rawProcs = Array.isArray(body.processes) ? body.processes : [];
  const processes: ProcessItem[] = rawProcs.slice(0, 100).map((p) => {
    const item = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const memBytes = Math.max(0, Number(item.memoryBytes) || 0);
    return {
      pid: Number(item.pid) || 0,
      ppid: Number(item.ppid) || 0,
      name: String(item.name || 'process.exe'),
      user: String(item.user || 'Windows'),
      cpuPercent: clampPercent(Number(item.cpuPercent) || 0),
      memoryPercent: clampPercent(Number(item.memoryPercent) || (memBytes / totalMem) * 100),
      memoryBytes: memBytes,
      state: String(item.state || 'Running'),
      command: String(item.command || item.name || ''),
    };
  });

  const totalUsage = clampPercent(Number(cpuObj.totalUsagePercent) || 0);
  const rawPlatform = String(hostObj.platform || '').toLowerCase();
  const isAndroid = body.source === 'android-agent' || rawPlatform === 'android';
  const normalizedSource: TelemetrySource = isAndroid ? 'android-agent' : 'windows-agent';

  const batRaw =
    body.battery && typeof body.battery === 'object'
      ? (body.battery as Record<string, unknown>)
      : null;
  const battery = batRaw
    ? {
        levelPercent: clampPercent(Number(batRaw.levelPercent) || 0),
        charging: Boolean(batRaw.charging),
        temperatureCelsius:
          typeof batRaw.temperatureCelsius === 'number' &&
          Number.isFinite(batRaw.temperatureCelsius)
            ? round1(batRaw.temperatureCelsius)
            : null,
        voltageMv:
          typeof batRaw.voltageMv === 'number' && Number.isFinite(batRaw.voltageMv)
            ? Math.round(batRaw.voltageMv)
            : null,
        currentMa:
          typeof batRaw.currentMa === 'number' && Number.isFinite(batRaw.currentMa)
            ? Math.round(batRaw.currentMa)
            : null,
        technology: batRaw.technology ? String(batRaw.technology) : null,
        health: batRaw.health ? String(batRaw.health) : null,
        chargingTimeSec: null,
        dischargingTimeSec: null,
      }
    : null;

  const devRaw =
    body.deviceProfile && typeof body.deviceProfile === 'object'
      ? (body.deviceProfile as Record<string, unknown>)
      : null;
  const deviceProfile = devRaw
    ? {
        manufacturer: String(devRaw.manufacturer || (isAndroid ? 'OPPO' : 'Unknown')),
        model: String(devRaw.model || hostObj.hostname || 'Device'),
        chipset: String(devRaw.chipset || cpuObj.model || ''),
        gpuName: String(devRaw.gpuName || gpu[0]?.name || ''),
        displaySpec: String(devRaw.displaySpec || ''),
        networkType: devRaw.networkType ? String(devRaw.networkType) : undefined,
        downlinkMbps:
          typeof devRaw.downlinkMbps === 'number' ? round1(devRaw.downlinkMbps) : undefined,
        rttMs: typeof devRaw.rttMs === 'number' ? Math.round(devRaw.rttMs) : undefined,
      }
    : null;

  return {
    timestamp: Date.now(),
    source: normalizedSource,
    host: {
      hostname: String(hostObj.hostname || (isAndroid ? 'OPPO-A38' : 'WINDOWS-PC')),
      platform: isAndroid ? 'android' : 'win32',
      osName: String(
        hostObj.osName || (isAndroid ? 'Android / ColorOS' : 'Microsoft Windows 11')
      ),
      arch: String(hostObj.arch || (isAndroid ? 'arm64' : 'x64')),
      uptimeSeconds: Math.max(0, Math.floor(Number(hostObj.uptimeSeconds) || 0)),
      kernelVersion: String(hostObj.kernelVersion || (isAndroid ? '4.19' : '10.0')),
    },
    cpu: {
      model: String(cpuObj.model || (isAndroid ? 'MediaTek Helio G85' : 'Windows Processor')),
      physicalCores: Math.max(1, Number(cpuObj.physicalCores) || cores.length || 1),
      logicalCores: Math.max(1, Number(cpuObj.logicalCores) || cores.length || 1),
      baseSpeedMhz: Number(cpuObj.baseSpeedMhz) || 0,
      currentSpeedMhz: Number(cpuObj.currentSpeedMhz) || Number(cpuObj.baseSpeedMhz) || 0,
      totalUsagePercent: totalUsage,
      userPercent: clampPercent(Number(cpuObj.userPercent) || totalUsage * 0.75),
      systemPercent: clampPercent(Number(cpuObj.systemPercent) || totalUsage * 0.25),
      idlePercent: clampPercent(100 - totalUsage),
      loadAverage: [0, 0, 0],
      temperatureCelsius:
        typeof cpuObj.temperatureCelsius === 'number' && Number.isFinite(cpuObj.temperatureCelsius)
          ? round1(cpuObj.temperatureCelsius)
          : null,
      cores,
    },
    memory: {
      totalBytes: totalMem,
      usedBytes: usedMem,
      freeBytes: freeMem,
      availableBytes: Math.max(0, Number(memObj.availableBytes) || freeMem),
      cachedBytes: Math.max(0, Number(memObj.cachedBytes) || 0),
      buffersBytes: Math.max(0, Number(memObj.buffersBytes) || 0),
      swapTotalBytes: Math.max(0, Number(memObj.swapTotalBytes) || 0),
      swapUsedBytes: Math.max(0, Number(memObj.swapUsedBytes) || 0),
      usagePercent: clampPercent(Number(memObj.usagePercent) || (usedMem / totalMem) * 100),
    },
    gpu,
    storage,
    network: {
      rxBytesPerSec: Math.max(0, Number(netObj.rxBytesPerSec) || 0),
      txBytesPerSec: Math.max(0, Number(netObj.txBytesPerSec) || 0),
      rxPacketsPerSec: Math.max(0, Number(netObj.rxPacketsPerSec) || 0),
      txPacketsPerSec: Math.max(0, Number(netObj.txPacketsPerSec) || 0),
      interfaces,
    },
    processes,
    processSummary: {
      total: Number((body.processSummary as Record<string, unknown> | undefined)?.total) || processes.length,
      running:
        Number((body.processSummary as Record<string, unknown> | undefined)?.running) ||
        processes.filter((p) => p.state === 'Running').length,
      sleeping:
        Number((body.processSummary as Record<string, unknown> | undefined)?.sleeping) ||
        processes.filter((p) => p.state !== 'Running').length,
    },
    battery,
    deviceProfile,
  };
}

function buildWindowsPowerShellAgent(serverOrigin: string, token: string): string {
  return `# CoreWatch Windows Telemetry Agent (PowerShell 5.1 / 7+)
# Streams real-time Windows hardware and performance metrics to your CoreWatch dashboard.

param(
  [string]$Endpoint = "${serverOrigin}/api/agent/ingest",
  [string]$Token = "${token}",
  [int]$IntervalSeconds = 1
)

$ErrorActionPreference = "SilentlyContinue"
Write-Host "CoreWatch Windows Agent started." -ForegroundColor Cyan
Write-Host "Target endpoint: $Endpoint"
Write-Host "Press Ctrl+C to stop."

$cpuInfo = Get-CimInstance Win32_Processor | Select-Object -First 1
$osInfo = Get-CimInstance Win32_OperatingSystem
$logicalCores = [int]$cpuInfo.NumberOfLogicalProcessors
if ($logicalCores -lt 1) { $logicalCores = [Environment]::ProcessorCount }
$physicalCores = [int]$cpuInfo.NumberOfCores
if ($physicalCores -lt 1) { $physicalCores = $logicalCores }

$prevProcTimes = @{}
$prevSampleTime = Get-Date

while ($true) {
  try {
    $now = Get-Date
    $elapsedSec = [Math]::Max(0.2, ($now - $prevSampleTime).TotalSeconds)

    # CPU counters (total + per-core)
    $cpuSamples = (Get-Counter "\\Processor(*)\\% Processor Time" -ErrorAction SilentlyContinue).CounterSamples
    $totalCpu = 0.0
    $cores = @()
    foreach ($s in $cpuSamples) {
      if ($s.InstanceName -eq "_total") {
        $totalCpu = [Math]::Round([Math]::Min(100, [Math]::Max(0, $s.CookedValue)), 1)
      } elseif ($s.InstanceName -match "^\\d+$") {
        $cores += @{
          id = [int]$s.InstanceName
          usagePercent = [Math]::Round([Math]::Min(100, [Math]::Max(0, $s.CookedValue)), 1)
          speedMhz = [int]$cpuInfo.MaxClockSpeed
        }
      }
    }
    $cores = $cores | Sort-Object { $_.id }

    # Memory
    $osNow = Get-CimInstance Win32_OperatingSystem
    $totalMemBytes = [int64]$osNow.TotalVisibleMemorySize * 1024
    $freeMemBytes = [int64]$osNow.FreePhysicalMemory * 1024
    $usedMemBytes = [Math]::Max(0, $totalMemBytes - $freeMemBytes)
    $swapTotal = [int64]$osNow.TotalVirtualMemorySize * 1024
    $swapFree = [int64]$osNow.FreeVirtualMemory * 1024

    # Thermal zone if exposed by ACPI
    $tempC = $null
    $thermal = Get-CimInstance -Namespace "root/wmi" -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($thermal -and $thermal.CurrentTemperature) {
      $tempC = [Math]::Round(($thermal.CurrentTemperature / 10.0) - 273.15, 1)
    }

    # GPU
    $gpus = @()
    $gpuList = Get-CimInstance Win32_VideoController
    foreach ($g in $gpuList) {
      $gpus += @{
        name = [string]$g.Name
        driverVersion = [string]$g.DriverVersion
        vramTotalBytes = if ($g.AdapterRAM) { [int64][uint32]$g.AdapterRAM } else { $null }
        vramUsedBytes = $null
        utilizationPercent = $null
        temperatureCelsius = $null
      }
    }

    # Storage
    $volumes = @()
    $disks = Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3"
    foreach ($d in $disks) {
      $tot = [int64]$d.Size
      $free = [int64]$d.FreeSpace
      if ($tot -gt 0) {
        $volumes += @{
          mount = [string]$d.DeviceID
          filesystem = [string]$d.FileSystem
          totalBytes = $tot
          usedBytes = [Math]::Max(0, $tot - $free)
          availableBytes = $free
          usagePercent = [Math]::Round((($tot - $free) / $tot) * 100, 1)
        }
      }
    }

    # Network
    $netStats = Get-NetAdapterStatistics -ErrorAction SilentlyContinue
    $ipConfigs = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue
    $ifaces = @()
    foreach ($ns in $netStats) {
      $ip4 = ($ipConfigs | Where-Object { $_.InterfaceIndex -eq $ns.ifIndex } | Select-Object -First 1).IPAddress
      $ifaces += @{
        name = [string]$ns.Name
        ipv4 = $ip4
        ipv6 = $null
        mac = $null
        rxBytesPerSec = 0
        txBytesPerSec = 0
        totalRxBytes = [int64]$ns.ReceivedBytes
        totalTxBytes = [int64]$ns.SentBytes
        internal = $false
      }
    }

    # Processes (top 40 by memory + CPU delta)
    $rawProcs = Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 40
    $procList = @()
    $newProcTimes = @{}
    foreach ($p in $rawProcs) {
      $cpuSec = 0.0
      if ($p.CPU) { $cpuSec = [double]$p.CPU }
      $newProcTimes[$p.Id] = $cpuSec
      $cpuPct = 0.0
      if ($prevProcTimes.ContainsKey($p.Id)) {
        $delta = [Math]::Max(0, $cpuSec - $prevProcTimes[$p.Id])
        $cpuPct = [Math]::Round([Math]::Min(100, ($delta / ($elapsedSec * $logicalCores)) * 100), 1)
      }
      $procList += @{
        pid = [int]$p.Id
        ppid = 0
        name = [string]$p.ProcessName
        user = "Windows"
        cpuPercent = $cpuPct
        memoryBytes = [int64]$p.WorkingSet64
        state = if ($p.Responding) { "Running" } else { "Not Responding" }
        command = [string]$p.ProcessName
      }
    }
    $prevProcTimes = $newProcTimes
    $prevSampleTime = $now

    $uptimeSec = [int]((Get-Date) - $osNow.LastBootUpTime).TotalSeconds

    $payload = @{
      host = @{
        hostname = $env:COMPUTERNAME
        osName = [string]$osInfo.Caption
        arch = $env:PROCESSOR_ARCHITECTURE
        uptimeSeconds = $uptimeSec
        kernelVersion = [string]$osInfo.Version
      }
      cpu = @{
        model = [string]$cpuInfo.Name.Trim()
        physicalCores = $physicalCores
        logicalCores = $logicalCores
        baseSpeedMhz = [int]$cpuInfo.MaxClockSpeed
        currentSpeedMhz = [int]$cpuInfo.CurrentClockSpeed
        totalUsagePercent = $totalCpu
        temperatureCelsius = $tempC
        cores = $cores
      }
      memory = @{
        totalBytes = $totalMemBytes
        usedBytes = $usedMemBytes
        freeBytes = $freeMemBytes
        availableBytes = $freeMemBytes
        swapTotalBytes = $swapTotal
        swapUsedBytes = [Math]::Max(0, $swapTotal - $swapFree)
      }
      gpu = $gpus
      storage = $volumes
      network = @{
        rxBytesPerSec = 0
        txBytesPerSec = 0
        interfaces = $ifaces
      }
      processes = $procList
    } | ConvertTo-Json -Depth 6 -Compress

    $headers = @{
      "Authorization" = "Bearer $Token"
      "Content-Type" = "application/json"
    }

    Invoke-RestMethod -Uri $Endpoint -Method Post -Headers $headers -Body $payload -TimeoutSec 5 | Out-Null
  } catch {
    Write-Host "Send failed: $($_.Exception.Message)" -ForegroundColor Yellow
  }

  Start-Sleep -Seconds $IntervalSeconds
}
`;
}

function buildAndroidTermuxAgent(serverOrigin: string, token: string): string {
  return `#!/usr/bin/env sh
# CoreWatch OPPO A38 / Android Telemetry Agent (Termux)
# Streams real-time CPU, big.LITTLE clocks, RAM/ZRAM, battery, thermals, storage, network, and processes.

ENDPOINT="${serverOrigin}/api/agent/ingest"
TOKEN="${token}"
INTERVAL="\${1:-1}"

echo "CoreWatch OPPO A38 / Android Agent started."
echo "Endpoint: \$ENDPOINT"
echo "Press Ctrl+C to stop."

MODEL=\$(getprop ro.product.model 2>/dev/null || echo "OPPO A38")
MANUF=\$(getprop ro.product.manufacturer 2>/dev/null || echo "OPPO")
ANDROID_VER=\$(getprop ro.build.version.release 2>/dev/null || echo "13")
ARCH=\$(uname -m)
KERNEL=\$(uname -r)

PREV_STAT=""
PREV_NET=""
PREV_TS=\$(date +%s)

while true; do
  NOW_TS=\$(date +%s)
  DT=\$((NOW_TS - PREV_TS))
  [ "\$DT" -lt 1 ] && DT=1

  CURR_STAT=\$(grep '^cpu' /proc/stat 2>/dev/null)
  CURR_NET=\$(cat /proc/net/dev 2>/dev/null)

  # CPU usage delta via awk
  CPU_JSON=\$(awk -v prev="\$PREV_STAT" -v curr="\$CURR_STAT" '
    BEGIN {
      n = split(prev, plines, "\\n")
      for (i = 1; i <= n; i++) {
        split(plines[i], a, /[[:space:]]+/)
        if (a[1] != "") {
          ptot[a[1]] = a[2]+a[3]+a[4]+a[5]+a[6]+a[7]+a[8]
          pidle[a[1]] = a[5]+a[6]
          puser[a[1]] = a[2]+a[3]
          psys[a[1]] = a[4]+a[7]+a[8]
        }
      }
      m = split(curr, clines, "\\n")
      core_str = ""
      tot_u = 0; tot_user = 0; tot_sys = 0; ccount = 0
      for (i = 1; i <= m; i++) {
        split(clines[i], b, /[[:space:]]+/)
        k = b[1]
        if (k == "") continue
        ctot = b[2]+b[3]+b[4]+b[5]+b[6]+b[7]+b[8]
        cidle = b[5]+b[6]
        cuser = b[2]+b[3]
        csys = b[4]+b[7]+b[8]
        dtot = ctot - (ptot[k] + 0)
        didle = cidle - (pidle[k] + 0)
        duser = cuser - (puser[k] + 0)
        dsys = csys - (psys[k] + 0)
        pct = (dtot > 0) ? ((dtot - didle) / dtot) * 100 : 0
        upct = (dtot > 0) ? (duser / dtot) * 100 : 0
        spct = (dtot > 0) ? (dsys / dtot) * 100 : 0
        if (k == "cpu") {
          tot_u = pct; tot_user = upct; tot_sys = spct
        } else if (k ~ /^cpu[0-9]+\$/) {
          cid = substr(k, 4)
          if (core_str != "") core_str = core_str ","
          core_str = core_str sprintf("{\\"id\\":%s,\\"usagePercent\\":%.1f,\\"userPercent\\":%.1f,\\"systemPercent\\":%.1f}", cid, pct, upct, spct)
          ccount++
        }
      }
      printf "{\\"total\\":%.1f,\\"user\\":%.1f,\\"sys\\":%.1f,\\"count\\":%d,\\"cores\\":[%s]}", tot_u, tot_user, tot_sys, ccount, core_str
    }
  ')

  # Current CPU frequency average (MHz)
  AVG_MHZ=\$(awk '
    BEGIN { sum=0; n=0 }
    { sum += \$1/1000; n++ }
    END { if (n>0) printf "%d", sum/n; else printf "0" }
  ' /sys/devices/system/cpu/cpu*/cpufreq/scaling_cur_freq 2>/dev/null)
  [ -z "\$AVG_MHZ" ] && AVG_MHZ=0

  # Memory (/proc/meminfo)
  MEM_JSON=\$(awk '
    /^MemTotal:/ { tot=\$2*1024 }
    /^MemFree:/ { free=\$2*1024 }
    /^MemAvailable:/ { avail=\$2*1024 }
    /^Buffers:/ { buf=\$2*1024 }
    /^Cached:/ { cache=\$2*1024 }
    /^SwapTotal:/ { stot=\$2*1024 }
    /^SwapFree:/ { sfree=\$2*1024 }
    END {
      if (avail == 0) avail = free
      used = tot - avail; if (used < 0) used = 0
      sused = stot - sfree; if (sused < 0) sused = 0
      printf "{\\"totalBytes\\":%.0f,\\"usedBytes\\":%.0f,\\"freeBytes\\":%.0f,\\"availableBytes\\":%.0f,\\"cachedBytes\\":%.0f,\\"buffersBytes\\":%.0f,\\"swapTotalBytes\\":%.0f,\\"swapUsedBytes\\":%.0f}", tot, used, free, avail, cache, buf, stot, sused
    }
  ' /proc/meminfo 2>/dev/null)

  # Battery (/sys/class/power_supply/battery)
  BAT_CAP=\$(cat /sys/class/power_supply/battery/capacity 2>/dev/null || echo "")
  BAT_STAT=\$(cat /sys/class/power_supply/battery/status 2>/dev/null || echo "Discharging")
  BAT_TEMP_RAW=\$(cat /sys/class/power_supply/battery/temp 2>/dev/null || echo "")
  BAT_VOLT_RAW=\$(cat /sys/class/power_supply/battery/voltage_now 2>/dev/null || echo "")
  BAT_CURR_RAW=\$(cat /sys/class/power_supply/battery/current_now 2>/dev/null || echo "")
  BAT_TECH=\$(cat /sys/class/power_supply/battery/technology 2>/dev/null || echo "Li-Po")
  BAT_HEALTH=\$(cat /sys/class/power_supply/battery/health 2>/dev/null || echo "Good")

  BAT_JSON="null"
  if [ -n "\$BAT_CAP" ]; then
    CHARGING="false"
    case "\$BAT_STAT" in Charging|Full) CHARGING="true" ;; esac
    BAT_TEMP="null"
    [ -n "\$BAT_TEMP_RAW" ] && BAT_TEMP=\$(awk -v t="\$BAT_TEMP_RAW" 'BEGIN { printf "%.1f", t/10.0 }')
    BAT_VOLT="null"
    [ -n "\$BAT_VOLT_RAW" ] && BAT_VOLT=\$(awk -v v="\$BAT_VOLT_RAW" 'BEGIN { printf "%.0f", (v>10000 ? v/1000.0 : v) }')
    BAT_CURR="null"
    [ -n "\$BAT_CURR_RAW" ] && BAT_CURR=\$(awk -v c="\$BAT_CURR_RAW" 'BEGIN { printf "%.0f", (c>10000 || c<-10000 ? c/1000.0 : c) }')
    BAT_JSON="{\\"levelPercent\\":\$BAT_CAP,\\"charging\\":\$CHARGING,\\"temperatureCelsius\\":\$BAT_TEMP,\\"voltageMv\\":\$BAT_VOLT,\\"currentMa\\":\$BAT_CURR,\\"technology\\":\\"\$BAT_TECH\\",\\"health\\":\\"\$BAT_HEALTH\\"}"
  fi

  # Thermal zone 0
  CPU_TEMP=\$(awk '{ printf "%.1f", (\$1>1000 ? \$1/1000.0 : \$1); exit }' /sys/class/thermal/thermal_zone0/temp 2>/dev/null)
  [ -z "\$CPU_TEMP" ] && CPU_TEMP="null"

  # Storage (/data)
  DISK_JSON=\$(df -k /data 2>/dev/null | awk 'NR==2 {
    tot=\$2*1024; used=\$3*1024; avail=\$4*1024
    printf "[{\\"mount\\":\\"/data\\",\\"filesystem\\":\\"%s\\",\\"totalBytes\\":%.0f,\\"usedBytes\\":%.0f,\\"availableBytes\\":%.0f}]", \$1, tot, used, avail
  }')
  [ -z "\$DISK_JSON" ] && DISK_JSON="[]"

  # Network RX/TX rates
  NET_JSON=\$(awk -v prev="\$PREV_NET" -v curr="\$CURR_NET" -v dt="\$DT" '
    BEGIN {
      n = split(prev, plines, "\\n")
      for (i=3; i<=n; i++) {
        gsub(/:/, " ", plines[i])
        split(plines[i], a, /[[:space:]]+/)
        if (a[1] != "") { prx[a[1]] = a[2]; ptx[a[1]] = a[10] }
      }
      m = split(curr, clines, "\\n")
      trx=0; ttx=0; list=""
      for (i=3; i<=m; i++) {
        gsub(/:/, " ", clines[i])
        split(clines[i], b, /[[:space:]]+/)
        iface = b[1]; if (iface == "") continue
        rx = b[2]+0; tx = b[10]+0
        rxr = (prx[iface] > 0) ? (rx - prx[iface]) / dt : 0
        txr = (ptx[iface] > 0) ? (tx - ptx[iface]) / dt : 0
        if (rxr < 0) rxr = 0; if (txr < 0) txr = 0
        intl = (iface == "lo") ? "true" : "false"
        if (iface != "lo") { trx += rxr; ttx += txr }
        if (list != "") list = list ","
        list = list sprintf("{\\"name\\":\\"%s\\",\\"rxBytesPerSec\\":%.0f,\\"txBytesPerSec\\":%.0f,\\"totalRxBytes\\":%.0f,\\"totalTxBytes\\":%.0f,\\"internal\\":%s}", iface, rxr, txr, rx, tx, intl)
      }
      printf "{\\"rxBytesPerSec\\":%.0f,\\"txBytesPerSec\\":%.0f,\\"interfaces\\":[%s]}", trx, ttx, list
    }
  ')

  # Top processes by RSS
  PROC_JSON=\$(ps -A -o PID,PPID,USER,RSS,STAT,NAME 2>/dev/null | awk 'NR>1 && NF>=6 { print }' | sort -k4 -rn | head -n 35 | awk '
    BEGIN { out="" }
    {
      gsub(/"/, "", \$6)
      if (out != "") out = out ","
      st = (\$5 ~ /^R/) ? "Running" : "Sleeping"
      out = out sprintf("{\\"pid\\":%d,\\"ppid\\":%d,\\"user\\":\\"%s\\",\\"memoryBytes\\":%.0f,\\"state\\":\\"%s\\",\\"name\\":\\"%s\\",\\"cpuPercent\\":0}", \$1, \$2, \$3, \$4*1024, st, \$6)
    }
    END { printf "[%s]", out }
  ')

  UPTIME_SEC=\$(awk '{ printf "%d", \$1 }' /proc/uptime 2>/dev/null || echo 0)
  TOTAL_CPU=\$(echo "\$CPU_JSON" | sed -n 's/.*"total":\\([0-9.]*\\).*/\\1/p')
  USER_CPU=\$(echo "\$CPU_JSON" | sed -n 's/.*"user":\\([0-9.]*\\).*/\\1/p')
  SYS_CPU=\$(echo "\$CPU_JSON" | sed -n 's/.*"sys":\\([0-9.]*\\).*/\\1/p')
  CORE_CNT=\$(echo "\$CPU_JSON" | sed -n 's/.*"count":\\([0-9]*\\).*/\\1/p')
  CORES_ARR=\$(echo "\$CPU_JSON" | sed -n 's/.*"cores":\\(\\[.*\\]\\)}/\\1/p')

  PAYLOAD="{\\"source\\":\\"android-agent\\",\\"host\\":{\\"hostname\\":\\"\$MANUF \$MODEL\\",\\"platform\\":\\"android\\",\\"osName\\":\\"Android \$ANDROID_VER (ColorOS)\\",\\"arch\\":\\"\$ARCH\\",\\"uptimeSeconds\\":\$UPTIME_SEC,\\"kernelVersion\\":\\"\$KERNEL\\"},\\"cpu\\":{\\"model\\":\\"MediaTek Helio G85 (MT6769Z)\\",\\"physicalCores\\":\$CORE_CNT,\\"logicalCores\\":\$CORE_CNT,\\"baseSpeedMhz\\":2000,\\"currentSpeedMhz\\":\$AVG_MHZ,\\"totalUsagePercent\\":\$TOTAL_CPU,\\"userPercent\\":\$USER_CPU,\\"systemPercent\\":\$SYS_CPU,\\"temperatureCelsius\\":\$CPU_TEMP,\\"cores\\":\$CORES_ARR},\\"memory\\":\$MEM_JSON,\\"gpu\\":[{\\"name\\":\\"ARM Mali-G52 MC2\\",\\"driverVersion\\":\\"OpenGL ES 3.2\\"}],\\"storage\\":\$DISK_JSON,\\"network\\":\$NET_JSON,\\"battery\\":\$BAT_JSON,\\"deviceProfile\\":{\\"manufacturer\\":\\"\$MANUF\\",\\"model\\":\\"\$MODEL\\",\\"chipset\\":\\"MediaTek Helio G85 (2x A75 + 6x A55)\\",\\"gpuName\\":\\"ARM Mali-G52 MC2\\",\\"displaySpec\\":\\"720x1612 90Hz IPS LCD\\"},\\"processes\\":\$PROC_JSON}"

  curl -sS -X POST "\$ENDPOINT" \\
    -H "Authorization: Bearer \$TOKEN" \\
    -H "Content-Type: application/json" \\
    -d "\$PAYLOAD" >/dev/null 2>&1 || echo "Send failed, retrying..."

  PREV_STAT="\$CURR_STAT"
  PREV_NET="\$CURR_NET"
  PREV_TS="\$NOW_TS"
  sleep "\$INTERVAL"
done
`;
}

function buildAndroidAdbBridge(serverOrigin: string, token: string): string {
  return `# CoreWatch OPPO A38 ADB Bridge (Windows PowerShell + USB/Wireless ADB)
# Streams real-time OPPO A38 hardware metrics over ADB without installing anything on the phone.

param(
  [string]$Endpoint = "${serverOrigin}/api/agent/ingest",
  [string]$Token = "${token}",
  [int]$IntervalSeconds = 2
)

if (-not (Get-Command adb -ErrorAction SilentlyContinue)) {
  Write-Host "adb.exe not found in PATH. Install Android Platform Tools first." -ForegroundColor Red
  exit 1
}

$model = (adb shell getprop ro.product.model 2>$null).Trim()
if (-not $model) { $model = "OPPO A38" }
$ver = (adb shell getprop ro.build.version.release 2>$null).Trim()
if (-not $ver) { $ver = "13" }
Write-Host "Streaming OPPO A38 ($model, Android $ver) via ADB to $Endpoint" -ForegroundColor Cyan

$prevIdle = 0; $prevTotal = 0

while ($true) {
  try {
    $statLine = (adb shell "head -n 1 /proc/stat" 2>$null).Trim()
    $cpuPct = 0.0
    if ($statLine -match "^cpu\\s+(.+)$") {
      $vals = ($Matches[1].Trim() -split "\\s+") | ForEach-Object { [double]$_ }
      $idle = $vals[3] + $vals[4]
      $total = ($vals | Measure-Object -Sum).Sum
      if ($prevTotal -gt 0 -and $total -gt $prevTotal) {
        $cpuPct = [Math]::Round((1.0 - (($idle - $prevIdle) / ($total - $prevTotal))) * 100.0, 1)
      }
      $prevIdle = $idle; $prevTotal = $total
    }

    $memRaw = adb shell "cat /proc/meminfo" 2>$null
    $memMap = @{}
    foreach ($line in $memRaw) {
      if ($line -match "^([^:]+):\\s+(\\d+)") { $memMap[$Matches[1]] = [int64]$Matches[2] * 1024 }
    }
    $totMem = [int64]($memMap["MemTotal"])
    $availMem = if ($memMap.ContainsKey("MemAvailable")) { $memMap["MemAvailable"] } else { $memMap["MemFree"] }
    $usedMem = [Math]::Max(0, $totMem - $availMem)

    $batRaw = (adb shell "dumpsys battery" 2>$null) -join "\`n"
    $batLevel = if ($batRaw -match "level:\\s*(\\d+)") { [int]$Matches[1] } else { 0 }
    $batTemp = if ($batRaw -match "temperature:\\s*(\\d+)") { [Math]::Round([int]$Matches[1] / 10.0, 1) } else { $null }
    $batVolt = if ($batRaw -match "voltage:\\s*(\\d+)") { [int]$Matches[1] } else { $null }
    $batStatus = if ($batRaw -match "status:\\s*(\\d+)") { [int]$Matches[1] } else { 3 }
    $isCharging = ($batStatus -eq 2 -or $batStatus -eq 5)

    $dfLine = (adb shell "df -k /data | tail -n 1" 2>$null).Trim() -split "\\s+"
    $volumes = @()
    if ($dfLine.Count -ge 4) {
      $dtot = [int64]$dfLine[1] * 1024
      $dused = [int64]$dfLine[2] * 1024
      $davail = [int64]$dfLine[3] * 1024
      $volumes += @{ mount = "/data"; filesystem = $dfLine[0]; totalBytes = $dtot; usedBytes = $dused; availableBytes = $davail }
    }

    $freqs = adb shell "cat /sys/devices/system/cpu/cpu*/cpufreq/scaling_cur_freq 2>/dev/null" 2>$null
    $cores = @()
    $cid = 0
    $freqSum = 0
    foreach ($f in $freqs) {
      $mhz = [int]([int64]$f.Trim() / 1000)
      $freqSum += $mhz
      $cores += @{ id = $cid; usagePercent = $cpuPct; speedMhz = $mhz }
      $cid++
    }
    $avgMhz = if ($cid -gt 0) { [int]($freqSum / $cid) } else { 1800 }

    $psRaw = adb shell "ps -A -o PID,PPID,USER,RSS,STAT,NAME | head -n 35" 2>$null
    $procs = @()
    foreach ($pl in ($psRaw | Select-Object -Skip 1)) {
      $cols = $pl.Trim() -split "\\s+", 6
      if ($cols.Count -ge 6) {
        $procs += @{
          pid = [int]$cols[0]
          ppid = [int]$cols[1]
          user = $cols[2]
          memoryBytes = [int64]$cols[3] * 1024
          state = if ($cols[4].StartsWith("R")) { "Running" } else { "Sleeping" }
          name = $cols[5]
          cpuPercent = 0
        }
      }
    }

    $payload = @{
      source = "android-agent"
      host = @{ hostname = "OPPO $model"; platform = "android"; osName = "Android $ver (ColorOS)"; arch = "arm64"; uptimeSeconds = 0; kernelVersion = "ADB" }
      cpu = @{ model = "MediaTek Helio G85 (MT6769Z)"; physicalCores = [Math]::Max(1, $cid); logicalCores = [Math]::Max(1, $cid); baseSpeedMhz = 2000; currentSpeedMhz = $avgMhz; totalUsagePercent = $cpuPct; cores = $cores }
      memory = @{ totalBytes = $totMem; usedBytes = $usedMem; freeBytes = $memMap["MemFree"]; availableBytes = $availMem; cachedBytes = $memMap["Cached"]; swapTotalBytes = $memMap["SwapTotal"]; swapUsedBytes = [Math]::Max(0, $memMap["SwapTotal"] - $memMap["SwapFree"]) }
      gpu = @(@{ name = "ARM Mali-G52 MC2"; driverVersion = "ADB Telemetry" })
      storage = $volumes
      network = @{ rxBytesPerSec = 0; txBytesPerSec = 0; interfaces = @() }
      battery = @{ levelPercent = $batLevel; charging = $isCharging; temperatureCelsius = $batTemp; voltageMv = $batVolt; technology = "Li-Po"; health = "Good" }
      deviceProfile = @{ manufacturer = "OPPO"; model = $model; chipset = "MediaTek Helio G85 (2x A75 + 6x A55)"; gpuName = "ARM Mali-G52 MC2"; displaySpec = "720x1612 90Hz IPS LCD" }
      processes = $procs
    } | ConvertTo-Json -Depth 6 -Compress

    Invoke-RestMethod -Uri $Endpoint -Method Post -Headers @{ "Authorization" = "Bearer $Token"; "Content-Type" = "application/json" } -Body $payload -TimeoutSec 5 | Out-Null
  } catch {
    Write-Host "ADB cycle warning: $($_.Exception.Message)" -ForegroundColor Yellow
  }
  Start-Sleep -Seconds $IntervalSeconds
}
`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Prime CPU baseline sample so first UI poll has accurate deltas
  sampleCpuMetrics();
  sampleNetworkMetrics();
  sampleLinuxDiskThroughput();

  app.get('/api/telemetry', async (_req: Request, res: Response) => {
    try {
      const envelope = await getCurrentEnvelope();
      res.json(envelope);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Telemetry read failed' });
    }
  });

  app.get('/api/telemetry/stream', async (req: Request, res: Response) => {
    const requestedInterval = Number(req.query.interval) || 1000;
    const intervalMs = Math.max(500, Math.min(10000, requestedInterval));

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const client = { res, intervalMs, lastSent: 0 };
    sseClients.add(client);

    try {
      const initial = await getCurrentEnvelope();
      res.write(`data: ${JSON.stringify(initial)}\n\n`);
      client.lastSent = Date.now();
    } catch {
      // ignore initial error
    }

    req.on('close', () => {
      sseClients.delete(client);
    });
  });

  app.post('/api/source', async (req: Request, res: Response) => {
    const requested = req.body?.source;
    if (
      requested !== 'local-host' &&
      requested !== 'windows-agent' &&
      requested !== 'android-agent'
    ) {
      res.status(400).json({ error: 'Invalid telemetry source' });
      return;
    }
    if ((requested === 'windows-agent' || requested === 'android-agent') && !latestAgentSnapshot) {
      res.status(409).json({
        error: 'No remote agent telemetry received yet. Start the Windows or OPPO A38 agent script first.',
      });
      return;
    }
    activeSource = requested;
    const envelope = await getCurrentEnvelope();
    res.json(envelope);
  });

  app.post('/api/agent/ingest', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || token !== pairingToken) {
      res.status(401).json({ error: 'Invalid or expired agent pairing token' });
      return;
    }

    const normalized = normalizeAgentPayload(req.body);
    if (!normalized) {
      res.status(400).json({ error: 'Malformed telemetry payload' });
      return;
    }

    latestAgentSnapshot = normalized;
    lastAgentSeen = Date.now();
    activeSource = normalized.source;

    const envelope: TelemetryEnvelope = {
      activeSource,
      agent: getAgentStatus(),
      snapshot: normalized,
    };

    const encoded = `data: ${JSON.stringify(envelope)}\n\n`;
    for (const client of sseClients) {
      try {
        client.res.write(encoded);
        client.lastSent = Date.now();
      } catch {
        sseClients.delete(client);
      }
    }

    res.json({ ok: true, receivedAt: lastAgentSeen });
  });

  app.post('/api/agent/rotate-token', (_req: Request, res: Response) => {
    pairingToken = crypto.randomBytes(20).toString('hex');
    res.json({ pairingToken });
  });

  function resolveServerOrigin(req: Request): string {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
    const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
    return process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${proto}://${host}`;
  }

  app.get('/api/agent/script/ps1', (req: Request, res: Response) => {
    const script = buildWindowsPowerShellAgent(resolveServerOrigin(req), pairingToken);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="corewatch-agent.ps1"');
    res.send(script);
  });

  app.get('/api/agent/script/android-sh', (req: Request, res: Response) => {
    const script = buildAndroidTermuxAgent(resolveServerOrigin(req), pairingToken);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="corewatch-oppo-a38.sh"');
    res.send(script);
  });

  app.get('/api/agent/script/adb-ps1', (req: Request, res: Response) => {
    const script = buildAndroidAdbBridge(resolveServerOrigin(req), pairingToken);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="corewatch-oppo-adb.ps1"');
    res.send(script);
  });

  // Broadcast loop for SSE clients
  let tickRunning = false;
  setInterval(async () => {
    if (sseClients.size === 0 || tickRunning) return;
    tickRunning = true;
    try {
      const now = Date.now();
      const dueClients = Array.from(sseClients).filter((c) => now - c.lastSent >= c.intervalMs - 50);
      if (dueClients.length > 0) {
        const envelope = await getCurrentEnvelope();
        const encoded = `data: ${JSON.stringify(envelope)}\n\n`;
        for (const client of dueClients) {
          try {
            client.res.write(encoded);
            client.lastSent = now;
          } catch {
            sseClients.delete(client);
          }
        }
      }
    } finally {
      tickRunning = false;
    }
  }, 500);

  if (IS_PROD) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CoreWatch telemetry server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
