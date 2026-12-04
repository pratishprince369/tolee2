import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { AccessToken } from 'livekit-server-sdk';
import { authOptions } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    if (process.env.VOICE_CHAT_ENABLED !== 'true') {
      return NextResponse.json({ success: false, enabled: false, error: 'Voice chat is disabled' }, { status: 403 });
    }

    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const livekitUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL?.trim();
    const apiKey = process.env.LIVEKIT_API_KEY?.trim();
    const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();

    if (!livekitUrl || !apiKey || !apiSecret) {
      return NextResponse.json({
        success: true,
        mode: 'browser-fallback',
        room: `ai_manager_${userId}`,
        token: null,
        livekitUrl: null,
      });
    }

    const roomName = `ai_manager_${userId}`;
    const at = new AccessToken(apiKey, apiSecret, {
      identity: userId,
      name: session.user?.name || 'Tolee User',
    });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await at.toJwt();
    return NextResponse.json({
      success: true,
      mode: 'livekit',
      room: roomName,
      token,
      livekitUrl,
    });
  } catch (err: any) {
    console.error('[POST /api/ai-manager/voice/token]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to create voice token' }, { status: 500 });
  }
}
