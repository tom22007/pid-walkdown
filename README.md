# P&ID Walkdown — Digital Redline & Commissioning Tool

A lightweight, offline-capable web application for opening **Issued for Construction (IFC)** P&ID PDFs and performing digital walkdowns and redlining for healthcare, life science, and industrial capital project commissioning (ISPE Baseline Guide Vol. 5 / ASTM E2500).

## Key Features

- **Large-Format PDF Viewer (`pdfjs-dist`)**: Drag-and-drop multi-sheet P&IDs with smooth pan/zoom, high-DPI rendering, and a built-in 2-sheet sample Life Sciences IFC P&ID (`PID-WFI-101` & `PID-CIP-201`) for instant testing.
- **Purpose-Built Walkdown Palette**:
  - **Verify Highlighter (`Y`)**: Freehand or straight pipe-run yellow-lining for field-verified piping, valves, and tags.
  - **Redline Pen (`R`)**, **Leader Arrow (`L`)**, & **Scalloped Revision Cloud (`C`)**: Mark field changes and as-built additions.
  - **Delete / Not Installed (`X`)**: Strike out uninstalled items.
  - **Text Callout / Comment (`T`)**: Place informational blue notes or redline text labels.
  - **Numbered Punch Pins (`P`)**: Drop `P-01`, `P-02`, … pins linked to a filterable Punch Register with Tag ID, Issue Type (`Deficiency` / `As-Built Redline`), Category (`Cat A / B / C`), Status (`Open` / `Closed`), and field photo attachments.
- **Configurable Color Conventions & Layer Toggles**: Switch between *Standard EPC / Pharma C&Q* (Yellow = Verified, Red = Add/Change, Green = Delete, Blue = Note), *Alternate Red Delete / Green Add*, or custom colors, and toggle layers on/off with one click.
- **ALCOA+ Friendly Attribution & Offline Auto-Save**: Every markup records reviewer initials and timestamp; work auto-saves locally in IndexedDB and exports/imports as `.walkdown.json`.
- **Clean Handover Exports (`pdf-lib`)**:
  - **Redlined PDF** with vector markups, active Color Legend, and Walkdown Sign-Off Record block stamped on each sheet.
  - **Punch & Notes Register (`.csv`)** ready for Kneat, Procore, Veeva, or Excel.

## Local Development

```bash
npm install
npm run dev
```

Build production bundle:

```bash
npm run build
```
