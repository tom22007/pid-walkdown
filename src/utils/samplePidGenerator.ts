import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib';

const INK = rgb(0.11, 0.14, 0.19);
const MUTED = rgb(0.36, 0.42, 0.49);
const PROCESS = rgb(0.08, 0.12, 0.18);
const UTILITY = rgb(0.18, 0.34, 0.52);
const DASH_INST = rgb(0.28, 0.33, 0.4);
const IFC_STAMP = rgb(0.1, 0.36, 0.62);
const BORDER_LIGHT = rgb(0.75, 0.79, 0.84);

function drawValve(
  page: PDFPage,
  font: PDFFont,
  cx: number,
  cy: number,
  tag: string,
  opts?: { vertical?: boolean; actuated?: boolean; check?: boolean; labelOffsetY?: number }
) {
  const s = 9;
  const h = 6;
  if (opts?.vertical) {
    // Vertical bowtie
    page.drawLine({ start: { x: cx - h, y: cy - s }, end: { x: cx + h, y: cy - s }, thickness: 1.2, color: INK });
    page.drawLine({ start: { x: cx - h, y: cy + s }, end: { x: cx + h, y: cy + s }, thickness: 1.2, color: INK });
    page.drawLine({ start: { x: cx - h, y: cy - s }, end: { x: cx + h, y: cy + s }, thickness: 1.2, color: INK });
    page.drawLine({ start: { x: cx + h, y: cy - s }, end: { x: cx - h, y: cy + s }, thickness: 1.2, color: INK });
    if (opts.actuated) {
      page.drawLine({ start: { x: cx, y: cy }, end: { x: cx - 12, y: cy }, thickness: 1, color: INK });
      page.drawRectangle({ x: cx - 22, y: cy - 6, width: 10, height: 12, borderColor: INK, borderWidth: 1, color: rgb(1, 1, 1) });
    }
    page.drawText(tag, { x: cx + 11, y: cy - 3, size: 7.5, font, color: INK });
    return;
  }

  // White knockout behind valve
  page.drawRectangle({ x: cx - s, y: cy - h, width: s * 2, height: h * 2, color: rgb(1, 1, 1) });

  if (opts?.check) {
    // Check valve (N-shape + flow arrow)
    page.drawLine({ start: { x: cx - s, y: cy - h }, end: { x: cx - s, y: cy + h }, thickness: 1.3, color: INK });
    page.drawLine({ start: { x: cx + s, y: cy - h }, end: { x: cx + s, y: cy + h }, thickness: 1.3, color: INK });
    page.drawLine({ start: { x: cx - s, y: cy + h }, end: { x: cx + s, y: cy - h }, thickness: 1.3, color: INK });
    page.drawCircle({ x: cx + s - 2, y: cy - h + 2, size: 2, color: INK });
  } else {
    // Standard bowtie diaphragm/isolation valve
    page.drawLine({ start: { x: cx - s, y: cy - h }, end: { x: cx - s, y: cy + h }, thickness: 1.2, color: INK });
    page.drawLine({ start: { x: cx + s, y: cy - h }, end: { x: cx + s, y: cy + h }, thickness: 1.2, color: INK });
    page.drawLine({ start: { x: cx - s, y: cy - h }, end: { x: cx + s, y: cy + h }, thickness: 1.2, color: INK });
    page.drawLine({ start: { x: cx - s, y: cy + h }, end: { x: cx + s, y: cy - h }, thickness: 1.2, color: INK });
  }

  if (opts?.actuated) {
    page.drawLine({ start: { x: cx, y: cy }, end: { x: cx, y: cy + 14 }, thickness: 1.1, color: INK });
    page.drawRectangle({ x: cx - 7, y: cy + 14, width: 14, height: 10, borderColor: INK, borderWidth: 1.1, color: rgb(1, 1, 1) });
    page.drawText('FO', { x: cx - 4.5, y: cy + 16.5, size: 6, font, color: MUTED });
  }

  const labelY = opts?.labelOffsetY ?? (opts?.actuated ? cy - 16 : cy + 10);
  page.drawText(tag, { x: cx - 14, y: labelY, size: 7.5, font, color: INK });
}

