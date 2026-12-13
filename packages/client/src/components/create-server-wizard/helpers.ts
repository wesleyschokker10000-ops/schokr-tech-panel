import type { NodeStats } from './types';

// Parse node name like "gb-lon01" into { code: "LON", number: "01" }
export const parseNodeName = (nodeName: string) => {
  // Extract the location code and number from names like "gb-lon01", "de-fra02", etc.
  const parts = nodeName.split('-');
  if (parts.length >= 2) {
    const lastPart = parts[parts.length - 1];
    // Extract letters and numbers separately (e.g., "lon01" -> "lon" and "01")
    const match = lastPart.match(/^([a-z]+)(\d+)$/i);
    if (match) {
      return {
        code: match[1].toUpperCase(),
        number: match[2],
      };
    }
  }
  // Fallback: try to extract any uppercase letters and trailing numbers
  const fallbackMatch = nodeName.match(/([A-Z]+)(\d+)$/);
  if (fallbackMatch) {
    return {
      code: fallbackMatch[1],
      number: fallbackMatch[2],
    };
  }
  // If no pattern matches, return a simplified version
  return {
    code: nodeName.toUpperCase().slice(0, 3),
    number: '',
  };
};

// Format bytes to human readable
export const formatBytes = (bytes: number) => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
};

// Format MiB to human readable
export const formatMiB = (mib: number) => {
  if (mib === 0) return '0 MiB';
  if (mib < 1024) return `${mib.toFixed(0)} MiB`;
  return `${(mib / 1024).toFixed(2)} GiB`;
};

// Format percentage
export const formatPercent = (value: number, total: number) => {
  if (total === 0) return '0%';
  return `${((value / total) * 100).toFixed(1)}%`;
};

// Calculate load level based on CPU and memory usage
export const getLoadLevel = (stats: NodeStats): { level: 'low' | 'medium' | 'high' | 'unknown'; message: string } => {
  if (!stats || !stats.stats || !stats.stats.cpu || !stats.stats.memory) {
    return { level: 'unknown', message: 'Stats not loaded' };
  }

  const cpuUsed = stats.stats.cpu.used || 0;
  const cpuPercent = cpuUsed;

  const memoryUsed = stats.stats.memory.used || 0;
  const memoryTotal = stats.stats.memory.total || 1;
  const memoryPercent = (memoryUsed / memoryTotal) * 100;

  // Average of CPU and memory usage
  const avgLoad = (cpuPercent + memoryPercent) / 2;

  if (avgLoad >= 80) {
    return { level: 'high', message: 'High load' };
  } else if (avgLoad >= 50) {
    return { level: 'medium', message: 'Medium load' };
  } else {
    return { level: 'low', message: 'Low load' };
  }
};
