import * as pdfjsLib from 'pdfjs-dist';
import type { PageGeometryIndex, PdfLineSegment, PdfTagBox, Point } from '../types/walkdown';

type Mat6 = [number, number, number, number, number, number];

function mulMat(a: Mat6, b: Mat6): Mat6 {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function applyMat(m: Mat6, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const TAG_REGEX =
  /\b([A-Z]{1,4}[- ]?\d{2,4}[A-Z]?|POU-\d+|\d(?:\.\d)?"-[A-Z]{2,5}-\d{3,5}[A-Z0-9-]*)\b/i;

function normalizeTagKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9"-]/g, '');
}

/**
 * Extracts vector line segments (pipes/equipment edges) and positioned text/tag boxes
 * from a PDF.js page so users can click lines directly to highlight them or target tags by voice.
 */
export async function extractPageGeometry(
  page: pdfjsLib.PDFPageProxy,
  pageNum: number
): Promise<PageGeometryIndex> {
  const viewport = page.getViewport({ scale: 1 });
  const pageW = viewport.width;
  const pageH = viewport.height;
  const vpTransform = viewport.transform as Mat6;

  // 1. Extract vector line segments from operator list
  const segments: PdfLineSegment[] = [];
  try {
    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;
    const stack: Mat6[] = [];
    let ctm: Mat6 = [1, 0, 0, 1, 0, 0];
    let pending: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    let curX = 0;
    let curY = 0;
    let startX = 0;
    let startY = 0;

    const pushSegment = (ux1: number, uy1: number, ux2: number, uy2: number) => {
      const m = mulMat(vpTransform, ctm);
      const [sx1, sy1] = applyMat(m, ux1, uy1);
      const [sx2, sy2] = applyMat(m, ux2, uy2);
      const nx1 = sx1 / pageW;
      const ny1 = sy1 / pageH;
      const nx2 = sx2 / pageW;
      const ny2 = sy2 / pageH;
      const len = Math.hypot(nx2 - nx1, ny2 - ny1);

      // Ignore tiny ticks and outer title-block border frames (> 82% of sheet near edges)
      if (len < 0.012) return;
      const nearLeftOrRight = Math.min(nx1, nx2) < 0.045 || Math.max(nx1, nx2) > 0.955;
      const nearTopOrBottom = Math.min(ny1, ny2) < 0.055 || Math.max(ny1, ny2) > 0.945;
      if (len > 0.72 && (nearLeftOrRight || nearTopOrBottom)) return;

      const dx = Math.abs(nx2 - nx1);
      const dy = Math.abs(ny2 - ny1);
      const orientation: PdfLineSegment['orientation'] =
        dy < 0.004 ? 'horizontal' : dx < 0.004 ? 'vertical' : 'diagonal';

      pending.push({ x1: nx1, y1: ny1, x2: nx2, y2: ny2 });
      void orientation;
    };

    const flushPending = () => {
      for (const s of pending) {
        const dx = Math.abs(s.x2 - s.x1);
        const dy = Math.abs(s.y2 - s.y1);
        const orientation: PdfLineSegment['orientation'] =
          dy < 0.004 ? 'horizontal' : dx < 0.004 ? 'vertical' : 'diagonal';
        segments.push({
          id: `seg_${pageNum}_${segments.length}`,
          page: pageNum,
          x1: s.x1,
          y1: s.y1,
          x2: s.x2,
          y2: s.y2,
          length: Math.hypot(s.x2 - s.x1, s.y2 - s.y1),
          orientation,
        });
      }
      pending = [];
    };

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        stack.push([...ctm] as Mat6);
      } else if (fn === OPS.restore) {
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = mulMat(ctm, args.slice(0, 6) as Mat6);
      } else if (fn === OPS.moveTo && args) {
        curX = args[0];
        curY = args[1];
        startX = curX;
        startY = curY;
      } else if (fn === OPS.lineTo && args) {
        pushSegment(curX, curY, args[0], args[1]);
        curX = args[0];
        curY = args[1];
      } else if (fn === OPS.closePath) {
        if (Math.hypot(startX - curX, startY - curY) > 0.5) {
          pushSegment(curX, curY, startX, startY);
        }
        curX = startX;
        curY = startY;
      } else if (fn === OPS.constructPath && Array.isArray(args)) {
        // pdfjs-dist v6 format: args = [drawOp, [packedDrawOpsFloat32Array], minMax]
        const firstArg = args[0];
        const secondArg = args[1];

        if (typeof firstArg === 'number' && Array.isArray(secondArg)) {
          const drawOp = firstArg;
          const packed = secondArg[0] as Float32Array | number[] | undefined;
          const isStroked =
            drawOp === OPS.stroke ||
            drawOp === OPS.closeStroke ||
            drawOp === OPS.fillStroke ||
            drawOp === OPS.eoFillStroke ||
            drawOp === OPS.closeFillStroke ||
            drawOp === OPS.closeEOFillStroke;

          if (isStroked && packed && packed.length > 0) {
            let idx = 0;
            while (idx < packed.length) {
              const code = packed[idx++];
              if (code === 0) {
                // DrawOPS.moveTo
                curX = packed[idx++];
                curY = packed[idx++];
                startX = curX;
                startY = curY;
              } else if (code === 1) {
                // DrawOPS.lineTo
                const nx = packed[idx++];
                const ny = packed[idx++];
                pushSegment(curX, curY, nx, ny);
                curX = nx;
                curY = ny;
              } else if (code === 2) {
                // DrawOPS.curveTo
                idx += 4;
                curX = packed[idx++];
                curY = packed[idx++];
              } else if (code === 3) {
                // DrawOPS.quadraticCurveTo
                idx += 2;
                curX = packed[idx++];
                curY = packed[idx++];
              } else if (code === 4) {
                // DrawOPS.closePath
                if (Math.hypot(startX - curX, startY - curY) > 0.5) {
                  pushSegment(curX, curY, startX, startY);
                }
                curX = startX;
                curY = startY;
              } else {
                break;
              }
            }
            flushPending();
          }
        } else {
          // Legacy pdfjs-dist v4/v5 format: args = [subOpsArray, coordsArray]
          const subOps = firstArg as number[] | Int32Array | undefined;
          const coords = secondArg as number[] | Float32Array | undefined;
          if (subOps && coords) {
            let cIdx = 0;
            for (let k = 0; k < subOps.length; k++) {
              const sub = subOps[k];
              if (sub === OPS.moveTo) {
                curX = coords[cIdx++];
                curY = coords[cIdx++];
                startX = curX;
                startY = curY;
              } else if (sub === OPS.lineTo) {
                const nx = coords[cIdx++];
                const ny = coords[cIdx++];
                pushSegment(curX, curY, nx, ny);
                curX = nx;
                curY = ny;
              } else if (sub === OPS.curveTo) {
                cIdx += 4;
                curX = coords[cIdx++];
                curY = coords[cIdx++];
              } else if (sub === OPS.curveTo2 || sub === OPS.curveTo3) {
                cIdx += 2;
                curX = coords[cIdx++];
                curY = coords[cIdx++];
              } else if (sub === OPS.rectangle) {
                const rx = coords[cIdx++];
                const ry = coords[cIdx++];
                const rw = coords[cIdx++];
                const rh = coords[cIdx++];
                if (
                  Math.abs(rw) < pageW * 0.7 &&
                  Math.abs(rh) < pageH * 0.7 &&
                  (Math.abs(rw) > 25 || Math.abs(rh) > 25)
                ) {
                  pushSegment(rx, ry, rx + rw, ry);
                  pushSegment(rx + rw, ry, rx + rw, ry + rh);
                  pushSegment(rx + rw, ry + rh, rx, ry + rh);
                  pushSegment(rx, ry + rh, rx, ry);
                }
              } else if (sub === OPS.closePath) {
                if (Math.hypot(startX - curX, startY - curY) > 0.5) {
                  pushSegment(curX, curY, startX, startY);
                }
                curX = startX;
                curY = startY;
              }
            }
          }
        }
      } else if (
        fn === OPS.stroke ||
        fn === OPS.closeStroke ||
        fn === OPS.fillStroke ||
        fn === OPS.eoFillStroke ||
        fn === OPS.closeFillStroke ||
        fn === OPS.closeEOFillStroke
      ) {
        flushPending();
      } else if (fn === OPS.fill || fn === OPS.eoFill || fn === OPS.endPath) {
        pending = [];
      }
    }
  } catch (err) {
    console.warn('Vector operator extraction fallback:', err);
  }

  // 2. Extract positioned text & tag bounding boxes
  const rawBoxes: PdfTagBox[] = [];
  try {
    const textContent = await page.getTextContent();
    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const text = item.str.trim();
      if (!text || text.length < 2) continue;

      const tx = mulMat(vpTransform, item.transform as Mat6);
      const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 10;
      const widthPx = Math.max(item.width || text.length * fontHeight * 0.55, fontHeight * 0.9);
      const xPx = tx[4];
      const yBaselinePx = tx[5];
      const topPx = yBaselinePx - fontHeight * 0.95;

      const nx = Math.max(0, Math.min(1, xPx / pageW));
      const ny = Math.max(0, Math.min(1, topPx / pageH));
      const nw = Math.min(0.45, Math.max(0.015, widthPx / pageW));
      const nh = Math.min(0.08, Math.max(0.011, (fontHeight * 1.25) / pageH));

      // Skip title-block fine print in bottom-right corner when tagging
      const inTitleBlock = nx > 0.68 && ny > 0.82;
      const isTag = !inTitleBlock && TAG_REGEX.test(text);

      rawBoxes.push({
        id: `tag_${pageNum}_${rawBoxes.length}`,
        page: pageNum,
        text,
        canonical: normalizeTagKey(text),
        isTag,
        x: nx,
        y: ny,
        width: nw,
        height: nh,
      });
    }
  } catch (err) {
    console.warn('Text extraction warning:', err);
  }

  // 3. Merge stacked 2-line ISA instrument bubbles (e.g. "TT" directly above "102" -> "TT-102")
  const mergedTags: PdfTagBox[] = [...rawBoxes];
  const lettersOnly = rawBoxes.filter((b) => /^[A-Z]{2,4}$/.test(b.text));
  const digitsOnly = rawBoxes.filter((b) => /^\d{2,4}[A-Z]?$/.test(b.text));

  for (const top of lettersOnly) {
    const topCx = top.x + top.width / 2;
    const match = digitsOnly.find((bot) => {
      const botCx = bot.x + bot.width / 2;
      const dy = bot.y - top.y;
      return Math.abs(botCx - topCx) < 0.018 && dy > 0.004 && dy < 0.028;
    });
    if (match) {
      const combined = `${top.text}-${match.text}`;
      const minX = Math.min(top.x, match.x) - 0.006;
      const minY = Math.min(top.y, match.y) - 0.006;
      const maxX = Math.max(top.x + top.width, match.x + match.width) + 0.006;
      const maxY = Math.max(top.y + top.height, match.y + match.height) + 0.006;
      mergedTags.push({
        id: `inst_${pageNum}_${combined}`,
        page: pageNum,
        text: combined,
        canonical: normalizeTagKey(combined),
        isTag: true,
        x: Math.max(0, minX),
        y: Math.max(0, minY),
        width: maxX - minX,
        height: maxY - minY,
      });
    }
  }

  // Deduplicate overlapping segments
  const dedupedSegments: PdfLineSegment[] = [];
  for (const s of segments) {
    const dup = dedupedSegments.some(
      (e) =>
        (Math.hypot(e.x1 - s.x1, e.y1 - s.y1) < 0.003 &&
          Math.hypot(e.x2 - s.x2, e.y2 - s.y2) < 0.003) ||
        (Math.hypot(e.x1 - s.x2, e.y1 - s.y2) < 0.003 &&
          Math.hypot(e.x2 - s.x1, e.y2 - s.y1) < 0.003)
    );
    if (!dup) dedupedSegments.push(s);
  }

  return {
    page: pageNum,
    segments: dedupedSegments,
    tags: mergedTags,
  };
}