function drawInstrument(
  page: PDFPage,
  font: PDFFont,
  boldFont: PDFFont,
  cx: number,
  cy: number,
  code: string,
  loop: string,
  connectTo: { x: number; y: number },
  isDCS = false
) {
  page.drawLine({
    start: connectTo,
    end: { x: cx, y: cy },
    thickness: 0.9,
    color: DASH_INST,
    dashArray: isDCS ? [3, 2] : undefined,
  });

  if (isDCS) {
    page.drawRectangle({
      x: cx - 15,
      y: cy - 15,
      width: 30,
      height: 30,
      color: rgb(1, 1, 1),
      borderColor: INK,
      borderWidth: 1.1,
    });
  }
  page.drawCircle({
    x: cx,
    y: cy,
    size: 14,
    color: rgb(1, 1, 1),
    borderColor: INK,
    borderWidth: 1.1,
  });
  page.drawLine({ start: { x: cx - 13.5, y: cy }, end: { x: cx + 13.5, y: cy }, thickness: 0.7, color: INK });
  page.drawText(code, { x: cx - code.length * 2.4, y: cy + 3.5, size: 7.5, font: boldFont, color: INK });
  page.drawText(loop, { x: cx - loop.length * 2.1, y: cy - 8.5, size: 7, font, color: INK });
}

function drawPump(page: PDFPage, font: PDFFont, boldFont: PDFFont, cx: number, cy: number, tag: string, subtitle: string) {
  page.drawCircle({
    x: cx,
    y: cy,
    size: 18,
    color: rgb(1, 1, 1),
    borderColor: INK,
    borderWidth: 1.5,
  });
  // Discharge nozzle & base
  page.drawLine({ start: { x: cx - 12, y: cy - 18 }, end: { x: cx + 12, y: cy - 18 }, thickness: 1.5, color: INK });
  page.drawLine({ start: { x: cx - 8, y: cy - 15 }, end: { x: cx - 12, y: cy - 18 }, thickness: 1.2, color: INK });
  page.drawLine({ start: { x: cx + 8, y: cy - 15 }, end: { x: cx + 12, y: cy - 18 }, thickness: 1.2, color: INK });
  // Impeller triangle
  page.drawLine({ start: { x: cx - 7, y: cy - 7 }, end: { x: cx + 10, y: cy }, thickness: 1.1, color: INK });
  page.drawLine({ start: { x: cx - 7, y: cy + 7 }, end: { x: cx + 10, y: cy }, thickness: 1.1, color: INK });
  page.drawLine({ start: { x: cx - 7, y: cy - 7 }, end: { x: cx - 7, y: cy + 7 }, thickness: 1.1, color: INK });

  page.drawText(tag, { x: cx - 15, y: cy - 30, size: 8.5, font: boldFont, color: INK });
  page.drawText(subtitle, { x: cx - 26, y: cy - 40, size: 6.5, font, color: MUTED });
}

function drawFlowArrow(page: PDFPage, x: number, y: number, dir: 'right' | 'left' | 'up' | 'down') {
  const s = 5;
  if (dir === 'right') {
    page.drawLine({ start: { x: x - s, y: y + 3.2 }, end: { x, y }, thickness: 1.3, color: PROCESS });
    page.drawLine({ start: { x: x - s, y: y - 3.2 }, end: { x, y }, thickness: 1.3, color: PROCESS });
  } else if (dir === 'left') {
    page.drawLine({ start: { x: x + s, y: y + 3.2 }, end: { x, y }, thickness: 1.3, color: PROCESS });
    page.drawLine({ start: { x: x + s, y: y - 3.2 }, end: { x, y }, thickness: 1.3, color: PROCESS });
  } else if (dir === 'up') {
    page.drawLine({ start: { x: x - 3.2, y: y - s }, end: { x, y }, thickness: 1.3, color: PROCESS });
    page.drawLine({ start: { x: x + 3.2, y: y - s }, end: { x, y }, thickness: 1.3, color: PROCESS });
  } else {
    page.drawLine({ start: { x: x - 3.2, y: y + s }, end: { x, y }, thickness: 1.3, color: PROCESS });
    page.drawLine({ start: { x: x + 3.2, y: y + s }, end: { x, y }, thickness: 1.3, color: PROCESS });
  }
}

