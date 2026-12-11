import {
  Box3,
  BufferGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferAttribute,
  type Intersection,
  type PerspectiveCamera,
} from 'three/webgpu';
import type { MeshBVH } from 'three-mesh-bvh';
import { TextSprite } from './labels';
import { conversionFactor, formatLength, type Unit, type UnitState } from './units';
import { disposeObject } from './dispose';
import { boxRadius } from './views';

export type SnapMode = 'surface' | 'vertex';

export interface MeasurementUi {
  list: HTMLOListElement;
  empty: HTMLElement;
  toggle: HTMLButtonElement;
  clear: HTMLButtonElement;
  snap: HTMLSelectElement;
}

interface MeasurementRecord {
  id: number;
  a: Vector3;
  b: Vector3;
  line: Line;
  label: TextSprite;
  listItem: HTMLLIElement;
  text: HTMLButtonElement;
}

interface PointerStart {
  x: number;
  y: number;
  pointerId: number;
}

export interface MeasurementDeps {
  camera: PerspectiveCamera;
  canvas: HTMLCanvasElement;
  group: Group;
  ui: MeasurementUi;
  units: UnitState;
  isClipped: (point: Vector3) => boolean;
  onStatus: (text: string) => void;
  onChange: () => void;
}

export class MeasurementController {
  private readonly camera: PerspectiveCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly group: Group;
  private readonly ui: MeasurementUi;
  private readonly units: UnitState;
  private readonly isClipped: (point: Vector3) => boolean;
  private readonly onStatus: (text: string) => void;
  private readonly onChange: () => void;
  private readonly raycaster = new Raycaster();
  private readonly marker: Mesh;
  private readonly records: MeasurementRecord[] = [];
  private readonly cleanups: Array<() => void> = [];
  private mesh: Mesh | null = null;
  private bvh: MeshBVH | null = null;
  private box: Box3 | null = null;
  private measuring = false;
  private snapMode: SnapMode = 'surface';
  private pendingA: Vector3 | null = null;
  private pointerStart: PointerStart | null = null;
  private selectedId: number | null = null;
  private nextId = 1;

  constructor(deps: MeasurementDeps) {
    this.camera = deps.camera;
    this.canvas = deps.canvas;
    this.group = deps.group;
    this.ui = deps.ui;
    this.units = deps.units;
    this.isClipped = deps.isClipped;
    this.onStatus = deps.onStatus;
    this.onChange = deps.onChange;

    const markerGeometry = new SphereGeometry(1, 12, 8);
    const markerMaterial = new MeshBasicMaterial({ color: 0xff8a00, depthTest: false });
    this.marker = new Mesh(markerGeometry, markerMaterial);
    this.marker.renderOrder = 18;
    this.marker.visible = false;
    this.group.add(this.marker);

    this.bind();
    this.setModel(null, null, null);
    this.updateEmpty();
  }

