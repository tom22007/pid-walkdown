import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib';
import { LAYER_META, LAYER_ORDER } from '../constants/presets';
import type {
  ColorPalette,
  ColorPresetId,
  DrawingMetadata,
  ExportOptions,
  LayerKey,
  MarkupItem,
  PunchPinMarkup,
  WalkdownSessionFile,
} from '../types/walkdown';
import { buildRevisionCloudPolyline, hexToRgbNormalized } from './geometry';

function toPdfColor(hex: string) {
  const { r, g, b } = hexToRgbNormalized(hex);
  return rgb(r, g, b);
}

/**
 * Converts normalized (0..1) top-left screen coordinates to pdf-lib bottom-left coordinates.
 */
function mapPoint(nx: number, ny: number, width: number, height: number) {
  return {
    x: nx * width,
    y: height - ny * height,
  };
}

function drawMarkupOnPage(
  page: PDFPage,
  markup: MarkupItem,
  palette: ColorPalette,
  font: PDFFont,
  boldFont: PDFFont
) {
  const { width, height } = page.getSize();
  const color = toPdfColor(palette[markup.layer]);

  switch (markup.kind) {
    case 'stroke': {
      const pts = markup.points;
      if (pts.length < 2) return;
      const thickness = Math.max(1.2, markup.strokeWidth * width);
      for (let i = 0; i < pts.length - 1; i++) {
        const start = mapPoint(pts[i].x, pts[i].y, width, height);
        const end = mapPoint(pts[i + 1].x, pts[i + 1].y, width, height);
        page.drawLine({
          start,
          end,
          thickness,
          color,
          opacity: markup.opacity,
        });
      }
      break;
    }

    case 'line': {
      const start = mapPoint(markup.start.x, markup.start.y, width, height);
      const end = mapPoint(markup.end.x, markup.end.y, width, height);
      const thickness = Math.max(1.2, markup.strokeWidth * width);
      page.drawLine({
        start,
        end,
        thickness,
        color,
        opacity: markup.opacity,
      });

      if (markup.arrowEnd) {
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const headLen = Math.max(8, thickness * 4);
        const a1 = angle - Math.PI / 6;
        const a2 = angle + Math.PI / 6;
        page.drawLine({
          start: end,
          end: { x: end.x - headLen * Math.cos(a1), y: end.y - headLen * Math.sin(a1) },
          thickness,
          color,
          opacity: markup.opacity,
        });
        page.drawLine({
          start: end,
          end: { x: end.x - headLen * Math.cos(a2), y: end.y - headLen * Math.sin(a2) },
          thickness,
          color,
          opacity: markup.opacity,
        });
      }
      break;
    }

    case 'cloud': {
      const rx = markup.x * width;
      const ry = markup.y * height;
      const rw = markup.width * width;
      const rh = markup.height * height;
      const poly = buildRevisionCloudPolyline(rx, ry, rw, rh, Math.max(14, width * 0.015));
      const thickness = Math.max(1.4, markup.strokeWidth * width);
      for (let i = 0; i < poly.length - 1; i++) {
        page.drawLine({
          start: { x: poly[i].x, y: height - poly[i].y },
          end: { x: poly[i + 1].x, y: height - poly[i + 1].y },
          thickness,
          color,
        });
      }
      break;
    }

    case 'strike_x': {
      const x1 = markup.x * width;
      const y1 = height - markup.y * height;
      const x2 = (markup.x + markup.width) * width;
      const y2 = height - (markup.y + markup.height) * height;
      const thickness = Math.max(1.6, markup.strokeWidth * width);
      page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color });
      page.drawLine({ start: { x: x2, y: y1 }, end: { x: x1, y: y2 }, thickness, color });
      break;
    }

    case 'text': {
      const pt = mapPoint(markup.x, markup.y, width, height);
      const size = Math.max(8, markup.fontSize * height);
      const lines = markup.text.split('\n');
      const maxWidth = Math.max(...lines.map((l) => font.widthOfTextAtSize(l, size)), 20);
      const boxH = lines.length * (size * 1.3) + 8;
      const boxW = maxWidth + 12;

      page.drawRectangle({
        x: pt.x - 4,
        y: pt.y - boxH + size + 4,
        width: boxW,
        height: boxH,
        color: rgb(1, 1, 1),
        opacity: 0.92,
        borderColor: color,
        borderWidth: 1,
      });

      lines.forEach((line, idx) => {
        page.drawText(line, {
          x: pt.x + 2,
          y: pt.y - idx * (size * 1.3),
          size,
          font: boldFont,
          color,
        });
      });
      break;
    }

    case 'punch': {
      const pt = mapPoint(markup.x, markup.y, width, height);
      const radius = Math.max(10, Math.min(16, width * 0.012));
      const badgeColor = markup.status === 'Closed' ? rgb(0.28, 0.34, 0.42) : color;

      page.drawCircle({
        x: pt.x,
        y: pt.y,
        size: radius + 1.5,
        color: rgb(1, 1, 1),
      });
      page.drawCircle({
        x: pt.x,
        y: pt.y,
        size: radius,
        color: badgeColor,
      });
      const labelSize = radius * 0.65;
      const labelW = boldFont.widthOfTextAtSize(markup.pinCode, labelSize);
      page.drawText(markup.pinCode, {
        x: pt.x - labelW / 2,
        y: pt.y - labelSize * 0.35,
        size: labelSize,
        font: boldFont,
        color: rgb(1, 1, 1),
      });

      if (markup.tagId) {
        const tagSize = Math.max(6.5, radius * 0.55);
        const tagText = `${markup.tagId} (${markup.category})`;
        const tagW = boldFont.widthOfTextAtSize(tagText, tagSize) + 8;
        page.drawRectangle({
          x: pt.x + radius + 3,
          y: pt.y - tagSize * 0.75,
          width: tagW,
          height: tagSize * 1.6,
          color: rgb(1, 1, 1),
          opacity: 0.94,
          borderColor: badgeColor,
          borderWidth: 0.8,
        });
        page.drawText(tagText, {
          x: pt.x + radius + 7,
          y: pt.y - tagSize * 0.25,
          size: tagSize,
          font: boldFont,
          color: rgb(0.1, 0.14, 0.2),
        });
      }
      break;
    }
  }
}

