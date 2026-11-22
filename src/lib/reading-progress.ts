export type Progress = { chapter: string; number: number; at: number };
export type SyncedProgress = Progress & { revision: string };

export type ProgressUpdate = {
  account: string;
  manga: string;
  chapter: string;
  language?: string;
  revision: string;
  base: string | null;
};
export const PROGRESS_ACCOUNT_COOKIE = "mr_progress_account";

