/**
 * RULE 1.6 — Anti-Lie Guardrail
 *
 * Blocks any factual operational claim (WhatsApp connected/disconnected, message sent,
 * song played/stopped, reminder set) if NO tool call ran in the same turn.
 */

const FACTUAL_CLAIM_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  {
    name: 'whatsapp_connection_claim',
    regex: /\b(whatsapp\s+(?:abhi\s+|is\s+)?(?:connected|disconnected)|(?:haan|yes|nahi),?\s*whatsapp\s+(?:connected|connect)|connected\s+(?:hai|as)\b|connect\s+hai\s+mere\s+saath)\b/i,
  },
  {
    name: 'whatsapp_send_claim',
    regex: /\b(message\s+(?:sent|bhej\s+diya|deliver\s+ho\s+gaya)|dobara\s+message\s+bhej\s+diya|shoot\s+(?:sent|completed|started|bhej\s+diya)|post\s+kar\s+diya|publish\s+kar\s+diya|done\.\s*(?:mainne|maine).*bhej\s+diya)\b/i,
  },
  {
    name: 'music_playback_claim',
    regex: /\b(gana\s+(?:play|band|pause|resume)\s+kar\s+diya|now\s+playing\s+on\s+tolee)\b/i,
  },
  {
    name: 'reminder_claim',
    regex: /\b(reminder\s+set\s+kar\s+diya)\b/i,
  },
];

export function enforceNoUnverifiedClaim(params: {
  turnId: string;
  userId: string;
  replyText: string;
  toolExecuted: boolean;
}): { text: string; blocked: boolean; matchedRule?: string } {
  if (params.toolExecuted) {
    return { text: params.replyText, blocked: false };
  }

  const raw = String(params.replyText || '');
  for (const rule of FACTUAL_CLAIM_PATTERNS) {
    if (rule.regex.test(raw)) {
      console.warn('[GUARDRAIL_BLOCKED_CLAIM]', {
        turnId: params.turnId,
        userId: params.userId,
        matchedRule: rule.name,
        blockedPreview: raw.slice(0, 100),
      });
      return {
        text: 'Check karke batata hoon — abhi live tool se verify nahi ho paya, kripya dobara poochhein.',
        blocked: true,
        matchedRule: rule.name,
      };
    }
  }

  return { text: raw, blocked: false };
}
