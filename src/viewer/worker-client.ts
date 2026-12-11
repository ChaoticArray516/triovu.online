import { PARSE_TIMEOUT_MS, STL_ERROR_MESSAGES, WORKER_CANCEL_GRACE_MS, type StlErrorCode } from '../formats/stl';
import type { ParseResultPayload, ParseStage, WorkerResponseMessage } from '../workers/protocol';

export class ViewerWorkerError extends Error {
  readonly code: StlErrorCode;

  constructor(code: StlErrorCode, message = STL_ERROR_MESSAGES[code]) {
    super(message);
    this.name = 'ViewerWorkerError';
    this.code = code;
  }
}

interface PendingTask {
  resolve: (payload: ParseResultPayload) => void;
  reject: (error: Error) => void;
  onProgress: (stage: ParseStage, ratio?: number) => void;
  timeoutTimer: number;
}

export interface ParseOptions {
  taskId: number;
  onProgress: (stage: ParseStage, ratio?: number) => void;
  timeoutMs?: number;
}

export class StlWorkerClient {
  private worker: Worker | null = null;
  private readonly pending = new Map<number, PendingTask>();
  private readonly cancelTimers = new Map<number, number>();
  private disposed = false;

  private createWorker(): Worker {
    const worker = new Worker(new URL('../workers/stl.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerResponseMessage>) => this.handleMessage(event.data);
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      this.failAll(new ViewerWorkerError('ERR_WORKER'));
      this.recycle();
    };
    return worker;
  }

  private ensureWorker(): Worker {
    if (this.disposed) throw new ViewerWorkerError('ERR_WORKER');
    if (!this.worker) {
      try {
        this.worker = this.createWorker();
      } catch {
        throw new ViewerWorkerError('ERR_WORKER');
      }
    }
    return this.worker;
  }

  private clearCancelTimer(taskId: number): void {
    const timer = this.cancelTimers.get(taskId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.cancelTimers.delete(taskId);
    }
  }

  private handleMessage(message: WorkerResponseMessage): void {
    if (!message || typeof message !== 'object') return;
    if (typeof message.taskId !== 'number') return;

    const pending = this.pending.get(message.taskId);
    if (message.type === 'progress') {
      if (pending) pending.onProgress(message.stage, message.ratio);
      return;
    }

    this.clearCancelTimer(message.taskId);
    if (!pending) return;

    this.pending.delete(message.taskId);
    window.clearTimeout(pending.timeoutTimer);

    if (message.type === 'result') {
      pending.resolve(message.payload);
    } else if (message.type === 'error') {
      pending.reject(new ViewerWorkerError(message.error.code, message.error.message));
    } else if (message.type === 'cancelled') {
      pending.reject(new ViewerWorkerError('ERR_CANCELED'));
    }
  }

  private rejectTask(taskId: number, error: Error): void {
    const pending = this.pending.get(taskId);
    if (!pending) return;
    this.pending.delete(taskId);
    window.clearTimeout(pending.timeoutTimer);
    pending.reject(error);
  }

  private failAll(error: Error): void {
    for (const taskId of [...this.pending.keys()]) {
      this.rejectTask(taskId, error);
    }
    for (const timer of this.cancelTimers.values()) window.clearTimeout(timer);
    this.cancelTimers.clear();
  }

  private recycle(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker) worker.terminate();
    this.failAll(new ViewerWorkerError('ERR_WORKER'));
  }

  parse(file: File, options: ParseOptions): Promise<ParseResultPayload> {
    if (this.disposed) return Promise.reject(new ViewerWorkerError('ERR_WORKER'));

    if (this.pending.size > 0 || this.cancelTimers.size > 0) {
      this.recycle();
    }

    const activeWorker = this.ensureWorker();
    const timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : PARSE_TIMEOUT_MS;

    return new Promise<ParseResultPayload>((resolve, reject) => {
      const timeoutTimer = window.setTimeout(() => {
        this.rejectTask(options.taskId, new ViewerWorkerError('ERR_TIMEOUT'));
        this.postCancel(options.taskId);
        this.scheduleRecycle(options.taskId);
      }, timeoutMs);

      this.pending.set(options.taskId, {
        resolve,
        reject,
        onProgress: options.onProgress,
        timeoutTimer,
      });

      activeWorker.postMessage({
        type: 'parse',
        taskId: options.taskId,
        file,
        timeoutMs,
      });
    });
  }

  private scheduleRecycle(taskId: number): void {
    this.clearCancelTimer(taskId);
    const timer = window.setTimeout(() => {
      this.cancelTimers.delete(taskId);
      this.recycle();
    }, WORKER_CANCEL_GRACE_MS);
    this.cancelTimers.set(taskId, timer);
  }

  private postCancel(taskId: number): void {
    if (!this.worker) return;
    try {
      this.worker.postMessage({ type: 'cancel', taskId });
    } catch {
      // The worker may already be gone; recycle will handle the rest.
    }
  }

  cancel(taskId: number): void {
    if (this.disposed) return;
    this.rejectTask(taskId, new ViewerWorkerError('ERR_CANCELED'));
    this.postCancel(taskId);
    this.scheduleRecycle(taskId);
  }

  dispose(): void {
    this.disposed = true;
    this.failAll(new ViewerWorkerError('ERR_CANCELED'));
    for (const timer of this.cancelTimers.values()) window.clearTimeout(timer);
    this.cancelTimers.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