function drawTitleBlockAndFrame(
  page: PDFPage,
  font: PDFFont,
  boldFont: PDFFont,
  opts: {
    drawingNo: string;
    title: string;
    system: string;
    sheet: string;
    rev: string;
  }
) {
  const { width, height } = page.getSize();
  const m = 28;
  const inner = 42;

  // Outer & inner engineering borders
  page.drawRectangle({ x: m, y: m, width: width - m * 2, height: height - m * 2, borderColor: INK, borderWidth: 1.4 });
  page.drawRectangle({ x: inner, y: inner, width: width - inner * 2, height: height - inner * 2, borderColor: INK, borderWidth: 0.9 });

  // Grid zone labels (1..6 horizontal, A..D vertical)
  const cols = 6;
  const rows = 4;
  const innerW = width - inner * 2;
  const innerH = height - inner * 2;
  for (let i = 1; i < cols; i++) {
    const gx = inner + (innerW * i) / cols;
    page.drawLine({ start: { x: gx, y: m }, end: { x: gx, y: inner }, thickness: 0.6, color: BORDER_LIGHT });
    page.drawLine({ start: { x: gx, y: height - inner }, end: { x: gx, y: height - m }, thickness: 0.6, color: BORDER_LIGHT });
  }
  for (let i = 0; i < cols; i++) {
    const lx = inner + (innerW * (i + 0.5)) / cols - 2;
    page.drawText(`${i + 1}`, { x: lx, y: m + 4, size: 7.5, font, color: MUTED });
    page.drawText(`${i + 1}`, { x: lx, y: height - inner + 4, size: 7.5, font, color: MUTED });
  }
  const letters = ['D', 'C', 'B', 'A'];
  for (let j = 1; j < rows; j++) {
    const gy = inner + (innerH * j) / rows;
    page.drawLine({ start: { x: m, y: gy }, end: { x: inner, y: gy }, thickness: 0.6, color: BORDER_LIGHT });
    page.drawLine({ start: { x: width - inner, y: gy }, end: { x: width - m, y: gy }, thickness: 0.6, color: BORDER_LIGHT });
  }
  for (let j = 0; j < rows; j++) {
    const ly = inner + (innerH * (j + 0.5)) / rows - 3;
    page.drawText(letters[j], { x: m + 5, y: ly, size: 7.5, font, color: MUTED });
    page.drawText(letters[j], { x: width - inner + 5, y: ly, size: 7.5, font, color: MUTED });
  }

  // Title block (bottom-right inside inner border)
  const tbW = 310;
  const tbH = 84;
  const tbX = width - inner - tbW;
  const tbY = inner;
  page.drawRectangle({ x: tbX, y: tbY, width: tbW, height: tbH, color: rgb(0.99, 0.995, 1), borderColor: INK, borderWidth: 1.1 });
  page.drawLine({ start: { x: tbX, y: tbY + 54 }, end: { x: tbX + tbW, y: tbY + 54 }, thickness: 0.8, color: INK });
  page.drawLine({ start: { x: tbX, y: tbY + 26 }, end: { x: tbX + tbW, y: tbY + 26 }, thickness: 0.8, color: INK });
  page.drawLine({ start: { x: tbX + 175, y: tbY }, end: { x: tbX + 175, y: tbY + 26 }, thickness: 0.8, color: INK });
  page.drawLine({ start: { x: tbX + 245, y: tbY }, end: { x: tbX + 245, y: tbY + 26 }, thickness: 0.8, color: INK });

  page.drawText('BIOPHARMA CAPITAL PROJECT — BUILDING 400 CLEAN UTILITIES', {
    x: tbX + 8,
    y: tbY + 69,
    size: 7,
    font: boldFont,
    color: MUTED,
  });
  page.drawText(opts.title, {
    x: tbX + 8,
    y: tbY + 58,
    size: 8.5,
    font: boldFont,
    color: INK,
  });
  page.drawText(`SYSTEM: ${opts.system}`, {
    x: tbX + 8,
    y: tbY + 37,
    size: 7.5,
    font,
    color: INK,
  });
  page.drawText('PIPING SPEC: ASME BPE / 316L EP (Ra <= 0.4 um)', {
    x: tbX + 150,
    y: tbY + 37,
    size: 6.5,
    font,
    color: MUTED,
  });

  page.drawText('DRAWING NO.', { x: tbX + 8, y: tbY + 17, size: 6, font, color: MUTED });
  page.drawText(opts.drawingNo, { x: tbX + 8, y: tbY + 6, size: 9, font: boldFont, color: INK });

  page.drawText('REV', { x: tbX + 182, y: tbY + 17, size: 6, font, color: MUTED });
  page.drawText(opts.rev, { x: tbX + 182, y: tbY + 6, size: 9, font: boldFont, color: INK });

  page.drawText('SHEET', { x: tbX + 252, y: tbY + 17, size: 6, font, color: MUTED });
  page.drawText(opts.sheet, { x: tbX + 252, y: tbY + 6, size: 9, font: boldFont, color: INK });

  // IFC Stamp above title block
  const stX = tbX;
  const stY = tbY + tbH + 8;
  page.drawRectangle({
    x: stX,
    y: stY,
    width: 170,
    height: 30,
    borderColor: IFC_STAMP,
    borderWidth: 1.4,
    color: rgb(0.95, 0.975, 1),
  });
  page.drawText('ISSUED FOR CONSTRUCTION (IFC)', {
    x: stX + 9,
    y: stY + 17,
    size: 8.5,
    font: boldFont,
    color: IFC_STAMP,
  });
  page.drawText('FOR FIELD INSTALLATION & C&Q WALKDOWN', {
    x: stX + 9,
    y: stY + 6,
    size: 6.2,
    font,
    color: IFC_STAMP,
  });
}

