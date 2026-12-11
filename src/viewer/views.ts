import { Box3, MathUtils, Sphere, Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export type ViewName = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'iso';

const VIEW_DIRECTIONS: Record<ViewName, Vector3> = {
  front: new Vector3(0, 0, 1),
  back: new Vector3(0, 0, -1),
  left: new Vector3(-1, 0, 0),
  right: new Vector3(1, 0, 0),
  top: new Vector3(0, 1, 0),
  bottom: new Vector3(0, -1, 0),
  iso: new Vector3(1, 1, 1).normalize(),
};

const VIEW_UP: Record<ViewName, Vector3> = {
  front: new Vector3(0, 1, 0),
  back: new Vector3(0, 1, 0),
  left: new Vector3(0, 1, 0),
  right: new Vector3(0, 1, 0),
  top: new Vector3(0, 0, -1),
  bottom: new Vector3(0, 0, 1),
  iso: new Vector3(0, 1, 0),
};

export function boxRadius(box: Box3): number {
  const sphere = box.getBoundingSphere(new Sphere());
  return Math.max(sphere.radius, 1e-6);
}

export function distanceForBox(camera: PerspectiveCamera, box: Box3): number {
  const radius = boxRadius(box);
  const verticalFov = MathUtils.degToRad(camera.fov);
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * Math.max(camera.aspect, 1e-6));
  const limitingFov = Math.max(1e-4, Math.min(verticalFov, horizontalFov));
  return (radius / Math.sin(limitingFov / 2)) * 1.15;
}

function applyNearFar(camera: PerspectiveCamera, radius: number, distance: number): void {
  camera.near = Math.max(radius / 1000, 1e-5);
  camera.far = Math.max(distance + radius * 20, camera.near * 1000);
  camera.updateProjectionMatrix();
}

export function fitCamera(camera: PerspectiveCamera, controls: OrbitControls, box: Box3): number {
  const center = box.getCenter(new Vector3());
  const radius = boxRadius(box);
  const distance = distanceForBox(camera, box);

  const direction = camera.position.clone().sub(controls.target);
  if (direction.lengthSq() < 1e-12) direction.set(1, 1, 1);
  direction.normalize();

  camera.position.copy(center).addScaledVector(direction, distance);
  controls.target.copy(center);
  applyNearFar(camera, radius, distance);
  controls.update();
  return distance;
}

export function applyView(camera: PerspectiveCamera, controls: OrbitControls, box: Box3, view: ViewName): void {
  const center = box.getCenter(new Vector3());
  const direction = VIEW_DIRECTIONS[view].clone().normalize();
  const distance = distanceForBox(camera, box);
  const radius = boxRadius(box);

  camera.up.copy(VIEW_UP[view]);
  camera.position.copy(center).addScaledVector(direction, distance);
  controls.target.copy(center);
  applyNearFar(camera, radius, distance);
  controls.update();
}
