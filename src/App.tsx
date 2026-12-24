import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { EmptyState } from './components/EmptyState';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import { PdfCanvasViewer, type CirclePromptState } from './components/PdfCanvasViewer';
import { ToolRail } from './components/ToolRail';
import { TopBar } from './components/TopBar';
import { VoiceCommandBar } from './components/VoiceCommandBar';
import {
  COLOR_PRESETS,
  DEFAULT_LAYER_VISIBILITY,
  LAYER_META,
  createDefaultMetadata,
} from './constants/presets';
import { useVoiceWalkdown } from './hooks/useVoiceWalkdown';
import type {
  ColorPalette,
  ColorPresetId,
  DrawingMetadata,
  ExportOptions,
  LayerKey,
  MarkupItem,
  NewMarkupDraft,
  PageGeometryIndex,
  PunchPinMarkup,
  ToolId,
  WalkdownSessionFile,
} from './types/walkdown';
import { getMarkupCenter } from './utils/geometry';
import {
  buildExportedPdf,
  buildPunchAndNotesCsv,
  buildSessionJson,
  triggerBlobDownload,
} from './utils/pdfExport';
import { findTagAcrossPages } from './utils/pdfVectorExtractor';
import { generateSamplePidPdf } from './utils/samplePidGenerator';
import {
  loadActiveWalkdown,
  saveActiveWalkdown,
  type StoredWalkdownState,
} from './utils/storage';
import { parseVoiceCommand, speakConfirmation } from './utils/voiceCommands';

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const [pdfBytes, setPdfBytes] = useState<ArrayBuffer | null>(null);
  const [numPages, setNumPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [geometryByPage, setGeometryByPage] = useState<Record<number, PageGeometryIndex>>({});

  const [metadata, setMetadata] = useState<DrawingMetadata>(() => createDefaultMetadata());
  const [presetId, setPresetId] = useState<ColorPresetId>('epc_standard');
  const [palette, setPalette] = useState<ColorPalette>(COLOR_PRESETS.epc_standard.palette);
  const [layerVisibility, setLayerVisibility] = useState<Record<LayerKey, boolean>>(
    DEFAULT_LAYER_VISIBILITY
  );

  const [markups, setMarkups] = useState<MarkupItem[]>([]);
  const [undoStack, setUndoStack] = useState<MarkupItem[][]>([]);
  const [redoStack, setRedoStack] = useState<MarkupItem[][]>([]);

  const [activeTool, setActiveTool] = useState<ToolId>('smart_walk');
  const [smartClickLayer, setSmartClickLayer] = useState<'verified' | 'redline' | 'deletion'>('verified');
  const [strokeSize, setStrokeSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [straightHighlight, setStraightHighlight] = useState<boolean>(false);

  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('punch');
  const [selectedMarkupId, setSelectedMarkupId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ x: number; y: number; nonce: number } | null>(
    null
  );
  const [zoomRequest, setZoomRequest] = useState<{
    action: 'in' | 'out' | 'fit';
    nonce: number;
  } | null>(null);

  const [circlePrompt, setCirclePrompt] = useState<CirclePromptState | null>(null);

  const [voiceBarOpen, setVoiceBarOpen] = useState<boolean>(true);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState<boolean>(false);
  const [lastVoiceFeedback, setLastVoiceFeedback] = useState<string | null>(null);
  const [lastExecutedTranscript, setLastExecutedTranscript] = useState<string>('');

  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    includeLegend: true,
    includeSignOff: true,
    includeHiddenLayers: false,
  });
  const [isExporting, setIsExporting] = useState(false);

  const [savedSession, setSavedSession] = useState<StoredWalkdownState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Load any previously saved offline session for Resume button
  useEffect(() => {
    loadActiveWalkdown().then((stored) => {
      if (stored && stored.pdfBytes?.byteLength > 0) {
        setSavedSession(stored);
      }
    });
  }, []);

  // Debounced offline auto-save to IndexedDB
  useEffect(() => {
    if (!pdfBytes) return;
    const timer = window.setTimeout(() => {
      saveActiveWalkdown({
        pdfBytes,
        metadata,
        presetId,
        palette,
        layerVisibility,
        markups,
        savedAt: new Date().toISOString(),
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [pdfBytes, metadata, presetId, palette, layerVisibility, markups]);

  const commitMarkupsChange = useCallback(
    (updater: (prev: MarkupItem[]) => MarkupItem[]) => {
      setMarkups((prev) => {
        const next = updater(prev);
        setUndoStack((u) => [...u.slice(-39), prev]);
        setRedoStack([]);
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setCirclePrompt(null);
    setUndoStack((prevUndo) => {
      if (prevUndo.length === 0) return prevUndo;
      const previous = prevUndo[prevUndo.length - 1];
      setRedoStack((r) => [...r, markups]);
      setMarkups(previous);
      return prevUndo.slice(0, -1);
    });
  }, [markups]);

  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (prevRedo.length === 0) return prevRedo;
      const next = prevRedo[prevRedo.length - 1];
      setUndoStack((u) => [...u, markups]);
      setMarkups(next);
      return prevRedo.slice(0, -1);
    });
  }, [markups]);

  const handleToggleLayer = useCallback((layer: LayerKey) => {
    setLayerVisibility((prev) => ({ ...prev, [layer]: !prev[layer] }));
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const layer = (e as CustomEvent<LayerKey>).detail;
      if (layer) handleToggleLayer(layer);
    };
    window.addEventListener('toggle-layer', handler);
    return () => window.removeEventListener('toggle-layer', handler);
  }, [handleToggleLayer]);

  const handleDeleteMarkup = useCallback(
    (id: string) => {
      commitMarkupsChange((prev) => prev.filter((m) => m.id !== id));
      setSelectedMarkupId((cur) => (cur === id ? null : cur));
    },
    [commitMarkupsChange]
  );

  const handleAddMarkup = useCallback(
    (draft: NewMarkupDraft) => {
      const now = new Date().toISOString();
      const full = {
        ...draft,
        id: makeId(),
        author: metadata.reviewerName || 'Reviewer',
        initials: metadata.reviewerInitials || 'CE',
        createdAt: now,
        updatedAt: now,
      } as MarkupItem;

      if (!layerVisibility[full.layer]) {
        setLayerVisibility((prev) => ({ ...prev, [full.layer]: true }));
      }

      commitMarkupsChange((prev) => [...prev, full]);

      if (full.kind === 'punch') {
        setSelectedMarkupId(full.id);
        setInspectorOpen(true);
        setInspectorTab('punch');
        showToast(`Logged ${full.pinCode}${full.tagId ? ` (${full.tagId})` : ''} on Sheet ${full.page}`);
      }
      return full;
    },
    [commitMarkupsChange, layerVisibility, metadata.reviewerInitials, metadata.reviewerName, showToast]
  );

  const handleCommitCirclePrompt = useCallback(
    (prompt: CirclePromptState) => {
      const trimmed = prompt.text.trim();
      const anchorX = Math.min(0.96, prompt.rect.x + prompt.rect.width + 0.008);
      const anchorY = Math.max(0.04, prompt.rect.y + 0.015);

      if (prompt.mode === 'punch') {
        const existingPins = markups.filter((m) => m.kind === 'punch');
        const pinCode = `P-${String(existingPins.length + 1).padStart(2, '0')}`;
        handleAddMarkup({
          kind: 'punch',
          page: prompt.page,
          layer: 'punch',
          x: Math.min(0.95, prompt.rect.x + prompt.rect.width),
          y: Math.max(0.04, prompt.rect.y),
          pinCode,
          tagId: prompt.tagId.trim(),
          issueType: 'Deficiency',
          category: prompt.category,
          status: 'Open',
          description: trimmed,
        });
      } else if (trimmed) {
        handleAddMarkup({
          kind: 'text',
          page: prompt.page,
          layer: prompt.mode === 'redline' ? 'redline' : 'note',
          x: anchorX,
          y: anchorY,
          text: prompt.tagId ? `${prompt.tagId}: ${trimmed}` : trimmed,
          fontSize: 0.0145,
        });
        showToast(`Added ${prompt.mode === 'redline' ? 'redline note' : 'comment'} to circled area`);
      }

      setCirclePrompt(null);
    },
    [handleAddMarkup, markups, showToast]
  );

  const handleExportPdf = useCallback(async () => {
    if (!pdfBytes) return;
    setIsExporting(true);
    try {
      const outBytes = await buildExportedPdf(
        pdfBytes,
        markups,
        metadata,
        palette,
        layerVisibility,
        exportOptions
      );
      const safeName = (metadata.drawingNumber || 'PID-Walkdown').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const fileName = `${safeName}_Walkdown_Redline_${metadata.walkdownDate}.pdf`;
      triggerBlobDownload(new Blob([outBytes as BlobPart], { type: 'application/pdf' }), fileName);
      showToast(`Exported ${fileName}`);
    } catch (err) {
      console.error('PDF export failed:', err);
      showToast('PDF export failed — check console for details');
    } finally {
      setIsExporting(false);
    }
  }, [exportOptions, layerVisibility, markups, metadata, palette, pdfBytes, showToast]);

  const handleExportCsv = useCallback(() => {
    const csv = buildPunchAndNotesCsv(markups, metadata);
    const safeName = (metadata.drawingNumber || 'PID-Walkdown').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `${safeName}_Punch_Register_${metadata.walkdownDate}.csv`;
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), fileName);
    showToast(`Exported ${fileName}`);
  }, [markups, metadata, showToast]);

  const stopListeningRef = useRef<() => void>(() => {});

  const executeVoiceTranscript = useCallback(
    (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      setLastExecutedTranscript(trimmed);

      const report = (msg: string) => {
        setLastVoiceFeedback(msg);
        showToast(msg);
        speakConfirmation(msg, voiceReplyEnabled);
      };

      // If a Circle-to-Annotate prompt is open, route speech straight into dictation/save!
      if (circlePrompt) {
        const lower = trimmed.toLowerCase().replace(/[.!?]+$/, '').trim();
        if (/^(save|done|confirm|submit|save punch|save note|save redline)$/.test(lower)) {
          const nextMode = lower.includes('redline')
            ? 'redline'
            : lower.includes('note')
              ? 'note'
              : circlePrompt.mode;
          handleCommitCirclePrompt({ ...circlePrompt, mode: nextMode });
          report('Saved circled note');
          return;
        }
        if (/^(cancel|skip|close|dismiss)$/.test(lower)) {
          setCirclePrompt(null);
          report('Closed circle prompt');
          return;
        }
        const appended = circlePrompt.text ? `${circlePrompt.text} ${trimmed}` : trimmed;
        setCirclePrompt({ ...circlePrompt, text: appended });
        setLastVoiceFeedback(`Dictated into note prompt (say "save" to commit)`);
        return;
      }

      const cmd = parseVoiceCommand(trimmed);

      switch (cmd.type) {
        case 'stop_listening':
          stopListeningRef.current();
          report('Microphone paused');
          return;

        case 'undo':
          handleUndo();
          report('Undid last markup');
          return;

        case 'redo':
          handleRedo();
          report('Redid markup');
          return;

        case 'export_pdf':
          void handleExportPdf();
          report('Exporting redlined PDF');
          return;

        case 'export_csv':
          handleExportCsv();
          report('Exported punch register CSV');
          return;

        case 'next_page':
          if (currentPage < numPages) {
            setCurrentPage(currentPage + 1);
            report(`Moved to Sheet ${currentPage + 1}`);
          } else {
            report(`Already on last sheet (${numPages})`);
          }
          return;

        case 'prev_page':
          if (currentPage > 1) {
            setCurrentPage(currentPage - 1);
            report(`Moved to Sheet ${currentPage - 1}`);
          } else {
            report('Already on Sheet 1');
          }
          return;

        case 'goto_page':
          if (cmd.page >= 1 && cmd.page <= numPages) {
            setCurrentPage(cmd.page);
            report(`Switched to Sheet ${cmd.page}`);
          } else {
            report(`Sheet ${cmd.page} is out of range (1–${numPages})`);
          }
          return;

        case 'zoom':
          setZoomRequest({ action: cmd.action, nonce: Date.now() });
          report(
            cmd.action === 'in'
              ? 'Zoomed in'
              : cmd.action === 'out'
                ? 'Zoomed out'
                : 'Fit sheet to screen'
          );
          return;

        case 'layer_visibility':
          if (cmd.layer === 'all') {
            setLayerVisibility({
              verified: cmd.visible,
              redline: cmd.visible,
              deletion: cmd.visible,
              note: cmd.visible,
              punch: cmd.visible,
            });
            report(cmd.visible ? 'Showing all layers' : 'Hid all markup layers');
          } else {
            setLayerVisibility((prev) => ({ ...prev, [cmd.layer as LayerKey]: cmd.visible }));
            report(
              `${cmd.visible ? 'Showing' : 'Hid'} ${LAYER_META[cmd.layer].shortLabel} layer`
            );
          }
          return;

        case 'switch_tool':
          setActiveTool(cmd.tool);
          report(`Switched tool to ${cmd.tool.replace('_', ' ')}`);
          return;

        case 'verify_tag': {
          const hit = findTagAcrossPages(cmd.tagQuery, geometryByPage);
          if (!hit) {
            report(`Tag "${cmd.tagQuery}" not found on this P&ID`);
            return;
          }
          if (hit.page !== currentPage) setCurrentPage(hit.page);
          const cy = hit.y + hit.height / 2;
          handleAddMarkup({
            kind: 'line',
            page: hit.page,
            layer: 'verified',
            start: { x: Math.max(0, hit.x - 0.005), y: cy },
            end: { x: Math.min(1, hit.x + hit.width + 0.005), y: cy },
            strokeWidth: Math.max(0.013, hit.height * 1.05),
            opacity: 0.48,
          });
          setFocusRequest({ x: hit.x + hit.width / 2, y: cy, nonce: Date.now() });
          report(`Verified ${hit.canonical} on Sheet ${hit.page}`);
          return;
        }

        case 'find_tag': {
          const hit = findTagAcrossPages(cmd.tagQuery, geometryByPage);
          if (!hit) {
            report(`Could not locate "${cmd.tagQuery}"`);
            return;
          }
          if (hit.page !== currentPage) setCurrentPage(hit.page);
          setFocusRequest({
            x: hit.x + hit.width / 2,
            y: hit.y + hit.height / 2,
            nonce: Date.now(),
          });
          report(`Focused on ${hit.canonical} (Sheet ${hit.page})`);
          return;
        }

        case 'delete_tag': {
          const hit = findTagAcrossPages(cmd.tagQuery, geometryByPage);
          if (!hit) {
            report(`Tag "${cmd.tagQuery}" not found`);
            return;
          }
          if (hit.page !== currentPage) setCurrentPage(hit.page);
          handleAddMarkup({
            kind: 'strike_x',
            page: hit.page,
            layer: 'deletion',
            x: Math.max(0, hit.x - 0.005),
            y: Math.max(0, hit.y - 0.005),
            width: hit.width + 0.01,
            height: hit.height + 0.01,
            strokeWidth: 0.0032,
          });
          setFocusRequest({
            x: hit.x + hit.width / 2,
            y: hit.y + hit.height / 2,
            nonce: Date.now(),
          });
          report(`Marked ${hit.canonical} as Deleted`);
          return;
        }

        case 'cloud_tag': {
          const hit = findTagAcrossPages(cmd.tagQuery, geometryByPage);
          if (!hit) {
            report(`Tag "${cmd.tagQuery}" not found`);
            return;
          }
          if (hit.page !== currentPage) setCurrentPage(hit.page);
          const pad = 0.014;
          const rect = {
            x: Math.max(0, hit.x - pad),
            y: Math.max(0, hit.y - pad),
            width: Math.min(0.4, hit.width + pad * 2),
            height: Math.min(0.3, hit.height + pad * 2),
          };
          handleAddMarkup({
            kind: 'cloud',
            page: hit.page,
            layer: 'redline',
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            strokeWidth: 0.0028,
          });
          setFocusRequest({
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2,
            nonce: Date.now(),
          });
          setCirclePrompt({
            page: hit.page,
            rect,
            screenX: 28,
            screenY: 64,
            detectedTags: [hit.canonical],
            tagId: hit.canonical,
            mode: 'punch',
            category: 'Cat B',
            text: cmd.note ?? '',
          });
          report(`Circled ${hit.canonical} — type or dictate note`);
          return;
        }

        case 'punch_tag': {
          const hit = findTagAcrossPages(cmd.tagQuery, geometryByPage);
          if (!hit) {
            report(`Tag "${cmd.tagQuery}" not found to place punch pin`);
            return;
          }
          if (hit.page !== currentPage) setCurrentPage(hit.page);
          const existingPins = markups.filter((m) => m.kind === 'punch');
          const pinCode = `P-${String(existingPins.length + 1).padStart(2, '0')}`;
          handleAddMarkup({
            kind: 'punch',
            page: hit.page,
            layer: 'punch',
            x: Math.min(0.95, hit.x + hit.width + 0.012),
            y: Math.max(0.04, hit.y + hit.height / 2),
            pinCode,
            tagId: hit.canonical,
            issueType: 'Deficiency',
            category: cmd.category,
            status: 'Open',
            description: cmd.description,
          });
          setFocusRequest({
            x: hit.x + hit.width / 2,
            y: hit.y + hit.height / 2,
            nonce: Date.now(),
          });
          report(`Logged ${pinCode} (${cmd.category}) on ${hit.canonical}`);
          return;
        }

        case 'note_tag': {
          const hit = findTagAcrossPages(cmd.tagQuery, geometryByPage);
          if (!hit) {
            report(`Tag "${cmd.tagQuery}" not found for note`);
            return;
          }
          if (hit.page !== currentPage) setCurrentPage(hit.page);
          handleAddMarkup({
            kind: 'text',
            page: hit.page,
            layer: cmd.layer,
            x: Math.min(0.85, hit.x + hit.width + 0.012),
            y: Math.max(0.05, hit.y + hit.height / 2),
            text: `${hit.canonical}: ${cmd.text}`,
            fontSize: 0.0145,
          });
          setFocusRequest({
            x: hit.x + hit.width / 2,
            y: hit.y + hit.height / 2,
            nonce: Date.now(),
          });
          report(`Added ${cmd.layer === 'redline' ? 'redline' : 'comment'} on ${hit.canonical}`);
          return;
        }

        case 'unknown':
          report(`Didn't recognize "${cmd.raw}". Try "Verify XV-101" or "Log punch on PT-102, ..."`);
      }
    },
    [
      circlePrompt,
      currentPage,
      geometryByPage,
      handleAddMarkup,
      handleCommitCirclePrompt,
      handleExportCsv,
      handleExportPdf,
      handleRedo,
      handleUndo,
      markups,
      numPages,
      showToast,
      voiceReplyEnabled,
    ]
  );

  const voice = useVoiceWalkdown({
    onFinalTranscript: executeVoiceTranscript,
  });

  useEffect(() => {
    stopListeningRef.current = voice.stopListening;
  }, [voice.stopListening]);

  // Global keyboard shortcuts
  useEffect(() => {
    if (!pdfBytes) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedMarkupId) {
        e.preventDefault();
        handleDeleteMarkup(selectedMarkupId);
        return;
      }

      if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setVoiceBarOpen(true);
        voice.toggleListening();
        return;
      }

      const keyMap: Record<string, ToolId> = {
        s: 'smart_walk',
        v: 'select',
        h: 'pan',
        y: 'verify',
        r: 'redline_pen',
        l: 'redline_line',
        c: 'cloud',
        x: 'delete_strike',
        t: 'text_note',
        p: 'punch_pin',
        e: 'eraser',
      };
      const tool = keyMap[e.key.toLowerCase()];
      if (tool && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setActiveTool(tool);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pdfBytes, handleUndo, handleRedo, handleDeleteMarkup, selectedMarkupId, voice]);

  const handleOpenPdfFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    setPdfBytes(buffer);
    setCurrentPage(1);
    setGeometryByPage({});
    setMarkups([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedMarkupId(null);
    setCirclePrompt(null);
    setActiveTool('smart_walk');
    setMetadata(createDefaultMetadata(file.name));
    showToast(`Opened ${file.name}`);
  };

  const handleLoadSample = async () => {
    const bytes = await generateSamplePidPdf();
    const copy = bytes.slice().buffer;
    setPdfBytes(copy);
    setCurrentPage(1);
    setGeometryByPage({});
    setMarkups([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedMarkupId(null);
    setCirclePrompt(null);
    setMetadata({
      ...createDefaultMetadata('PID-WFI-101_IFC.pdf'),
      drawingNumber: 'PID-WFI-101',
      revision: 'Rev 0 (IFC)',
      system: 'WFI-01 / CIP-02',
    });
    setActiveTool('smart_walk');
    setVoiceBarOpen(true);
    showToast('Loaded 2-sheet IFC Sample P&ID — Smart Walk & Voice ready');
  };

  const handleResumeSaved = () => {
    if (!savedSession) return;
    setPdfBytes(savedSession.pdfBytes);
    setMetadata(savedSession.metadata);
    setPresetId(savedSession.presetId);
    setPalette(savedSession.palette);
    setLayerVisibility(savedSession.layerVisibility);
    setMarkups(savedSession.markups);
    setCurrentPage(1);
    setUndoStack([]);
    setRedoStack([]);
    setCirclePrompt(null);
    setActiveTool('smart_walk');
    showToast(`Resumed ${savedSession.metadata.drawingNumber}`);
  };

  const handleMoveMarkup = (id: string, dx: number, dy: number) => {
    setMarkups((prev) =>
      prev.map((m) => {
        if (m.id !== id) return m;
        const updatedAt = new Date().toISOString();
        switch (m.kind) {
          case 'punch':
          case 'text':
            return { ...m, x: m.x + dx, y: m.y + dy, updatedAt };
          case 'cloud':
          case 'strike_x':
            return { ...m, x: m.x + dx, y: m.y + dy, updatedAt };
          case 'line':
            return {
              ...m,
              start: { x: m.start.x + dx, y: m.start.y + dy },
              end: { x: m.end.x + dx, y: m.end.y + dy },
              updatedAt,
            };
          case 'stroke':
            return {
              ...m,
              points: m.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
              updatedAt,
            };
        }
      })
    );
  };

  const handleUpdatePunch = (id: string, patch: Partial<PunchPinMarkup>) => {
    setMarkups((prev) =>
      prev.map((m) =>
        m.id === id && m.kind === 'punch'
          ? { ...m, ...patch, updatedAt: new Date().toISOString() }
          : m
      )
    );
  };

  const handleSelectAndFocus = (markup: MarkupItem) => {
    setSelectedMarkupId(markup.id);
    if (markup.page !== currentPage) {
      setCurrentPage(markup.page);
    }
    const center = getMarkupCenter(markup);
    setFocusRequest({ x: center.x, y: center.y, nonce: Date.now() });
  };

  const handleSelectPreset = (nextPreset: ColorPresetId) => {
    setPresetId(nextPreset);
    if (nextPreset !== 'custom') {
      setPalette(COLOR_PRESETS[nextPreset].palette);
    }
  };

  const handleUpdatePaletteColor = (layer: LayerKey, hex: string) => {
    setPresetId('custom');
    setPalette((prev) => ({ ...prev, [layer]: hex }));
  };

  const handleExportSessionJson = () => {
    const json = buildSessionJson(metadata, presetId, palette, layerVisibility, markups);
    const safeName = (metadata.drawingNumber || 'PID-Walkdown').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `${safeName}.walkdown.json`;
    triggerBlobDownload(new Blob([json], { type: 'application/json' }), fileName);
    showToast(`Saved ${fileName}`);
  };

  const handleImportSessionJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WalkdownSessionFile;
      if (parsed.version !== 1 || !Array.isArray(parsed.markups)) {
        throw new Error('Invalid session format');
      }
      setMetadata(parsed.metadata);
      setPresetId(parsed.presetId);
      setPalette(parsed.palette);
      setLayerVisibility(parsed.layerVisibility);
      commitMarkupsChange(() => parsed.markups);
      showToast(`Imported ${parsed.markups.length} markups from ${file.name}`);
    } catch (err) {
      console.error('Session import failed:', err);
      showToast('Could not import session file — expected a .walkdown.json file');
    }
  };

  const cycleSmartClickLayer = () => {
    setSmartClickLayer((prev) =>
      prev === 'verified' ? 'redline' : prev === 'redline' ? 'deletion' : 'verified'
    );
  };

  return (
    <div className="app-shell">
      <TopBar
        hasDocument={Boolean(pdfBytes)}
        metadata={metadata}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        isExporting={isExporting}
        inspectorOpen={inspectorOpen}
        voiceBarOpen={voiceBarOpen}
        isVoiceListening={voice.isListening}
        onUpdateMetadata={(patch) => setMetadata((prev) => ({ ...prev, ...patch }))}
        onOpenPdfFile={handleOpenPdfFile}
        onLoadSample={handleLoadSample}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExportPdf={handleExportPdf}
        onExportCsv={handleExportCsv}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        onToggleVoiceBar={() => setVoiceBarOpen((v) => !v)}
      />

      {pdfBytes && (
        <VoiceCommandBar
          isOpen={voiceBarOpen}
          isSupported={voice.isSupported}
          isListening={voice.isListening}
          interimTranscript={voice.interimTranscript}
          lastTranscript={lastExecutedTranscript || voice.lastTranscript}
          lastFeedback={lastVoiceFeedback}
          errorMessage={voice.errorMessage}
          voiceReplyEnabled={voiceReplyEnabled}
          isDictatingToPrompt={Boolean(circlePrompt)}
          onToggleListening={voice.toggleListening}
          onToggleVoiceReply={() => setVoiceReplyEnabled((v) => !v)}
          onRunCommand={executeVoiceTranscript}
          onClose={() => setVoiceBarOpen(false)}
        />
      )}

      {!pdfBytes ? (
        <EmptyState
          palette={palette}
          savedSession={savedSession}
          onOpenPdfFile={handleOpenPdfFile}
          onLoadSample={handleLoadSample}
          onResumeSaved={handleResumeSaved}
        />
      ) : (
        <div className="workspace-body">
          <ToolRail
            activeTool={activeTool}
            strokeSize={strokeSize}
            straightHighlight={straightHighlight}
            smartClickLayer={smartClickLayer}
            palette={palette}
            onSelectTool={setActiveTool}
            onStrokeSizeChange={setStrokeSize}
            onToggleStraightHighlight={() => setStraightHighlight((v) => !v)}
            onCycleSmartClickLayer={cycleSmartClickLayer}
          />

          <PdfCanvasViewer
            pdfBytes={pdfBytes}
            currentPage={currentPage}
            numPages={numPages}
            onNumPagesChange={setNumPages}
            onPageChange={setCurrentPage}
            onGeometryIndexed={setGeometryByPage}
            geometryByPage={geometryByPage}
            activeTool={activeTool}
            smartClickLayer={smartClickLayer}
            strokeSize={strokeSize}
            straightHighlight={straightHighlight}
            palette={palette}
            layerVisibility={layerVisibility}
            markups={markups}
            selectedMarkupId={selectedMarkupId}
            focusRequest={focusRequest}
            zoomRequest={zoomRequest}
            circlePrompt={circlePrompt}
            isVoiceListening={voice.isListening}
            onToggleVoiceListening={voice.toggleListening}
            onCirclePromptChange={setCirclePrompt}
            onCommitCirclePrompt={handleCommitCirclePrompt}
            onSelectMarkup={(id) => {
              setSelectedMarkupId(id);
              const found = markups.find((m) => m.id === id);
              if (found?.kind === 'punch') {
                setInspectorOpen(true);
                setInspectorTab('punch');
              }
            }}
            onAddMarkup={handleAddMarkup}
            onDeleteMarkup={handleDeleteMarkup}
            onMoveMarkup={handleMoveMarkup}
            onSmartFeedback={showToast}
          />

          {inspectorOpen && (
            <InspectorPanel
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              metadata={metadata}
              onUpdateMetadata={(patch) => setMetadata((prev) => ({ ...prev, ...patch }))}
              presetId={presetId}
              palette={palette}
              onSelectPreset={handleSelectPreset}
              onUpdatePaletteColor={handleUpdatePaletteColor}
              layerVisibility={layerVisibility}
              onToggleLayer={handleToggleLayer}
              markups={markups}
              selectedMarkupId={selectedMarkupId}
              onSelectAndFocus={handleSelectAndFocus}
              onUpdatePunch={handleUpdatePunch}
              onDeleteMarkup={handleDeleteMarkup}
              exportOptions={exportOptions}
              onChangeExportOptions={(patch) =>
                setExportOptions((prev) => ({ ...prev, ...patch }))
              }
              isExporting={isExporting}
              onExportPdf={handleExportPdf}
              onExportCsv={handleExportCsv}
              onExportSessionJson={handleExportSessionJson}
              onImportSessionJson={handleImportSessionJson}
            />
          )}
        </div>
      )}

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <CheckCircle2 size={15} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