/**
 * Generates a realistic 2-sheet landscape vector Life Sciences IFC P&ID PDF
 * so engineers can immediately test yellow-lining, redlining, punch pins, and PDF export.
 */
export async function generateSamplePidPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // =========================================================================
  // SHEET 1: P&ID-WFI-101 — WFI Storage Tank & Hot Distribution Loop
  // =========================================================================
  const p1 = pdfDoc.addPage([1190, 842]); // A3 / ANSI-B landscape proportions (crisp vector)

  drawTitleBlockAndFrame(p1, font, boldFont, {
    drawingNo: 'PID-WFI-101',
    title: 'WFI STORAGE TANK T-101 & HOT DISTRIBUTION LOOP (80 C)',
    system: 'WFI-01 (DIRECT IMPACT — GMP)',
    sheet: '1 OF 2',
    rev: '0 (IFC)',
  });

  // General Notes box (top-left)
  p1.drawRectangle({ x: 58, y: 690, width: 250, height: 92, borderColor: BORDER_LIGHT, borderWidth: 0.8, color: rgb(0.99, 0.995, 1) });
  p1.drawText('GENERAL WALKDOWN NOTES (ASME BPE):', { x: 66, y: 768, size: 7.5, font: boldFont, color: INK });
  p1.drawText('1. ALL WFI LINES SLOPE 1:100 MIN TO LOW-POINT DRAINS.', { x: 66, y: 754, size: 6.8, font, color: MUTED });
  p1.drawText('2. MAX DEAD LEG RATIO L/D <= 2.0 ON ALL PROCESS BRANCHES.', { x: 66, y: 742, size: 6.8, font, color: MUTED });
  p1.drawText('3. VERIFY DIAPHRAGM VALVE ORIENTATION FOR SELF-DRAINING.', { x: 66, y: 730, size: 6.8, font, color: MUTED });
  p1.drawText('4. CONFIRM INSTRUMENT TAGS & CALIBRATION STICKERS IN FIELD.', { x: 66, y: 718, size: 6.8, font, color: MUTED });
  p1.drawText('5. VERIFY 316L-EP WELD LOG & ORBITAL BORESCOPE PACKAGE.', { x: 66, y: 706, size: 6.8, font, color: MUTED });

  // WFI Storage Vessel T-101
  const tx = 140;
  const ty = 370;
  const tw = 120;
  const th = 210;
  p1.drawRectangle({ x: tx, y: ty, width: tw, height: th, color: rgb(0.985, 0.99, 0.996), borderColor: INK, borderWidth: 1.8 });
  // Jacket dashed lines
  p1.drawRectangle({
    x: tx - 8,
    y: ty + 25,
    width: tw + 16,
    height: th - 60,
    borderColor: UTILITY,
    borderWidth: 1,
    borderDashArray: [4, 3],
  });
  p1.drawText('T-101', { x: tx + 42, y: ty + 124, size: 12, font: boldFont, color: INK });
  p1.drawText('WFI STORAGE VESSEL', { x: tx + 19, y: ty + 108, size: 7.5, font: boldFont, color: MUTED });
  p1.drawText('CAP: 5,000 L | 316L-EP', { x: tx + 21, y: ty + 96, size: 7, font, color: MUTED });
  p1.drawText('DESIGN: FV / 3.0 BARG', { x: tx + 21, y: ty + 84, size: 7, font, color: MUTED });

  // Top vent filter VF-101 & rupture disc PSE-101
  p1.drawLine({ start: { x: tx + 35, y: ty + th }, end: { x: tx + 35, y: ty + th + 48 }, thickness: 1.5, color: PROCESS });
  p1.drawRectangle({ x: tx + 25, y: ty + th + 48, width: 20, height: 28, color: rgb(1, 1, 1), borderColor: INK, borderWidth: 1.2 });
  p1.drawLine({ start: { x: tx + 25, y: ty + th + 62 }, end: { x: tx + 45, y: ty + th + 62 }, thickness: 0.9, color: INK, dashArray: [2, 2] });
  p1.drawText('VF-101 (0.22 um)', { x: tx + 50, y: ty + th + 59, size: 7.5, font: boldFont, color: INK });
  p1.drawText('HEATED VENT FILTER', { x: tx + 50, y: ty + th + 49, size: 6.5, font, color: MUTED });

  // Spray ball inside tank + return line inlet
  p1.drawLine({ start: { x: tx + 85, y: ty + th + 35 }, end: { x: tx + 85, y: ty + th - 26 }, thickness: 1.5, color: PROCESS });
  p1.drawCircle({ x: tx + 85, y: ty + th - 32, size: 6, color: rgb(1, 1, 1), borderColor: INK, borderWidth: 1 });
  p1.drawText('SB-101', { x: tx + 95, y: ty + th - 34, size: 6.5, font, color: MUTED });

  // Instruments on T-101
  drawInstrument(p1, font, boldFont, tx - 52, ty + 145, 'LT', '101', { x: tx, y: ty + 145 }, true);
  drawInstrument(p1, font, boldFont, tx - 52, ty + 80, 'TT', '101', { x: tx, y: ty + 80 }, true);
  drawInstrument(p1, font, boldFont, tx - 52, ty + 195, 'PT', '101', { x: tx, y: ty + 195 }, false);

  // Bottom discharge piping -> Pumps P-101A / P-101B
  p1.drawLine({ start: { x: tx + 60, y: ty }, end: { x: tx + 60, y: 270 }, thickness: 2, color: PROCESS });
  drawFlowArrow(p1, tx + 60, 325, 'down');
  drawValve(p1, font, tx + 60, 305, 'XV-101', { vertical: true, actuated: true });

  // Horizontal suction header
  p1.drawLine({ start: { x: tx + 60, y: 270 }, end: { x: 430, y: 270 }, thickness: 2, color: PROCESS });
  p1.drawText('2"-WFI-1001-316L-EP (SLOPE 1:100)', { x: 225, y: 278, size: 7.5, font: boldFont, color: PROCESS });
  drawFlowArrow(p1, 315, 270, 'right');

  // Low point drain branch
  p1.drawLine({ start: { x: 255, y: 270 }, end: { x: 255, y: 215 }, thickness: 1.4, color: PROCESS });
  drawValve(p1, font, 255, 238, 'HV-109', { vertical: true });
  p1.drawText('TO PROCESS DRAIN', { x: 225, y: 202, size: 6.8, font, color: MUTED });

  // Pump P-101A (Primary) and P-101B (Standby)
  p1.drawLine({ start: { x: 380, y: 270 }, end: { x: 380, y: 175 }, thickness: 1.8, color: PROCESS });
  p1.drawLine({ start: { x: 380, y: 175 }, end: { x: 430, y: 175 }, thickness: 1.8, color: PROCESS });
  drawValve(p1, font, 405, 270, 'HV-102');
  drawValve(p1, font, 405, 175, 'HV-103');

  drawPump(p1, font, boldFont, 455, 270, 'P-101A', 'WFI DUTY (VFD)');
  drawPump(p1, font, boldFont, 455, 175, 'P-101B', 'WFI STANDBY');

  // Pump discharges + check valves + isolation
  p1.drawLine({ start: { x: 473, y: 270 }, end: { x: 590, y: 270 }, thickness: 2, color: PROCESS });
  p1.drawLine({ start: { x: 473, y: 175 }, end: { x: 560, y: 175 }, thickness: 1.8, color: PROCESS });
  p1.drawLine({ start: { x: 560, y: 175 }, end: { x: 560, y: 270 }, thickness: 1.8, color: PROCESS });
  drawValve(p1, font, 505, 270, 'CV-101', { check: true });
  drawValve(p1, font, 505, 175, 'CV-102', { check: true });
  drawValve(p1, font, 540, 270, 'HV-104');

  // Discharge Pressure Transmitter PT-102
  drawInstrument(p1, font, boldFont, 585, 330, 'PT', '102', { x: 585, y: 270 }, true);

  // Sanitary Shell & Tube Heat Exchanger HX-101
  p1.drawLine({ start: { x: 590, y: 270 }, end: { x: 645, y: 270 }, thickness: 2, color: PROCESS });
  p1.drawRectangle({ x: 645, y: 245, width: 130, height: 50, color: rgb(0.985, 0.99, 0.998), borderColor: INK, borderWidth: 1.6 });
  // Internal tubes zig-zag
  p1.drawLine({ start: { x: 655, y: 280 }, end: { x: 765, y: 280 }, thickness: 0.9, color: UTILITY });
  p1.drawLine({ start: { x: 655, y: 270 }, end: { x: 765, y: 270 }, thickness: 0.9, color: UTILITY });
  p1.drawLine({ start: { x: 655, y: 260 }, end: { x: 765, y: 260 }, thickness: 0.9, color: UTILITY });
  p1.drawText('HX-101', { x: 690, y: 303, size: 9, font: boldFont, color: INK });
  p1.drawText('DOUBLE TUBE SHEET WFI HEATER', { x: 654, y: 233, size: 6.8, font, color: MUTED });

  // Clean Steam utility inlet to HX-101
  p1.drawLine({ start: { x: 680, y: 365 }, end: { x: 680, y: 295 }, thickness: 1.4, color: UTILITY });
  drawValve(p1, font, 680, 332, 'TCV-101', { vertical: true, actuated: true });
  p1.drawText('1"-CS-301 (CLEAN STEAM)', { x: 645, y: 372, size: 7, font: boldFont, color: UTILITY });

  // Supply Header rising up & across top of sheet (Distribution Loop)
  p1.drawLine({ start: { x: 775, y: 270 }, end: { x: 960, y: 270 }, thickness: 2, color: PROCESS });
  drawFlowArrow(p1, 860, 270, 'right');
  p1.drawText('1.5"-WFI-1002-316L-EP', { x: 808, y: 278, size: 7.5, font: boldFont, color: PROCESS });

  // Instruments on supply header: TT-102, CT-103, FT-104
  drawInstrument(p1, font, boldFont, 815, 335, 'TT', '102', { x: 815, y: 270 }, true);
  drawInstrument(p1, font, boldFont, 880, 335, 'CT', '103', { x: 880, y: 270 }, true);
  drawInstrument(p1, font, boldFont, 935, 335, 'FT', '104', { x: 935, y: 270 }, true);

  // Rising to main loop header at y = 620
  p1.drawLine({ start: { x: 960, y: 270 }, end: { x: 960, y: 620 }, thickness: 2, color: PROCESS });
  drawFlowArrow(p1, 960, 445, 'up');

  // Main upper distribution loop returning left to T-101 spray ball
  p1.drawLine({ start: { x: 960, y: 620 }, end: { x: tx + 85, y: 620 }, thickness: 2, color: PROCESS });
  p1.drawLine({ start: { x: tx + 85, y: 620 }, end: { x: tx + 85, y: ty + th + 35 }, thickness: 2, color: PROCESS });
  drawFlowArrow(p1, 790, 620, 'left');
  drawFlowArrow(p1, 520, 620, 'left');
  p1.drawText('1.5"-WFI-1003-316L-EP (LOOP SUPPLY / RETURN — 1.5 m/s MIN)', {
    x: 450,
    y: 632,
    size: 7.5,
    font: boldFont,
    color: PROCESS,
  });

  // Three Point-of-Use (POU) drop stations off the loop
  const pous = [
    { x: 850, tag: 'XV-110', dest: 'POU-01: MEDIA PREP ROOM 204' },
    { x: 675, tag: 'XV-111', dest: 'POU-02: BIOREACTOR SUITE 208' },
    { x: 500, tag: 'XV-112', dest: 'POU-03: CIP SKID MAKE-UP (SHT 2)' },
  ];
  for (const pou of pous) {
    p1.drawLine({ start: { x: pou.x, y: 620 }, end: { x: pou.x, y: 500 }, thickness: 1.6, color: PROCESS });
    drawValve(p1, font, pou.x, 560, pou.tag, { vertical: true, actuated: true });
    drawFlowArrow(p1, pou.x, 515, 'down');
    p1.drawRectangle({ x: pou.x - 56, y: 472, width: 112, height: 24, borderColor: INK, borderWidth: 0.9, color: rgb(0.97, 0.98, 1) });
    p1.drawText(pou.dest, { x: pou.x - 51, y: 481, size: 6.2, font: boldFont, color: INK });
  }

  // Return back-pressure valve & TOC analyzer on loop return
  drawValve(p1, font, 370, 620, 'PRV-105');
  drawInstrument(p1, font, boldFont, 320, 675, 'AT', '105', { x: 320, y: 620 }, true);
  p1.drawText('TOC / COND', { x: 298, y: 694, size: 6.5, font, color: MUTED });
  drawInstrument(p1, font, boldFont, 415, 675, 'TT', '106', { x: 415, y: 620 }, true);

  // =========================================================================
  // SHEET 2: P&ID-CIP-201 — Clean-in-Place (CIP) Skid Supply & Return
  // =========================================================================
  const p2 = pdfDoc.addPage([1190, 842]);
  drawTitleBlockAndFrame(p2, font, boldFont, {
    drawingNo: 'PID-CIP-201',
    title: 'CLEAN-IN-PLACE (CIP) SKID — CHEMICAL DOSING & SUPPLY HEADER',
    system: 'CIP-02 (DIRECT IMPACT — GMP)',
    sheet: '2 OF 2',
    rev: '0 (IFC)',
  });

  // CIP Recirculation Tank T-201
  p2.drawRectangle({ x: 145, y: 390, width: 115, height: 185, color: rgb(0.985, 0.99, 0.996), borderColor: INK, borderWidth: 1.8 });
  p2.drawText('T-201', { x: 184, y: 496, size: 12, font: boldFont, color: INK });
  p2.drawText('CIP SUPPLY TANK', { x: 168, y: 480, size: 7.5, font: boldFont, color: MUTED });
  p2.drawText('CAP: 1,500 L | 316L', { x: 166, y: 468, size: 7, font, color: MUTED });

  // WFI Make-up feed from Sheet 1
  p2.drawRectangle({ x: 62, y: 635, width: 110, height: 22, borderColor: INK, borderWidth: 0.9, color: rgb(0.97, 0.98, 1) });
  p2.drawText('FROM PID-WFI-101 (POU-03)', { x: 67, y: 643, size: 6.2, font: boldFont, color: INK });
  p2.drawLine({ start: { x: 172, y: 646 }, end: { x: 202, y: 646 }, thickness: 1.8, color: PROCESS });
  p2.drawLine({ start: { x: 202, y: 646 }, end: { x: 202, y: 575 }, thickness: 1.8, color: PROCESS });
  drawValve(p2, font, 202, 610, 'XV-201', { vertical: true, actuated: true });

  // Chemical Dosing Pumps (Caustic / Acid)
  p2.drawRectangle({ x: 310, y: 630, width: 92, height: 54, borderColor: UTILITY, borderWidth: 1.2, color: rgb(0.97, 0.99, 1) });
  p2.drawText('T-202 CAUSTIC', { x: 325, y: 660, size: 7.5, font: boldFont, color: UTILITY });
  p2.drawText('NaOH 20% DRUM', { x: 325, y: 647, size: 6.5, font, color: MUTED });
  p2.drawLine({ start: { x: 310, y: 655 }, end: { x: 235, y: 655 }, thickness: 1.3, color: UTILITY });
  p2.drawLine({ start: { x: 235, y: 655 }, end: { x: 235, y: 575 }, thickness: 1.3, color: UTILITY });
  drawValve(p2, font, 272, 655, 'CV-205', { check: true });

  // Supply Pump P-201 -> Heater HX-201 -> Field Circuit
  p2.drawLine({ start: { x: 202, y: 390 }, end: { x: 202, y: 295 }, thickness: 2, color: PROCESS });
  p2.drawLine({ start: { x: 202, y: 295 }, end: { x: 360, y: 295 }, thickness: 2, color: PROCESS });
  drawValve(p2, font, 270, 295, 'XV-202', { actuated: true });
  drawPump(p2, font, boldFont, 385, 295, 'P-201', 'CIP SUPPLY PUMP');

  p2.drawLine({ start: { x: 403, y: 295 }, end: { x: 540, y: 295 }, thickness: 2, color: PROCESS });
  drawValve(p2, font, 465, 295, 'CV-201', { check: true });
  p2.drawRectangle({ x: 540, y: 270, width: 120, height: 50, color: rgb(0.985, 0.99, 0.998), borderColor: INK, borderWidth: 1.5 });
  p2.drawText('HX-201', { x: 584, y: 298, size: 9, font: boldFont, color: INK });
  p2.drawText('CIP PLATE HEATER', { x: 565, y: 282, size: 6.8, font, color: MUTED });

  // Supply header out to circuits
  p2.drawLine({ start: { x: 660, y: 295 }, end: { x: 980, y: 295 }, thickness: 2, color: PROCESS });
  drawFlowArrow(p2, 740, 295, 'right');
  drawFlowArrow(p2, 910, 295, 'right');
  p2.drawText('2"-CIP-2001-316L-EP (SUPPLY HEADER)', { x: 705, y: 304, size: 7.5, font: boldFont, color: PROCESS });

  drawInstrument(p2, font, boldFont, 710, 360, 'TT', '201', { x: 710, y: 295 }, true);
  drawInstrument(p2, font, boldFont, 780, 360, 'CT', '202', { x: 780, y: 295 }, true);
  drawInstrument(p2, font, boldFont, 850, 360, 'FT', '203', { x: 850, y: 295 }, true);
  drawInstrument(p2, font, boldFont, 920, 360, 'PT', '204', { x: 920, y: 295 }, true);

  // Off-page connector to Process Circuits
  p2.drawRectangle({ x: 980, y: 280, width: 135, height: 30, borderColor: INK, borderWidth: 1.1, color: rgb(0.97, 0.98, 1) });
  p2.drawText('TO BIOREACTOR CIP', { x: 1005, y: 296, size: 7.2, font: boldFont, color: INK });
  p2.drawText('MANIFOLD (PID-BR-301)', { x: 998, y: 285, size: 6.5, font, color: MUTED });

  // Return header back to Tank T-201 or Drain
  p2.drawRectangle({ x: 980, y: 475, width: 135, height: 30, borderColor: INK, borderWidth: 1.1, color: rgb(0.97, 0.98, 1) });
  p2.drawText('FROM CIP RETURN', { x: 1008, y: 491, size: 7.2, font: boldFont, color: INK });
  p2.drawText('MANIFOLD (PID-BR-301)', { x: 998, y: 480, size: 6.5, font, color: MUTED });

  p2.drawLine({ start: { x: 980, y: 490 }, end: { x: 260, y: 490 }, thickness: 2, color: PROCESS });
  drawFlowArrow(p2, 820, 490, 'left');
  drawFlowArrow(p2, 490, 490, 'left');
  p2.drawText('2"-CIP-2002-316L-EP (RETURN HEADER)', { x: 560, y: 500, size: 7.5, font: boldFont, color: PROCESS });
  drawValve(p2, font, 430, 490, 'XV-208', { actuated: true });
  drawInstrument(p2, font, boldFont, 620, 555, 'CT', '208', { x: 620, y: 490 }, true);

  // Divert to Drain branch
  p2.drawLine({ start: { x: 515, y: 490 }, end: { x: 515, y: 390 }, thickness: 1.6, color: PROCESS });
  drawValve(p2, font, 515, 438, 'XV-209', { vertical: true, actuated: true });
  p2.drawText('TO NEUTRALIZATION DRAIN', { x: 468, y: 376, size: 6.8, font: boldFont, color: MUTED });

  return pdfDoc.save();
}