function drawLegendAndSignOff(
  page: PDFPage,
  metadata: DrawingMetadata,
  palette: ColorPalette,
  options: ExportOptions,
  font: PDFFont,
  boldFont: PDFFont,
  pagePunchCount: number
) {
  const { width } = page.getSize();
  const margin = 46;
  const ink = rgb(0.1, 0.14, 0.2);
  const muted = rgb(0.36, 0.42, 0.5);
  let cursorX = margin;

  if (options.includeLegend) {
    const boxW = Math.min(255, width * 0.28);
    const boxH = 82;
    page.drawRectangle({
      x: cursorX,
      y: margin,
      width: boxW,
      height: boxH,
      color: rgb(1, 1, 1),
      opacity: 0.95,
      borderColor: ink,
      borderWidth: 1,
    });
    page.drawText('WALKDOWN MARKUP COLOR LEGEND', {
      x: cursorX + 8,
      y: margin + boxH - 13,
      size: 7.2,
      font: boldFont,
      color: ink,
    });

    LAYER_ORDER.forEach((layer, idx) => {
      const rowY = margin + boxH - 27 - idx * 11.5;
      const swatchColor = toPdfColor(palette[layer]);
      page.drawRectangle({
        x: cursorX + 8,
        y: rowY - 1,
        width: 11,
        height: 7,
        color: swatchColor,
        opacity: layer === 'verified' ? 0.55 : 1,
        borderColor: ink,
        borderWidth: 0.4,
      });
      page.drawText(LAYER_META[layer].legendText, {
        x: cursorX + 24,
        y: rowY,
        size: 6.6,
        font,
        color: ink,
      });
    });

    cursorX += boxW + 10;
  }

  if (options.includeSignOff) {
    const boxW = Math.min(290, width * 0.31);
    const boxH = 82;
    page.drawRectangle({
      x: cursorX,
      y: margin,
      width: boxW,
      height: boxH,
      color: rgb(1, 1, 1),
      opacity: 0.95,
      borderColor: ink,
      borderWidth: 1,
    });
    page.drawText('DIGITAL P&ID WALKDOWN RECORD', {
      x: cursorX + 8,
      y: margin + boxH - 13,
      size: 7.2,
      font: boldFont,
      color: ink,
    });
    page.drawText(`STATUS: ${metadata.walkdownStatus.toUpperCase()}`, {
      x: cursorX + 8,
      y: margin + boxH - 26,
      size: 6.8,
      font: boldFont,
      color: rgb(0.12, 0.36, 0.62),
    });
    page.drawText(`DWG: ${metadata.drawingNumber}  |  REV: ${metadata.revision}`, {
      x: cursorX + 8,
      y: margin + boxH - 38,
      size: 6.7,
      font,
      color: ink,
    });
    page.drawText(`SYSTEM: ${metadata.system}  |  SHEET PUNCH ITEMS: ${pagePunchCount}`, {
      x: cursorX + 8,
      y: margin + boxH - 50,
      size: 6.7,
      font,
      color: ink,
    });
    page.drawText(
      `REVIEWER: ${metadata.reviewerName} (${metadata.reviewerInitials})  |  DATE: ${metadata.walkdownDate}`,
      {
        x: cursorX + 8,
        y: margin + boxH - 62,
        size: 6.7,
        font,
        color: ink,
      }
    );
    page.drawText(`EXPORTED: ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`, {
      x: cursorX + 8,
      y: margin + boxH - 74,
      size: 6.1,
      font,
      color: muted,
    });
  }
}