/**
 * Perpendicular distance from point P to segment AB in aspect-corrected coordinates.
 */
export function distancePointToSegment(
  p: Point,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  aspect: number
): number {
  const px = p.x * aspect;
  const py = p.y;
  const ax = x1 * aspect;
  const ay = y1;
  const bx = x2 * aspect;
  const by = y2;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export type SmartHoverTarget =
  | { kind: 'line'; segment: PdfLineSegment }
  | { kind: 'tag'; tag: PdfTagBox };

/**
 * Finds the best clickable P&ID pipe segment or tag under the cursor.
 * Prioritizes exact tag hits, then nearest pipe line segment within snap radius.
 */
export function findSmartTargetAtPoint(
  pt: Point,
  index: PageGeometryIndex | undefined,
  aspect: number
): SmartHoverTarget | null {
  if (!index) return null;

  // 1. Check tag boxes first (preferring merged instrument tags like TT-102 over single tokens)
  const pad = 0.005;
  const tagHits = index.tags.filter(
    (t) =>
      t.isTag &&
      pt.x >= t.x - pad &&
      pt.x <= t.x + t.width + pad &&
      pt.y >= t.y - pad &&
      pt.y <= t.y + t.height + pad
  );
  if (tagHits.length > 0) {
    // Prefer instrument merged tags (`inst_`) or longest tag text
    tagHits.sort((a, b) => {
      const aInst = a.id.startsWith('inst_') ? 1 : 0;
      const bInst = b.id.startsWith('inst_') ? 1 : 0;
      if (aInst !== bInst) return bInst - aInst;
      return b.text.length - a.text.length;
    });
    return { kind: 'tag', tag: tagHits[0] };
  }

  // 2. Check nearest vector line segment
  let bestSeg: PdfLineSegment | null = null;
  let bestDist = 0.018; // snap radius in normalized height units (~15px on A3)
  for (const seg of index.segments) {
    const d = distancePointToSegment(pt, seg.x1, seg.y1, seg.x2, seg.y2, aspect);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = seg;
    }
  }
  if (bestSeg) {
    return { kind: 'line', segment: bestSeg };
  }

  return null;
}

