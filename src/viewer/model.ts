import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  Vector3,
  type Material,
} from 'three/webgpu';
import { MeshBVH, acceleratedRaycast, type SerializedBVH } from 'three-mesh-bvh';
import type { ParseResultPayload } from '../workers/protocol';
import { createDisplayMaterial, type BackgroundMode, type DisplayMode } from './materials';

let raycastPatched = false;

export function ensureAcceleratedRaycast(): void {
  if (raycastPatched) return;
  (Mesh.prototype as unknown as { raycast: typeof acceleratedRaycast }).raycast = acceleratedRaycast;
  raycastPatched = true;
}

export class StlModel {
  readonly mesh: Mesh;
  readonly geometry: BufferGeometry;
  readonly bvh: MeshBVH | null;
  readonly box: Box3;
  readonly triangleCount: number;

  private mode: DisplayMode = 'solid';
  private background: BackgroundMode;
  private material: Material;

  constructor(payload: ParseResultPayload, background: BackgroundMode) {
    this.background = background;
    this.triangleCount = payload.triangleCount;

    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(payload.positions, 3));
    this.geometry.setAttribute('normal', new BufferAttribute(payload.normals, 3));
    this.geometry.boundingBox = new Box3(
      new Vector3(payload.bbox.min[0], payload.bbox.min[1], payload.bbox.min[2]),
      new Vector3(payload.bbox.max[0], payload.bbox.max[1], payload.bbox.max[2]),
    );
    this.geometry.boundingSphere = null;
    this.geometry.computeBoundingSphere();
    this.box = this.geometry.boundingBox.clone();

    let bvh: MeshBVH | null = null;
    try {
      ensureAcceleratedRaycast();
      bvh = MeshBVH.deserialize(
        {
          version: 1,
          roots: payload.roots,
          index: payload.index,
          indirectBuffer: null,
        } as unknown as SerializedBVH,
        this.geometry,
      );
      this.geometry.boundsTree = bvh;
    } catch {
      bvh = null;
    }
    this.bvh = bvh;

    this.material = createDisplayMaterial(this.mode, this.background);
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.name = 'stl-model';
  }

  get hasAcceleration(): boolean {
    return this.bvh !== null;
  }

  setDisplayMode(mode: DisplayMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const next = createDisplayMaterial(mode, this.background);
    const previous = this.material;
    this.material = next;
    this.mesh.material = next;
    previous.dispose();
  }

  setBackground(background: BackgroundMode): void {
    if (background === this.background) return;
    this.background = background;
    const next = createDisplayMaterial(this.mode, this.background);
    const previous = this.material;
    this.material = next;
    this.mesh.material = next;
    previous.dispose();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    const withBoundsTree = this.geometry as BufferGeometry & { disposeBoundsTree?: () => void };
    withBoundsTree.disposeBoundsTree?.();
    this.geometry.dispose();
    this.material.dispose();
  }
}
