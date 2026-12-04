import type { BatteryMetrics, GpuMetrics, SystemSnapshot } from '../types/telemetry';

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  type?: string;
}

interface PerformanceMemoryLike {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

function detectWebGlGpu(): string | null {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl') ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof renderer === 'string' && renderer.trim()) {
        return renderer.trim();
      }
    }
    const basic = gl.getParameter(gl.RENDERER);
    return typeof basic === 'string' ? basic : null;
  } catch {
    return null;
  }
}

let cachedGpuName: string | null | undefined = undefined;

export async function collectBrowserDeviceSnapshot(): Promise<SystemSnapshot> {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: NetworkInformationLike;
    getBattery?: () => Promise<BatteryManagerLike>;
    userAgentData?: {
      platform?: string;
      model?: string;
      mobile?: boolean;
    };
  };

  if (cachedGpuName === undefined) {
    cachedGpuName = detectWebGlGpu();
  }

  let battery: BatteryMetrics | null = null;
  if (typeof nav.getBattery === 'function') {
    try {
      const bm = await nav.getBattery();
      battery = {
        levelPercent: Math.round(bm.level * 1000) / 10,
        charging: bm.charging,
        temperatureCelsius: null,
        voltageMv: null,
        currentMa: null,
        technology: 'Li-Po',
        health: null,
        chargingTimeSec: Number.isFinite(bm.chargingTime) ? Math.round(bm.chargingTime) : null,
        dischargingTimeSec: Number.isFinite(bm.dischargingTime)
          ? Math.round(bm.dischargingTime)
          : null,
      };
    } catch {
      battery = null;
    }
  }

  let storageTotal = 0;
  let storageUsed = 0;
  if (nav.storage && typeof nav.storage.estimate === 'function') {
    try {
      const est = await nav.storage.estimate();
      storageTotal = est.quota ?? 0;
      storageUsed = est.usage ?? 0;
    } catch {
      // ignore
    }
  }

  const logicalCores = nav.hardwareConcurrency || 4;
  const approxDeviceRamBytes = (nav.deviceMemory ?? 4) * 1024 * 1024 * 1024;
  const perfMem = (performance as Performance & { memory?: PerformanceMemoryLike }).memory;

  const usedBytes = perfMem ? perfMem.usedJSHeapSize : 0;
  const totalBytes = perfMem ? perfMem.jsHeapSizeLimit : approxDeviceRamBytes;
  const memPct =
    totalBytes > 0 ? Math.min(100, Math.round((usedBytes / totalBytes) * 1000) / 10) : 0;

  const ua = nav.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isOppoA38 = /CPH2579|OPPO A38/i.test(ua);
  const modelMatch = /Android[^;]*;\s*([^)]+)\)/.exec(ua);
  const detectedModel = isOppoA38
    ? 'OPPO A38 (CPH2579)'
    : modelMatch?.[1]?.split(' Build')[0]?.trim() || (isAndroid ? 'Android Device' : 'This Browser');

  const conn = nav.connection;
  const downlinkBytesPerSec =
    typeof conn?.downlink === 'number' && conn.downlink > 0
      ? Math.round((conn.downlink * 1000 * 1000) / 8)
      : 0;

  const gpu: GpuMetrics[] = cachedGpuName
    ? [
        {
          name: cachedGpuName,
          driverVersion: 'WebGL Renderer',
          vramTotalBytes: null,
          vramUsedBytes: null,
          utilizationPercent: null,
          temperatureCelsius: null,
        },
      ]
    : [];

  return {
    timestamp: Date.now(),
    source: 'browser-device',
    host: {
      hostname: detectedModel,
      platform: isAndroid ? 'android' : nav.userAgentData?.platform || nav.platform || 'web',
      osName: isAndroid ? 'Android (Browser Sandbox)' : `${nav.platform || 'Web'} Browser`,
      arch: isAndroid ? 'arm64' : 'web',
      uptimeSeconds: Math.floor(performance.now() / 1000),
      kernelVersion: 'Web API Telemetry',
    },
    cpu: {
      model: isOppoA38
        ? 'MediaTek Helio G85 (Web Sandbox)'
        : `${logicalCores}-Thread Processor (Web Sandbox)`,
      physicalCores: logicalCores,
      logicalCores,
      baseSpeedMhz: 0,
      currentSpeedMhz: 0,
      totalUsagePercent: 0,
      userPercent: 0,
      systemPercent: 0,
      idlePercent: 100,
      loadAverage: [0, 0, 0],
      temperatureCelsius: null,
      cores: Array.from({ length: logicalCores }, (_, i) => ({
        id: i,
        usagePercent: 0,
        userPercent: 0,
        systemPercent: 0,
        speedMhz: 0,
      })),
    },
    memory: {
      totalBytes,
      usedBytes,
      freeBytes: Math.max(0, totalBytes - usedBytes),
      availableBytes: Math.max(0, totalBytes - usedBytes),
      cachedBytes: perfMem ? perfMem.totalJSHeapSize : 0,
      buffersBytes: 0,
      swapTotalBytes: 0,
      swapUsedBytes: 0,
      usagePercent: memPct,
    },
    gpu,
    storage:
      storageTotal > 0
        ? [
            {
              mount: 'Browser Origin Quota',
              filesystem: 'IndexedDB / Cache',
              totalBytes: storageTotal,
              usedBytes: storageUsed,
              availableBytes: Math.max(0, storageTotal - storageUsed),
              usagePercent: Math.round((storageUsed / storageTotal) * 1000) / 10,
              readBytesPerSec: null,
              writeBytesPerSec: null,
            },
          ]
        : [],
    network: {
      rxBytesPerSec: downlinkBytesPerSec,
      txBytesPerSec: 0,
      rxPacketsPerSec: 0,
      txPacketsPerSec: 0,
      interfaces: conn
        ? [
            {
              name: conn.type || conn.effectiveType || 'network',
              ipv4: null,
              ipv6: null,
              mac: null,
              rxBytesPerSec: downlinkBytesPerSec,
              txBytesPerSec: 0,
              totalRxBytes: 0,
              totalTxBytes: 0,
              internal: false,
            },
          ]
        : [],
    },
    processes: [],
    processSummary: {
      total: 0,
      running: 0,
      sleeping: 0,
    },
    battery,
    deviceProfile: {
      manufacturer: isOppoA38 ? 'OPPO' : isAndroid ? 'Android' : 'Browser',
      model: detectedModel,
      chipset: isOppoA38 ? 'MediaTek Helio G85 (MT6769Z)' : `${logicalCores} Logical Threads`,
      gpuName: cachedGpuName || 'Unavailable in browser',
      displaySpec: `${window.screen.width}×${window.screen.height} @ ${window.devicePixelRatio.toFixed(1)}x DPR`,
      networkType: conn?.effectiveType?.toUpperCase(),
      downlinkMbps: conn?.downlink,
      rttMs: conn?.rtt,
    },
  };
}
