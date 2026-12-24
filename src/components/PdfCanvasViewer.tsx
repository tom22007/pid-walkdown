import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minus,
  Plus,
} from 'lucide-react';
import { LAYER_META, LAYER_ORDER } from '../constants/presets';
import type {
  ColorPalette,
  LayerKey,
  MarkupItem,
  NewMarkupDraft,
  Point,
  ToolId,
} from '../types/walkdown';
import { buildRevisionCloudSvgPath, simplifyPoints } from '../utils/geometry';

const workerBlob = new Blob([pdfWorkerSource], { type: 'text/javascript' });
pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob);

interface PdfCanvasViewerProps {
  pdfBytes: ArrayBuffer;
  currentPage: number;
  numPages: number;
  onNumPagesChange: (n: number) => void;
  onPageChange: (page: number) => void;
  activeTool: ToolId;
  strokeSize: 'sm' | 'md' | 'lg';
  straightHighlight: boolean;
  palette: ColorPalette;
  layerVisibility: Record<LayerKey, boolean>;
  markups: MarkupItem[];
  selectedMarkupId: string | null;
  focusRequest: { x: number; y: number; nonce: number } | null;
  onSelectMarkup: (id: string | null) => void;
  onAddMarkup: (markup: NewMarkupDraft) => void;
  onDeleteMarkup: (id: string) => void;
  onMoveMarkup: (id: string, dx: number, dy: number) => void;
}

type DraftShape =
  | { kind: 'stroke'; layer: LayerKey; points: Point[]; strokeWidth: number; opacity: number }
  | { kind: 'line'; layer: LayerKey; start: Point; end: Point; strokeWidth: number; opacity: number; arrowEnd?: boolean }
  | { kind: 'cloud'; layer: LayerKey; start: Point; end: Point; strokeWidth: number }
  | { kind: 'strike_x'; layer: LayerKey; start: Point; end: Point; strokeWidth: number };

const STROKE_WIDTH_MAP: Record<'sm' | 'md' | 'lg', { pen: number; highlight: number }> = {
  sm: { pen: 0.0018, highlight: 0.0085 },
  md: { pen: 0.0028, highlight: 0.0135 },
  lg: { pen: 0.0044, highlight: 0.021 },
};

const TOOL_HINTS: Record<ToolId, string> = {
  select: 'Click a markup or punch pin to inspect or drag it.',
  pan: 'Drag anywhere to pan. Scroll wheel to zoom.',
  verify: 'Highlight verified piping, valves, or tags. Hold Shift for straight pipe runs.',
  redline_pen: 'Draw freehand field redlines (additions / changes).',
  redline_line: 'Drag to draw a crisp redline leader arrow. Hold Shift for 45° snap.',
  cloud: 'Drag a box to place an engineering revision cloud.',
  delete_strike: 'Drag across an uninstalled item to mark a deletion X.',
  text_note: 'Click anywhere on the sheet to place a Comment or Redline note.',
  punch_pin: 'Click anywhere on the P&ID to drop a numbered Punch List pin.',
  eraser: 'Click any markup or pin to remove it.',
};

function snapLinePoint(start: Point, end: Point, aspect: number): Point {
  const dx = (end.x - start.x) * aspect;
  const dy = end.y - start.y;
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const dist = Math.hypot(dx, dy);
  return {
    x: start.x + (Math.cos(snapped) * dist) / aspect,
    y: start.y + Math.sin(snapped) * dist,
  };
}

