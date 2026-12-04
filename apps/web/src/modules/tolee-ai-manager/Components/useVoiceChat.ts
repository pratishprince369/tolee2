'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceMode = 'push-to-talk' | 'hands-free';

interface UseVoiceChatOptions {
  onTranscriptCommit: (transcript: string) => void;
}

export function useVoiceChat({ onTranscriptCommit }: UseVoiceChatOptions) {
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [livekitConfigured, setLivekitConfigured] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('push-to-talk');
  const [isMuted, setIsMuted] = useState(false);
  const [partialTranscript, setPartialTranscript] = useState('');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const roomRef = useRef<any>(null);
  const handsFreeActiveRef = useRef(false);
  const finalBufferRef = useRef('');

  useEffect(() => {
    try {
      const savedMute = localStorage.getItem('tolee_ai_voice_muted');
      if (savedMute === 'true') setIsMuted(true);
    } catch {}

    fetch('/api/ai-manager/voice/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.enabled) {
          setVoiceEnabled(true);
          setLivekitConfigured(Boolean(d.livekitConfigured));
        }
      })
      .catch(() => {});
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setIsSpeaking(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('tolee_ai_voice_muted', String(next));
      } catch {}
      if (next) stopSpeaking();
      return next;
    });
  }, [stopSpeaking]);

  const speakReply = useCallback(
    (rawText: string) => {
      if (!voiceEnabled || isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const clean = String(rawText || '')
        .replace(/[*_`#>]/g, ' ')
        .replace(/https?:\/\/\S+/g, 'link')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean) return;

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(clean);
        const voices = window.speechSynthesis.getVoices();
        const hiVoice = voices.find((v) => /hi[-_]?IN/i.test(v.lang)) || voices.find((v) => /en[-_]?IN/i.test(v.lang));
        if (hiVoice) utter.voice = hiVoice;
        utter.lang = hiVoice?.lang || 'hi-IN';
        utter.rate = 1.03;
        utter.onstart = () => setIsSpeaking(true);
        utter.onend = () => setIsSpeaking(false);
        utter.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utter);
      } catch {
        setIsSpeaking(false);
      }
    },
    [voiceEnabled, isMuted]
  );

  const ensureLiveKitRoom = useCallback(async () => {
    if (!livekitConfigured || roomRef.current) return;
    try {
      const res = await fetch('/api/ai-manager/voice/token', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!data?.success || data.mode !== 'livekit' || !data.token || !data.livekitUrl) return;
      const { Room } = await import('livekit-client');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      await room.connect(data.livekitUrl, data.token);
      roomRef.current = room;
    } catch {
      // Graceful fallback to browser speech pipeline
    }
  }, [livekitConfigured]);

  const stopListening = useCallback(() => {
    handsFreeActiveRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {}
    setIsListening(false);
  }, []);

  const startListening = useCallback(
    async (modeOverride?: VoiceMode) => {
      if (!voiceEnabled) return;
      const activeMode = modeOverride || voiceMode;

      // Interrupt manager speech immediately (<500ms) when user starts speaking
      stopSpeaking();
      setVoiceNotice(null);

      if (typeof window === 'undefined' || (!('SpeechRecognition' in window) && !('webkitSpeechRecognition' in window))) {
        setVoiceNotice('Voice input is browser me supported nahi hai — type karke bolo.');
        return;
      }

      ensureLiveKitRoom().catch(() => {});

      const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const rec = new SpeechRec();
      rec.lang = 'hi-IN';
      rec.interimResults = true;
      rec.continuous = activeMode === 'hands-free';
      handsFreeActiveRef.current = activeMode === 'hands-free';
      finalBufferRef.current = '';

      rec.onstart = () => {
        setIsListening(true);
        setPartialTranscript('');
      };

      rec.onresult = (event: any) => {
        // Interruption safety: cancel TTS on first speech frame
        stopSpeaking();
        let interim = '';
        let committed = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            committed += piece + ' ';
          } else {
            interim += piece;
          }
        }
        if (committed.trim()) {
          finalBufferRef.current = `${finalBufferRef.current} ${committed}`.trim();
          if (activeMode === 'hands-free') {
            const toSend = finalBufferRef.current;
            finalBufferRef.current = '';
            setPartialTranscript('');
            onTranscriptCommit(toSend);
          } else {
            setPartialTranscript(finalBufferRef.current);
          }
        } else if (interim) {
          setPartialTranscript(`${finalBufferRef.current} ${interim}`.trim());
        }
      };

      rec.onerror = (err: any) => {
        const code = String(err?.error || '');
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceNotice('Mic permission denied hai. Browser address bar ke lock icon se Microphone Allow karein — tab tak aap type karke baat kar sakte hain.');
          handsFreeActiveRef.current = false;
        } else if (code !== 'no-speech' && code !== 'aborted') {
          setVoiceNotice('Voice abhi unavailable hai, type karke bolo.');
        }
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
        const pending = finalBufferRef.current.trim();
        if (pending) {
          finalBufferRef.current = '';
          setPartialTranscript('');
          onTranscriptCommit(pending);
        } else {
          setPartialTranscript('');
        }
        if (handsFreeActiveRef.current) {
          setTimeout(() => {
            if (handsFreeActiveRef.current) {
              try {
                rec.start();
              } catch {}
            }
          }, 250);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        setIsListening(false);
      }
    },
    [voiceEnabled, voiceMode, stopSpeaking, ensureLiveKitRoom, onTranscriptCommit]
  );

  useEffect(() => {
    return () => {
      handsFreeActiveRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {}
      try {
        roomRef.current?.disconnect();
      } catch {}
      stopSpeaking();
    };
  }, [stopSpeaking]);

  return {
    voiceEnabled,
    livekitConfigured,
    isListening,
    isSpeaking,
    voiceMode,
    setVoiceMode,
    isMuted,
    toggleMute,
    partialTranscript,
    voiceNotice,
    setVoiceNotice,
    startListening,
    stopListening,
    speakReply,
    stopSpeaking,
  };
}
