import { type ReportBundle, type StorageAdapter, StorageError } from "./adapter";

export type SaveResult = { revision: string } | { error: StorageError };

/** 저장은 한 번에 하나만 한다. 그 사이에 들어온 요청은 마지막 하나로 합쳐 최신 내용을 저장한다. */
export function createSaver(
  adapter: StorageAdapter,
  take: () => ReportBundle,
  baseRevision: string | null,
  onResult: (result: SaveResult) => void,
) {
  let revision = baseRevision;
  let waiting: string | null = null;
  let running = false;

  return async (message: string) => {
    waiting = message;
    if (running) return;
    running = true;
    let result: SaveResult;
    do {
      const next: string = waiting;
      waiting = null;
      try {
        result = await adapter.save(take(), { baseRevision: revision, message: next });
        revision = result.revision;
      } catch (error) {
        result = { error: error instanceof StorageError ? error : new StorageError("network", String(error)) };
        if (result.error.kind !== "network") waiting = null;
      }
    } while (waiting !== null);
    running = false;
    onResult(result);
  };
}
