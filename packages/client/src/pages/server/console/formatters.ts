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
