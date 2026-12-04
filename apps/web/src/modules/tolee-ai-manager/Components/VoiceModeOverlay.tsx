'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Plus, Send, Volume2, VolumeX, X } from 'lucide-react';
import { AIMessageRenderer } from './AIMessageRenderer';

export interface VoiceOverlayMessage {
  id: string;
  sender: string;
  text: string;
  isAI: boolean;
  time: string;
  interactiveAction?: {
    type: string;
    label: string;
    payload: any;
  };
}

interface VoiceModeOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  messages: VoiceOverlayMessage[];
  isThinking: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  isSpeakerMuted: boolean;
  onToggleSpeakerMute: () => void;
  partialTranscript: string;
  voiceNotice: string | null;
  onDismissNotice: () => void;
  onStartListening: () => void;
  onStopListening: () => void;
  onSendTypedMessage: (text: string) => void;
  musicState?: { song: any | null; isPlaying: boolean; isPaused: boolean; currentTime: number };
  onMusicControl?: (cmd: 'pause' | 'resume' | 'stop') => void;
}

export function VoiceModeOverlay({
  isOpen,
  onClose,
  messages,
  isThinking,
  isListening,
  isSpeaking,
  isSpeakerMuted,
  onToggleSpeakerMute,
  partialTranscript,
  voiceNotice,
  onDismissNotice,
  onStartListening,
  onStopListening,
  onSendTypedMessage,
  musicState,
  onMusicControl,
}: VoiceModeOverlayProps) {
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isTypingOpen, setIsTypingOpen] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [isOpen, messages.length, partialTranscript]);

  // Real microphone audio-level analyser for the orb
  useEffect(() => {
    if (!isOpen || isMicMuted) {
      setAudioLevel(0);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      return;
    }

    let cancelled = false;
    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (cancelled) return;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length / 255;
          setAudioLevel(avg);
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      })
      .catch(() => {
        setAudioLevel(0);
      });

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [isOpen, isMicMuted]);

  if (!isOpen) return null;

  const orbScale = isSpeaking
    ? 1.08 + Math.sin(Date.now() / 160) * 0.04
    : isListening
      ? 1 + Math.min(0.28, audioLevel * 0.75)
      : 1;

  const stateLabel = isThinking
    ? 'Soch raha hoon…'
    : isSpeaking
      ? 'Bol raha hoon… (bol kar interrupt karein)'
      : isMicMuted
        ? 'Mic muted'
        : isListening
          ? 'Sun raha hoon…'
          : 'Ready — boliye';

  const handleToggleMicMute = () => {
    if (isMicMuted) {
      setIsMicMuted(false);
      onStartListening();
    } else {
      setIsMicMuted(true);
      onStopListening();
    }
  };

  const handleSubmitTyped = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = typedText.trim();
    if (!clean) return;
    setTypedText('');
    onSendTypedMessage(clean);
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/95 backdrop-blur-xl text-white flex flex-col">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-xs sm:text-sm font-bold tracking-wide text-zinc-200">
            Tolee AI Voice Mode
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSpeakerMute}
            title={isSpeakerMuted ? 'Unmute AI voice' : 'Mute AI voice'}
            className={`p-2 rounded-full border transition-colors ${
              isSpeakerMuted
                ? 'border-white/15 text-zinc-400 hover:text-white'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {isSpeakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice mode"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Transcript Feed (Synced with main chat) */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-3 max-w-2xl w-full mx-auto">
        {messages.slice(-16).map((m) => (
          <div key={m.id} className={`flex ${m.isAI ? 'justify-start' : 'justify-end'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                m.isAI
                  ? 'bg-zinc-900/90 border border-white/10 text-zinc-100'
                  : 'bg-white text-zinc-950 font-medium'
              }`}
            >
              {m.isAI ? <AIMessageRenderer content={m.text} /> : <span>{m.text}</span>}
              {m.interactiveAction?.type === 'MUSIC_PLAYER' && m.interactiveAction.payload?.song && (
                <div className="mt-2 p-2.5 rounded-xl bg-teal-950/90 border border-teal-500/30 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-teal-300">
                      {musicState?.isPlaying ? 'Now Playing • Tolee Songs' : musicState?.isPaused ? 'Paused • Tolee Songs' : 'Tolee Songs'}
                    </div>
                    <div className="text-xs font-bold truncate">{m.interactiveAction.payload.song.title}</div>
                  </div>
                  {onMusicControl && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onMusicControl(musicState?.isPlaying ? 'pause' : 'resume')}
                        className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold"
                      >
                        {musicState?.isPlaying ? 'Pause' : 'Play'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onMusicControl('stop')}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-[11px] font-bold"
                      >
                        Stop
                      </button>
                    </div>
                  )}
                </div>
              )}
              <div className={`text-[10px] mt-1 ${m.isAI ? 'text-zinc-500' : 'text-zinc-500'}`}>
                {m.time}
              </div>
            </div>
          </div>
        ))}

        {partialTranscript && (
          <div className="flex justify-end">
            <div className="max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm bg-white/20 text-zinc-100 italic">
              {partialTranscript}…
            </div>
          </div>
        )}

        {voiceNotice && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-3.5 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
            <span>{voiceNotice}</span>
            <button type="button" onClick={onDismissNotice} className="text-[10px] underline shrink-0">
              OK
            </button>
          </div>
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Center-Bottom Audio-Reactive Orb */}
      <div className="flex flex-col items-center justify-center py-4 select-none">
        <div className="relative flex items-center justify-center">
          <div
            className={`w-28 h-28 sm:w-32 sm:h-32 rounded-full transition-transform duration-100 flex items-center justify-center shadow-[0_0_60px_rgba(255,255,255,0.28)] ${
              isThinking
                ? 'bg-gradient-to-tr from-sky-300 via-white to-indigo-300 animate-spin'
                : isSpeaking
                  ? 'bg-gradient-to-tr from-emerald-200 via-white to-teal-200'
                  : isMicMuted
                    ? 'bg-zinc-700'
                    : 'bg-gradient-to-tr from-white via-zinc-100 to-sky-200'
            }`}
            style={{ transform: `scale(${orbScale})` }}
          >
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-white/70 blur-sm" />
          </div>
        </div>
        <p className="mt-3 text-xs sm:text-sm font-medium text-zinc-300">{stateLabel}</p>
      </div>

      {/* ChatGPT-style Bottom Bar: + | Type | Mic Mute | X */}
      <div className="px-4 sm:px-6 pb-6 pt-2 max-w-xl w-full mx-auto">
        {isTypingOpen ? (
          <form onSubmit={handleSubmitTyped} className="flex items-center gap-2 bg-zinc-900 border border-white/15 rounded-full px-3 py-1.5">
            <input
              type="text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder="Voice mode me type karein…"
              autoFocus
              className="flex-1 bg-transparent text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none px-2"
            />
            <button
              type="submit"
              disabled={!typedText.trim()}
              className="p-2 rounded-full bg-white text-zinc-950 disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsTypingOpen(false)}
              className="p-2 rounded-full text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-3 bg-zinc-900/90 border border-white/10 rounded-full px-3 py-2">
            <button
              type="button"
              onClick={() => setIsTypingOpen(true)}
              title="Quick command / type"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsTypingOpen(true)}
              className="flex-1 h-10 rounded-full bg-white/5 hover:bg-white/10 text-left px-4 text-xs sm:text-sm text-zinc-400 transition-colors"
            >
              Type
            </button>

            <button
              type="button"
              onClick={handleToggleMicMute}
              title={isMicMuted ? 'Unmute mic' : 'Mute mic'}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                isMicMuted ? 'bg-rose-500 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Exit voice mode"
              className="w-10 h-10 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
