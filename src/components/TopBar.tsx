import React, { useRef } from 'react';
import {
  Compass,
  Download,
  FilePlus2,
  FileSpreadsheet,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Sparkles,
  Undo2,
} from 'lucide-react';
import type { DrawingMetadata } from '../types/walkdown';

interface TopBarProps {
  hasDocument: boolean;
  metadata: DrawingMetadata;
  canUndo: boolean;
  canRedo: boolean;
  isExporting: boolean;
  inspectorOpen: boolean;
  voiceBarOpen: boolean;
  isVoiceListening: boolean;
  onUpdateMetadata: (patch: Partial<DrawingMetadata>) => void;
  onOpenPdfFile: (file: File) => void;
  onLoadSample: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExportPdf: () => void;
  onExportCsv: () => void;
  onToggleInspector: () => void;
  onToggleVoiceBar: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  hasDocument,
  metadata,
  canUndo,
  canRedo,
  isExporting,
  inspectorOpen,
  voiceBarOpen,
  isVoiceListening,
  onUpdateMetadata,
  onOpenPdfFile,
  onLoadSample,
  onUndo,
  onRedo,
  onExportPdf,
  onExportCsv,
  onToggleInspector,
  onToggleVoiceBar,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <Compass size={17} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="brand-title">P&amp;ID Walkdown</h1>
            <span className="brand-subtitle">Voice &amp; Smart Redline</span>
          </div>
        </div>

        <input
          ref={fileInputRef}
          id="input-open-pdf"
          type="file"
          accept="application/pdf,.pdf"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onOpenPdfFile(file);
            e.target.value = '';
          }}
        />

        <button
          id="btn-open-pdf"
          type="button"
          className="btn"
          onClick={() => fileInputRef.current?.click()}
          title="Open a local Issued for Construction (IFC) P&ID PDF"
        >
          <FilePlus2 size={14} />
          Open PDF
        </button>

        <button
          id="btn-load-sample-top"
          type="button"
          className="btn btn-subtle"
          onClick={onLoadSample}
          title="Load built-in 2-sheet WFI / CIP IFC sample P&ID"
        >
          <Sparkles size={14} />
          Sample
        </button>
      </div>

      {hasDocument && (
        <div className="top-bar-center">
          <div className="meta-strip" aria-label="Drawing metadata">
            <label className="meta-field">
              <span className="meta-label">DWG</span>
              <input
                id="meta-drawing-number"
                className="meta-input"
                value={metadata.drawingNumber}
                onChange={(e) => onUpdateMetadata({ drawingNumber: e.target.value })}
                aria-label="Drawing number"
              />
            </label>
            <label className="meta-field">
              <span className="meta-label">Rev</span>
              <input
                id="meta-revision"
                className="meta-input meta-sm"
                value={metadata.revision}
                onChange={(e) => onUpdateMetadata({ revision: e.target.value })}
                aria-label="Drawing revision"
              />
            </label>
            <label className="meta-field">
              <span className="meta-label">System</span>
              <input
                id="meta-system"
                className="meta-input"
                value={metadata.system}
                onChange={(e) => onUpdateMetadata({ system: e.target.value })}
                aria-label="System name"
              />
            </label>
            <label className="meta-field">
              <span className="meta-label">Init</span>
              <input
                id="meta-initials"
                className="meta-input meta-xs"
                maxLength={4}
                value={metadata.reviewerInitials}
                onChange={(e) =>
                  onUpdateMetadata({ reviewerInitials: e.target.value.toUpperCase() })
                }
                aria-label="Reviewer initials"
                title="Reviewer initials stamped on markups"
              />
            </label>
          </div>
        </div>
      )}

      <div className="top-bar-right">
        {hasDocument && (
          <>
            <button
              id="btn-voice-toggle-top"
              type="button"
              className={`btn btn-voice ${isVoiceListening ? 'listening' : voiceBarOpen ? 'open' : ''}`}
              onClick={onToggleVoiceBar}
              title="Toggle Voice Walkdown command bar & hands-free mic"
            >
              <Mic size={14} />
              <span>{isVoiceListening ? 'Listening' : 'Voice'}</span>
            </button>

            <button
              id="btn-undo"
              type="button"
              className="btn btn-subtle btn-icon"
              disabled={!canUndo}
              onClick={onUndo}
              title="Undo (Ctrl+Z)"
            >
              <Undo2 size={15} />
            </button>
            <button
              id="btn-redo"
              type="button"
              className="btn btn-subtle btn-icon"
              disabled={!canRedo}
              onClick={onRedo}
              title="Redo (Ctrl+Shift+Z)"
            >
              <Redo2 size={15} />
            </button>

            <div className="divider-v" />

            <button
              id="btn-export-csv-top"
              type="button"
              className="btn"
              onClick={onExportCsv}
              title="Export Punch List & Notes CSV"
            >
              <FileSpreadsheet size={14} />
              CSV
            </button>

            <button
              id="btn-export-pdf-top"
              type="button"
              className="btn btn-primary"
              disabled={isExporting}
              onClick={onExportPdf}
              title="Export flattened Redlined PDF with Legend & Sign-Off"
            >
              <Download size={14} />
              {isExporting ? 'Exporting…' : 'Export PDF'}
            </button>

            <button
              id="btn-toggle-inspector"
              type="button"
              className="btn btn-subtle btn-icon"
              onClick={onToggleInspector}
              title={inspectorOpen ? 'Hide inspector panel' : 'Show inspector panel'}
            >
              {inspectorOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            </button>
          </>
        )}
      </div>
    </header>
  );
};
