import { Color, DoubleSide, MeshBasicMaterial, MeshStandardMaterial, type Material } from 'three/webgpu';

export type DisplayMode = 'solid' | 'wireframe' | 'xray';
export type BackgroundMode = 'light' | 'dark';

const SOLID_COLOR: Record<BackgroundMode, number> = {
  light: 0x9fb1c8,
  dark: 0xc7d5e6,
};

const WIRE_COLOR: Record<BackgroundMode, number> = {
  light: 0x2f6fed,
  dark: 0x7fb0ff,
};

export function createDisplayMaterial(mode: DisplayMode, background: BackgroundMode): Material {
  if (mode === 'xray') {
    return new MeshBasicMaterial({
      color: new Color(0x4a90e2),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: DoubleSide,
    });
  }

  if (mode === 'wireframe') {
    return new MeshStandardMaterial({
      color: new Color(WIRE_COLOR[background]),
      metalness: 0.1,
      roughness: 0.6,
      wireframe: true,
      side: DoubleSide,
    });
  }

  return new MeshStandardMaterial({
    color: new Color(SOLID_COLOR[background]),
    metalness: 0.1,
    roughness: 0.65,
    side: DoubleSide,
  });
}
