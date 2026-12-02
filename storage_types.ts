// 2026.12.03 Ver. 2.4.34
export type BlobListEntry = { key: string; lastModified?: string };

export type StackHistoryPair = { stack: Record<string, number> | null; history: unknown[] };

export type BlobStore = {
  getJSON: (key: string) => Promise<unknown>;
  setJSON: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<void>;
  list?: (prefix?: string) => Promise<BlobListEntry[]>;
  writeStackHistory?: (channel: string, pair: StackHistoryPair) => Promise<void>;
};
