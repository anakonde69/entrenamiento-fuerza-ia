// Recharts calcula estos extremos con las series montadas y el intervalo del Brush.
export function bodyMetricDomain([min, max]: [number, number]): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  const range = max - min;
  const padding = range === 0 ? 0.5 : Math.max(0.05, range * 0.08);
  // Redondear hacia fuera para mantener el margen sin arrastrar decimales a toda la escala.
  const factor = range >= 10 ? 1 : range >= 1 ? 10 : 100;
  const lower = Math.floor((min - padding) * factor) / factor;
  const upper = Math.ceil((max + padding) * factor) / factor;
  return [Math.max(0, lower), upper];
}

const labels = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });

export const bodyMetricAxis = {
  domain: bodyMetricDomain,
  tickCount: 5,
  minTickGap: 8,
  width: 76,
  tickFormatter: labels.format,
};
