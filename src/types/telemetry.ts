export type TelemetrySource =
  | 'local-host'
  | 'windows-agent'
  | 'android-agent'
  | 'browser-device';

export interface CoreMetric {
  id: number;
  usagePercent: number;
  userPercent: number;
  systemPercent: number;
  speedMhz: number;
}

export interface CpuMetrics {
  model: string;
  physicalCores: number;
  logicalCores: number;
  baseSpeedMhz: number;
  currentSpeedMhz: number;
  totalUsagePercent: number;
  userPercent: number;
  systemPercent: number;
  idlePercent: number;
  loadAverage: [number, number, number];
  temperatureCelsius: number | null;
  cores: CoreMetric[];
}

export interface MemoryMetrics {
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  availableBytes: number;
  cachedBytes: number;
  buffersBytes: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  usagePercent: number;
}

export interface GpuMetrics {
  name: string;
  driverVersion: string | null;
  vramTotalBytes: number | null;
  vramUsedBytes: number | null;
  utilizationPercent: number | null;
  temperatureCelsius: number | null;
}

export interface StorageVolume {
  mount: string;
  filesystem: string;
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
  readBytesPerSec: number | null;
  writeBytesPerSec: number | null;
}

export interface NetworkInterfaceMetric {
  name: string;
  ipv4: string | null;
  ipv6: string | null;
  mac: string | null;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  totalRxBytes: number;
  totalTxBytes: number;
  internal: boolean;
}

export interface NetworkMetrics {
  rxBytesPerSec: number;
  txBytesPerSec: number;
  rxPacketsPerSec: number;
  txPacketsPerSec: number;
  interfaces: NetworkInterfaceMetric[];
}

export interface ProcessItem {
  pid: number;
  ppid: number;
  name: string;
  user: string;
  cpuPercent: number;
  memoryPercent: number;
  memoryBytes: number;
  state: string;
  command: string;
}

export interface BatteryMetrics {
  levelPercent: number;
  charging: boolean;
  temperatureCelsius: number | null;
  voltageMv: number | null;
  currentMa: number | null;
  technology: string | null;
  health: string | null;
  chargingTimeSec: number | null;
  dischargingTimeSec: number | null;
}

export interface DeviceProfile {
  manufacturer: string;
  model: string;
  chipset: string;
  gpuName: string;
  displaySpec: string;
  networkType?: string;
  downlinkMbps?: number;
  rttMs?: number;
}

export interface SystemSnapshot {
  timestamp: number;
  source: TelemetrySource;
  host: {
    hostname: string;
    platform: string;
    osName: string;
    arch: string;
    uptimeSeconds: number;
    kernelVersion: string;
  };
  cpu: CpuMetrics;
  memory: MemoryMetrics;
  gpu: GpuMetrics[];
  storage: StorageVolume[];
  network: NetworkMetrics;
  processes: ProcessItem[];
  processSummary: {
    total: number;
    running: number;
    sleeping: number;
  };
  battery?: BatteryMetrics | null;
  deviceProfile?: DeviceProfile | null;
}

export interface AgentConnectionInfo {
  connected: boolean;
  lastSeen: number | null;
  hostname: string | null;
  osName: string | null;
  platform: string | null;
  pairingToken: string;
}

export interface TelemetryEnvelope {
  activeSource: TelemetrySource;
  agent: AgentConnectionInfo;
  snapshot: SystemSnapshot;
}
