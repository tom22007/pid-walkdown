export type ToolId =
  | 'smart_walk'
  | 'select'
  | 'pan'
  | 'verify'
  | 'redline_pen'
  | 'redline_line'
  | 'cloud'
  | 'delete_strike'
  | 'text_note'
  | 'punch_pin'
  | 'eraser';

export interface PdfLineSegment {
  id: string;
  page: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Length in normalized page units */
  length: number;
  orientation: 'horizontal' | 'vertical' | 'diagonal';
}

export interface PdfTagBox {
  id: string;
  page: number;
  text: string;
  /** Normalized canonical tag key (e.g. "XV-101", "T-101") */
  canonical: string;
  /** Whether this text looks like an equipment/valve/instrument/line tag */
  isTag: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageGeometryIndex {
  page: number;
  segments: PdfLineSegment[];
  tags: PdfTagBox[];
}

export type LayerKey = 'verified' | 'redline' | 'deletion' | 'note' | 'punch';

export type ColorPresetId = 'epc_standard' | 'reverse_red_green' | 'custom';

export interface ColorPalette {
  verified: string;
  redline: string;
  deletion: string;
  note: string;
  punch: string;
}

export interface Point {
  /** Normalized X coordinate relative to page width (0..1) */
  x: number;
  /** Normalized Y coordinate relative to page height (0..1) */
  y: number;
}

export type WalkdownStatus =
  | 'In Progress'
  | 'Walked Down — As-Built Matches IFC'
  | 'Walked Down — With Redlines'
  | 'Walked Down — Open Punch Items';

export interface DrawingMetadata {
  fileName: string;
  drawingNumber: string;
  revision: string;
  system: string;
  walkdownDate: string;
  reviewerName: string;
  reviewerInitials: string;
  walkdownStatus: WalkdownStatus;
}

interface BaseMarkup {
  id: string;
  page: number; // 1-indexed
  layer: LayerKey;
  author: string;
  initials: string;
  createdAt: string;
  updatedAt: string;
}

export interface StrokeMarkup extends BaseMarkup {
  kind: 'stroke';
  points: Point[];
  strokeWidth: number; // normalized fraction of page width (~0.002 - 0.015)
  opacity: number;
}

export interface LineMarkup extends BaseMarkup {
  kind: 'line';
  start: Point;
  end: Point;
  strokeWidth: number;
  opacity: number;
  arrowEnd?: boolean;
}

export interface CloudMarkup extends BaseMarkup {
  kind: 'cloud';
  x: number;
  y: number;
  width: number;
  height: number;
  strokeWidth: number;
  label?: string;
}

export interface StrikeXMarkup extends BaseMarkup {
  kind: 'strike_x';
  x: number;
  y: number;
  width: number;
  height: number;
  strokeWidth: number;
}

export interface TextMarkup extends BaseMarkup {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number; // normalized fraction of page height (~0.012 - 0.022)
}

export type PunchIssueType = 'Deficiency' | 'As-Built Redline';
export type PunchCategory = 'Cat A' | 'Cat B' | 'Cat C';
export type PunchStatus = 'Open' | 'Closed';

export interface PunchPinMarkup extends BaseMarkup {
  kind: 'punch';
  x: number;
  y: number;
  pinCode: string; // e.g., P-01
  tagId: string; // e.g., XV-101, TT-102
  issueType: PunchIssueType;
  category: PunchCategory;
  status: PunchStatus;
  description: string;
  photoDataUrl?: string;
  photoName?: string;
}

export type MarkupItem =
  | StrokeMarkup
  | LineMarkup
  | CloudMarkup
  | StrikeXMarkup
  | TextMarkup
  | PunchPinMarkup;

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type NewMarkupDraft = DistributiveOmit<
  MarkupItem,
  'id' | 'author' | 'initials' | 'createdAt' | 'updatedAt'
>;

export interface ExportOptions {
  includeLegend: boolean;
  includeSignOff: boolean;
  includeHiddenLayers: boolean;
}

export interface WalkdownSessionFile {
  version: 1;
  savedAt: string;
  metadata: DrawingMetadata;
  presetId: ColorPresetId;
  palette: ColorPalette;
  layerVisibility: Record<LayerKey, boolean>;
  markups: MarkupItem[];
}
