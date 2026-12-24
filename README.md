# P&ID Walkdown — Voice-Activated Digital Redline & Commissioning Tool

A fast, offline-capable web application for opening **Issued for Construction (IFC)** P&ID PDFs and performing **voice-activated, zero-drawing digital walkdowns and redlining** for healthcare, life science, and industrial capital project commissioning (ISPE Baseline Guide Vol. 5 / ASTM E2500).

## Key Features

- **Smart Walk (`S`) — Click Lines to Highlight, Circle to Prompt**:
  - Automatically extracts PDF vector pipe segments and engineering tag boxes (`pdfjs-dist` operator list + text index, with raster pixel-probe fallback for scanned PDFs).
  - **Single-click any pipe line or tag** (with live hover snap preview) to instantly highlight it as Verified Yellow (or Redline / Delete) with zero freehand drawing.
  - **Circle any area or component** to automatically snap a scalloped Revision Cloud, detect enclosed P&ID tags (e.g., `HX-101`, `XV-101`), and open a quick **Type or Voice-Dictate** prompt to log a Punch Pin, Redline Note, or Comment.
- **Hands-Free Voice Activation (`M` or Voice Bar)**:
  - Continuous Web Speech API listening + live transcript bar + optional spoken confirmations + direct command input.
  - Supported spoken commands:
    - `"Verify XV-101"` / `"Check off T-101"` / `"Verify T-201"` (auto-switches sheets & highlights tag)
    - `"Log punch Cat A on PT-102, missing calibration sticker"`
    - `"Circle HX-101"` / `"Note on T-101, check spray ball"` / `"Delete HV-109"`
    - `"Next sheet"`, `"Previous sheet"`, `"Zoom in"`, `"Fit page"`, `"Hide verified"`, `"Undo"`, `"Export PDF"`
  - When a circled area prompt is open, speech dictates directly into the note field—say `"Save"` to commit hands-free.
- **Full Walkdown Markup Toolkit & Punch Register**:
  - Verify Highlighter (`Y`), Redline Pen (`R`), Leader Arrow (`L`), Revision Cloud (`C`), Delete X (`X`), Text Callout (`T`), Numbered Punch Pins (`P`), Select/Move (`V`), Pan (`H`), Eraser (`E`), Undo/Redo.
  - Filterable Punch Register (`Cat A / B / C`, `Open / Closed`, field photo attachments), switchable EPC/Pharma color conventions, quick layer toggles, and ALCOA+ initials/timestamp audit trail.
- **Offline Auto-Save & Handover Exports (`pdf-lib`)**:
  - IndexedDB auto-save, `.walkdown.json` session save/import, CSV Punch & Notes Register export, and flattened Redlined PDF export with optional Color Legend and Walkdown Sign-Off Record stamps.

## Local Development

```bash
npm install
npm run dev
```

Build production bundle:

```bash
npm run build
```
