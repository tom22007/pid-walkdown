import React from 'react';
import {
  ArrowUpRight,
  Cloud,
  Eraser,
  Hand,
  Highlighter,
  MapPin,
  MessageSquareText,
  MousePointer2,
  PenTool,
  X,
} from 'lucide-react';
import type { ColorPalette, LayerKey, ToolId } from '../types/walkdown';

interface ToolRailProps {
  activeTool: ToolId;
  strokeSize: 'sm' | 'md' | 'lg';
  straightHighlight: boolean;
  palette: ColorPalette;
  onSelectTool: (tool: ToolId) => void;
  onStrokeSizeChange: (size: 'sm' | 'md' | 'lg') => void;
  onToggleStraightHighlight: () => void;
}

interface ToolDef {
  id: ToolId;
  label: string;
  kbd: string;
  layer?: LayerKey;
  icon: React.ReactNode;
}

export const ToolRail: React.FC<ToolRailProps> = ({
  activeTool,
  strokeSize,
  straightHighlight,
  palette,
  onSelectTool,
  onStrokeSizeChange,
  onToggleStraightHighlight,
}) => {
  const navTools: ToolDef[] = [
    { id: 'select', label: 'Select / Move Markup', kbd: 'V', icon: <MousePointer2 size={16} /> },
    { id: 'pan', label: 'Pan Sheet (or hold Space)', kbd: 'H', icon: <Hand size={16} /> },
  ];

  const markupTools: ToolDef[] = [
    {
      id: 'verify',
      label: 'Verify Highlighter (Yellow-line)',
      kbd: 'Y',
      layer: 'verified',
      icon: <Highlighter size={16} />,
    },
    {
      id: 'redline_pen',
      label: 'Redline Pen (Addition / Change)',
      kbd: 'R',
      layer: 'redline',
      icon: <PenTool size={16} />,
    },
    {
      id: 'redline_line',
      label: 'Redline Leader / Arrow',
      kbd: 'L',
      layer: 'redline',
      icon: <ArrowUpRight size={16} />,
    },
    {
      id: 'cloud',
      label: 'Revision Cloud',
      kbd: 'C',
      layer: 'redline',
      icon: <Cloud size={16} />,
    },
    {
      id: 'delete_strike',
      label: 'Delete / Not Installed (X)',
      kbd: 'X',
      layer: 'deletion',
      icon: <X size={16} />,
    },
    {
      id: 'text_note',
      label: 'Text Callout / Info Comment',
      kbd: 'T',
      layer: 'note',
      icon: <MessageSquareText size={16} />,
    },
    {
      id: 'punch_pin',
      label: 'Drop Numbered Punch Pin',
      kbd: 'P',
      layer: 'punch',
      icon: <MapPin size={16} />,
    },
  ];

  const utilityTools: ToolDef[] = [
    { id: 'eraser', label: 'Eraser (Click markup to remove)', kbd: 'E', icon: <Eraser size={16} /> },
  ];

  const renderBtn = (tool: ToolDef) => (
    <button
      key={tool.id}
      id={`tool-${tool.id}`}
      type="button"
      className={`tool-btn ${activeTool === tool.id ? 'active' : ''}`}
      onClick={() => onSelectTool(tool.id)}
      title={`${tool.label} (${tool.kbd})`}
      aria-label={tool.label}
    >
      {tool.layer && (
        <span className="tool-color-dot" style={{ background: palette[tool.layer] }} />
      )}
      {tool.icon}
      <span className="tool-kbd">{tool.kbd}</span>
    </button>
  );

  return (
    <aside className="tool-rail" aria-label="Walkdown markup tools">
      {navTools.map(renderBtn)}
      <div className="tool-group-sep" />
      {markupTools.map(renderBtn)}
      <div className="tool-group-sep" />
      {utilityTools.map(renderBtn)}

      <div className="tool-subcontrols">
        {activeTool === 'verify' && (
          <button
            id="btn-straight-highlight"
            type="button"
            className={`mini-toggle ${straightHighlight ? 'active' : ''}`}
            onClick={onToggleStraightHighlight}
            title="Toggle straight-line pipe highlighter vs freehand"
          >
            {straightHighlight ? 'Pipe Line' : 'Free hand'}
          </button>
        )}

        {(['sm', 'md', 'lg'] as const).map((sz) => {
          const dotSize = sz === 'sm' ? 4 : sz === 'md' ? 7 : 10;
          return (
            <button
              key={sz}
              id={`btn-stroke-${sz}`}
              type="button"
              className={`stroke-pill ${strokeSize === sz ? 'active' : ''}`}
              onClick={() => onStrokeSizeChange(sz)}
              title={`Stroke width: ${sz.toUpperCase()}`}
              aria-label={`Stroke width ${sz}`}
            >
              <span
                style={{
                  width: dotSize,
                  height: dotSize,
                  borderRadius: '50%',
                  background: '#0f172a',
                  display: 'block',
                }}
              />
            </button>
          );
        })}
      </div>
    </aside>
  );
};
