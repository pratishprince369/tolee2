'use client';

import { VoiceCompanionMode, VoicePriorityConfig, SpokenNotification } from './voiceTypes';

// Pre-load Web Speech Synthesis voices globally
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  try {
    window.speechSynthesis.getVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = () => {
        try { window.speechSynthesis.getVoices(); } catch (e) {}
      };
    }
  } catch (e) {}
}

/**
 * Mobile Audio Unlocker:
 * Bypasses iOS Safari & Android Chrome Web Audio & SpeechSynthesis Autoplay restrictions
 * by triggering a silent audio buffer on any user touch/click gesture.
 */
export function unlockMobileAudio() {
  if (typeof window === 'undefined') return;
  
  // 1. Unlock Web SpeechSynthesis
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.resume();
      const unlockUtterance = new SpeechSynthesisUtterance('');
      unlockUtterance.volume = 0.01;
      unlockUtterance.rate = 10;
      window.speechSynthesis.speak(unlockUtterance);
    } catch (e) {
      console.warn('Audio unlock notice:', e);
    }
  }

  // 2. Create/Unlock persistent Web Audio Context & Dummy Audio Node
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      if (!(window as any)._toleeAudioCtx) {
        (window as any)._toleeAudioCtx = new AudioCtx();
      }
      const ctx = (window as any)._toleeAudioCtx;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    }
  } catch (e) {}

  // 3. Create persistent HTML5 Audio element to keep mobile audio channel unlocked
  try {
    if (!(window as any)._toleeUnlockedAudioElem) {
      const audio = new Audio();
      audio.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      (window as any)._toleeUnlockedAudioElem = audio;
    }
    const elem = (window as any)._toleeUnlockedAudioElem;
    elem.play().catch(() => {});
  } catch (e) {}
}

export class VoiceCompanionEngine {
  private recognition: any = null;
  private mode: VoiceCompanionMode = 'OFF';
  private priorityConfig: VoicePriorityConfig;
  private isListening: boolean = false;
  private isSpeaking: boolean = false;
  private wakeWordDetected: boolean = true;
  private lastProcessedTranscript: string = '';
  private silenceTimer: any = null;
  private currentSpokenText: string = '';
  
  private onWakeWordCallback?: () => void;
  private onCommandCallback?: (transcript: string) => void;
  private onInterimCallback?: (text: string) => void;
  private onStatusChangeCallback?: (isListening: boolean, isSpeaking: boolean, wakeWord: boolean) => void;

  constructor(initialMode: VoiceCompanionMode = 'OFF') {
    this.mode = initialMode;
    this.priorityConfig = {
      highPriority: { alarms: true, meetings: true, emergencyAlerts: true, crmUrgentFollowups: true },
      mediumPriority: { messages: true, comments: true, crmLeads: true },
      lowPriority: { likes: false, followers: false, dailyAnalytics: true }
    };

    this.initRecognition();
  }

  private initRecognition() {
    if (typeof window === 'undefined') return;
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    try {
      if (this.recognition) {
        this.recognition.onresult = null;
        this.recognition.onend = null;
        this.recognition.onerror = null;
      }
    } catch (e) {}

    try {
      this.recognition = new SpeechRecognition();
      const isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
      
      // Continuous mode causes silent drops on Mobile Safari/Chrome; setting continuous=false on mobile is 100x more reliable
      this.recognition.continuous = !isMobile;
      this.recognition.interimResults = true;
      this.recognition.maxAlternatives = 1;
      const savedLang = localStorage.getItem('tolee_native_lang') || 'hi-IN';
      this.recognition.lang = savedLang;
      this.setupRecognitionListeners();
    } catch (err) {
      console.warn('SpeechRecognition init error:', err);
    }
  }

  public setMode(newMode: VoiceCompanionMode) {
    this.mode = newMode;
    if (newMode === 'OFF' || newMode === 'SILENT' || newMode === 'MEETING') {
      this.stopListening();
    } else if (newMode === 'ALWAYS_LISTENING' || newMode === 'DRIVING') {
      this.wakeWordDetected = true;
      this.startListening();
    }
  }

  public setPriorityConfig(config: VoicePriorityConfig) {
    this.priorityConfig = config;
  }

  public onWakeWord(cb: () => void) {
    this.onWakeWordCallback = cb;
  }

  public onCommand(cb: (transcript: string) => void) {
    this.onCommandCallback = cb;
  }

  public onInterim(cb: (text: string) => void) {
    this.onInterimCallback = cb;
  }

  public onStatusChange(cb: (isListening: boolean, isSpeaking: boolean, wakeWord: boolean) => void) {
    this.onStatusChangeCallback = cb;
  }

  public startListening() {
    if (this.isListening || this.isSpeaking) return;

    if (!this.recognition) {
      this.initRecognition();
    }

    unlockMobileAudio();

    try {
      const savedLang = typeof window !== 'undefined' ? (localStorage.getItem('tolee_native_lang') || 'hi-IN') : 'hi-IN';
      if (this.recognition) {
        this.recognition.lang = savedLang;
        this.recognition.start();
        this.isListening = true;
        this.notifyStatus();
      }
    } catch (e: any) {
      console.warn('Voice Engine listening notice, re-initializing:', e);
      this.isListening = false;
      this.initRecognition();
      try {
        if (this.recognition) {
          this.recognition.start();
          this.isListening = true;
          this.notifyStatus();
        }
      } catch (err2) {
        console.warn('Voice Engine start failed:', err2);
      }
    }
  }

