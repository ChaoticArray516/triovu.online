import type { Material, Mesh, Object3D, Texture } from 'three/webgpu';

function disposeMaterial(material: Material): void {
  const textures = material as Material & Record<string, unknown>;
  for (const value of Object.values(textures)) {
    if (value && typeof value === 'object' && 'isTexture' in value && (value as Texture).isTexture) {
      (value as Texture).dispose();
    }
  }
  material.dispose();
}

export function disposeMaterialArray(material: Material | Material[] | undefined): void {
  if (!material) return;
  if (Array.isArray(material)) {
    for (const entry of material) disposeMaterial(entry);
  } else {
    disposeMaterial(material);
  }
}

export function disposeObject(root: Object3D): void {
  root.traverse((child: Object3D) => {
    const geometry = (child as Mesh).geometry;
    if (geometry && typeof geometry.dispose === 'function') geometry.dispose();
    const material = (child as Mesh).material;
    if (material) disposeMaterialArray(material as Material | Material[]);
  });
}

export function removeAndDispose(root: Object3D): void {
  root.removeFromParent();
  disposeObject(root);
}
