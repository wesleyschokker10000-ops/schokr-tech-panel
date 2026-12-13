/**
 * Constants used across server routes
 */

export const SNAPSHOT_PREFIX = '[SNAPSHOT] ';
export const CLOUD_SNAPSHOT_PREFIX = '[CLOUD SNAPSHOT] ';
export const BASE_SNAPSHOT_SLOTS = 3;
export const SNAPSHOT_SLOT_PRICE_CENTS = 5400;
export const AUTOMATIC_SNAPSHOT_DAILY_CENTS = 500;
export const ALLOCATION_SLOT_PRICE_CENTS = 3375;

export const VALID_POWER_ACTIONS = new Set(['start', 'stop', 'restart', 'kill']);
