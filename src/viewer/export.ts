import type { PerspectiveCamera, Vector3 } from 'three/webgpu';

export interface SnapshotLabel {
  text: string;
  position: Vector3;
}

export interface SnapshotOptions {
  sourceCanvas: HTMLCanvasElement;
  camera: PerspectiveCamera;
  labels: readonly SnapshotLabel[];
  maxEdge?: number;
  maxPixels?: number;
}

const DEFAULT_MAX_EDGE = 2048;
const DEFAULT_MAX_PIXELS = 4_000_000;

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
}

export async function createSnapshotBlob(options: SnapshotOptions): Promise<Blob> {
  const { sourceCanvas, camera, labels } = options;
  const sourceWidth = sourceCanvas.width;
  const sourceHeight = sourceCanvas.height;
  if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error('The renderer canvas has no pixels.');

  const maxEdge = options.maxEdge ?? DEFAULT_MAX_EDGE;
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight), Math.sqrt(maxPixels / (sourceWidth * sourceHeight)));
  const width = Math.max(1, Math.floor(sourceWidth * scale));
  const height = Math.max(1, Math.floor(sourceHeight * scale));

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;
  const context = exportCanvas.getContext('2d');
  if (!context) throw new Error('A 2D export canvas is unavailable.');

  context.drawImage(sourceCanvas, 0, 0, width, height);

  const fontSize = Math.max(14, Math.min(34, Math.round(width / 60)));
  context.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';

  const toScreen = (position: Vector3): { x: number; y: number } | null => {
    const cameraSpace = position.clone().applyMatrix4(camera.matrixWorldInverse);
    if (cameraSpace.z > -camera.near) return null;
    const projected = position.clone().project(camera);
    if (projected.z < -1 || projected.z > 1) return null;
    return {
      x: (projected.x * 0.5 + 0.5) * width,
      y: (-projected.y * 0.5 + 0.5) * height,
    };
  };

  for (const label of labels) {
    const point = toScreen(label.position);
    if (!point) continue;
    const textWidth = context.measureText(label.text).width;
    const paddingX = fontSize * 0.7;
    const boxWidth = textWidth + paddingX * 2;
    const boxHeight = fontSize + fontSize * 0.7;
    const x = point.x - boxWidth / 2;
    const y = point.y - boxHeight * 1.5;
    if (x + boxWidth < 0 || x > width || y + boxHeight < 0 || y > height) continue;

    roundRect(context, x, y, boxWidth, boxHeight, fontSize * 0.4);
    context.fillStyle = 'rgba(255, 255, 255, 0.94)';
    context.fill();
    context.lineWidth = Math.max(2, fontSize * 0.08);
    context.strokeStyle = '#e8590c';
    context.stroke();
    context.fillStyle = '#0f172a';
    context.fillText(label.text, x + paddingX, y + boxHeight / 2 + 1);
  }

  return new Promise<Blob>((resolve, reject) => {
    exportCanvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('toBlob returned null.'));
    }, 'image/png');
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
