import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh';
import { PARSE_TIMEOUT_MS } from '../formats/stl';
import type {
  CancelledMessage,
  ParseRequestMessage,
  ParseResultPayload,
  ProgressMessage,
  WorkerRequestMessage,
  WorkerResponseMessage,
} from './protocol';
import { transferablesFor } from './protocol';
import {
  computeGeometryStats,
  parseStlBytes,
  ParseStoppedError,
  StlParseError,
  type CancelCheck,
  type ProgressReporter,
} from './stl-parse';

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequestMessage>) => void) | null;
  postMessage: (message: WorkerResponseMessage, transfer?: Transferable[]) => void;
}

const scope = globalThis as unknown as WorkerScope;

let activeTaskId = -1;
const cancelledTasks = new Set<number>();

function post(message: WorkerResponseMessage, transfer?: Transferable[]): void {
  scope.postMessage(message, transfer);
}

function cancellationCheck(taskId: number, timeoutMs: number, startedAt: number): CancelCheck {
  return () => {
    if (cancelledTasks.has(taskId) || activeTaskId !== taskId) {
      throw new ParseStoppedError();
    }
    if (performance.now() - startedAt > timeoutMs) {
      throw new StlParseError('ERR_TIMEOUT');
    }
  };
}

function reporter(taskId: number, checkCancel: CancelCheck): ProgressReporter {
  return (stage, ratio) => {
    checkCancel();
    const message: ProgressMessage = { type: 'progress', taskId, stage };
    if (ratio !== undefined) message.ratio = Math.max(0, Math.min(1, ratio));
    post(message);
  };
}

async function handleParse(message: ParseRequestMessage): Promise<void> {
  const taskId = message.taskId;
  const timeoutMs = Number.isFinite(message.timeoutMs) && message.timeoutMs > 0 ? message.timeoutMs : PARSE_TIMEOUT_MS;
  const startedAt = performance.now();
  const checkCancel = cancellationCheck(taskId, timeoutMs, startedAt);
  const report = reporter(taskId, checkCancel);

  try {
    post({ type: 'progress', taskId, stage: 'Reading' });

    let fileBytes: ArrayBuffer;
    try {
      fileBytes = await message.file.arrayBuffer();
    } catch {
      throw new StlParseError('ERR_MEMORY');
    }

    checkCancel();
    report('Parsing');
    const parsed = await parseStlBytes(new Uint8Array(fileBytes), checkCancel, report);
    checkCancel();

    const stats = await computeGeometryStats(
      parsed.positions,
      parsed.triangleCount,
      parsed.storedNormalZeros,
      parsed.trailingBytes,
      checkCancel,
    );
    checkCancel();

    post({ type: 'progress', taskId, stage: 'Building' });

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(parsed.positions, 3));
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute('normal').array as Float32Array;

    const bvh = new MeshBVH(geometry);
    checkCancel();

    const serialized = MeshBVH.serialize(bvh, { cloneBuffers: false }) as SerializedBVH;
    if (!serialized.index) throw new StlParseError('ERR_BINARY_LENGTH');
    const index = serialized.index instanceof Int32Array ? new Uint32Array(serialized.index) : serialized.index;

    const payload: ParseResultPayload = {
      positions: parsed.positions,
      normals,
      index,
      roots: serialized.roots,
      triangleCount: parsed.triangleCount,
      bbox: stats.bbox,
      surfaceArea: stats.surfaceArea,
      volume: stats.volume,
      isWatertight: stats.isWatertight,
      orientationConsistent: stats.orientationConsistent,
      topologyChecked: stats.topologyChecked,
      warnings: stats.warnings,
    };

    post({ type: 'result', taskId, payload }, transferablesFor(payload));
  } catch (error) {
    if (error instanceof ParseStoppedError) {
      const messageOut: CancelledMessage = { type: 'cancelled', taskId };
      post(messageOut);
    } else if (error instanceof StlParseError) {
      post({ type: 'error', taskId, error: { code: error.code, message: error.message } });
    } else if (error instanceof RangeError) {
      post({
        type: 'error',
        taskId,
        error: { code: 'ERR_MEMORY', message: 'Not enough memory to open this file on this device.' },
      });
    } else {
      post({
        type: 'error',
        taskId,
        error: { code: 'ERR_SIGNATURE', message: 'This file could not be parsed as an STL file.' },
      });
    }
  } finally {
    cancelledTasks.delete(taskId);
    if (activeTaskId === taskId) activeTaskId = -1;
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequestMessage>) => {
  const message = event.data;
  if (!message || typeof message !== 'object') return;

  if (message.type === 'cancel') {
    cancelledTasks.add(message.taskId);
    return;
  }

  if (message.type === 'parse') {
    activeTaskId = message.taskId;
    void handleParse(message);
  }
};
