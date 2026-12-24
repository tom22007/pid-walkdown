import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  MapPin,
  Stamp,
  Trash2,
} from 'lucide-react';
import { COLOR_PRESETS, LAYER_META, LAYER_ORDER, PUNCH_CATEGORY_INFO } from '../constants/presets';
import type {
  ColorPalette,
  ColorPresetId,
  DrawingMetadata,
  ExportOptions,
  LayerKey,
  MarkupItem,
  PunchCategory,
  PunchIssueType,
  PunchPinMarkup,
  PunchStatus,
  WalkdownStatus,
} from '../types/walkdown';
import { formatShortTimestamp } from '../utils/geometry';

export type InspectorTab = 'punch' | 'layers' | 'export';

interface InspectorPanelProps {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  metadata: DrawingMetadata;
  onUpdateMetadata: (patch: Partial<DrawingMetadata>) => void;
  presetId: ColorPresetId;
  palette: ColorPalette;
  onSelectPreset: (presetId: ColorPresetId) => void;
  onUpdatePaletteColor: (layer: LayerKey, hex: string) => void;
  layerVisibility: Record<LayerKey, boolean>;
  onToggleLayer: (layer: LayerKey) => void;
  markups: MarkupItem[];
  selectedMarkupId: string | null;
  onSelectAndFocus: (markup: MarkupItem) => void;
  onUpdatePunch: (id: string, patch: Partial<PunchPinMarkup>) => void;
  onDeleteMarkup: (id: string) => void;
  exportOptions: ExportOptions;
  onChangeExportOptions: (patch: Partial<ExportOptions>) => void;
  isExporting: boolean;
  onExportPdf: () => void;
  onExportCsv: () => void;
  onExportSessionJson: () => void;
  onImportSessionJson: (file: File) => void;
}