export async function buildExportedPdf(
  sourcePdfBytes: ArrayBuffer,
  markups: MarkupItem[],
  metadata: DrawingMetadata,
  palette: ColorPalette,
  layerVisibility: Record<LayerKey, boolean>,
  options: ExportOptions
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(sourcePdfBytes.slice(0));
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pages = pdfDoc.getPages();
  const filteredMarkups = options.includeHiddenLayers
    ? markups
    : markups.filter((m) => layerVisibility[m.layer]);

  // Draw Verified highlights first so lines/pins sit cleanly above them
  const orderedMarkups = [
    ...filteredMarkups.filter((m) => m.layer === 'verified'),
    ...filteredMarkups.filter((m) => m.layer !== 'verified' && m.kind !== 'punch'),
    ...filteredMarkups.filter((m) => m.kind === 'punch'),
  ];

  for (let i = 0; i < pages.length; i++) {
    const pageNum = i + 1;
    const page = pages[i];
    const pageMarkups = orderedMarkups.filter((m) => m.page === pageNum);
    for (const m of pageMarkups) {
      drawMarkupOnPage(page, m, palette, font, boldFont);
    }

    if (options.includeLegend || options.includeSignOff) {
      const pagePunchCount = pageMarkups.filter((m) => m.kind === 'punch').length;
      drawLegendAndSignOff(page, metadata, palette, options, font, boldFont, pagePunchCount);
    }
  }

  return pdfDoc.save();
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildPunchAndNotesCsv(markups: MarkupItem[], metadata: DrawingMetadata): string {
  const headers = [
    'Drawing Number',
    'Revision',
    'System',
    'Sheet',
    'Item ID',
    'Tag / Equipment ID',
    'Record Type',
    'Category',
    'Status',
    'Description / Text',
    'Author',
    'Initials',
    'Timestamp (ISO)',
    'Has Photo',
  ];

  const rows: string[][] = [];
  for (const m of markups) {
    if (m.kind === 'punch') {
      const p = m as PunchPinMarkup;
      rows.push([
        metadata.drawingNumber,
        metadata.revision,
        metadata.system,
        String(p.page),
        p.pinCode,
        p.tagId,
        p.issueType,
        p.category,
        p.status,
        p.description,
        p.author,
        p.initials,
        p.createdAt,
        p.photoDataUrl ? 'Yes' : 'No',
      ]);
    } else if (m.kind === 'text') {
      rows.push([
        metadata.drawingNumber,
        metadata.revision,
        metadata.system,
        String(m.page),
        m.layer === 'redline' ? 'REDLINE-NOTE' : 'COMMENT',
        '',
        m.layer === 'redline' ? 'As-Built Redline' : 'Comment',
        '',
        'Open',
        m.text,
        m.author,
        m.initials,
        m.createdAt,
        'No',
      ]);
    }
  }

  return [headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildSessionJson(
  metadata: DrawingMetadata,
  presetId: ColorPresetId,
  palette: ColorPalette,
  layerVisibility: Record<LayerKey, boolean>,
  markups: MarkupItem[]
): string {
  const session: WalkdownSessionFile = {
    version: 1,
    savedAt: new Date().toISOString(),
    metadata,
    presetId,
    palette,
    layerVisibility,
    markups,
  };
  return JSON.stringify(session, null, 2);
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
