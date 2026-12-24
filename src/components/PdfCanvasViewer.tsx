import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Mic,
  Minus,
  Plus,
} from 'lucide-react';
import { LAYER_META, LAYER_ORDER } from '../constants/presets';
import type {
  ColorPalette,
  LayerKey,
  MarkupItem,
  NewMarkupDraft,
  PageGeometryIndex,
  Point,
  PunchCategory,
  ToolId,
} from '../types/walkdown';
import { buildRevisionCloudSvgPath, simplifyPoints } from '../utils/geometry';
import {
  extractPageGeometry,
  findSmartTargetAtPoint,
  findTagsInsideRect,
  probeRasterLineAtPoint,
  type SmartHoverTarget,
} from '../utils/pdfVectorExtractor';

const workerBlob = new Blob([pdfWorkerSource], { type: 'text/javascript' });
pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob);

export interface CirclePromptState {
  page: number;
  rect: { x: number; y: number; width: number; height: number };
  screenX: number;
  screenY: number;
  detectedTags: string[];
  tagId: string;
  mode: 'punch' | 'redline' | 'note';
  category: PunchCategory;
  text: string;
}

interface PdfCanvasViewerProps {
  pdfBytes: ArrayBuffer;
  currentPage: number;
  numPages: number;
  onNumPagesChange: (n: number) => void;
  onPageChange: (page: number) => void;
  onGeometryIndexed: (allPages: Record<number, PageGeometryIndex>) => void;
  geometryByPage: Record<number, PageGeometryIndex>;
  activeTool: ToolId;
  smartClickLayer: 'verified' | 'redline' | 'deletion';
  strokeSize: 'sm' | 'md' | 'lg';
  straightHighlight: boolean;
  palette: ColorPalette;
  layerVisibility: Record<LayerKey, boolean>;
  markups: MarkupItem[];
  selectedMarkupId: string | null;
  focusRequest: { x: number; y: number; nonce: number } | null;
  zoomRequest: { action: 'in' | 'out' | 'fit'; nonce: number } | null;
  circlePrompt: CirclePromptState | null;
  isVoiceListening: boolean;
  onToggleVoiceListening: () => void;
  onCirclePromptChange: (next: CirclePromptState | null) => void;
  onCommitCirclePrompt: (prompt: CirclePromptState) => void;
  onSelectMarkup: (id: string | null) => void;
  onAddMarkup: (markup: NewMarkupDraft) => void;
  onDeleteMarkup: (id: string) => void;
  onMoveMarkup: (id: string, dx: number, dy: number) => void;
  onSmartFeedback: (message: string) => void;
}

