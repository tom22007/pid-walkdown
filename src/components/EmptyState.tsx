import React, { useRef, useState } from 'react';
import { FileUp, RotateCcw, Sparkles } from 'lucide-react';
import { LAYER_META, LAYER_ORDER } from '../constants/presets';
import type { ColorPalette } from '../types/walkdown';
import { formatShortTimestamp } from '../utils/geometry';
import type { StoredWalkdownState } from '../utils/storage';

interface EmptyStateProps {
  palette: ColorPalette;
  savedSession: StoredWalkdownState | null;
  onOpenPdfFile: (file: File) => void;
  onLoadSample: () => void;
  onResumeSaved: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  palette,
  savedSession,
  onOpenPdfFile,
  onLoadSample,
  onResumeSaved,
}) => {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) {
      onOpenPdfFile(file);
    }
  };

  return (
    <main className="empty-stage">
      <div className="empty-card">
        <div
          id="pdf-dropzone"
          className={`empty-dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <FileUp size={28} strokeWidth={1.8} color="#334155" />
          <h2>Open an Issued for Construction (IFC) P&amp;ID</h2>
          <p>
            Drop a multi-sheet P&amp;ID PDF here to perform an offline-capable field walkdown,
            yellow-line verified systems, log punch items, and export a stamped redline package.
          </p>

          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onOpenPdfFile(f);
              e.target.value = '';
            }}
          />

          <div className="empty-actions">
            <button
              id="btn-browse-pdf"
              type="button"
              className="btn btn-primary"
              onClick={() => inputRef.current?.click()}
            >
              <FileUp size={14} />
              Select P&amp;ID PDF
            </button>
            <button
              id="btn-load-sample-empty"
              type="button"
              className="btn"
              onClick={onLoadSample}
            >
              <Sparkles size={14} />
              Load Sample WFI / CIP P&amp;ID
            </button>
          </div>
        </div>

        {savedSession && (
          <div className="resume-banner">
            <div>
              <strong style={{ display: 'block', fontSize: 12.5 }}>
                Resume saved walkdown: {savedSession.metadata.drawingNumber}
              </strong>
              <span style={{ fontSize: 11.5, color: '#64748b' }}>
                {savedSession.markups.length} markups · Saved{' '}
                {formatShortTimestamp(savedSession.savedAt)}
              </span>
            </div>
            <button
              id="btn-resume-walkdown"
              type="button"
              className="btn btn-sm"
              onClick={onResumeSaved}
            >
              <RotateCcw size={13} />
              Resume
            </button>
          </div>
        )}

        <div>
          <div className="section-heading">Active Walkdown Color Legend</div>
          <div className="legend-preview-grid">
            {LAYER_ORDER.map((layer) => (
              <div key={layer} className="legend-preview-item">
                <span className="layer-swatch" style={{ background: palette[layer] }} />
                <span>{LAYER_META[layer].label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
};
