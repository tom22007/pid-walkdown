import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { EmptyState } from './components/EmptyState';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import { PdfCanvasViewer } from './components/PdfCanvasViewer';
import { ToolRail } from './components/ToolRail';
import { TopBar } from './components/TopBar';
import {
  COLOR_PRESETS,
  DEFAULT_LAYER_VISIBILITY,
  createDefaultMetadata,
} from './constants/presets';
import type {
  ColorPalette,
  ColorPresetId,
  DrawingMetadata,
  ExportOptions,
  LayerKey,
  MarkupItem,
  NewMarkupDraft,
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
import { generateSamplePidPdf } from './utils/samplePidGenerator';
import {
  loadActiveWalkdown,
  saveActiveWalkdown,
  type StoredWalkdownState,
} from './utils/storage';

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

  const [metadata, setMetadata] = useState<DrawingMetadata>(() => createDefaultMetadata());
  const [presetId, setPresetId] = useState<ColorPresetId>('epc_standard');
  const [palette, setPalette] = useState<ColorPalette>(COLOR_PRESETS.epc_standard.palette);
  const [layerVisibility, setLayerVisibility] = useState<Record<LayerKey, boolean>>(
    DEFAULT_LAYER_VISIBILITY
  );

  const [markups, setMarkups] = useState<MarkupItem[]>([]);
  const [undoStack, setUndoStack] = useState<MarkupItem[][]>([]);
  const [redoStack, setRedoStack] = useState<MarkupItem[][]>([]);

  const [activeTool, setActiveTool] = useState<ToolId>('verify');
  const [strokeSize, setStrokeSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [straightHighlight, setStraightHighlight] = useState<boolean>(false);

  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('punch');
  const [selectedMarkupId, setSelectedMarkupId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ x: number; y: number; nonce: number } | null>(
    null
  );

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

  // Listen for HUD quick layer toggle events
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

      const keyMap: Record<string, ToolId> = {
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
  }, [pdfBytes, handleUndo, handleRedo, handleDeleteMarkup, selectedMarkupId]);

  const handleOpenPdfFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    setPdfBytes(buffer);
    setCurrentPage(1);
    setMarkups([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedMarkupId(null);
    setMetadata(createDefaultMetadata(file.name));
    showToast(`Opened ${file.name}`);
  };

  const handleLoadSample = async () => {
    const bytes = await generateSamplePidPdf();
    const copy = bytes.slice().buffer;
    setPdfBytes(copy);
    setCurrentPage(1);
    setMarkups([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedMarkupId(null);
    setMetadata({
      ...createDefaultMetadata('PID-WFI-101_IFC.pdf'),
      drawingNumber: 'PID-WFI-101',
      revision: 'Rev 0 (IFC)',
      system: 'WFI-01 / CIP-02',
    });
    setActiveTool('verify');
    showToast('Loaded 2-sheet IFC Sample P&ID (WFI-101 & CIP-201)');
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
    showToast(`Resumed ${savedSession.metadata.drawingNumber}`);
  };

  const handleAddMarkup = (draft: NewMarkupDraft) => {
    const now = new Date().toISOString();
    const full = {
      ...draft,
      id: makeId(),
      author: metadata.reviewerName || 'Reviewer',
      initials: metadata.reviewerInitials || 'CE',
      createdAt: now,
      updatedAt: now,
    } as MarkupItem;

    // Make sure the target layer is visible if user draws on it
    if (!layerVisibility[full.layer]) {
      setLayerVisibility((prev) => ({ ...prev, [full.layer]: true }));
    }

    commitMarkupsChange((prev) => [...prev, full]);

    if (full.kind === 'punch') {
      setSelectedMarkupId(full.id);
      setInspectorOpen(true);
      setInspectorTab('punch');
      showToast(`Logged ${full.pinCode} on Sheet ${full.page}`);
    }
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

  const handleExportPdf = async () => {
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
  };

  const handleExportCsv = () => {
    const csv = buildPunchAndNotesCsv(markups, metadata);
    const safeName = (metadata.drawingNumber || 'PID-Walkdown').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = `${safeName}_Punch_Register_${metadata.walkdownDate}.csv`;
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), fileName);
    showToast(`Exported ${fileName}`);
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

  return (
    <div className="app-shell">
      <TopBar
        hasDocument={Boolean(pdfBytes)}
        metadata={metadata}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        isExporting={isExporting}
        inspectorOpen={inspectorOpen}
        onUpdateMetadata={(patch) => setMetadata((prev) => ({ ...prev, ...patch }))}
        onOpenPdfFile={handleOpenPdfFile}
        onLoadSample={handleLoadSample}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExportPdf={handleExportPdf}
        onExportCsv={handleExportCsv}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
      />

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
            palette={palette}
            onSelectTool={setActiveTool}
            onStrokeSizeChange={setStrokeSize}
            onToggleStraightHighlight={() => setStraightHighlight((v) => !v)}
          />

          <PdfCanvasViewer
            pdfBytes={pdfBytes}
            currentPage={currentPage}
            numPages={numPages}
            onNumPagesChange={setNumPages}
            onPageChange={setCurrentPage}
            activeTool={activeTool}
            strokeSize={strokeSize}
            straightHighlight={straightHighlight}
            palette={palette}
            layerVisibility={layerVisibility}
            markups={markups}
            selectedMarkupId={selectedMarkupId}
            focusRequest={focusRequest}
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