type DraftShape =
  | { kind: 'smart_lasso'; points: Point[]; startClient: { x: number; y: number } }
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
  smart_walk: 'Click any pipe line or tag to highlight it — or circle an area to prompt for a note/punch.',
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
  onGeometryIndexed,
  geometryByPage,
  activeTool,
  smartClickLayer,
  strokeSize,
  straightHighlight,
  palette,
  layerVisibility,
  markups,
  selectedMarkupId,
  focusRequest,
  zoomRequest,
  circlePrompt,
  isVoiceListening,
  onToggleVoiceListening,
  onCirclePromptChange,
  onCommitCirclePrompt,
  onSelectMarkup,
  onAddMarkup,
  onDeleteMarkup,
  onMoveMarkup,
  onSmartFeedback,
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
  const [hoverTarget, setHoverTarget] = useState<SmartHoverTarget | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const [textPopover, setTextPopover] = useState<{
    point: Point;
    screenX: number;
    screenY: number;
    value: string;
    layer: 'note' | 'redline';
  } | null>(null);

  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const dragMoveRef = useRef<{ id: string; lastPt: Point } | null>(null);

  const fitPageToViewport = useCallback((w: number, h: number) => {
    const el = containerRef.current;
    if (!el) return;
    const padX = 56;
    const padY = 96;
    const availW = Math.max(200, el.clientWidth - padX);
    const availH = Math.max(200, el.clientHeight - padY);
    const nextZoom = Math.min(availW / w, availH / h, 1.5);
    const clampedZoom = Math.max(0.2, Math.min(4, nextZoom));
    setZoom(clampedZoom);
    setPan({
      x: Math.round((el.clientWidth - w * clampedZoom) / 2),
      y: Math.round((el.clientHeight - h * clampedZoom) / 2) - 8,
    });
  }, []);

  // Load PDF document & extract vector lines + tag boxes for every sheet
  useEffect(() => {
    let cancelled = false;

    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    loadingTask.promise
      .then(async (doc) => {
        if (cancelled) return;
        setRenderError(null);
        pdfDocRef.current = doc;
        onNumPagesChange(doc.numPages);

        const firstPage = await doc.getPage(1);
        if (cancelled) return;
        const vp = firstPage.getViewport({ scale: 1 });
        setPageSize({ width: vp.width, height: vp.height });
        fitPageToViewport(vp.width, vp.height);

        // Extract vector line segments and tags across all pages in the background
        const indexed: Record<number, PageGeometryIndex> = {};
        for (let p = 1; p <= doc.numPages; p++) {
          if (cancelled) return;
          const pageObj = p === 1 ? firstPage : await doc.getPage(p);
          indexed[p] = await extractPageGeometry(pageObj, p);
        }
        if (!cancelled) {
          onGeometryIndexed(indexed);
        }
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
  }, [pdfBytes, fitPageToViewport, onNumPagesChange, onGeometryIndexed]);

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
        const renderScale = Math.min(Math.max(zoom * dpr, 1.5), 4.0);
        const vp = page.getViewport({ scale: renderScale });

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore cancel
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

  const zoomAroundCenter = useCallback((factor: number, clientX?: number, clientY?: number) => {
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
  }, []);

  // Voice zoom requests
  useEffect(() => {
    if (!zoomRequest) return;
    const frame = window.requestAnimationFrame(() => {
      if (zoomRequest.action === 'in') zoomAroundCenter(1.25);
      else if (zoomRequest.action === 'out') zoomAroundCenter(1 / 1.25);
      else fitPageToViewport(pageSize.width, pageSize.height);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [zoomRequest, zoomAroundCenter, fitPageToViewport, pageSize.width, pageSize.height]);

  // Focus pan when user clicks an item in Inspector or triggers a voice find/verify
  useEffect(() => {
    if (!focusRequest || !containerRef.current) return;
    const el = containerRef.current;
    const targetZoom = Math.max(zoomRef.current, 1.15);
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
  const pageIndex = geometryByPage[currentPage];

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.bottom-hud, .inline-text-popover, .circle-prompt-popover')) {
      return;
    }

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

    if (activeTool === 'smart_walk') {
      // Dismiss any open circle prompt if user starts a fresh gesture elsewhere
      if (circlePrompt) onCirclePromptChange(null);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setDraft({
        kind: 'smart_lasso',
        points: [pt],
        startClient: { x: e.clientX, y: e.clientY },
      });
      return;
    }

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
      const pinCode = `P-${String(existingPins.length + 1).padStart(2, '0')}`;
      const hit = findSmartTargetAtPoint(pt, pageIndex, pageSize.width / pageSize.height);
      onAddMarkup({
        kind: 'punch',
        page: currentPage,
        layer: 'punch',
        x: pt.x,
        y: pt.y,
        pinCode,
        tagId: hit?.kind === 'tag' ? hit.tag.canonical : '',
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

    const pt = clientToNormalized(e.clientX, e.clientY);
    if (!pt) return;

    // Live hover snapping in Smart Walk mode when not actively dragging
    if (!draft) {
      if (activeTool === 'smart_walk' && !isPanMode) {
        const target = findSmartTargetAtPoint(pt, pageIndex, pageSize.width / pageSize.height);
        setHoverTarget(target);
      } else if (hoverTarget) {
        setHoverTarget(null);
      }
      return;
    }

    const aspect = pageSize.width / pageSize.height;
    setDraft((prev) => {
      if (!prev) return null;
      if (prev.kind === 'smart_lasso' || prev.kind === 'stroke') {
        return { ...prev, points: [...prev.points, pt] };
      }
      if (prev.kind === 'line') {
        const end = e.shiftKey ? snapLinePoint(prev.start, pt, aspect) : pt;
        return { ...prev, end };
      }
      return { ...prev, end: pt };
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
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

    if (draft.kind === 'smart_lasso') {
      const pts = draft.points;
      const dragPx = Math.hypot(
        e.clientX - draft.startClient.x,
        e.clientY - draft.startClient.y
      );

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const spanW = maxX - minX;
      const spanH = maxY - minY;
      const isClick = dragPx < 12 && spanW < 0.014 && spanH < 0.014;

      if (isClick) {
        // SMART CLICK: snap to vector pipe line or tag (or raster probe fallback)
        const clickPt = pts[0];
        const aspect = pageSize.width / pageSize.height;
        let hit = findSmartTargetAtPoint(clickPt, pageIndex, aspect);

        if (!hit && canvasRef.current) {
          const rasterSeg = probeRasterLineAtPoint(canvasRef.current, clickPt, currentPage);
          if (rasterSeg) hit = { kind: 'line', segment: rasterSeg };
        }

        if (hit) {
          const widths = STROKE_WIDTH_MAP[strokeSize];
          if (hit.kind === 'line') {
            if (smartClickLayer === 'deletion') {
              const s = hit.segment;
              const bx = Math.min(s.x1, s.x2) - 0.004;
              const by = Math.min(s.y1, s.y2) - 0.004;
              const bw = Math.max(0.014, Math.abs(s.x2 - s.x1) + 0.008);
              const bh = Math.max(0.014, Math.abs(s.y2 - s.y1) + 0.008);
              onAddMarkup({
                kind: 'strike_x',
                page: currentPage,
                layer: 'deletion',
                x: bx,
                y: by,
                width: bw,
                height: bh,
                strokeWidth: widths.pen * 1.15,
              });
              onSmartFeedback('Marked pipe line as Deleted / Not Installed');
            } else {
              onAddMarkup({
                kind: 'line',
                page: currentPage,
                layer: smartClickLayer,
                start: { x: hit.segment.x1, y: hit.segment.y1 },
                end: { x: hit.segment.x2, y: hit.segment.y2 },
                strokeWidth: smartClickLayer === 'verified' ? widths.highlight : widths.pen * 1.35,
                opacity: smartClickLayer === 'verified' ? 0.45 : 0.92,
              });
              onSmartFeedback(
                smartClickLayer === 'verified'
                  ? `Verified ${hit.segment.orientation} pipe segment`
                  : `Redlined ${hit.segment.orientation} pipe segment`
              );
            }
          } else {
            const t = hit.tag;
            if (smartClickLayer === 'deletion') {
              onAddMarkup({
                kind: 'strike_x',
                page: currentPage,
                layer: 'deletion',
                x: t.x - 0.004,
                y: t.y - 0.004,
                width: t.width + 0.008,
                height: t.height + 0.008,
                strokeWidth: widths.pen * 1.15,
              });
              onSmartFeedback(`Marked ${t.canonical} as Deleted`);
            } else {
              const cy = t.y + t.height / 2;
              onAddMarkup({
                kind: 'line',
                page: currentPage,
                layer: smartClickLayer,
                start: { x: t.x - 0.004, y: cy },
                end: { x: t.x + t.width + 0.004, y: cy },
                strokeWidth: Math.max(0.012, t.height * 0.95),
                opacity: smartClickLayer === 'verified' ? 0.48 : 0.35,
              });
              onSmartFeedback(
                smartClickLayer === 'verified'
                  ? `Verified tag ${t.canonical}`
                  : `Redlined tag ${t.canonical}`
              );
            }
          }
        } else {
          onSmartFeedback('No pipe line or tag detected under click — click closer to a line or circle an area.');
        }
      } else if (spanW > 0.012 || spanH > 0.012) {
        // CIRCLE / LASSO GESTURE: place revision cloud + detect tags inside + open Quick Prompt!
        const pad = 0.004;
        const rect = {
          x: Math.max(0, minX - pad),
          y: Math.max(0, minY - pad),
          width: Math.min(1 - Math.max(0, minX - pad), Math.max(0.025, spanW + pad * 2)),
          height: Math.min(1 - Math.max(0, minY - pad), Math.max(0.025, spanH + pad * 2)),
        };

        onAddMarkup({
          kind: 'cloud',
          page: currentPage,
          layer: 'redline',
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          strokeWidth: STROKE_WIDTH_MAP[strokeSize].pen,
        });

        const tagsInCircle = findTagsInsideRect(rect, pageIndex).map((t) => t.canonical);
        const el = containerRef.current;
        const elRect = el?.getBoundingClientRect();
        const anchorX = (rect.x + rect.width) * pageSize.width * zoom + pan.x + 12;
        const anchorY = rect.y * pageSize.height * zoom + pan.y;
        const maxW = (elRect?.width ?? 760) - 312;
        const maxH = (elRect?.height ?? 560) - 255;

        onCirclePromptChange({
          page: currentPage,
          rect,
          screenX: Math.max(16, Math.min(maxW, anchorX)),
          screenY: Math.max(16, Math.min(maxH, anchorY)),
          detectedTags: tagsInCircle,
          tagId: tagsInCircle[0] ?? '',
          mode: 'punch',
          category: 'Cat B',
          text: '',
        });
      }

      setDraft(null);
      return;
    }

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
    if (activeTool === 'select' || (markup.kind === 'punch' && activeTool !== 'smart_walk')) {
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

  const orderedPageMarkups = [
    ...pageMarkups.filter((m) => m.layer === 'verified'),
    ...pageMarkups.filter((m) => m.layer !== 'verified' && m.kind !== 'punch'),
    ...pageMarkups.filter((m) => m.kind === 'punch'),
  ];

  const cursorClass = isPanMode
    ? `cursor-pan ${isPanning ? 'panning' : ''}`
    : activeTool === 'smart_walk'
      ? hoverTarget
        ? 'cursor-pointer'
        : 'cursor-crosshair'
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

  const renderSmartHoverPreview = () => {
    if (activeTool !== 'smart_walk' || draft || !hoverTarget) return null;
    const w = pageSize.width;
    const h = pageSize.height;
    const previewColor = palette[smartClickLayer];

    if (hoverTarget.kind === 'line') {
      const s = hoverTarget.segment;
      const mx = ((s.x1 + s.x2) / 2) * w;
      const my = ((s.y1 + s.y2) / 2) * h;
      const label = `Click to ${smartClickLayer === 'verified' ? 'verify' : smartClickLayer} pipe`;
      return (
        <g pointerEvents="none">
          <line
            x1={s.x1 * w}
            y1={s.y1 * h}
            x2={s.x2 * w}
            y2={s.y2 * h}
            stroke={previewColor}
            strokeWidth={14}
            strokeOpacity={0.38}
            strokeLinecap="round"
          />
          <line
            x1={s.x1 * w}
            y1={s.y1 * h}
            x2={s.x2 * w}
            y2={s.y2 * h}
            stroke="#0284c7"
            strokeWidth={2}
            strokeDasharray="6 4"
            strokeLinecap="round"
          />
          <g transform={`translate(${mx - 62}, ${Math.max(12, my - 28)})`}>
            <rect x={0} y={0} width={124} height={20} rx={5} fill="#0f172a" fillOpacity={0.9} />
            <text
              x={62}
              y={13.5}
              textAnchor="middle"
              fill="#ffffff"
              fontSize={9.5}
              fontWeight={600}
              fontFamily="Inter, sans-serif"
            >
              {label}
            </text>
          </g>
        </g>
      );
    }

    const t = hoverTarget.tag;
    const tx = (t.x - 0.004) * w;
    const ty = (t.y - 0.004) * h;
    const tw = (t.width + 0.008) * w;
    const th = (t.height + 0.008) * h;
    const label = `Click to ${smartClickLayer === 'verified' ? 'verify' : smartClickLayer} ${t.canonical}`;
    const pillW = Math.max(118, label.length * 6.1 + 16);

    return (
      <g pointerEvents="none">
        <rect
          x={tx}
          y={ty}
          width={tw}
          height={th}
          rx={4}
          fill={previewColor}
          fillOpacity={0.34}
          stroke="#0284c7"
          strokeWidth={1.8}
          strokeDasharray="4 3"
        />
        <g transform={`translate(${tx}, ${Math.max(10, ty - 24)})`}>
          <rect x={0} y={0} width={pillW} height={20} rx={5} fill="#0f172a" fillOpacity={0.92} />
          <text
            x={pillW / 2}
            y={13.5}
            textAnchor="middle"
            fill="#ffffff"
            fontSize={9.5}
            fontWeight={600}
            fontFamily="Inter, sans-serif"
          >
            {label}
          </text>
        </g>
      </g>
    );
  };

  const renderDraft = () => {
    if (!draft) return null;
    const w = pageSize.width;
    const h = pageSize.height;

    if (draft.kind === 'smart_lasso') {
      if (draft.points.length < 2) return null;
      const d = draft.points
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${(p.x * w).toFixed(1)} ${(p.y * h).toFixed(1)}`)
        .join(' ');
      return (
        <path
          d={d}
          fill="rgba(220, 38, 38, 0.07)"
          stroke={palette.redline}
          strokeWidth={2.4}
          strokeDasharray="6 4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }

    const color = palette[draft.layer];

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
      onPointerLeave={() => setHoverTarget(null)}
    >
      <div className="active-tool-banner">
        <strong>{activeTool === 'smart_walk' ? 'SMART WALK' : activeTool.replace('_', ' ').toUpperCase()}</strong>
        <span>{TOOL_HINTS[activeTool]}</span>
        {activeTool === 'smart_walk' && pageIndex && (
          <span className="banner-stat">
            {pageIndex.segments.length} lines · {pageIndex.tags.filter((t) => t.isTag).length} tags detected
          </span>
        )}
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
              {renderSmartHoverPreview()}
              {renderDraft()}
            </svg>
          </div>
        </div>
      )}

      {/* Circle-to-Annotate Quick Prompt (Type or Dictate!) */}
      {circlePrompt && circlePrompt.page === currentPage && (
        <div
          id="circle-prompt-popover"
          className="circle-prompt-popover"
          style={{
            left: circlePrompt.screenX,
            top: circlePrompt.screenY,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="circle-prompt-header">
            <span className="circle-prompt-title">Circled Area Note</span>
            <button
              id="btn-circle-prompt-mic"
              type="button"
              className={`voice-mini-mic ${isVoiceListening ? 'listening' : ''}`}
              onClick={onToggleVoiceListening}
              title={isVoiceListening ? 'Listening — speak your note and say "save"' : 'Dictate note by voice'}
            >
              <Mic size={12} />
              {isVoiceListening ? 'Listening…' : 'Dictate'}
            </button>
          </div>

          {circlePrompt.detectedTags.length > 0 && (
            <div className="detected-tags-row">
              <span className="detected-tags-label">Detected:</span>
              {circlePrompt.detectedTags.slice(0, 4).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`detected-tag-chip ${circlePrompt.tagId === tag ? 'active' : ''}`}
                  onClick={() => onCirclePromptChange({ ...circlePrompt, tagId: tag })}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}

          <div className="inline-layer-switch" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {(
              [
                ['punch', 'Punch Pin'],
                ['redline', 'Redline Note'],
                ['note', 'Comment'],
              ] as const
            ).map(([mId, mLabel]) => (
              <button
                key={mId}
                type="button"
                className={`inline-layer-btn ${circlePrompt.mode === mId ? 'active' : ''}`}
                onClick={() => onCirclePromptChange({ ...circlePrompt, mode: mId })}
              >
                {mLabel}
              </button>
            ))}
          </div>

          {circlePrompt.mode === 'punch' && (
            <div className="field-grid">
              <input
                id="circle-prompt-tag"
                className="form-input"
                placeholder="Tag ID (e.g. XV-101)"
                value={circlePrompt.tagId}
                onChange={(e) => onCirclePromptChange({ ...circlePrompt, tagId: e.target.value })}
              />
              <select
                id="circle-prompt-cat"
                className="form-select"
                value={circlePrompt.category}
                onChange={(e) =>
                  onCirclePromptChange({ ...circlePrompt, category: e.target.value as PunchCategory })
                }
              >
                <option value="Cat A">Cat A (Pre-Comm)</option>
                <option value="Cat B">Cat B (Pre-Handover)</option>
                <option value="Cat C">Cat C (Minor)</option>
              </select>
            </div>
          )}

          <textarea
            id="circle-prompt-text"
            autoFocus
            className="inline-text-area"
            placeholder={
              isVoiceListening
                ? 'Speak your observation now… say "save" when done'
                : 'Type or click Dictate to add a note for this circled area…'
            }
            value={circlePrompt.text}
            onChange={(e) => onCirclePromptChange({ ...circlePrompt, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onCommitCirclePrompt(circlePrompt);
              } else if (e.key === 'Escape') {
                onCirclePromptChange(null);
              }
            }}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 10.5, color: '#64748b' }}>Enter to save · Esc to keep cloud only</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                id="btn-circle-prompt-cancel"
                type="button"
                className="btn btn-sm"
                onClick={() => onCirclePromptChange(null)}
              >
                Skip
              </button>
              <button
                id="btn-circle-prompt-save"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onCommitCirclePrompt(circlePrompt)}
              >
                Save
              </button>
            </div>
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

      {/* Floating Bottom Viewport HUD */}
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
