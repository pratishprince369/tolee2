'use client';
import { SessionProvider } from 'next-auth/react';
import { UploadProvider } from './UploadContext';
import { MusicPlayerProvider } from '@/context/MusicPlayerContext';
import { GlobalMusicPlayer } from './GlobalMusicPlayer';
import { LanguageProvider } from './LanguageProvider';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <LanguageProvider>
        <UploadProvider>
          <MusicPlayerProvider>
            {children}
            <GlobalMusicPlayer />
          </MusicPlayerProvider>
        </UploadProvider>
      </LanguageProvider>
    </SessionProvider>
  );
}
