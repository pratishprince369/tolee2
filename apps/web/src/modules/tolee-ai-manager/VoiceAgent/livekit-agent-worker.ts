/**
 * Tolee AI Manager — LiveKit Agents Voice Worker (Node.js / @livekit/agents compatible)
 *
 * Pipeline:
 * - VAD: snakers4/silero-vad (<1ms/30ms frame)
 * - STT: openai/whisper (whisper-turbo; upgrade path: PolyWhisper ONNX)
 * - LLM + Tools: Tolee /api/ai-manager/stream (NVIDIA NIM Super VL 120B / Lightning 30B / Kimi K3.1 Pro)
 * - TTS: hexgrad/kokoro (BH-Builds/goonj-1-82M Hinglish/Hindi persona; fallback: OHF-Voice/piper1-gpl)
 *
 * Privacy: No raw audio is persisted. Only transcribed user/assistant text is stored in the unified chat store.
 */

export interface VoiceWorkerConfig {
  livekitUrl: string;
  livekitApiKey: string;
  livekitApiSecret: string;
  aiBaseUrl: string;
  sttModel: string;
  ttsModel: string;
  ttsVoice: string;
  vadModel: string;
}

export function getVoiceWorkerConfig(): VoiceWorkerConfig {
  return {
    livekitUrl: process.env.NEXT_PUBLIC_LIVEKIT_URL || '',
    livekitApiKey: process.env.LIVEKIT_API_KEY || '',
    livekitApiSecret: process.env.LIVEKIT_API_SECRET || '',
    aiBaseUrl: process.env.AI_API_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    sttModel: process.env.VOICE_STT_MODEL || 'whisper-turbo',
    ttsModel: process.env.VOICE_TTS_MODEL || 'BH-Builds/goonj-1-82M',
    ttsVoice: process.env.VOICE_TTS_PERSONA || 'goonj_hi_hinglish_f1',
    vadModel: 'silero-vad',
  };
}

/**
 * Forward a finalized STT transcript to Tolee's unified AI Manager stream endpoint
 * so voice commands execute the exact same WhatsApp / Songs / CRM / Reminder tools as text.
 */
export async function executeVoiceTurnOnTolee(params: {
  appOrigin: string;
  cookieHeader: string;
  transcript: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{ text: string; interactiveAction?: any }> {
  const res = await fetch(`${params.appOrigin.replace(/\/+$/, '')}/api/ai-manager/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(params.cookieHeader ? { Cookie: params.cookieHeader } : {}),
    },
    body: JSON.stringify({
      message: params.transcript,
      history: params.history,
      inputMode: 'voice',
    }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`Tolee stream error: HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let interactiveAction: any = undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const evt = JSON.parse(line.slice(6));
      if (evt.type === 'TOKEN' && evt.text) fullText += evt.text;
      if (evt.type === 'DONE') interactiveAction = evt.interactiveAction;
    }
  }

  return { text: fullText, interactiveAction };
}