/**
 * Fallback for scanned/raster PDFs without vector operators:
 * probes the rendered canvas pixels around the click point to trace a dark horizontal or vertical pipe run.
 */
export function probeRasterLineAtPoint(
  canvas: HTMLCanvasElement,
  pt: Point,
  pageNum: number
): PdfLineSegment | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 10 || canvas.height < 10) return null;

  const cx = Math.round(pt.x * canvas.width);
  const cy = Math.round(pt.y * canvas.height);

  const isDark = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return false;
    const d = ctx.getImageData(x, y, 1, 1).data;
    const lum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
    return lum < 175;
  };

  // Search a small 7px radius around click to lock onto the actual dark line center
  let seedX = cx;
  let seedY = cy;
  let found = false;
  for (let r = 0; r <= 8 && !found; r++) {
    for (let dy = -r; dy <= r && !found; dy++) {
      for (let dx = -r; dx <= r && !found; dx++) {
        if (isDark(cx + dx, cy + dy)) {
          seedX = cx + dx;
          seedY = cy + dy;
          found = true;
        }
      }
    }
  }
  if (!found) return null;

  const traceDir = (dx: number, dy: number): number => {
    let steps = 0;
    let gap = 0;
    let x = seedX;
    let y = seedY;
    const maxSteps = Math.round(Math.max(canvas.width, canvas.height) * 0.45);
    while (steps < maxSteps) {
      x += dx;
      y += dy;
      const hit =
        isDark(x, y) ||
        isDark(x + dy, y + dx) ||
        isDark(x - dy, y - dx);
      if (hit) {
        steps++;
        gap = 0;
      } else {
        gap++;
        if (gap > 4) break;
        steps++;
      }
    }
    return Math.max(0, steps - gap);
  };

  const left = traceDir(-1, 0);
  const right = traceDir(1, 0);
  const up = traceDir(0, -1);
  const down = traceDir(0, 1);

  const horizLen = left + right;
  const vertLen = up + down;

  if (Math.max(horizLen, vertLen) < 20) return null;

  if (horizLen >= vertLen) {
    const x1 = (seedX - left) / canvas.width;
    const x2 = (seedX + right) / canvas.width;
    const y = seedY / canvas.height;
    return {
      id: `raster_h_${Date.now()}`,
      page: pageNum,
      x1,
      y1: y,
      x2,
      y2: y,
      length: Math.abs(x2 - x1),
      orientation: 'horizontal',
    };
  }

  const x = seedX / canvas.width;
  const y1 = (seedY - up) / canvas.height;
  const y2 = (seedY + down) / canvas.height;
  return {
    id: `raster_v_${Date.now()}`,
    page: pageNum,
    x1: x,
    y1,
    x2: x,
    y2,
    length: Math.abs(y2 - y1),
    orientation: 'vertical',
  };
}

