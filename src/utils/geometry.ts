import type { MarkupItem, Point } from '../types/walkdown';

/**
 * Parses a hex color string (#rrggbb) into normalized 0..1 RGB channels for pdf-lib.
 */
export function hexToRgbNormalized(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

/**
 * Generates an SVG path string for a scalloped engineering revision cloud around a rectangle.
 * Coordinates are in pixel space (width x height of rendered page).
 */
export function buildRevisionCloudSvgPath(
  x: number,
  y: number,
  w: number,
  h: number,
  arcSpan = 16
): string {
  const rx = w < 0 ? x + w : x;
  const ry = h < 0 ? y + h : y;
  const rw = Math.max(Math.abs(w), 12);
  const rh = Math.max(Math.abs(h), 12);

  const perimeterPoints: Point[] = [];
  const stepX = Math.max(2, Math.round(rw / arcSpan));
  const stepY = Math.max(2, Math.round(rh / arcSpan));

  // Top edge (left -> right)
  for (let i = 0; i < stepX; i++) {
    perimeterPoints.push({ x: rx + (rw * i) / stepX, y: ry });
  }
  // Right edge (top -> bottom)
  for (let i = 0; i < stepY; i++) {
    perimeterPoints.push({ x: rx + rw, y: ry + (rh * i) / stepY });
  }
  // Bottom edge (right -> left)
  for (let i = 0; i < stepX; i++) {
    perimeterPoints.push({ x: rx + rw - (rw * i) / stepX, y: ry + rh });
  }
  // Left edge (bottom -> top)
  for (let i = 0; i < stepY; i++) {
    perimeterPoints.push({ x: rx, y: ry + rh - (rh * i) / stepY });
  }

  if (perimeterPoints.length < 4) return '';

  const parts: string[] = [`M ${perimeterPoints[0].x.toFixed(2)} ${perimeterPoints[0].y.toFixed(2)}`];
  for (let i = 0; i < perimeterPoints.length; i++) {
    const p1 = perimeterPoints[i];
    const p2 = perimeterPoints[(i + 1) % perimeterPoints.length];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const radius = Math.max(segLen * 0.62, 4);
    // Sweep flag 1 bows outward on a clockwise perimeter in screen coords (y-down)
    parts.push(
      `A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
    );
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Generates polyline sample points along a revision cloud for pdf-lib vector export
 * (pdf-lib supports line segments cleanly across all PDF readers).
 */
export function buildRevisionCloudPolyline(
  x: number,
  y: number,
  w: number,
  h: number,
  arcSpan = 16
): Point[] {
  const rx = w < 0 ? x + w : x;
  const ry = h < 0 ? y + h : y;
  const rw = Math.max(Math.abs(w), 12);
  const rh = Math.max(Math.abs(h), 12);

  const corners: Point[] = [];
  const stepX = Math.max(2, Math.round(rw / arcSpan));
  const stepY = Math.max(2, Math.round(rh / arcSpan));

  for (let i = 0; i < stepX; i++) corners.push({ x: rx + (rw * i) / stepX, y: ry });
  for (let i = 0; i < stepY; i++) corners.push({ x: rx + rw, y: ry + (rh * i) / stepY });
  for (let i = 0; i < stepX; i++) corners.push({ x: rx + rw - (rw * i) / stepX, y: ry + rh });
  for (let i = 0; i < stepY; i++) corners.push({ x: rx, y: ry + rh - (rh * i) / stepY });

  const poly: Point[] = [];
  const subdivisions = 6;
  for (let i = 0; i < corners.length; i++) {
    const p1 = corners[i];
    const p2 = corners[(i + 1) % corners.length];
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) continue;
    // Outward normal for clockwise perimeter in y-down coords: (dy/len, -dx/len)
    const nx = dy / len;
    const ny = -dx / len;
    const bulge = len * 0.34;

    for (let s = 0; s < subdivisions; s++) {
      const t = s / subdivisions;
      const arcOffset = Math.sin(Math.PI * t) * bulge;
      poly.push({
        x: p1.x + dx * t + nx * arcOffset,
        y: p1.y + dy * t + ny * arcOffset,
      });
    }
  }
  if (poly.length > 0) poly.push(poly[0]);
  return poly;
}

/**
 * Reduces dense freehand pointer samples while preserving crisp corners.
 */
export function simplifyPoints(points: Point[], minDelta = 0.0018): Point[] {
  if (points.length <= 2) return points;
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1];
    const cur = points[i];
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) >= minDelta) {
      out.push(cur);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Returns the center point (normalized 0..1) of any markup so the viewport can jump/focus on it.
 */
export function getMarkupCenter(markup: MarkupItem): Point {
  switch (markup.kind) {
    case 'punch':
    case 'text':
      return { x: markup.x, y: markup.y };
    case 'cloud':
    case 'strike_x':
      return { x: markup.x + markup.width / 2, y: markup.y + markup.height / 2 };
    case 'line':
      return {
        x: (markup.start.x + markup.end.x) / 2,
        y: (markup.start.y + markup.end.y) / 2,
      };
    case 'stroke': {
      if (markup.points.length === 0) return { x: 0.5, y: 0.5 };
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of markup.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    }
  }
}

export function formatShortTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
