import type { LayerKey, PunchCategory, ToolId } from '../types/walkdown';

export type ParsedVoiceCommand =
  | { type: 'verify_tag'; tagQuery: string }
  | { type: 'find_tag'; tagQuery: string }
  | { type: 'delete_tag'; tagQuery: string }
  | { type: 'cloud_tag'; tagQuery: string; note?: string }
  | {
      type: 'punch_tag';
      tagQuery: string;
      category: PunchCategory;
      description: string;
    }
  | {
      type: 'note_tag';
      tagQuery: string;
      layer: 'note' | 'redline';
      text: string;
    }
  | { type: 'next_page' }
  | { type: 'prev_page' }
  | { type: 'goto_page'; page: number }
  | { type: 'zoom'; action: 'in' | 'out' | 'fit' }
  | { type: 'layer_visibility'; layer: LayerKey | 'all'; visible: boolean }
  | { type: 'switch_tool'; tool: ToolId }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'export_pdf' }
  | { type: 'export_csv' }
  | { type: 'stop_listening' }
  | { type: 'unknown'; raw: string };

/**
 * Normalizes spoken tag strings like "x v 101" or "pump 101 a" -> "XV-101" / "P-101A".
 */
export function normalizeSpokenTag(raw: string): string {
  let s = raw
    .trim()
    .replace(/\bdash\b/gi, '-')
    .replace(/\bhyphen\b/gi, '-')
    .replace(/\bone hundred\s+/gi, '10')
    .replace(/\btwo hundred\s+/gi, '20');

  // Collapse spaced single letters before digits: "x v 101" -> "XV-101", "t 101" -> "T-101"
  s = s.replace(/\b([a-zA-Z])\s+([a-zA-Z])\s+([a-zA-Z])\s+(\d+)/g, '$1$2$3-$4');
  s = s.replace(/\b([a-zA-Z])\s+([a-zA-Z])\s+(\d+)/g, '$1$2-$3');
  s = s.replace(/\b([a-zA-Z]{1,4})\s+(\d+)/g, '$1-$2');
  // Join trailing single letter suffix like "101 a" -> "101A"
  s = s.replace(/(\d+)\s+([a-zA-Z])\b/g, '$1$2');

  return s.toUpperCase();
}

function extractCategory(text: string): { category: PunchCategory; cleaned: string } {
  const catA = /\b(?:cat(?:egory)?\s*a|critical|pre[- ]?comm)\b/i;
  const catC = /\b(?:cat(?:egory)?\s*c|minor|cosmetic)\b/i;
  const catB = /\b(?:cat(?:egory)?\s*b|pre[- ]?handover)\b/i;

  if (catA.test(text)) {
    return { category: 'Cat A', cleaned: text.replace(catA, '').trim() };
  }
  if (catC.test(text)) {
    return { category: 'Cat C', cleaned: text.replace(catC, '').trim() };
  }
  if (catB.test(text)) {
    return { category: 'Cat B', cleaned: text.replace(catB, '').trim() };
  }
  return { category: 'Cat B', cleaned: text };
}

function normalizeSpokenTagPrefix(raw: string): string {
  let s = raw
    .trim()
    .replace(/\bdash\b/gi, '-')
    .replace(/\bhyphen\b/gi, '-');

  s = s.replace(/\b([a-zA-Z])\s+([a-zA-Z])\s+([a-zA-Z])\s+(\d+)/g, '$1$2$3-$4');
  s = s.replace(/\b([a-zA-Z])\s+([a-zA-Z])\s+(\d+)/g, '$1$2-$3');
  s = s.replace(/\b([a-zA-Z]{1,4})\s+(\d+)/g, '$1-$2');
  s = s.replace(/(\d+)\s+([a-zA-Z])\b/g, '$1$2');
  return s;
}