/**
 * Finds all engineering tags inside a circled bounding rectangle (normalized 0..1).
 */
export function findTagsInsideRect(
  rect: { x: number; y: number; width: number; height: number },
  index: PageGeometryIndex | undefined
): PdfTagBox[] {
  if (!index) return [];
  const hits = index.tags.filter((t) => {
    if (!t.isTag) return false;
    const cx = t.x + t.width / 2;
    const cy = t.y + t.height / 2;
    return (
      cx >= rect.x &&
      cx <= rect.x + rect.width &&
      cy >= rect.y &&
      cy <= rect.y + rect.height
    );
  });

  // Deduplicate by canonical tag, preferring merged instrument tags
  const seen = new Set<string>();
  const unique: PdfTagBox[] = [];
  const sorted = [...hits].sort((a, b) => {
    const ai = a.id.startsWith('inst_') ? 1 : 0;
    const bi = b.id.startsWith('inst_') ? 1 : 0;
    if (ai !== bi) return bi - ai;
    return b.text.length - a.text.length;
  });
  for (const t of sorted) {
    if (!seen.has(t.canonical)) {
      seen.add(t.canonical);
      unique.push(t);
    }
  }
  return unique;
}

/**
 * Fuzzy-matches a spoken tag name (e.g. "XV 101", "valve 101", "T 101", "pump 101 A", "TT 102")
 * across all indexed pages of the PDF.
 */