  private bind(): void {
    const onPointerDown = (event: PointerEvent): void => {
      if (!this.measuring || !this.mesh || event.button !== 0 || !event.isPrimary) return;
      this.pointerStart = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    };
    const onPointerUp = (event: PointerEvent): void => {
      const start = this.pointerStart;
      this.pointerStart = null;
      if (!start || start.pointerId !== event.pointerId) return;
      if (!this.measuring || !this.mesh) return;
      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (moved > 4) return;
      this.handleClick(event);
    };
    const onToggle = (): void => this.toggle();
    const onClear = (): void => this.clear();
    const onSnap = (): void => {
      this.snapMode = this.ui.snap.value === 'vertex' ? 'vertex' : 'surface';
      this.onStatus(`Snap mode: ${this.snapMode === 'vertex' ? 'Nearest vertex' : 'Surface point'}.`);
    };
    const onListClick = (event: Event): void => {
      const target = event.target as HTMLElement | null;
      const select = target?.closest<HTMLButtonElement>('button[data-select-measurement]');
      if (select) {
        const id = Number(select.dataset.selectMeasurement);
        if (Number.isFinite(id)) this.selectMeasurement(id);
        return;
      }
      const button = target?.closest<HTMLButtonElement>('button[data-delete-measurement]');
      if (!button) return;
      const id = Number(button.dataset.deleteMeasurement);
      if (Number.isFinite(id)) this.delete(id);
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    this.ui.toggle.addEventListener('click', onToggle);
    this.ui.clear.addEventListener('click', onClear);
    this.ui.snap.addEventListener('change', onSnap);
    this.ui.list.addEventListener('click', onListClick);
    this.cleanups.push(
      () => this.canvas.removeEventListener('pointerdown', onPointerDown),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => this.ui.toggle.removeEventListener('click', onToggle),
      () => this.ui.clear.removeEventListener('click', onClear),
      () => this.ui.snap.removeEventListener('change', onSnap),
      () => this.ui.list.removeEventListener('click', onListClick),
    );
  }

  setModel(mesh: Mesh | null, bvh: MeshBVH | null, box: Box3 | null): void {
    this.clear(false);
    this.mesh = mesh;
    this.bvh = bvh;
    this.box = box ? box.clone() : null;
    this.measuring = false;
    this.canvas.classList.remove('is-measuring');
    this.ui.toggle.setAttribute('aria-pressed', 'false');
    this.ui.toggle.disabled = !mesh;
    this.ui.clear.disabled = !mesh;
    this.ui.snap.disabled = !mesh;
    this.updateMarkerScale();
    this.updateEmpty();
    this.onChange();
  }

  private updateMarkerScale(): void {
    const radius = this.box ? boxRadius(this.box) : 1;
    this.marker.scale.setScalar(Math.max(radius * 0.02, 1e-4));
  }

  get isMeasuring(): boolean {
    return this.measuring;
  }

  toggle(): void {
    if (!this.mesh) {
      this.onStatus('Open an STL file before measuring.');
      return;
    }
    this.measuring = !this.measuring;
    this.pendingA = null;
    this.marker.visible = false;
    this.canvas.classList.toggle('is-measuring', this.measuring);
    this.ui.toggle.setAttribute('aria-pressed', String(this.measuring));
    this.onStatus(this.measuring ? 'Measure mode on: click point A, then point B.' : 'Measure mode off.');
  }

  exit(): void {
    this.measuring = false;
    this.pendingA = null;
    this.marker.visible = false;
    this.canvas.classList.remove('is-measuring');
    this.ui.toggle.setAttribute('aria-pressed', 'false');
  }

  escape(): void {
    if (this.pendingA) {
      this.pendingA = null;
      this.marker.visible = false;
      this.onStatus('Point A cleared.');
      return;
    }
    if (this.measuring) {
      this.exit();
      this.onStatus('Measure mode off.');
    }
  }

  private selectMeasurement(id: number | null, report = true): void {
    if (id !== null && !this.records.some((record) => record.id === id)) return;
    this.selectedId = id;
    for (const record of this.records) {
      const selected = record.id === id;
      record.listItem.classList.toggle('is-selected', selected);
      record.text.setAttribute('aria-pressed', String(selected));
    }
    if (report && id !== null) this.onStatus(`Measurement M${id} selected.`);
  }

  deleteSelected(): void {
    if (this.pendingA) {
      this.escape();
      return;
    }
    if (this.selectedId === null) {
      this.onStatus('Select a measurement to delete.');
      return;
    }
    this.delete(this.selectedId);
  }

  private handleClick(event: PointerEvent): void {
    if (!this.mesh) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const pointer = new Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.mesh, false);
    if (hits.length === 0) {
      this.onStatus('No geometry under the cursor.');
      return;
    }

    let visibleHit: Intersection | null = null;
    for (const hit of hits) {
      if (!this.isClipped(hit.point)) {
        visibleHit = hit;
        break;
      }
    }
    if (!visibleHit) {
      this.onStatus('Surface point is clipped.');
      return;
    }

    const point = this.snapMode === 'vertex' ? this.nearestVertex(visibleHit) : visibleHit.point.clone();
    if (!point) {
      this.onStatus('Surface point is clipped.');
      return;
    }
    this.addPoint(point);
  }

  private addPoint(point: Vector3): void {
    if (!this.pendingA) {
      this.pendingA = point;
      this.marker.position.copy(point);
      this.marker.visible = true;
      this.onStatus('Point A set. Click point B.');
      return;
    }

    const epsilon = this.box ? Math.max(boxRadius(this.box) * 1e-9, 1e-9) : 1e-9;
    if (this.pendingA.distanceTo(point) < epsilon) {
      this.onStatus('The two points are at the same position.');
      return;
    }

    const a = this.pendingA;
    this.pendingA = null;
    this.marker.visible = false;
    this.createMeasurement(a, point);
  }

