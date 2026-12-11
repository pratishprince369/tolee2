/**
 * Client- & server-safe feature flag controlling whether package tiers/upsell UI
 * (Silver, Gold, Platinum, Diamond) are visible to retail owners.
 */
export const SHOW_PACKAGES = false;

/**
 * OpenMausBot Phase 1: Retail AI Shop Memory (global default OFF).
 * Enabled only for allowlisted test retailer listing(s) until verified.
 */
export const RETAIL_AI_MEMORY_ENABLED = false;

const DEFAULT_TEST_MEMORY_LISTINGS = ['cmx6dkobz0008hivquztpxd1m'];

export function isRetailAiMemoryEnabled(listingId?: string | null): boolean {
  if (RETAIL_AI_MEMORY_ENABLED || process.env.RETAIL_AI_MEMORY_ENABLED === 'true') {
    return true;
  }
  if (!listingId) return false;
  const envList = String(process.env.RETAIL_AI_MEMORY_TEST_LISTINGS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowlist = envList.length > 0 ? envList : DEFAULT_TEST_MEMORY_LISTINGS;
  return allowlist.includes(listingId);
}

/**
 * OpenMausBot Phase 2: AI Approval Cards (global default OFF).
 * Enabled only for allowlisted test retailer listing(s) until verified.
 */
export const AI_APPROVAL_CARDS_ENABLED = false;

const DEFAULT_TEST_APPROVAL_LISTINGS = ['cmx6dkobz0008hivquztpxd1m'];

export function isAiApprovalCardsEnabled(listingId?: string | null): boolean {
  if (AI_APPROVAL_CARDS_ENABLED || process.env.AI_APPROVAL_CARDS_ENABLED === 'true') {
    return true;
  }
  if (!listingId) return false;
  const envList = String(process.env.AI_APPROVAL_CARDS_TEST_LISTINGS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowlist = envList.length > 0 ? envList : DEFAULT_TEST_APPROVAL_LISTINGS;
  return allowlist.includes(listingId);
}

/**
 * OpenMausBot Phase 3: Connected Apps — Gmail (global default OFF).
 * Enabled only for allowlisted test retailer listing(s) until verified.
 */
export const CONNECTED_APPS_GMAIL_ENABLED = false;

const DEFAULT_TEST_GMAIL_LISTINGS = ['cmx6dkobz0008hivquztpxd1m'];

export function isConnectedAppsGmailEnabled(listingId?: string | null): boolean {
  if (CONNECTED_APPS_GMAIL_ENABLED || process.env.CONNECTED_APPS_GMAIL_ENABLED === 'true') {
    return true;
  }
  if (!listingId) return false;
  const envList = String(process.env.CONNECTED_APPS_GMAIL_TEST_LISTINGS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowlist = envList.length > 0 ? envList : DEFAULT_TEST_GMAIL_LISTINGS;
  return allowlist.includes(listingId);
}

/**
 * OpenMausBot Phase 4: Triggers & Routines (global default OFF).
 * Enabled only for allowlisted test retailer listing(s) until verified.
 */
export const TRIGGERS_ENABLED = false;

const DEFAULT_TEST_TRIGGER_LISTINGS = ['cmx6dkobz0008hivquztpxd1m'];

export function isTriggersEnabled(listingId?: string | null): boolean {
  if (TRIGGERS_ENABLED || process.env.TRIGGERS_ENABLED === 'true') {
    return true;
  }
  if (!listingId) return false;
  const envList = String(process.env.TRIGGERS_TEST_LISTINGS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowlist = envList.length > 0 ? envList : DEFAULT_TEST_TRIGGER_LISTINGS;
  return allowlist.includes(listingId);
}