export function findTagAcrossPages(
  spokenQuery: string,
  allPages: Record<number, PageGeometryIndex>
): PdfTagBox | null {
  const cleaned = spokenQuery
    .toUpperCase()
    .replace(/\b(VALVE|PUMP|TANK|VESSEL|HEAT EXCHANGER|EXCHANGER|INSTRUMENT|TRANSMITTER|TAG|LINE|FILTER|NUMBER|NO)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const compactQuery = cleaned.replace(/[^A-Z0-9]/g, '');
  if (compactQuery.length < 2) return null;

  const candidates: Array<{ tag: PdfTagBox; score: number }> = [];

  for (const idx of Object.values(allPages)) {
    for (const tag of idx.tags) {
      const compactTag = tag.canonical.replace(/[^A-Z0-9]/g, '');
      if (!compactTag) continue;

      let score = 0;
      if (compactTag === compactQuery) {
        score = 100;
      } else if (compactTag.includes(compactQuery) && compactQuery.length >= 3) {
        score = 80 - Math.abs(compactTag.length - compactQuery.length);
      } else if (compactQuery.includes(compactTag) && compactTag.length >= 3) {
        score = 70 - Math.abs(compactTag.length - compactQuery.length);
      }
      if (score > 0) {
        if (tag.isTag) score += 10;
        if (tag.id.startsWith('inst_')) score += 6;
        candidates.push({ tag, score });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.tag ?? null;
}