  private nearestVertex(hit: Intersection): Vector3 | null {
    if (!this.mesh) return null;
    const mesh = this.mesh;
    const pointLocal = mesh.worldToLocal(hit.point.clone());
    const radius = this.box ? Math.max(boxRadius(this.box) * 0.02, 1e-6) : 1e-6;
    const radiusSq = radius * radius;
    let best: Vector3 | null = null;
    let bestDistanceSq = Number.POSITIVE_INFINITY;

    const consider = (vertex: Vector3): void => {
      const distanceSq = vertex.distanceToSquared(pointLocal);
      if (distanceSq >= bestDistanceSq || distanceSq > radiusSq) return;
      const world = vertex.clone().applyMatrix4(mesh.matrixWorld);
      if (this.isClipped(world)) return;
      bestDistanceSq = distanceSq;
      best = world;
    };

    if (this.bvh) {
      this.bvh.shapecast({
        intersectsBounds: (box) => box.distanceToPoint(pointLocal) <= radius,
        intersectsTriangle: (triangle) => {
          consider(triangle.a);
          consider(triangle.b);
          consider(triangle.c);
          return false;
        },
      });
    } else {
      const position = mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
      if (position) {
        const vertex = new Vector3();
        for (let index = 0; index < position.count; index += 1) {
          vertex.fromBufferAttribute(position, index);
          consider(vertex);
        }
      }
    }

    if (best) return best;

    const triangleVertices = this.hitTriangleVertices(hit);
    if (!triangleVertices) return null;
    let fallback: Vector3 | null = null;
    let fallbackDistanceSq = Number.POSITIVE_INFINITY;
    for (const local of triangleVertices) {
      const distanceSq = local.distanceToSquared(pointLocal);
      if (distanceSq >= fallbackDistanceSq) continue;
      const world = local.clone().applyMatrix4(mesh.matrixWorld);
      if (this.isClipped(world)) continue;
      fallbackDistanceSq = distanceSq;
      fallback = world;
    }
    return fallback;
  }

  private hitTriangleVertices(hit: Intersection): Vector3[] | null {
    const geometry = hit.object as Mesh;
    if (!geometry.geometry) return null;
    const faceIndex = hit.faceIndex;
    if (typeof faceIndex !== 'number') return null;
    const position = geometry.geometry.getAttribute('position') as BufferAttribute | undefined;
    if (!position) return null;
    const index = geometry.geometry.getIndex();
    const vertices: Vector3[] = [];
    for (let corner = 0; corner < 3; corner += 1) {
      const vertexIndex = index ? index.getX(faceIndex * 3 + corner) : faceIndex * 3 + corner;
      const vertex = new Vector3();
      vertex.fromBufferAttribute(position, vertexIndex);
      vertices.push(vertex);
    }
    return vertices;
  }

  private createMeasurement(a: Vector3, b: Vector3): void {
    const id = this.nextId;
    this.nextId += 1;

    const lineGeometry = new BufferGeometry().setFromPoints([a, b]);
    const lineMaterial = new LineBasicMaterial({ color: 0xe8590c, depthTest: false, transparent: true });
    const line = new Line(lineGeometry, lineMaterial);
    line.renderOrder = 15;
    this.group.add(line);

    const worldHeight = this.box ? Math.max(boxRadius(this.box) * 0.12, 1e-4) : 0.1;
    const label = new TextSprite(worldHeight);
    const midpoint = a.clone().add(b).multiplyScalar(0.5);
    const offset = this.box ? boxRadius(this.box) * 0.06 : 0.05;
    midpoint.y += offset;
    label.sprite.position.copy(midpoint);
    label.setText(this.labelText(id, a, b));
    this.group.add(label.sprite);

    const listItem = document.createElement('li');
    listItem.className = 'measure-item';
    listItem.dataset.measureId = String(id);
    const text = document.createElement('button');
    text.type = 'button';
    text.className = 'measure-item__select';
    text.dataset.selectMeasurement = String(id);
    text.setAttribute('aria-pressed', 'false');
    text.textContent = this.listText(id, a, b);
    const remove = document.createElement('button');
    remove.className = 'button button--compact';
    remove.type = 'button';
    remove.dataset.deleteMeasurement = String(id);
    remove.textContent = 'Delete';
    remove.setAttribute('aria-label', `Delete measurement ${id}`);
    listItem.append(text, remove);
    this.ui.list.appendChild(listItem);

    this.records.push({ id, a: a.clone(), b: b.clone(), line, label, listItem, text });
    this.selectMeasurement(id, false);
    this.updateEmpty();
    this.onStatus(`Measurement M${id} added.`);
    this.onChange();
  }