function sentenceCase(text: string): string {
  const t = text.trim();
  if (!t) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Splits a tag reference and an optional trailing description/note from spoken text,
 * preserving natural sentence casing for the description.
 */
function splitTagAndRest(input: string): { tag: string; rest: string } {
  const normalized = normalizeSpokenTagPrefix(input);
  const cleaned = normalized
    .replace(/^(?:on|at|for|around|near|the)\s+/i, '')
    .replace(/^(?:valve|pump|tank|vessel|exchanger|heat exchanger|instrument|tag|line)\s+/i, '');

  const match = cleaned.match(/^([A-Z]{1,4}-\d{2,4}[A-Z]?|POU-\d+|[A-Z]{1,4}\d{2,4}[A-Z]?)\b[\s,:-]*(.*)$/i);
  if (match) {
    return { tag: match[1].toUpperCase(), rest: sentenceCase(match[2] || '') };
  }

  const delim = cleaned.split(/[,:]/);
  if (delim.length > 1) {
    return { tag: normalizeSpokenTag(delim[0]), rest: sentenceCase(delim.slice(1).join(',')) };
  }

  const words = cleaned.split(/\s+/);
  return {
    tag: normalizeSpokenTag(words.slice(0, 2).join(' ')),
    rest: sentenceCase(words.slice(2).join(' ')),
  };
}

/**
 * Parses natural spoken walkdown commands into structured actions.
 */
export function parseVoiceCommand(rawInput: string): ParsedVoiceCommand {
  const raw = rawInput.trim();
  const lower = raw.toLowerCase().replace(/[.!?]+$/, '').trim();
  if (!lower) return { type: 'unknown', raw };

  // Stop listening
  if (/^(stop listening|mute mic|voice off|pause voice|stop voice)$/.test(lower)) {
    return { type: 'stop_listening' };
  }

  // Undo / Redo
  if (/^(undo|undo last|undo that|go back)$/.test(lower)) return { type: 'undo' };
  if (/^(redo|redo that)$/.test(lower)) return { type: 'redo' };

  // Exports
  if (/^(export|download|save)\s+(the\s+)?(redlined\s+)?pdf$/.test(lower)) {
    return { type: 'export_pdf' };
  }
  if (/^(export|download)\s+(the\s+)?(punch(\s+list)?|csv|register)$/.test(lower)) {
    return { type: 'export_csv' };
  }

  // Sheet navigation
  if (/^(next sheet|next page|go to next sheet|sheet forward)$/.test(lower)) {
    return { type: 'next_page' };
  }
  if (/^(previous sheet|prev sheet|previous page|last sheet|back a sheet)$/.test(lower)) {
    return { type: 'prev_page' };
  }
  const sheetNumMatch = lower.match(/^(?:go to\s+)?(?:sheet|page)\s+(\d+|one|two|three|four|five)$/);
  if (sheetNumMatch) {
    const wordToNum: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    const n = wordToNum[sheetNumMatch[1]] ?? parseInt(sheetNumMatch[1], 10);
    if (!Number.isNaN(n) && n >= 1) return { type: 'goto_page', page: n };
  }

  // Zoom controls
  if (/^(zoom in|closer|magnify)$/.test(lower)) return { type: 'zoom', action: 'in' };
  if (/^(zoom out|further|pull back)$/.test(lower)) return { type: 'zoom', action: 'out' };
  if (/^(fit page|fit sheet|fit to screen|reset zoom|zoom fit)$/.test(lower)) {
    return { type: 'zoom', action: 'fit' };
  }

  // Layer visibility
  const layerMatch = lower.match(
    /^(hide|show)\s+(all(?:\s+layers)?|verified|yellow|highlights?|redlines?|red|deletions?|green|notes?|comments?|blue|punch(?:\s+pins?)?)$/
  );
  if (layerMatch) {
    const visible = layerMatch[1] === 'show';
    const target = layerMatch[2];
    let layer: LayerKey | 'all' = 'all';
    if (/verified|yellow|highlight/.test(target)) layer = 'verified';
    else if (/red/.test(target)) layer = 'redline';
    else if (/del|green/.test(target)) layer = 'deletion';
    else if (/note|comment|blue/.test(target)) layer = 'note';
    else if (/punch/.test(target)) layer = 'punch';
    return { type: 'layer_visibility', layer, visible };
  }

  // Tool switching
  const toolSwitchMatch = lower.match(
    /^(?:switch to|use|select)?\s*(smart(?:\s+walk|\s+mode)?|highlighter|verify(?:\s+tool)?|redline(?:\s+pen)?|arrow|leader|cloud|revision cloud|delete(?:\s+tool)?|note(?:\s+tool)?|punch(?:\s+pin|\s+mode)?|pan|eraser|select(?:\s+tool)?)$/
  );
  if (toolSwitchMatch) {
    const t = toolSwitchMatch[1];
    if (t.startsWith('smart')) return { type: 'switch_tool', tool: 'smart_walk' };
    if (t.startsWith('high') || t.startsWith('verif')) return { type: 'switch_tool', tool: 'verify' };
    if (t.startsWith('redline')) return { type: 'switch_tool', tool: 'redline_pen' };
    if (t.startsWith('arrow') || t.startsWith('leader')) return { type: 'switch_tool', tool: 'redline_line' };
    if (t.includes('cloud')) return { type: 'switch_tool', tool: 'cloud' };
    if (t.startsWith('del')) return { type: 'switch_tool', tool: 'delete_strike' };
    if (t.startsWith('note')) return { type: 'switch_tool', tool: 'text_note' };
    if (t.startsWith('punch')) return { type: 'switch_tool', tool: 'punch_pin' };
    if (t === 'pan') return { type: 'switch_tool', tool: 'pan' };
    if (t === 'eraser') return { type: 'switch_tool', tool: 'eraser' };
    if (t.startsWith('select')) return { type: 'switch_tool', tool: 'select' };
  }

  // Tag-targeted Punch Item: "log punch [cat A] on XV-101, description..."
  const punchMatch = raw.match(
    /^(?:log\s+)?(?:a\s+)?(?:punch(?:\s+item|\s+pin)?|flag|deficiency|issue)\s+(.+)$/i
  );
  if (punchMatch) {
    const { category, cleaned } = extractCategory(punchMatch[1]);
    const { tag, rest } = splitTagAndRest(cleaned);
    if (tag) {
      return {
        type: 'punch_tag',
        tagQuery: tag,
        category,
        description: rest,
      };
    }
  }

  // Tag-targeted Note / Redline label: "note on T-101, check spray ball" or "redline on HV-102, ..."
  const noteMatch = raw.match(/^(?:add\s+)?(?:a\s+)?(note|comment|redline(?:\s+note|\s+label)?)\s+(.+)$/i);
  if (noteMatch) {
    const isRedline = noteMatch[1].toLowerCase().startsWith('redline');
    const { tag, rest } = splitTagAndRest(noteMatch[2]);
    if (tag && rest) {
      return {
        type: 'note_tag',
        tagQuery: tag,
        layer: isRedline ? 'redline' : 'note',
        text: rest,
      };
    }
  }

  // Tag-targeted Cloud / Circle: "circle HX-101" / "cloud P-101A"
  const cloudMatch = raw.match(/^(?:circle|cloud|revision\s+cloud)\s+(.+)$/i);
  if (cloudMatch) {
    const { tag, rest } = splitTagAndRest(cloudMatch[1]);
    if (tag) {
      return { type: 'cloud_tag', tagQuery: tag, note: rest || undefined };
    }
  }

  // Tag-targeted Delete / Not installed: "delete HV-109" / "cross out CV-102" / "not installed HV-103"
  const deleteMatch = raw.match(/^(?:delete|remove|cross\s+out|strike|not\s+installed)\s+(.+)$/i);
  if (deleteMatch) {
    const { tag } = splitTagAndRest(deleteMatch[1]);
    if (tag) return { type: 'delete_tag', tagQuery: tag };
  }

  // Tag-targeted Verify / Highlight: "verify XV-101", "check off T-101", "highlight TT-102", "mark verified PT-102"
  const verifyMatch = raw.match(
    /^(?:verify|verified|check(?:\s+off)?|highlight|yellow[- ]?line|mark(?:\s+as)?\s+verified|confirm)\s+(.+)$/i
  );
  if (verifyMatch) {
    const { tag } = splitTagAndRest(verifyMatch[1]);
    if (tag) return { type: 'verify_tag', tagQuery: tag };
  }

  // Tag-targeted Find / Zoom to: "find PT-102", "go to HX-101", "locate XV-111", "show me T-201"
  const findMatch = raw.match(/^(?:find|locate|go\s+to|zoom\s+to|show(?:\s+me)?|jump\s+to)\s+(.+)$/i);
  if (findMatch) {
    const { tag } = splitTagAndRest(findMatch[1]);
    if (tag) return { type: 'find_tag', tagQuery: tag };
  }

  return { type: 'unknown', raw };
}

/**
 * Speaks a short confirmation if voice audio feedback is enabled.
 */
export function speakConfirmation(text: string, enabled: boolean) {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.1;
    utter.pitch = 1;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis restrictions
  }
}
