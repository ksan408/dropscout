export * from '../../shared/types.js';
import type { AiStatus } from '../../shared/types.js';

export type TabId = 'feed' | 'freebies' | 'bogo' | 'trials' | 'watch';
export type FreebieSubFilter = 'all' | 'digital' | 'physical';
export type BogoSubFilter = 'all' | 'food' | 'retail' | 'credit';

export interface AiStatusExtended extends AiStatus {
  lastBatchAt?: string | null;
  lastBatchCount?: number;
  lastError?: string | null;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'success' | 'info' | 'error';
}

export interface SyncStatusResponse {
  syncing: boolean;
  lastSyncedAt: string | null;
  nextScheduledAt: string | null;
  pollEnabled: boolean;
}
