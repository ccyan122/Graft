import type { ReportSnapshot } from "../model/types";

export interface ReportBundle {
  /** 복원용 원본 */
  snapshot: ReportSnapshot;
  /** 사람이 읽는 용도. 복원에는 쓰지 않는다. */
  markdown: string;
}

export interface Stored {
  snapshot: ReportSnapshot;
  revision: string;
}

export interface StorageAdapter {
  /** 저장된 적이 없으면 null */
  load(): Promise<Stored | null>;
  /** baseRevision이 원격의 최신과 다르면 덮어쓰지 않고 conflict로 실패한다. 첫 저장은 null */
  save(bundle: ReportBundle, options: { baseRevision: string | null; message: string }): Promise<{ revision: string }>;
}

export class StorageError extends Error {
  readonly kind: "auth" | "conflict" | "network" | "invalid-data";
  constructor(kind: StorageError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}
