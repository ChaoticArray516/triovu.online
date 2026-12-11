export type ViewerPhase =
  | 'idle'
  | 'importing'
  | 'initializing'
  | 'sample-loading'
  | 'ready-sample'
  | 'file-reading'
  | 'parsing'
  | 'building'
  | 'ready-user'
  | 'cancelled'
  | 'error'
  | 'destroyed';

export class ViewerState {
  phase: ViewerPhase = 'idle';
  taskId = 0;

  beginTask(): number {
    this.taskId += 1;
    return this.taskId;
  }

  isCurrent(taskId: number): boolean {
    return taskId === this.taskId;
  }

  invalidate(): void {
    this.taskId += 1;
  }
}