  private labelText(id: number, a: Vector3, b: Vector3): string {
    const factor = conversionFactor(this.units.source, this.units.display);
    return `M${id}: ${formatLength(a.distanceTo(b), factor, this.units.display)}`;
  }

  private deltaEpsilon(): number {
    return this.box ? Math.max(boxRadius(this.box) * 1e-9, 1e-9) : 1e-9;
  }

  private formatDelta(value: number, factor: number, display: Unit): string {
    const normalized = Math.abs(value) < this.deltaEpsilon() ? 0 : value;
    return formatLength(normalized, factor, display);
  }

  private listText(id: number, a: Vector3, b: Vector3): string {
    const factor = conversionFactor(this.units.source, this.units.display);
    const display = this.units.display;
    const distance = formatLength(a.distanceTo(b), factor, display);
    const dx = this.formatDelta(b.x - a.x, factor, display);
    const dy = this.formatDelta(b.y - a.y, factor, display);
    const dz = this.formatDelta(b.z - a.z, factor, display);
    return `M${id} · ${distance} · ΔX ${dx} · ΔY ${dy} · ΔZ ${dz}`;
  }

  updateUnits(): void {
    for (const record of this.records) {
      record.label.setText(this.labelText(record.id, record.a, record.b));
      record.text.textContent = this.listText(record.id, record.a, record.b);
    }
  }

  setLabelsVisible(visible: boolean): void {
    for (const record of this.records) record.label.sprite.visible = visible;
  }

  getSnapshotLabels(): Array<{ text: string; position: Vector3 }> {
    return this.records.map((record) => ({
      text: this.labelText(record.id, record.a, record.b),
      position: record.label.sprite.position.clone(),
    }));
  }

  getCopyLines(): string[] {
    const factor = conversionFactor(this.units.source, this.units.display);
    const display = this.units.display;
    return this.records.map((record) => {
      const distance = formatLength(record.a.distanceTo(record.b), factor, display);
      const dx = this.formatDelta(record.b.x - record.a.x, factor, display);
      const dy = this.formatDelta(record.b.y - record.a.y, factor, display);
      const dz = this.formatDelta(record.b.z - record.a.z, factor, display);
      return `M${record.id}: ${distance} (ΔX ${dx}, ΔY ${dy}, ΔZ ${dz})`;
    });
  }

  private delete(id: number): void {
    const index = this.records.findIndex((record) => record.id === id);
    if (index < 0) return;
    const wasSelected = this.selectedId === id;
    const [record] = this.records.splice(index, 1);
    record.line.removeFromParent();
    disposeObject(record.line);
    record.label.dispose();
    record.listItem.remove();
    if (wasSelected) {
      const next = this.records[index - 1] ?? this.records[index] ?? null;
      this.selectMeasurement(next?.id ?? null, false);
    } else if (this.records.length === 0) {
      this.selectedId = null;
    }
    this.updateEmpty();
    this.onStatus(`Measurement M${record.id} deleted.`);
    this.onChange();
  }

  clear(report = true): void {
    for (const record of this.records) {
      record.line.removeFromParent();
      disposeObject(record.line);
      record.label.dispose();
      record.listItem.remove();
    }
    this.records.length = 0;
    this.selectedId = null;
    this.pendingA = null;
    this.marker.visible = false;
    this.updateEmpty();
    if (report) this.onStatus('Measurements cleared.');
    this.onChange();
  }

  private updateEmpty(): void {
    const empty = this.records.length === 0;
    this.ui.empty.hidden = !empty;
    this.ui.clear.disabled = empty || !this.mesh;
  }

  dispose(): void {
    this.clear(false);
    this.setModel(null, null, null);
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.marker.removeFromParent();
    disposeObject(this.marker);
  }
}