  public stopListening() {
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    if (!this.recognition) return;
    try {
      this.recognition.stop();
      this.isListening = false;
      this.notifyStatus();
    } catch (e) {
      console.warn('Voice Engine stop listening notice:', e);
    }
  }

  /**
   * Legacy VoiceCompanion speech output removed (P0 double-voice fix).
   * All AI reply speech now routes exclusively through useVoiceChat.speakManagerReply.
   */
  public speak(_text: string, _langCode: string = 'hi-IN', onEnd?: () => void) {
    this.cancelSpeech();
    if (onEnd) onEnd();
  }

  /**
   * 🛑 Instant Barge-In / Interruption Handler
   * Immediately stops AI speech output when user starts speaking or issues interrupt command.
   */
  public cancelSpeech() {
    if (typeof window === 'undefined') return;

    // 1. Cancel Web SpeechSynthesis
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }

    // 2. Stop native Android bridge speech if active
    try {
      const nativeBridge = (window as any).ToleeNative || (window as any).AndroidBridge;
      if (nativeBridge && typeof nativeBridge.stopSpeech === 'function') {
        nativeBridge.stopSpeech();
      }
    } catch (e) {}

    // 3. Stop HTML5 Audio elements if active
    try {
      const elem = (window as any)._toleeUnlockedAudioElem;
      if (elem) {
        elem.pause();
        elem.currentTime = 0;
      }
    } catch (e) {}

    this.isSpeaking = false;
    this.notifyStatus();
  }

  public speakNotification(notification: SpokenNotification) {
    if (notification.priority === 'low' && !this.priorityConfig.lowPriority.dailyAnalytics) return;
    if (notification.priority === 'medium' && !this.priorityConfig.mediumPriority.messages) return;

    this.speak(notification.conversationalText);
  }

  private setupRecognitionListeners() {
    if (!this.recognition) return;

    this.recognition.onresult = (event: any) => {
      let interim = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }

      const activeText = (finalTranscript || interim).trim();
      const lowerActive = activeText.toLowerCase();

      // 🛑 Instant Barge-In Detection: Stop AI speech if user interrupts or says "stop/ruk jao"
      if (this.isSpeaking) {
        const isInterruptCommand = 
          lowerActive.includes('stop') || 
          lowerActive.includes('ruk') || 
          lowerActive.includes('wait') || 
          lowerActive.includes('roko') || 
          lowerActive.includes('chup') || 
          lowerActive.includes('pause') ||
          activeText.length > 3;

        if (isInterruptCommand) {
          console.log('🛑 Instant Barge-In Triggered! Stopping AI speech output...');
          this.cancelSpeech();
        } else {
          return;
        }
      }

      if (!activeText) return;

      this.currentSpokenText = activeText;

      // Update HUD in real-time with what the mic is hearing
      if (this.onInterimCallback) {
        this.onInterimCallback(activeText);
      }

      if (activeText.toLowerCase().includes('tolee') || activeText.toLowerCase().includes('hey tolee')) {
        this.wakeWordDetected = true;
        this.notifyStatus();
        if (this.onWakeWordCallback) this.onWakeWordCallback();
      }

      // Debounce user silence (800ms after user finishes speaking phrase)
      if (this.silenceTimer) clearTimeout(this.silenceTimer);

      this.silenceTimer = setTimeout(() => {
        const textToProcess = this.currentSpokenText.trim();
        if (textToProcess.length > 1 && textToProcess !== this.lastProcessedTranscript) {
          this.lastProcessedTranscript = textToProcess;
          this.currentSpokenText = '';

          if (this.onCommandCallback) {
            this.onCommandCallback(textToProcess);
          }

          // Reset duplicate prevention cache after 3s
          setTimeout(() => {
            if (this.lastProcessedTranscript === textToProcess) {
              this.lastProcessedTranscript = '';
            }
          }, 3000);
        }
      }, 800);
    };

    const isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

    this.recognition.onend = () => {
      this.isListening = false;
      this.notifyStatus();
      if (!isMobile && (this.mode === 'ALWAYS_LISTENING' || this.mode === 'DRIVING') && !this.isSpeaking) {
        setTimeout(() => this.startListening(), 400);
      }
    };

    this.recognition.onerror = (err: any) => {
      console.warn('SpeechRecognition error notice:', err);
      this.isListening = false;
      this.notifyStatus();
      if (!isMobile && (this.mode === 'ALWAYS_LISTENING' || this.mode === 'DRIVING') && !this.isSpeaking) {
        setTimeout(() => this.startListening(), 800);
      }
    };
  }

  private notifyStatus() {
    if (this.onStatusChangeCallback) {
      this.onStatusChangeCallback(this.isListening, this.isSpeaking, this.wakeWordDetected);
    }
  }
}
