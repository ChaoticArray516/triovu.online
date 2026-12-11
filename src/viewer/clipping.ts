import { Box3, Plane, Vector3, type ClippingGroup } from 'three/webgpu';

export type ClipAxis = 'x' | 'y' | 'z';

interface AxisState {
  enabled: boolean;
  position: number;
  flipped: boolean;
}

export interface ClipAxisControls {
  enable: HTMLInputElement;
  position: HTMLInputElement;
  flip: HTMLButtonElement;
}

export const CLIP_AXES: readonly ClipAxis[] = ['x', 'y', 'z'];

const AXIS_NORMAL: Record<ClipAxis, Vector3> = {
  x: new Vector3(1, 0, 0),
  y: new Vector3(0, 1, 0),
  z: new Vector3(0, 0, 1),
};

export class ClippingController {
  private readonly group: ClippingGroup;
  private readonly controls: Record<ClipAxis, ClipAxisControls>;
  private readonly planes: Record<ClipAxis, Plane> = {
    x: new Plane(),
    y: new Plane(),
    z: new Plane(),
  };
  private readonly state: Record<ClipAxis, AxisState> = {
    x: { enabled: false, position: 0, flipped: false },
    y: { enabled: false, position: 0, flipped: false },
    z: { enabled: false, position: 0, flipped: false },
  };
  private box: Box3 | null = null;
  private readonly cleanups: Array<() => void> = [];

  constructor(group: ClippingGroup, controls: Record<ClipAxis, ClipAxisControls>) {
    this.group = group;
    this.controls = controls;
    this.group.clipIntersection = false;
    this.bind();
    this.setModel(null);
  }

  private bind(): void {
    for (const axis of CLIP_AXES) {
      const entry = this.controls[axis];
      const onEnable = (): void => {
        this.state[axis].enabled = entry.enable.checked;
        this.update();
      };
      const onPosition = (): void => {
        this.state[axis].position = Number(entry.position.value);
        this.update();
      };
      const onFlip = (): void => {
        this.state[axis].flipped = !this.state[axis].flipped;
        this.syncFlip(axis);
        this.update();
      };
      entry.enable.addEventListener('change', onEnable);
      entry.position.addEventListener('input', onPosition);
      entry.flip.addEventListener('click', onFlip);
      this.cleanups.push(
        () => entry.enable.removeEventListener('change', onEnable),
        () => entry.position.removeEventListener('input', onPosition),
        () => entry.flip.removeEventListener('click', onFlip),
      );
    }
  }

  private syncFlip(axis: ClipAxis): void {
    const entry = this.controls[axis];
    entry.flip.setAttribute('aria-pressed', String(this.state[axis].flipped));
    entry.flip.classList.toggle('is-active', this.state[axis].flipped);
    entry.flip.textContent = this.state[axis].flipped ? `Unflip ${axis.toUpperCase()}` : `Flip ${axis.toUpperCase()}`;
  }

  private resetState(): void {
    for (const axis of CLIP_AXES) {
      this.state[axis].enabled = false;
      this.state[axis].position = 0;
      this.state[axis].flipped = false;
      this.controls[axis].enable.checked = false;
      this.controls[axis].position.value = '0';
      this.syncFlip(axis);
    }
  }

  setModel(box: Box3 | null): void {
    this.box = box ? box.clone() : null;
    this.resetState();
    const disabled = !box;
    for (const axis of CLIP_AXES) {
      const entry = this.controls[axis];
      entry.enable.disabled = disabled;
      entry.position.disabled = disabled;
      entry.flip.disabled = disabled;
      if (disabled) {
        this.state[axis].enabled = false;
        entry.enable.checked = false;
      } else {
        entry.position.value = String(this.state[axis].position);
      }
      this.syncFlip(axis);
    }
    this.update();
  }

  private planeCoordinate(axis: ClipAxis): number {
    if (!this.box) return 0;
    const center = this.box.getCenter(new Vector3());
    const size = this.box.getSize(new Vector3());
    const half = size[axis] * 0.5;
    return center[axis] + this.state[axis].position * half;
  }

  private update(): void {
    const active: Plane[] = [];
    if (this.box) {
      for (const axis of CLIP_AXES) {
        const state = this.state[axis];
        if (!state.enabled) continue;
        const coordinate = this.planeCoordinate(axis);
        const normal = AXIS_NORMAL[axis].clone().multiplyScalar(state.flipped ? -1 : 1);
        const constant = state.flipped ? coordinate : -coordinate;
        this.planes[axis].set(normal, constant);
        active.push(this.planes[axis]);
      }
    }
    this.group.clippingPlanes = active;
    this.group.enabled = active.length > 0;
  }

  get activePlanes(): readonly Plane[] {
    return this.group.clippingPlanes;
  }

  isPointClipped(point: Vector3): boolean {
    const planes = this.group.clippingPlanes;
    if (!this.group.enabled || planes.length === 0) return false;
    for (const plane of planes) {
      if (plane.distanceToPoint(point) < 0) return true;
    }
    return false;
  }

  dispose(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.group.clippingPlanes = [];
    this.group.enabled = false;
    this.box = null;
  }
}
