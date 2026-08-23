/** Small DOM helpers. Nothing here knows anything about game rules. */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mount(parent: HTMLElement, ...children: (Node | null)[]): HTMLElement {
  for (const child of children) if (child) parent.appendChild(child);
  return parent;
}

export function need<T extends HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`missing element ${selector}`);
  return node;
}

export function money(n: number, decimals = 0): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function rate(n: number, decimals = 2): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(decimals)}`;
}

export function percent(n: number, decimals = 1): string {
  return `${n >= 0 ? '+' : ''}${(n * 100).toFixed(decimals)}%`;
}

export function clockTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Builds (or updates) a sparkline from a series. Returns the <svg> element. */
export function sparkline(
  existing: SVGSVGElement | null,
  series: number[],
  width = 120,
  height = 28,
): SVGSVGElement {
  const svg = existing ?? (document.createElementNS(SVG_NS, 'svg') as SVGSVGElement);
  if (!existing) {
    svg.setAttribute('class', 'spark');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.appendChild(document.createElementNS(SVG_NS, 'path'));
    svg.appendChild(document.createElementNS(SVG_NS, 'line'));
  }

  const path = svg.firstChild as SVGPathElement;
  const baseline = svg.lastChild as SVGLineElement;

  if (series.length < 2) {
    path.setAttribute('d', '');
    return svg;
  }

  // Downsample so the path stays cheap even with a long history.
  const maxPoints = 80;
  const stride = Math.max(1, Math.ceil(series.length / maxPoints));
  const points: number[] = [];
  for (let i = 0; i < series.length; i += stride) points.push(series[i]);
  if (points[points.length - 1] !== series[series.length - 1]) {
    points.push(series[series.length - 1]);
  }

  let lo = Infinity;
  let hi = -Infinity;
  for (const v of points) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  const pad = 2;
  const usable = height - pad * 2;

  let d = '';
  points.forEach((v, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = pad + usable - ((v - lo) / span) * usable;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  });
  path.setAttribute('d', d);

  const first = points[0];
  const y0 = pad + usable - ((first - lo) / span) * usable;
  baseline.setAttribute('x1', '0');
  baseline.setAttribute('x2', String(width));
  baseline.setAttribute('y1', y0.toFixed(1));
  baseline.setAttribute('y2', y0.toFixed(1));

  const last = points[points.length - 1];
  svg.setAttribute('data-dir', last > first ? 'up' : last < first ? 'down' : 'flat');
  return svg;
}
