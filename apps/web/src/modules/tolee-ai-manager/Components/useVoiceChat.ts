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
  const speakCallIdRef = useRef(0);
  const lastSpokenRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const recognitionInstanceIdRef = useRef(0);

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
    speakCallIdRef.current += 1;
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

  /**
   * SINGLE central speak function for ALL AI Manager replies.
   * Uses ONLY the latest voice (`hi-IN` / `en-IN` Web SpeechSynthesis; future Kokoro Goonj-1-82M).
   * Never falls back to any legacy voice or <audio> TTS.
   */
  const speakManagerReply = useCallback(
    (rawText: string) => {
      if (!voiceEnabled || isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const clean = String(rawText || '')
        .replace(/[*_`#>]/g, ' ')
        .replace(/https?:\/\/\S+/g, 'link')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean) return;

      // Dedup guard: prevent double-speak of the same reply within 600ms
      const now = Date.now();
      if (lastSpokenRef.current.text === clean && now - lastSpokenRef.current.at < 600) {
        return;
      }
      lastSpokenRef.current = { text: clean, at: now };

      try {
        // Cancel any in-progress speech before starting the single voice
        window.speechSynthesis.cancel();
        const callId = ++speakCallIdRef.current;

        const utter = new SpeechSynthesisUtterance(clean);
        const voices = window.speechSynthesis.getVoices();
        const selectedVoice =
          voices.find((v) => /hi[-_]?IN/i.test(v.lang)) || voices.find((v) => /en[-_]?IN/i.test(v.lang));
        if (selectedVoice) utter.voice = selectedVoice;
        utter.lang = selectedVoice?.lang || 'hi-IN';
        utter.rate = 1.03;

        console.info('[VOICE_SPEAK]', {
          count: 1,
          callId,
          voice: selectedVoice?.name || utter.lang,
        });

        utter.onstart = () => {
          if (speakCallIdRef.current === callId) setIsSpeaking(true);
        };
        utter.onend = () => {
          if (speakCallIdRef.current === callId) setIsSpeaking(false);
        };
        utter.onerror = () => {
          // Never fall back to any old voice — stay silent text-only
          if (speakCallIdRef.current === callId) setIsSpeaking(false);
        };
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
      // Graceful fallback
    }
  }, [livekitConfigured]);

  const stopListening = useCallback(() => {
    handsFreeActiveRef.current = false;
    recognitionInstanceIdRef.current += 1;
    try {
      recognitionRef.current?.abort?.();
      recognitionRef.current?.stop?.();
    } catch {}
    recognitionRef.current = null;
    setIsListening(false);
  }, []);

  const startListening = useCallback(
    async (modeOverride?: VoiceMode) => {
      if (!voiceEnabled) return;
      const activeMode = modeOverride || voiceMode;

      // Stop any previous SpeechRecognition instance so two listeners can never run at once
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort?.();
          recognitionRef.current.stop?.();
        } catch {}
        recognitionRef.current = null;
      }

      // Interrupt manager speech immediately (<500ms) when user starts speaking
      stopSpeaking();
      setVoiceNotice(null);

      if (typeof window === 'undefined' || (!('SpeechRecognition' in window) && !('webkitSpeechRecognition' in window))) {
        setVoiceNotice('Voice input is browser me supported nahi hai — type karke bolo.');
        return;
      }

      ensureLiveKitRoom().catch(() => {});

      const instanceId = ++recognitionInstanceIdRef.current;
      const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const rec = new SpeechRec();
      rec.lang = 'hi-IN';
      rec.interimResults = true;
      rec.continuous = activeMode === 'hands-free';
      handsFreeActiveRef.current = activeMode === 'hands-free';
      finalBufferRef.current = '';

      rec.onstart = () => {
        if (recognitionInstanceIdRef.current !== instanceId) return;
        setIsListening(true);
        setPartialTranscript('');
      };

      rec.onresult = (event: any) => {
        if (recognitionInstanceIdRef.current !== instanceId) return;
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
        if (recognitionInstanceIdRef.current !== instanceId) return;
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
        if (recognitionInstanceIdRef.current !== instanceId) return;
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
            if (handsFreeActiveRef.current && recognitionInstanceIdRef.current === instanceId) {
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
      recognitionInstanceIdRef.current += 1;
      try {
        recognitionRef.current?.abort?.();
        recognitionRef.current?.stop?.();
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
    speakManagerReply,
    speakReply: speakManagerReply,
    stopSpeaking,
  };
}