const WALKDOWN_STATUSES: WalkdownStatus[] = [
  'In Progress',
  'Walked Down — As-Built Matches IFC',
  'Walked Down — With Redlines',
  'Walked Down — Open Punch Items',
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  activeTab,
  onTabChange,
  metadata,
  onUpdateMetadata,
  presetId,
  palette,
  onSelectPreset,
  onUpdatePaletteColor,
  layerVisibility,
  onToggleLayer,
  markups,
  selectedMarkupId,
  onSelectAndFocus,
  onUpdatePunch,
  onDeleteMarkup,
  exportOptions,
  onChangeExportOptions,
  isExporting,
  onExportPdf,
  onExportCsv,
  onExportSessionJson,
  onImportSessionJson,
}) => {
  const [statusFilter, setStatusFilter] = useState<'All' | PunchStatus>('All');
  const [catFilter, setCatFilter] = useState<'All' | PunchCategory>('All');
  const sessionInputRef = useRef<HTMLInputElement | null>(null);

  const punchPins = markups.filter((m): m is PunchPinMarkup => m.kind === 'punch');
  const openPunchCount = punchPins.filter((p) => p.status === 'Open').length;

  const filteredPunches = punchPins.filter((p) => {
    if (statusFilter !== 'All' && p.status !== statusFilter) return false;
    if (catFilter !== 'All' && p.category !== catFilter) return false;
    return true;
  });

  const handlePhotoSelect = (pinId: string, file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdatePunch(pinId, { photoDataUrl: reader.result, photoName: file.name });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <aside className="inspector-panel" aria-label="Walkdown inspector">
      <div className="inspector-tabs" role="tablist">
        <button
          id="tab-punch"
          type="button"
          role="tab"
          aria-selected={activeTab === 'punch'}
          className={`inspector-tab ${activeTab === 'punch' ? 'active' : ''}`}
          onClick={() => onTabChange('punch')}
        >
          <MapPin size={13} />
          Punch
          <span className="count-badge">{openPunchCount}</span>
        </button>

        <button
          id="tab-layers"
          type="button"
          role="tab"
          aria-selected={activeTab === 'layers'}
          className={`inspector-tab ${activeTab === 'layers' ? 'active' : ''}`}
          onClick={() => onTabChange('layers')}
        >
          <Layers size={13} />
          Layers
          <span className="count-badge">{markups.length}</span>
        </button>

        <button
          id="tab-export"
          type="button"
          role="tab"
          aria-selected={activeTab === 'export'}
          className={`inspector-tab ${activeTab === 'export' ? 'active' : ''}`}
          onClick={() => onTabChange('export')}
        >
          <Stamp size={13} />
          Sign-Off
        </button>
      </div>

      <div className="inspector-body">
        {/* ================= PUNCH LIST TAB ================= */}
        {activeTab === 'punch' && (
          <>
            <div>
              <div className="section-heading">
                <span>Punch &amp; Discrepancy Register</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {openPunchCount} open / {punchPins.length} total
                </span>
              </div>
              <div className="filter-row">
                {(['All', 'Open', 'Closed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`filter-pill ${statusFilter === st ? 'active' : ''}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st}
                  </button>
                ))}
                {(['All', 'Cat A', 'Cat B', 'Cat C'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`filter-pill ${catFilter === cat ? 'active' : ''}`}
                    onClick={() => setCatFilter(cat)}
                  >
                    {cat === 'All' ? 'All Cats' : cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredPunches.length === 0 ? (
              <div className="empty-list-note">
                No punch pins match this filter. Pick the <strong>Punch Pin (P)</strong> tool in the
                left rail and click any valve, instrument, or line on the P&amp;ID to log a
                discrepancy.
              </div>
            ) : (
              <div className="punch-list">
                {filteredPunches.map((pin) => {
                  const isSelected = pin.id === selectedMarkupId;
                  return (
                    <div
                      key={pin.id}
                      className={`punch-card ${isSelected ? 'selected' : ''}`}
                      onClick={() => onSelectAndFocus(pin)}
                    >
                      <div className="punch-card-top">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span
                            className="punch-code-chip"
                            style={{
                              background: pin.status === 'Closed' ? '#475569' : palette.punch,
                            }}
                          >
                            {pin.pinCode}
                          </span>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, fontWeight: 600 }}>
                            {pin.tagId || 'No Tag'} · Sht {pin.page}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span className={`status-tag ${pin.status.toLowerCase()}`}>
                            {pin.status}
                          </span>
                          <button
                            type="button"
                            className="btn btn-danger-ghost btn-icon btn-sm"
                            title="Delete punch pin"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteMarkup(pin.id);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {isSelected ? (
                        <div
                          style={{ display: 'flex', flexDirection: 'column', gap: 7 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="field-grid">
                            <div className="form-field">
                              <label>Tag / Equipment ID</label>
                              <input
                                className="form-input"
                                placeholder="e.g. XV-101, TT-102"
                                value={pin.tagId}
                                onChange={(e) => onUpdatePunch(pin.id, { tagId: e.target.value })}
                              />
                            </div>
                            <div className="form-field">
                              <label>Status</label>
                              <select
                                className="form-select"
                                value={pin.status}
                                onChange={(e) =>
                                  onUpdatePunch(pin.id, { status: e.target.value as PunchStatus })
                                }
                              >
                                <option value="Open">Open</option>
                                <option value="Closed">Closed (Back-Checked)</option>
                              </select>
                            </div>
                          </div>

                          <div className="field-grid">
                            <div className="form-field">
                              <label>Issue Type</label>
                              <select
                                className="form-select"
                                value={pin.issueType}
                                onChange={(e) =>
                                  onUpdatePunch(pin.id, {
                                    issueType: e.target.value as PunchIssueType,
                                  })
                                }
                              >
                                <option value="Deficiency">Field Deficiency</option>
                                <option value="As-Built Redline">As-Built Redline</option>
                              </select>
                            </div>
                            <div className="form-field">
                              <label>Category</label>
                              <select
                                className="form-select"
                                value={pin.category}
                                onChange={(e) =>
                                  onUpdatePunch(pin.id, {
                                    category: e.target.value as PunchCategory,
                                  })
                                }
                              >
                                {(['Cat A', 'Cat B', 'Cat C'] as const).map((c) => (
                                  <option key={c} value={c}>
                                    {PUNCH_CATEGORY_INFO[c].label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="form-field">
                            <label>Field Observation / Required Action</label>
                            <textarea
                              className="form-textarea"
                              placeholder="Describe mismatch vs. IFC drawing, slope issue, missing tag, valve orientation..."
                              value={pin.description}
                              onChange={(e) =>
                                onUpdatePunch(pin.id, { description: e.target.value })
                              }
                            />
                          </div>

                          <div className="form-field">
                            <label>Field Photo Attachment</label>
                            {pin.photoDataUrl ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                <img
                                  src={pin.photoDataUrl}
                                  alt={pin.photoName || 'Field attachment'}
                                  className="photo-preview"
                                />
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() =>
                                    onUpdatePunch(pin.id, {
                                      photoDataUrl: undefined,
                                      photoName: undefined,
                                    })
                                  }
                                >
                                  Remove photo
                                </button>
                              </div>
                            ) : (
                              <label className="btn btn-sm" style={{ width: 'fit-content' }}>
                                <Camera size={13} />
                                Attach photo
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  style={{ display: 'none' }}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handlePhotoSelect(pin.id, f);
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div style={{ fontSize: 12, color: '#334155' }}>
                          {pin.description || (
                            <span style={{ color: '#94a3b8' }}>
                              Click to enter tag ID &amp; observation…
                            </span>
                          )}
                        </div>
                      )}

                      <div className="audit-meta">
                        <span>
                          {pin.issueType} · {pin.category}
                        </span>
                        <span>
                          {pin.initials} · {formatShortTimestamp(pin.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ================= LAYERS & AUDIT LOG TAB ================= */}
        {activeTab === 'layers' && (
          <>
            <div>
              <div className="section-heading">Color-Coding Convention</div>
              <select
                id="select-color-preset"
                className="form-select"
                value={presetId}
                onChange={(e) => onSelectPreset(e.target.value as ColorPresetId)}
              >
                <option value="epc_standard">{COLOR_PRESETS.epc_standard.name}</option>
                <option value="reverse_red_green">{COLOR_PRESETS.reverse_red_green.name}</option>
                <option value="custom">Custom Color Legend</option>
              </select>
              <p style={{ margin: '5px 0 0', fontSize: 11, color: '#64748b' }}>
                {presetId === 'custom'
                  ? 'Custom swatches below will be stamped into the exported PDF legend.'
                  : COLOR_PRESETS[presetId].summary}
              </p>
            </div>

            <div>
              <div className="section-heading">Layers &amp; Swatches</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {LAYER_ORDER.map((layer) => {
                  const count = markups.filter((m) => m.layer === layer).length;
                  const visible = layerVisibility[layer];
                  return (
                    <div key={layer} className="layer-row">
                      <div className="layer-row-left">
                        <input
                          type="color"
                          className="color-input-swatch"
                          value={palette[layer]}
                          onChange={(e) => onUpdatePaletteColor(layer, e.target.value)}
                          title={`Customize ${LAYER_META[layer].shortLabel} color`}
                        />
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 600 }}>
                            {LAYER_META[layer].shortLabel}{' '}
                            <span style={{ fontFamily: 'var(--font-mono)', color: '#64748b', fontWeight: 400 }}>
                              ({count})
                            </span>
                          </div>
                          <div style={{ fontSize: 10.5, color: '#64748b' }}>
                            {LAYER_META[layer].legendText}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-subtle btn-icon btn-sm"
                        onClick={() => onToggleLayer(layer)}
                        title={visible ? 'Hide layer' : 'Show layer'}
                      >
                        {visible ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="section-heading">
                <span>ALCOA+ Markup Audit Trail</span>
                <span>{markups.length} items</span>
              </div>
              {markups.length === 0 ? (
                <div className="empty-list-note">
                  No markups recorded yet. Every highlight, redline, note, and pin is automatically
                  attributed with initials and timestamp.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {[...markups].reverse().map((m) => (
                    <div
                      key={m.id}
                      className={`markup-log-item ${m.id === selectedMarkupId ? 'selected' : ''}`}
                      onClick={() => onSelectAndFocus(m)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span className="layer-swatch" style={{ background: palette[m.layer] }} />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {m.kind === 'punch'
                              ? `${m.pinCode} ${m.tagId || 'Punch Pin'}`
                              : m.kind === 'text'
                                ? m.text
                                : `${LAYER_META[m.layer].shortLabel} (${m.kind.replace('_', ' ')})`}
                          </div>
                          <div className="audit-meta">
                            <span>
                              Sht {m.page} · {m.initials} · {formatShortTimestamp(m.createdAt)}
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-icon btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteMarkup(m.id);
                        }}
                        title="Delete markup"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ================= SIGN-OFF & EXPORT TAB ================= */}
        {activeTab === 'export' && (
          <>
            <div>
              <div className="section-heading">Walkdown Sign-Off Metadata</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="form-field">
                  <label>Walkdown Disposition / Status</label>
                  <select
                    id="select-walkdown-status"
                    className="form-select"
                    value={metadata.walkdownStatus}
                    onChange={(e) =>
                      onUpdateMetadata({ walkdownStatus: e.target.value as WalkdownStatus })
                    }
                  >
                    {WALKDOWN_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-grid">
                  <div className="form-field">
                    <label>Reviewer Full Name</label>
                    <input
                      className="form-input"
                      value={metadata.reviewerName}
                      onChange={(e) => onUpdateMetadata({ reviewerName: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label>Walkdown Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={metadata.walkdownDate}
                      onChange={(e) => onUpdateMetadata({ walkdownDate: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="section-heading">PDF Export Options</div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={exportOptions.includeLegend}
                  onChange={(e) => onChangeExportOptions({ includeLegend: e.target.checked })}
                />
                Stamp active Color Legend on exported sheets
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={exportOptions.includeSignOff}
                  onChange={(e) => onChangeExportOptions({ includeSignOff: e.target.checked })}
                />
                Stamp Walkdown Sign-Off Record block
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={exportOptions.includeHiddenLayers}
                  onChange={(e) =>
                    onChangeExportOptions({ includeHiddenLayers: e.target.checked })
                  }
                />
                Include currently hidden layers in PDF
              </label>
            </div>

            <div className="export-stack">
              <button
                id="btn-export-pdf-panel"
                type="button"
                className="btn btn-primary"
                disabled={isExporting}
                onClick={onExportPdf}
              >
                <Download size={14} />
                {isExporting ? 'Generating PDF…' : 'Export Redlined PDF'}
              </button>

              <button
                id="btn-export-csv-panel"
                type="button"
                className="btn"
                onClick={onExportCsv}
              >
                <FileSpreadsheet size={14} />
                Export Punch &amp; Notes Register (.csv)
              </button>
            </div>

            <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
              <div className="section-heading">Session Portability</div>
              <p style={{ margin: '0 0 8px', fontSize: 11.5, color: '#64748b' }}>
                Work auto-saves offline in this browser. Export a <code>.walkdown.json</code> file to
                archive or hand off editable markups for back-check.
              </p>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  id="btn-save-session"
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={onExportSessionJson}
                >
                  <FileJson size={13} />
                  Save Session
                </button>
                <button
                  id="btn-load-session"
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => sessionInputRef.current?.click()}
                >
                  <FolderOpen size={13} />
                  Import Session
                </button>
                <input
                  ref={sessionInputRef}
                  type="file"
                  accept=".json,.walkdown.json,application/json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportSessionJson(f);
                    e.target.value = '';
                  }}
                />
              </div>
              <div
                style={{
                  marginTop: 10,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: '#15803d',
                }}
              >
                <CheckCircle2 size={13} />
                Offline auto-save active (IndexedDB)
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
