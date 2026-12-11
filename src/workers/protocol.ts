import type { StlErrorCode } from '../formats/stl';

export type ParseStage = 'Reading' | 'Parsing' | 'Building';

export interface ParseRequestMessage {
  type: 'parse';
  taskId: number;
  file: File;
  timeoutMs: number;
}

export interface CancelRequestMessage {
  type: 'cancel';
  taskId: number;
}

export type WorkerRequestMessage = ParseRequestMessage | CancelRequestMessage;

export interface ProgressMessage {
  type: 'progress';
  taskId: number;
  stage: ParseStage;
  ratio?: number;
}

export interface ParseResultPayload {
  positions: Float32Array;
  normals: Float32Array;
  index: Uint16Array | Uint32Array;
  roots: ArrayBuffer[];
  triangleCount: number;
  bbox: {
    min: [number, number, number];
    max: [number, number, number];
  };
  surfaceArea: number;
  volume: number;
  isWatertight: boolean;
  orientationConsistent: boolean;
  topologyChecked: boolean;
  warnings: string[];
}

export interface ResultMessage {
  type: 'result';
  taskId: number;
  payload: ParseResultPayload;
}

export interface WorkerErrorMessage {
  type: 'error';
  taskId: number;
  error: {
    code: StlErrorCode;
    message: string;
  };
}

export interface CancelledMessage {
  type: 'cancelled';
  taskId: number;
}

export type WorkerResponseMessage = ProgressMessage | ResultMessage | WorkerErrorMessage | CancelledMessage;

export function transferablesFor(payload: ParseResultPayload): Transferable[] {
  return [
    payload.positions.buffer,
    payload.normals.buffer,
    payload.index.buffer,
    ...payload.roots,
  ];
}
