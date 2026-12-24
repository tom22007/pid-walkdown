import type {
  ColorPalette,
  ColorPresetId,
  DrawingMetadata,
  LayerKey,
  PunchCategory,
} from '../types/walkdown';

export interface ColorPresetDefinition {
  id: ColorPresetId;
  name: string;
  summary: string;
  palette: ColorPalette;
}

export const COLOR_PRESETS: Record<Exclude<ColorPresetId, 'custom'>, ColorPresetDefinition> = {
  epc_standard: {
    id: 'epc_standard',
    name: 'Standard EPC / Pharma C&Q',
    summary: 'Yellow = Verified · Red = Add/Change · Green = Delete · Blue = Note',
    palette: {
      verified: '#facc15',
      redline: '#dc2626',
      deletion: '#16a34a',
      note: '#2563eb',
      punch: '#ea580c',
    },
  },
  reverse_red_green: {
    id: 'reverse_red_green',
    name: 'Alternate (Red Delete / Green Add)',
    summary: 'Yellow = Verified · Green = Add/Change · Red = Delete · Blue = Note',
    palette: {
      verified: '#facc15',
      redline: '#16a34a',
      deletion: '#dc2626',
      note: '#2563eb',
      punch: '#ea580c',
    },
  },
};

export const LAYER_META: Record<
  LayerKey,
  { label: string; shortLabel: string; legendText: string }
> = {
  verified: {
    label: 'Verified (Field Match)',
    shortLabel: 'Verified',
    legendText: 'Verified / Matches Field Installation',
  },
  redline: {
    label: 'Redlines (Add / Change)',
    shortLabel: 'Redlines',
    legendText: 'Addition / Field Modification (As-Built)',
  },
  deletion: {
    label: 'Deletions (Not Installed)',
    shortLabel: 'Deletions',
    legendText: 'Deleted / Not Installed',
  },
  note: {
    label: 'Comments (Info Only)',
    shortLabel: 'Notes',
    legendText: 'Informational Comment / RFI (No CAD)',
  },
  punch: {
    label: 'Punch List Pins',
    shortLabel: 'Punch',
    legendText: 'Punch / Discrepancy Item',
  },
};

export const LAYER_ORDER: LayerKey[] = ['verified', 'redline', 'deletion', 'note', 'punch'];

export const PUNCH_CATEGORY_INFO: Record<PunchCategory, { label: string; desc: string }> = {
  'Cat A': {
    label: 'Cat A — Pre-Comm',
    desc: 'Safety / GMP critical; must close before commissioning start',
  },
  'Cat B': {
    label: 'Cat B — Pre-Handover',
    desc: 'Must close prior to system handover / qualification sign-off',
  },
  'Cat C': {
    label: 'Cat C — Minor',
    desc: 'Cosmetic or documentation item; can close post-handover',
  },
};

export const DEFAULT_LAYER_VISIBILITY: Record<LayerKey, boolean> = {
  verified: true,
  redline: true,
  deletion: true,
  note: true,
  punch: true,
};

export function createDefaultMetadata(fileName = ''): DrawingMetadata {
  const today = new Date().toISOString().slice(0, 10);
  const baseName = fileName.replace(/\.pdf$/i, '').trim();
  return {
    fileName,
    drawingNumber: baseName || 'P&ID-001',
    revision: 'Rev 0 (IFC)',
    system: 'Process / Utility',
    walkdownDate: today,
    reviewerName: 'Commissioning Engineer',
    reviewerInitials: 'CE',
    walkdownStatus: 'In Progress',
  };
}
