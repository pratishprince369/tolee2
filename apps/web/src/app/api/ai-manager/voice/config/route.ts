import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id || null;

  const enabled = process.env.VOICE_CHAT_ENABLED === 'true';
  const livekitUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL?.trim() || null;
  const hasLivekitKeys = Boolean(process.env.LIVEKIT_API_KEY?.trim() && process.env.LIVEKIT_API_SECRET?.trim());

  return NextResponse.json(
    {
      success: true,
      enabled,
      userId,
      livekitConfigured: Boolean(livekitUrl && hasLivekitKeys),
      livekitUrl,
      pipeline: {
        vad: 'silero-vad',
        stt: process.env.VOICE_STT_MODEL || 'whisper-turbo',
        tts: process.env.VOICE_TTS_MODEL || 'BH-Builds/goonj-1-82M',
      },
    },
    { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
  );
}