export const PdfCanvasViewer: React.FC<PdfCanvasViewerProps> = ({
  pdfBytes,
  currentPage,
  numPages,
  onNumPagesChange,
  onPageChange,
  activeTool,
  strokeSize,
  straightHighlight,
  palette,
  layerVisibility,
  markups,
  selectedMarkupId,
  focusRequest,
  onSelectMarkup,
  onAddMarkup,
  onDeleteMarkup,
  onMoveMarkup,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({
    width: 1190,
    height: 842,
  });
  const [zoom, setZoom] = useState<number>(1);
  const zoomRef = useRef<number>(1);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 32, y: 28 });
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [draft, setDraft] = useState<DraftShape | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Inline text placement popover state
  const [textPopover, setTextPopover] = useState<{
    point: Point;
    screenX: number;
    screenY: number;
    value: string;
    layer: 'note' | 'redline';
  } | null>(null);

  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const dragMoveRef = useRef<{ id: string; lastPt: Point } | null>(null);

  const fitPageToViewport = useCallback(
    (w: number, h: number) => {
      const el = containerRef.current;
      if (!el) return;
      const padX = 56;
      const padY = 92;
      const availW = Math.max(200, el.clientWidth - padX);
      const availH = Math.max(200, el.clientHeight - padY);
      const nextZoom = Math.min(availW / w, availH / h, 1.5);
      const clampedZoom = Math.max(0.2, Math.min(4, nextZoom));
      setZoom(clampedZoom);
      setPan({
        x: Math.round((el.clientWidth - w * clampedZoom) / 2),
        y: Math.round((el.clientHeight - h * clampedZoom) / 2) - 10,
      });
    },
    []
  );

  // Load PDF document when bytes change
  useEffect(() => {
    let cancelled = false;

    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) return;
        setRenderError(null);
        pdfDocRef.current = doc;
        onNumPagesChange(doc.numPages);
        return doc.getPage(1).then((firstPage) => {
          if (cancelled) return;
          const vp = firstPage.getViewport({ scale: 1 });
          setPageSize({ width: vp.width, height: vp.height });
          fitPageToViewport(vp.width, vp.height);
        });
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('PDF load error:', err);
          setRenderError('Could not open this PDF. Please verify it is a valid, unencrypted PDF file.');
        }
      });

    return () => {
      cancelled = true;
      pdfDocRef.current = null;
      void loadingTask.destroy();
    };
  }, [pdfBytes, fitPageToViewport, onNumPagesChange]);

  // Render active page at crisp DPI scaled to current zoom
  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || currentPage < 1 || currentPage > numPages) return;

    let cancelled = false;
    const renderTimer = window.setTimeout(async () => {
      try {
        const page = await doc.getPage(currentPage);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1 });
        setPageSize((prev) =>
          Math.abs(prev.width - baseVp.width) > 0.5 || Math.abs(prev.height - baseVp.height) > 0.5
            ? { width: baseVp.width, height: baseVp.height }
            : prev
        );

        const dpr = window.devicePixelRatio || 1;
        // Clamp raster scale so ultra-high zoom stays crisp without blowing browser canvas limits
        const renderScale = Math.min(Math.max(zoom * dpr, 1.5), 4.0);
        const vp = page.getViewport({ scale: renderScale });

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore cancel error
          }
        }

        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        canvas.style.width = `${baseVp.width}px`;
        canvas.style.height = `${baseVp.height}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const task = page.render({ canvasContext: ctx, viewport: vp, canvas });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: unknown) {
        const name = err instanceof Error ? err.name : '';
        if (name !== 'RenderingCancelledException') {
          console.warn('PDF render warning:', err);
        }
      }
    }, 45);

    return () => {
      cancelled = true;
      window.clearTimeout(renderTimer);
    };
  }, [pdfBytes, currentPage, numPages, zoom]);

  // Focus pan when user clicks an item in Inspector
  useEffect(() => {
    if (!focusRequest || !containerRef.current) return;
    const el = containerRef.current;
    const targetZoom = Math.max(zoomRef.current, 1.25);
    const frame = window.requestAnimationFrame(() => {
      setZoom(targetZoom);
      setPan({
        x: Math.round(el.clientWidth / 2 - focusRequest.x * pageSize.width * targetZoom),
        y: Math.round(el.clientHeight / 2 - focusRequest.y * pageSize.height * targetZoom),
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusRequest, pageSize.height, pageSize.width]);

  // Spacebar temporary pan
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        setIsSpaceHeld(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setIsSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const zoomAroundCenter = (factor: number, clientX?: number, clientY?: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const cy = clientY !== undefined ? clientY - rect.top : rect.height / 2;

    setZoom((prevZoom) => {
      const nextZoom = Math.max(0.25, Math.min(5, prevZoom * factor));
      const scaleRatio = nextZoom / prevZoom;
      setPan((prevPan) => ({
        x: cx - (cx - prevPan.x) * scaleRatio,
        y: cy - (cy - prevPan.y) * scaleRatio,
      }));
      return nextZoom;
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAroundCenter(factor, e.clientX, e.clientY);
  };

  const clientToNormalized = (clientX: number, clientY: number): Point | null => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const sheetX = (clientX - rect.left - pan.x) / zoom;
    const sheetY = (clientY - rect.top - pan.y) / zoom;
    return {
      x: Math.max(0, Math.min(1, sheetX / pageSize.width)),
      y: Math.max(0, Math.min(1, sheetY / pageSize.height)),
    };
  };

  const isPanMode = activeTool === 'pan' || isSpaceHeld;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore clicks on bottom HUD or text popover
    if ((e.target as HTMLElement).closest('.bottom-hud, .inline-text-popover')) return;

    // Middle mouse or Pan tool / Spacebar
    if (e.button === 1 || isPanMode) {
      e.preventDefault();
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    const pt = clientToNormalized(e.clientX, e.clientY);
    if (!pt) return;

    if (activeTool === 'select') {
      onSelectMarkup(null);
      return;
    }

    if (activeTool === 'eraser') return;

    if (activeTool === 'text_note') {
      const el = containerRef.current;
      const rect = el?.getBoundingClientRect();
      const rawX = rect ? e.clientX - rect.left : 80;
      const rawY = rect ? e.clientY - rect.top : 80;
      const maxW = (el?.clientWidth ?? 600) - 276;
      const maxH = (el?.clientHeight ?? 500) - 160;
      setTextPopover({
        point: pt,
        screenX: Math.max(16, Math.min(maxW, rawX)),
        screenY: Math.max(16, Math.min(maxH, rawY)),
        value: '',
        layer: 'note',
      });
      return;
    }

    if (activeTool === 'punch_pin') {
      const existingPins = markups.filter((m) => m.kind === 'punch');
      const nextNum = existingPins.length + 1;
      const pinCode = `P-${String(nextNum).padStart(2, '0')}`;
      onAddMarkup({
        kind: 'punch',
        page: currentPage,
        layer: 'punch',
        x: pt.x,
        y: pt.y,
        pinCode,
        tagId: '',
        issueType: 'Deficiency',
        category: 'Cat B',
        status: 'Open',
        description: '',
      });
      return;
    }

    const widths = STROKE_WIDTH_MAP[strokeSize];
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    if (activeTool === 'verify') {
      if (straightHighlight || e.shiftKey) {
        setDraft({
          kind: 'line',
          layer: 'verified',
          start: pt,
          end: pt,
          strokeWidth: widths.highlight,
          opacity: 0.42,
        });
      } else {
        setDraft({
          kind: 'stroke',
          layer: 'verified',
          points: [pt],
          strokeWidth: widths.highlight,
          opacity: 0.42,
        });
      }
    } else if (activeTool === 'redline_pen') {
      setDraft({
        kind: 'stroke',
        layer: 'redline',
        points: [pt],
        strokeWidth: widths.pen,
        opacity: 1,
      });
    } else if (activeTool === 'redline_line') {
      setDraft({
        kind: 'line',
        layer: 'redline',
        start: pt,
        end: pt,
        strokeWidth: widths.pen,
        opacity: 1,
        arrowEnd: true,
      });
    } else if (activeTool === 'cloud') {
      setDraft({
        kind: 'cloud',
        layer: 'redline',
        start: pt,
        end: pt,
        strokeWidth: widths.pen,
      });
    } else if (activeTool === 'delete_strike') {
      setDraft({
        kind: 'strike_x',
        layer: 'deletion',
        start: pt,
        end: pt,
        strokeWidth: widths.pen * 1.15,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isPanning && panStartRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
      return;
    }

    if (dragMoveRef.current) {
      const pt = clientToNormalized(e.clientX, e.clientY);
      if (!pt) return;
      const dx = pt.x - dragMoveRef.current.lastPt.x;
      const dy = pt.y - dragMoveRef.current.lastPt.y;
      if (Math.abs(dx) > 0.0004 || Math.abs(dy) > 0.0004) {
        onMoveMarkup(dragMoveRef.current.id, dx, dy);
        dragMoveRef.current.lastPt = pt;
      }
      return;
    }

    if (!draft) return;
    const pt = clientToNormalized(e.clientX, e.clientY);
    if (!pt) return;

    const aspect = pageSize.width / pageSize.height;
    setDraft((prev) => {
      if (!prev) return null;
      if (prev.kind === 'stroke') {
        return { ...prev, points: [...prev.points, pt] };
      }
      if (prev.kind === 'line') {
        const end = e.shiftKey ? snapLinePoint(prev.start, pt, aspect) : pt;
        return { ...prev, end };
      }
      return { ...prev, end: pt };
    });
  };

  const handlePointerUp = () => {
    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
      return;
    }

    if (dragMoveRef.current) {
      dragMoveRef.current = null;
      return;
    }

    if (!draft) return;

    if (draft.kind === 'stroke') {
      const simplified = simplifyPoints(draft.points);
      if (simplified.length >= 2) {
        onAddMarkup({
          kind: 'stroke',
          page: currentPage,
          layer: draft.layer,
          points: simplified,
          strokeWidth: draft.strokeWidth,
          opacity: draft.opacity,
        });
      }
    } else if (draft.kind === 'line') {
      const dist = Math.hypot(draft.end.x - draft.start.x, draft.end.y - draft.start.y);
      if (dist > 0.004) {
        onAddMarkup({
          kind: 'line',
          page: currentPage,
          layer: draft.layer,
          start: draft.start,
          end: draft.end,
          strokeWidth: draft.strokeWidth,
          opacity: draft.opacity,
          arrowEnd: draft.arrowEnd,
        });
      }
    } else if (draft.kind === 'cloud' || draft.kind === 'strike_x') {
      const x = Math.min(draft.start.x, draft.end.x);
      const y = Math.min(draft.start.y, draft.end.y);
      const width = Math.abs(draft.end.x - draft.start.x);
      const height = Math.abs(draft.end.y - draft.start.y);
      if (width > 0.008 && height > 0.008) {
        onAddMarkup({
          kind: draft.kind,
          page: currentPage,
          layer: draft.layer,
          x,
          y,
          width,
          height,
          strokeWidth: draft.strokeWidth,
        });
      }
    }

    setDraft(null);
  };

  const handleMarkupPointerDown = (e: React.PointerEvent, markup: MarkupItem) => {
    if (isPanMode) return;
    if (activeTool === 'eraser') {
      e.stopPropagation();
      onDeleteMarkup(markup.id);
      return;
    }
    if (activeTool === 'select' || markup.kind === 'punch') {
      e.stopPropagation();
      onSelectMarkup(markup.id);
      const pt = clientToNormalized(e.clientX, e.clientY);
      if (pt && activeTool === 'select') {
        dragMoveRef.current = { id: markup.id, lastPt: pt };
      }
    }
  };

  const commitTextPopover = () => {
    if (!textPopover) return;
    const trimmed = textPopover.value.trim();
    if (trimmed) {
      onAddMarkup({
        kind: 'text',
        page: currentPage,
        layer: textPopover.layer,
        x: textPopover.point.x,
        y: textPopover.point.y,
        text: trimmed,
        fontSize: 0.015,
      });
    }
    setTextPopover(null);
  };

  const pageMarkups = markups.filter(
    (m) => m.page === currentPage && layerVisibility[m.layer]
  );

  // Order layers so yellow verification highlights render cleanly behind lines and pins
  const orderedPageMarkups = [
    ...pageMarkups.filter((m) => m.layer === 'verified'),
    ...pageMarkups.filter((m) => m.layer !== 'verified' && m.kind !== 'punch'),
    ...pageMarkups.filter((m) => m.kind === 'punch'),
  ];

  const cursorClass = isPanMode
    ? `cursor-pan ${isPanning ? 'panning' : ''}`
    : activeTool === 'select'
      ? 'cursor-default'
      : activeTool === 'text_note'
        ? 'cursor-text'
        : 'cursor-crosshair';

  const renderMarkupElement = (m: MarkupItem) => {
    const color = palette[m.layer];
    const isSelected = m.id === selectedMarkupId;
    const w = pageSize.width;
    const h = pageSize.height;

    switch (m.kind) {
      case 'stroke': {
        const d = m.points
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${(p.x * w).toFixed(1)} ${(p.y * h).toFixed(1)}`)
          .join(' ');
        return (
          <path
            key={m.id}
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={m.strokeWidth * w}
            strokeOpacity={m.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="markup-interactive"
            style={
              isSelected
                ? { filter: 'drop-shadow(0 0 4px rgba(15, 23, 42, 0.55))' }
                : undefined
            }
            onPointerDown={(e) => handleMarkupPointerDown(e, m)}
          />
        );
      }

      case 'line': {
        const x1 = m.start.x * w;
        const y1 = m.start.y * h;
        const x2 = m.end.x * w;
        const y2 = m.end.y * h;
        const sw = m.strokeWidth * w;
        let arrowPath = '';
        if (m.arrowEnd) {
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const head = Math.max(9, sw * 3.8);
          const a1 = angle - Math.PI / 6;
          const a2 = angle + Math.PI / 6;
          arrowPath = `M ${(x2 - head * Math.cos(a1)).toFixed(1)} ${(y2 - head * Math.sin(a1)).toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${(x2 - head * Math.cos(a2)).toFixed(1)} ${(y2 - head * Math.sin(a2)).toFixed(1)}`;
        }
        return (
          <g
            key={m.id}
            className="markup-interactive"
            onPointerDown={(e) => handleMarkupPointerDown(e, m)}
          >
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={color}
              strokeWidth={sw}
              strokeOpacity={m.opacity}
              strokeLinecap="round"
            />
            {arrowPath && (
              <path
                d={arrowPath}
                fill="none"
                stroke={color}
                strokeWidth={sw}
                strokeOpacity={m.opacity}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {isSelected && (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#0f172a"
                strokeWidth={1.2}
                strokeDasharray="4 3"
              />
            )}
          </g>
        );
      }

      case 'cloud': {
        const path = buildRevisionCloudSvgPath(m.x * w, m.y * h, m.width * w, m.height * h, 18);
        return (
          <path
            key={m.id}
            d={path}
            fill="rgba(220, 38, 38, 0.04)"
            stroke={color}
            strokeWidth={m.strokeWidth * w}
            strokeLinejoin="round"
            className="markup-interactive"
            onPointerDown={(e) => handleMarkupPointerDown(e, m)}
          />
        );
      }

      case 'strike_x': {
        const x1 = m.x * w;
        const y1 = m.y * h;
        const x2 = (m.x + m.width) * w;
        const y2 = (m.y + m.height) * h;
        const sw = m.strokeWidth * w;
        return (
          <g
            key={m.id}
            className="markup-interactive"
            onPointerDown={(e) => handleMarkupPointerDown(e, m)}
          >
            <rect
              x={x1}
              y={y1}
              width={m.width * w}
              height={m.height * h}
              fill="transparent"
              stroke={isSelected ? '#0f172a' : 'transparent'}
              strokeDasharray="4 3"
            />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={sw} strokeLinecap="round" />
            <line x1={x2} y1={y1} x2={x1} y2={y2} stroke={color} strokeWidth={sw} strokeLinecap="round" />
          </g>
        );
      }

      case 'text': {
        const px = m.x * w;
        const py = m.y * h;
        const fs = Math.max(11, m.fontSize * h);
        const lines = m.text.split('\n');
        const maxChars = Math.max(...lines.map((l) => l.length), 4);
        const boxW = maxChars * fs * 0.62 + 16;
        const boxH = lines.length * fs * 1.32 + 10;
        return (
          <g
            key={m.id}
            className="markup-interactive"
            onPointerDown={(e) => handleMarkupPointerDown(e, m)}
          >
            <rect
              x={px - 6}
              y={py - fs - 4}
              width={boxW}
              height={boxH}
              rx={4}
              fill="rgba(255, 255, 255, 0.94)"
              stroke={isSelected ? '#0f172a' : color}
              strokeWidth={isSelected ? 2 : 1.3}
            />
            {lines.map((line, i) => (
              <text
                key={i}
                x={px + 2}
                y={py + i * fs * 1.32}
                fill={color}
                fontSize={fs}
                fontWeight={600}
                fontFamily="Inter, sans-serif"
              >
                {line}
              </text>
            ))}
          </g>
        );
      }

      case 'punch': {
        const cx = m.x * w;
        const cy = m.y * h;
        const r = Math.max(12, Math.min(16, w * 0.0125));
        const fill = m.status === 'Closed' ? '#475569' : color;
        return (
          <g
            key={m.id}
            className="punch-pin-group"
            onPointerDown={(e) => handleMarkupPointerDown(e, m)}
          >
            {isSelected && (
              <circle
                cx={cx}
                cy={cy}
                r={r + 5}
                fill="none"
                stroke="#0f172a"
                strokeWidth={2}
                strokeDasharray="4 2"
              />
            )}
            <circle
              className="punch-pin-ring"
              cx={cx}
              cy={cy}
              r={r}
              fill={fill}
              stroke="#ffffff"
              strokeWidth={2.2}
            />
            <text
              x={cx}
              y={cy + 3.8}
              textAnchor="middle"
              fill="#ffffff"
              fontSize={Math.max(9.5, r * 0.68)}
              fontWeight={700}
              fontFamily="JetBrains Mono, monospace"
            >
              {m.pinCode}
            </text>
            {m.tagId && (
              <g transform={`translate(${cx + r + 5}, ${cy - 9})`}>
                <rect
                  x={0}
                  y={0}
                  width={Math.max(66, (`${m.tagId} · ${m.category}`).length * 6.5 + 14)}
                  height={18}
                  rx={4}
                  fill="rgba(255,255,255,0.96)"
                  stroke={fill}
                  strokeWidth={1.1}
                />
                <text
                  x={7}
                  y={12.5}
                  fill="#0f172a"
                  fontSize={9.5}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {m.tagId} · {m.category}
                </text>
              </g>
            )}
          </g>
        );
      }
    }
  };

  const renderDraft = () => {
    if (!draft) return null;
    const color = palette[draft.layer];
    const w = pageSize.width;
    const h = pageSize.height;

    if (draft.kind === 'stroke') {
      const d = draft.points
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${(p.x * w).toFixed(1)} ${(p.y * h).toFixed(1)}`)
        .join(' ');
      return (
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={draft.strokeWidth * w}
          strokeOpacity={draft.opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }

    if (draft.kind === 'line') {
      return (
        <line
          x1={draft.start.x * w}
          y1={draft.start.y * h}
          x2={draft.end.x * w}
          y2={draft.end.y * h}
          stroke={color}
          strokeWidth={draft.strokeWidth * w}
          strokeOpacity={draft.opacity}
          strokeLinecap="round"
        />
      );
    }

    const x = Math.min(draft.start.x, draft.end.x) * w;
    const y = Math.min(draft.start.y, draft.end.y) * h;
    const rw = Math.abs(draft.end.x - draft.start.x) * w;
    const rh = Math.abs(draft.end.y - draft.start.y) * h;

    if (draft.kind === 'cloud') {
      const path = buildRevisionCloudSvgPath(x, y, rw, rh, 18);
      return (
        <path
          d={path}
          fill="rgba(220, 38, 38, 0.05)"
          stroke={color}
          strokeWidth={draft.strokeWidth * w}
          strokeLinejoin="round"
        />
      );
    }

    return (
      <g>
        <line x1={x} y1={y} x2={x + rw} y2={y + rh} stroke={color} strokeWidth={draft.strokeWidth * w} strokeLinecap="round" />
        <line x1={x + rw} y1={y} x2={x} y2={y + rh} stroke={color} strokeWidth={draft.strokeWidth * w} strokeLinecap="round" />
      </g>
    );
  };

  return (
    <div
      ref={containerRef}
      id="pdf-viewport-stage"
      className={`viewport-stage ${cursorClass}`}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Subtle contextual tool hint */}
      <div className="active-tool-banner">
        <strong>{activeTool.replace('_', ' ').toUpperCase()}</strong>
        <span>{TOOL_HINTS[activeTool]}</span>
      </div>

      {renderError ? (
        <div className="empty-stage">
          <div className="empty-card">
            <p style={{ color: '#b91c1c', margin: 0 }}>{renderError}</p>
          </div>
        </div>
      ) : (
        <div
          className="pdf-transform-layer"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          }}
        >
          <div
            className="pdf-sheet-frame"
            style={{ width: pageSize.width, height: pageSize.height }}
          >
            <canvas ref={canvasRef} className="pdf-render-canvas" />
            <svg
              className="markup-svg-overlay"
              viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}
            >
              {orderedPageMarkups.map(renderMarkupElement)}
              {renderDraft()}
            </svg>
          </div>
        </div>
      )}

      {/* Inline Text Callout Popover */}
      {textPopover && (
        <div
          className="inline-text-popover"
          style={{
            left: textPopover.screenX,
            top: textPopover.screenY,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="inline-text-header">
            <div className="inline-layer-switch">
              <button
                type="button"
                className={`inline-layer-btn ${textPopover.layer === 'note' ? 'active' : ''}`}
                onClick={() => setTextPopover({ ...textPopover, layer: 'note' })}
              >
                Info Comment
              </button>
              <button
                type="button"
                className={`inline-layer-btn ${textPopover.layer === 'redline' ? 'active' : ''}`}
                onClick={() => setTextPopover({ ...textPopover, layer: 'redline' })}
              >
                Redline Label
              </button>
            </div>
          </div>
          <textarea
            autoFocus
            className="inline-text-area"
            placeholder="Type field note, tag change, or RFI comment..."
            value={textPopover.value}
            onChange={(e) => setTextPopover({ ...textPopover, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                commitTextPopover();
              } else if (e.key === 'Escape') {
                setTextPopover(null);
              }
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button type="button" className="btn btn-sm" onClick={() => setTextPopover(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={commitTextPopover}>
              Place Note
            </button>
          </div>
        </div>
      )}

      {/* Floating Bottom Viewport HUD: Sheet Nav + Zoom + Quick Layer Toggles */}
      <div className="bottom-hud" onPointerDown={(e) => e.stopPropagation()}>
        {numPages > 1 && (
          <>
            <div className="hud-group">
              <button
                id="btn-prev-page"
                type="button"
                className="btn btn-subtle btn-icon btn-sm"
                disabled={currentPage <= 1}
                onClick={() => onPageChange(currentPage - 1)}
                title="Previous sheet"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="hud-mono">
                Sheet {currentPage} / {numPages}
              </span>
              <button
                id="btn-next-page"
                type="button"
                className="btn btn-subtle btn-icon btn-sm"
                disabled={currentPage >= numPages}
                onClick={() => onPageChange(currentPage + 1)}
                title="Next sheet"
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <div className="hud-sep" />
          </>
        )}

        <div className="hud-group">
          <button
            id="btn-zoom-out"
            type="button"
            className="btn btn-subtle btn-icon btn-sm"
            onClick={() => zoomAroundCenter(1 / 1.2)}
            title="Zoom out"
          >
            <Minus size={14} />
          </button>
          <span className="hud-mono">{Math.round(zoom * 100)}%</span>
          <button
            id="btn-zoom-in"
            type="button"
            className="btn btn-subtle btn-icon btn-sm"
            onClick={() => zoomAroundCenter(1.2)}
            title="Zoom in"
          >
            <Plus size={14} />
          </button>
          <button
            id="btn-zoom-fit"
            type="button"
            className="btn btn-subtle btn-icon btn-sm"
            onClick={() => fitPageToViewport(pageSize.width, pageSize.height)}
            title="Fit drawing to viewport"
          >
            <Maximize2 size={13} />
          </button>
        </div>

        <div className="hud-sep" />

        <div className="hud-group">
          {LAYER_ORDER.map((layer) => {
            const visible = layerVisibility[layer];
            return (
              <button
                key={layer}
                id={`hud-layer-${layer}`}
                type="button"
                className={`layer-chip ${visible ? '' : 'off'}`}
                onClick={() => {
                  const evt = new CustomEvent('toggle-layer', { detail: layer });
                  window.dispatchEvent(evt);
                }}
                title={`Toggle ${LAYER_META[layer].label} layer`}
              >
                <span className="layer-swatch" style={{ background: palette[layer] }} />
                {LAYER_META[layer].shortLabel}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
