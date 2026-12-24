import React, { useState } from 'react';
import {
  CornerDownLeft,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

interface VoiceCommandBarProps {
  isOpen: boolean;
  isSupported: boolean;
  isListening: boolean;
  interimTranscript: string;
  lastTranscript: string;
  lastFeedback: string | null;
  errorMessage: string | null;
  voiceReplyEnabled: boolean;
  isDictatingToPrompt: boolean;
  onToggleListening: () => void;
  onToggleVoiceReply: () => void;
  onRunCommand: (text: string) => void;
  onClose: () => void;
}

const QUICK_EXAMPLES = [
  'Verify XV-101',
  'Verify T-101',
  'Log punch Cat A on PT-102, missing calibration tag',
  'Circle HX-101',
  'Hide verified',
  'Next sheet',
];

export const VoiceCommandBar: React.FC<VoiceCommandBarProps> = ({
  isOpen,
  isSupported,
  isListening,
  interimTranscript,
  lastTranscript,
  lastFeedback,
  errorMessage,
  voiceReplyEnabled,
  isDictatingToPrompt,
  onToggleListening,
  onToggleVoiceReply,
  onRunCommand,
  onClose,
}) => {
  const [commandInput, setCommandInput] = useState('');

  if (!isOpen) return null;

  const submitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed) return;
    onRunCommand(trimmed);
    setCommandInput('');
  };

  return (
    <div id="voice-command-bar" className="voice-command-bar" role="region" aria-label="Voice walkdown control">
      <div className="voice-bar-main">
        <button
          id="btn-voice-mic-main"
          type="button"
          className={`voice-mic-btn ${isListening ? 'listening' : ''}`}
          onClick={onToggleListening}
          title={isListening ? 'Pause microphone' : 'Start hands-free voice listening'}
        >
          {isListening ? <Mic size={15} /> : <MicOff size={15} />}
          <span>{isListening ? 'Listening' : 'Start Mic'}</span>
        </button>

        <form className="voice-input-form" onSubmit={submitCommand}>
          <input
            id="input-voice-command"
            type="text"
            className="voice-cmd-input"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder={
              isDictatingToPrompt
                ? 'Dictating into active note prompt… say "save" or type here'
                : interimTranscript
                  ? `Hearing: "${interimTranscript}"`
                  : 'Speak a command or type here (e.g. "Verify XV-101", "Log punch on PT-102, gauge broken")'
            }
          />
          <button
            id="btn-run-voice-command"
            type="submit"
            className="btn btn-sm btn-primary"
            disabled={!commandInput.trim()}
            title="Run voice command"
          >
            <CornerDownLeft size={13} />
            Run
          </button>
        </form>

        <button
          id="btn-toggle-voice-reply"
          type="button"
          className="btn btn-subtle btn-icon btn-sm"
          onClick={onToggleVoiceReply}
          title={voiceReplyEnabled ? 'Mute spoken confirmations' : 'Enable spoken confirmations'}
        >
          {voiceReplyEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>

        <button
          id="btn-close-voice-bar"
          type="button"
          className="btn btn-subtle btn-icon btn-sm"
          onClick={onClose}
          title="Collapse voice bar"
        >
          <X size={14} />
        </button>
      </div>

      <div className="voice-bar-sub">
        <div className="voice-status-line">
          {errorMessage ? (
            <span className="voice-error">{errorMessage}</span>
          ) : interimTranscript ? (
            <span className="voice-interim">Hearing: &ldquo;{interimTranscript}&rdquo;</span>
          ) : lastFeedback ? (
            <span className="voice-feedback">
              {lastTranscript && <strong>&ldquo;{lastTranscript}&rdquo; → </strong>}
              {lastFeedback}
            </span>
          ) : (
            <span className="voice-hint">
              {isSupported
                ? 'Hands-free ready: click Start Mic, or click any pipe on the P&ID to verify it.'
                : 'Browser mic API unavailable — type or click quick commands below.'}
            </span>
          )}
        </div>

        <div className="voice-quick-chips">
          {QUICK_EXAMPLES.map((cmd) => (
            <button
              key={cmd}
              type="button"
              className="voice-example-chip"
              onClick={() => onRunCommand(cmd)}
              title={`Run "${cmd}"`}
            >
              {cmd}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
