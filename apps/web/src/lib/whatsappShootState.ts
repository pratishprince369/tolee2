/**
 * WhatsApp Shoot State Machine (client + testable helper).
 *
 * States:
 * - IDLE: no active shoot
 * - COLLECT: waiting for shoot recipients or message template
 * - PARKED: user switched topics (e.g. "check whats app conversation", "gana play karo", "hello");
 *           shoot context is preserved so user can resume later without hijacking unrelated messages
 * - PREVIEW: waiting for "Haan, bhejo" or cancel on AI Rewrite preview
 */

export type ShootFlowStep = 'IDLE' | 'COLLECT' | 'PARKED' | 'PREVIEW';

export interface ShootFlowState {
  step: ShootFlowStep;
  messageText?: string;
  recipients?: Array<{ name: string; phone: string }>;
  lastRecipients?: Array<{ name: string; phone: string }>;
  aiRewrite: boolean;
}

export function isExplicitShootCancel(text: string): boolean {
  const t = (text || '').trim();
  return /^(cancel(\s*karo)?|shoot\s*cancel(\s*karo)?|cancel\s*shoot|chhodo|nahi|no|na|mat\s*bhejo|ruko|band\s*karo)\b/i.test(t) ||
    /\b(shoot\s+cancel\s+karo|cancel\s+kar\s+do\s+shoot)\b/i.test(t);
}

export function isShootResumeIntent(text: string): boolean {
  const t = (text || '').trim();
  return /\b(shoot\s*(?:continue|resume|wapas)|continue\s*shoot|wapas\s*shoot|resume\s*shoot|pichhli\s*baar\s*wali\s*list)\b/i.test(t);
}

/**
 * Determines whether a user message during COLLECT should stay inside the shoot flow
 * or PARK the shoot so the normal AI Manager / read tools handle the message.
 */
export function isShootCollectInput(params: {
  text: string;
  hasParsedNumbers: boolean;
  hasSavedRecipients: boolean;
  hasLastRecipients: boolean;
}): boolean {
  const t = (params.text || '').trim();
  if (!t) return false;

  // Explicit unrelated / read / song / greeting queries MUST NEVER be hijacked by shoot
  const isUnrelatedOrReadQuery =
    /\b(whats\s*app|wa)\b.*\b(conversation|conversations|chat|chats|inbox|kisne|kiska|kisaka|last|unread|naya|aaya|check|padho|dikhao|status|qr|connect)\b/i.test(t) ||
    /\b(check\s+(?:my\s+)?whats\s*app|last\s+kis(?:a)?ka\s+msg|koi\s+naya\s+msg|ke\s+chat\s+me)\b/i.test(t) ||
    /\b(gana|gaana|song|music|play\s+song|tere\s+naam|remind|reminder|calendar|search|news|hello|hi|hey|kaise\s+ho)\b/i.test(t);

  if (isUnrelatedOrReadQuery) return false;

  if (params.hasParsedNumbers) return true;
  if (params.hasLastRecipients && /\b(pichhli|last\s+list|previous|use\s+karo|wahi|haan|yes)\b/i.test(t)) return true;
  if (/\b(ai\s*rewrite\s*(?:on|off)|rewrite\s*(?:on|off))\b/i.test(t)) return true;

  // Only treat free text as the shoot message template when recipients are already collected
  if (params.hasSavedRecipients && t.length >= 4) return true;

  return false;
}
