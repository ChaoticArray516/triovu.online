import {
  AxesHelper,
  Box3,
  ClippingGroup,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Timer,
  Vector3,
  WebGPURenderer,
  type Material,
} from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyView, fitCamera, type ViewName } from './views';
import type { BackgroundMode } from './materials';
import { disposeObject } from './dispose';

const LIGHT_BACKGROUND = 0xf5f6f8;
const DARK_BACKGROUND = 0x14161a;
const LIGHT_GRID = 0xd6dde7;
const DARK_GRID = 0x2c3440;

export interface ViewerSceneOptions {
  forceWebGL?: boolean;
}

export class ViewerScene {
  readonly host: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGPURenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly clippingGroup: ClippingGroup;
  readonly backendLabel: string;

  private readonly timer = new Timer();
  private readonly helperGroup = new Group();
  private resizeObserver: ResizeObserver | null = null;
  private background: BackgroundMode = 'light';
  private helperBox: Box3 | null = null;
  private disposed = false;
  private paused = false;
  private running = false;

  constructor(host: HTMLElement, options: ViewerSceneOptions = {}) {
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'viewer__scene-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute(
      'aria-label',
      '3D STL viewport. Drag to rotate, right-drag to pan, and scroll to zoom. Press M to toggle measurement mode.',
    );
    host.appendChild(this.canvas);

    this.renderer = new WebGPURenderer({
      canvas: this.canvas,
      antialias: true,
      forceWebGL: options.forceWebGL === true,
    });

    this.scene = new Scene();
    this.scene.background = new Color(LIGHT_BACKGROUND);
    this.camera = new PerspectiveCamera(50, 1, 0.01, 10000);
    this.camera.position.set(40, 30, 40);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 0);
    this.controls.update();

    this.clippingGroup = new ClippingGroup();
    this.scene.add(this.clippingGroup, this.helperGroup);

    this.addLights();
    this.backendLabel = 'starting';
  }

  private addLights(): void {
    const hemisphere = new HemisphereLight(0xffffff, 0x445566, 2.4);
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(1, 1.5, 1);
    const fill = new DirectionalLight(0xffffff, 0.9);
    fill.position.set(-1, 0.5, -0.8);
    this.scene.add(hemisphere, key, fill);
  }

  async init(): Promise<string> {
    await this.renderer.init();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.resize();
    this.timer.connect(document);
    this.timer.reset();
    this.startLoop();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);

    const backend = this.renderer.backend as unknown as {
      isWebGPUBackend?: boolean;
      isWebGLBackend?: boolean;
    };
    if (backend.isWebGPUBackend === true) return 'WebGPU';
    if (backend.isWebGLBackend === true) return 'WebGL2 (automatic fallback)';
    return 'unknown';
  }

  private loop = (): void => {
    if (this.disposed || this.paused) return;
    this.timer.update();
    const delta = Math.min(0.1, Math.max(0, this.timer.getDelta()));
    this.controls.update(delta);
    this.renderer.render(this.scene, this.camera);
  };

  private startLoop(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.renderer.setAnimationLoop(this.loop);
  }

  private stopLoop(): void {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  private onVisibilityChange = (): void => {
    if (this.disposed) return;
    this.paused = document.hidden;
    if (this.paused) {
      this.stopLoop();
    } else {
      this.timer.reset();
      this.startLoop();
      this.renderNow();
    }
  };

  private onFullscreenChange = (): void => {
    this.resize();
  };

  resize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  renderNow(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
  }

  getBackground(): BackgroundMode {
    return this.background;
  }

  setBackground(background: BackgroundMode): void {
    if (this.background === background) return;
    this.background = background;
    this.scene.background = new Color(background === 'dark' ? DARK_BACKGROUND : LIGHT_BACKGROUND);
    if (this.helperBox) this.updateHelpers(this.helperBox);
    this.renderNow();
  }

  updateHelpers(box: Box3 | null): void {
    this.helperBox = box ? box.clone() : null;
    for (const child of [...this.helperGroup.children]) {
      child.removeFromParent();
      disposeObject(child);
    }
    if (!box) return;

    const size = box.getSize(new Vector3());
    const maxDimension = Math.max(size.x, size.y, size.z, 1e-3);
    const gridSize = maxDimension * 3;
    const gridColor = this.background === 'dark' ? DARK_GRID : LIGHT_GRID;
    const grid = new GridHelper(gridSize, 20, gridColor, gridColor);
    grid.position.y = box.min.y - maxDimension * 0.02;
    const gridMaterial = grid.material as Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.42;
    gridMaterial.depthWrite = false;
    this.helperGroup.add(grid);

    const axes = new AxesHelper(maxDimension * 1.25);
    axes.position.copy(box.min);
    this.helperGroup.add(axes);
  }

  fit(box: Box3): void {
    fitCamera(this.camera, this.controls, box);
    this.renderNow();
  }

  setView(box: Box3, view: ViewName): void {
    applyView(this.camera, this.controls, box, view);
    this.renderNow();
  }

  async toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement === this.host) {
      await document.exitFullscreen();
    } else {
      await this.host.requestFullscreen();
    }
  }

  get isFullscreen(): boolean {
    return document.fullscreenElement === this.host;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    this.controls.dispose();
    this.timer.dispose();
    for (const child of [...this.helperGroup.children]) {
      child.removeFromParent();
      disposeObject(child);
    }
    this.scene.clear();
    await this.renderer.dispose();
    this.canvas.remove();
  }
}
