import {
  MAX_FILE_BYTES,
  PARSE_TIMEOUT_MS,
  SAMPLE_FILE_NAME,
  SAMPLE_URL,
  STL_ERROR_MESSAGES,
  isStlFileName,
  type StlErrorCode,
} from '../formats/stl';
import { Group } from 'three/webgpu';
import type { ParseResultPayload, ParseStage } from '../workers/protocol';
import { ViewerScene } from './scene';
import { StlModel } from './model';
import { StlWorkerClient } from './worker-client';
import { ClippingController, type ClipAxisControls } from './clipping';
import { MeasurementController, type MeasurementUi } from './measurement';
import { createSnapshotBlob, downloadBlob } from './export';
import { SNAPSHOT_FILENAME, SNAPSHOT_MAX_EDGE, SNAPSHOT_MAX_PIXELS } from './limits';
import { ViewerState, type ViewerPhase } from './state';
import {
  conversionFactor,
  formatArea,
  formatLength,
  formatVolume,
  isUnit,
  UNIT_LABEL,
  type UnitState,
} from './units';
import type { DisplayMode, BackgroundMode } from './materials';
import type { CreateViewerOptions, ViewerHandle } from './types';
import type { ViewName } from './views';

const VIEW_NAMES: readonly ViewName[] = ['front', 'back', 'left', 'right', 'top', 'bottom', 'iso'];
const RETRYABLE_FILE_ERRORS: readonly StlErrorCode[] = ['ERR_SIGNATURE', 'ERR_BINARY_LENGTH', 'ERR_ASCII_TOKEN', 'ERR_MEMORY', 'ERR_TIMEOUT', 'ERR_WORKER'];

interface ViewerUi {
  status: HTMLElement;
  progress: HTMLProgressElement;
  toolbar: HTMLElement;
  cancel: HTMLButtonElement;
  retry: HTMLButtonElement;
  fit: HTMLButtonElement;
  viewSelect: HTMLSelectElement;
  modeInputs: HTMLInputElement[];
  backgroundInputs: HTMLInputElement[];
  snapshot: HTMLButtonElement;
  fullscreen: HTMLButtonElement;
  copy: HTMLButtonElement;
  sourceUnit: HTMLSelectElement;
  displayUnit: HTMLSelectElement;
  sourceUnitLabel: HTMLElement;
  placeholder: HTMLElement;
  modelLabel: HTMLElement;
  backend: HTMLElement;
  triangles: HTMLElement;
  bbox: HTMLElement;
  surfaceArea: HTMLElement;
  volume: HTMLElement;
  statsNote: HTMLElement;
  pickingStatus: HTMLElement;
  measurement: MeasurementUi;
  clipboardFallback: HTMLElement;
  clipboardText: HTMLElement;
}

interface StatUi {
  triangles: HTMLElement;
  bbox: HTMLElement;
  surfaceArea: HTMLElement;
  volume: HTMLElement;
}

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required viewer element: ${selector}`);
  return element;
}

function queryStats(root: ParentNode): StatUi {
  return {
    triangles: requireElement(root, '[data-stat="triangles"]'),
    bbox: requireElement(root, '[data-stat="bbox"]'),
    surfaceArea: requireElement(root, '[data-stat="surface-area"]'),
    volume: requireElement(root, '[data-stat="volume"]'),
  };
}

function queryUi(shell: HTMLElement): ViewerUi {
  const stats = queryStats(shell);
  return {
    status: requireElement(shell, '[data-status]'),
    progress: requireElement<HTMLProgressElement>(shell, '[data-progress]'),
    toolbar: requireElement(shell, '[data-viewer-toolbar]'),
    cancel: requireElement<HTMLButtonElement>(shell, '[data-action="cancel"]'),
    retry: requireElement<HTMLButtonElement>(shell, '[data-action="retry"]'),
    fit: requireElement<HTMLButtonElement>(shell, '[data-action="fit"]'),
    viewSelect: requireElement<HTMLSelectElement>(shell, '[data-view-select]'),
    modeInputs: [...shell.querySelectorAll<HTMLInputElement>('input[data-mode]')],
    backgroundInputs: [...shell.querySelectorAll<HTMLInputElement>('input[data-background-value]')],
    snapshot: requireElement<HTMLButtonElement>(shell, '[data-action="snapshot"]'),
    fullscreen: requireElement<HTMLButtonElement>(shell, '[data-action="fullscreen"]'),
    copy: requireElement<HTMLButtonElement>(shell, '[data-action="copy-measurements"]'),
    sourceUnit: requireElement<HTMLSelectElement>(shell, '[data-source-unit]'),
    displayUnit: requireElement<HTMLSelectElement>(shell, '[data-display-unit]'),
    sourceUnitLabel: requireElement(shell, '[data-source-unit-label]'),
    placeholder: requireElement(shell, '[data-viewer-placeholder]'),
    modelLabel: requireElement(shell, '[data-model-label]'),
    backend: requireElement(shell, '[data-backend]'),
    triangles: stats.triangles,
    bbox: stats.bbox,
    surfaceArea: stats.surfaceArea,
    volume: stats.volume,
    statsNote: requireElement(shell, '[data-stat-note]'),
    pickingStatus: requireElement(shell, '[data-picking-status]'),
    measurement: {
      list: requireElement<HTMLOListElement>(shell, '[data-measure-list]'),
      empty: requireElement(shell, '[data-measure-empty]'),
      toggle: requireElement<HTMLButtonElement>(shell, '[data-action="measure-toggle"]'),
      clear: requireElement<HTMLButtonElement>(shell, '[data-action="clear-measurements"]'),
      snap: requireElement<HTMLSelectElement>(shell, '[data-snap-mode]'),
    },
    clipboardFallback: requireElement(shell, '[data-clipboard-fallback]'),
    clipboardText: requireElement(shell, '[data-clipboard-text]'),
  };
}

function queryClipControls(shell: HTMLElement): Record<'x' | 'y' | 'z', ClipAxisControls> {
  const make = (axis: 'x' | 'y' | 'z'): ClipAxisControls => ({
    enable: requireElement<HTMLInputElement>(shell, `[data-clip-enable="${axis}"]`),
    position: requireElement<HTMLInputElement>(shell, `[data-clip-position="${axis}"]`),
    flip: requireElement<HTMLButtonElement>(shell, `[data-clip-flip="${axis}"]`),
  });
  return { x: make('x'), y: make('y'), z: make('z') };
}

function safeName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 96);
}

function isViewName(value: string): value is ViewName {
  return (VIEW_NAMES as readonly string[]).includes(value);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

export class ViewerApp implements ViewerHandle {
  private readonly shell: HTMLElement;
  private readonly ui: ViewerUi;
  private readonly scene: ViewerScene;
  private readonly state = new ViewerState();
  private readonly worker = new StlWorkerClient();
  private readonly units: UnitState = { source: 'mm', display: 'mm' };
  private readonly clipping: ClippingController;
  private readonly measurement: MeasurementController;
  private readonly measurementGroup: Group;
  private readonly cleanups: Array<() => void> = [];

  private model: StlModel | null = null;
  private modelSource: 'sample' | 'user' | null = null;
  private stats: ParseResultPayload | null = null;
  private activeTaskId = 0;
  private sampleAbort: AbortController | null = null;
  private lastUserFile: File | null = null;
  private lastAction: 'sample' | 'file' | null = null;
  private retryAvailable = false;
  private busy = false;
  private exporting = false;
  private disposed = false;

  constructor(shell: HTMLElement, options: CreateViewerOptions = {}) {
    this.shell = shell;
    this.ui = queryUi(shell);
    const canvasHost = requireElement<HTMLElement>(shell, '[data-canvas-host]');
    this.scene = new ViewerScene(canvasHost, options);
    this.clipping = new ClippingController(this.scene.clippingGroup, queryClipControls(shell));
    this.measurementGroup = new Group();
    this.scene.scene.add(this.measurementGroup);
    this.measurement = new MeasurementController({
      camera: this.scene.camera,
      canvas: this.scene.canvas,
      group: this.measurementGroup,
      ui: this.ui.measurement,
      units: this.units,
      isClipped: (point) => this.clipping.isPointClipped(point),
      onStatus: (text) => this.setStatus(text),
      onChange: () => this.updateUiEnabled(),
    });
  }

  async init(): Promise<void> {
    this.setPhase('initializing');
    this.setStatus('Preparing the 3D viewer…');
    this.hideProgress();
    try {
      const backend = await this.scene.init();
      this.ui.backend.textContent = `Renderer: ${backend}`;
      this.shell.dataset.rendererBackend = backend.startsWith('WebGPU') ? 'webgpu' : 'webgl2';
      this.ui.fullscreen.disabled = false;
      this.shell.dataset.canvasBackground = 'light';
      this.shell.dataset.canvasMode = 'solid';
      this.ui.sourceUnit.value = this.units.source;
      this.ui.displayUnit.value = this.units.display;
      this.ui.sourceUnitLabel.textContent = this.units.source;
      this.ui.viewSelect.value = 'iso';
      for (const input of this.ui.modeInputs) input.checked = input.value === 'solid';
      for (const input of this.ui.backgroundInputs) input.checked = input.value === 'light';
      for (const input of this.ui.backgroundInputs) input.disabled = false;
      this.bindUi();
      this.updateStats();
      this.updateUiEnabled();
      this.setPhase('idle');
      this.setStatus('Viewer ready. Choose an STL file to begin.');
    } catch (error) {
      this.shell.dataset.errorCode = 'ERR_RENDERER';
      this.setPhase('error');
      this.setStatus(STL_ERROR_MESSAGES.ERR_RENDERER);
      this.hideProgress();
      throw error;
    }
  }

  private bindUi(): void {
    const onFit = (): void => {
      if (!this.model) return;
      this.scene.fit(this.model.box);
      this.setStatus('Fit to view.');
    };
    const onView = (): void => {
      if (!this.model) return;
      const value = this.ui.viewSelect.value;
      if (!isViewName(value)) return;
      this.scene.setView(this.model.box, value);
      this.setStatus(`View: ${value === 'iso' ? 'Isometric' : value.charAt(0).toUpperCase() + value.slice(1)}.`);
    };
    const onMode = (): void => {
      const input = this.ui.modeInputs.find((candidate) => candidate.checked);
      if (!input) return;
      const mode = input.value as DisplayMode;
      this.model?.setDisplayMode(mode);
      this.shell.dataset.canvasMode = mode;
    };
    const onBackground = (): void => {
      const input = this.ui.backgroundInputs.find((candidate) => candidate.checked);
      if (!input) return;
      const background = input.value as BackgroundMode;
      this.scene.setBackground(background);
      this.model?.setBackground(background);
      this.shell.dataset.canvasBackground = background;
      this.scene.host.dataset.canvasBackground = background;
    };
    const onSnapshot = (): void => {
      void this.snapshot();
    };
    const onFullscreen = (): void => {
      void this.toggleFullscreen();
    };
    const onCopy = (): void => {
      void this.copyMeasurements();
    };
    const onCancel = (): void => this.cancel();
    const onRetry = (): void => this.retry();
    const onSourceUnit = (): void => {
      const value = this.ui.sourceUnit.value;
      if (!isUnit(value)) return;
      this.units.source = value;
      this.updateUnitsUi();
    };
    const onDisplayUnit = (): void => {
      const value = this.ui.displayUnit.value;
      if (!isUnit(value)) return;
      this.units.display = value;
      this.updateUnitsUi();
    };
    const onCanvasPointerDown = (): void => {
      this.scene.canvas.focus({ preventScroll: true });
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as Element | null;
      if (target && typeof target.closest === 'function' && target.closest('input, select, textarea, [contenteditable="true"]')) return;

      if (event.key.toLowerCase() === 'm' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (!this.model) return;
        event.preventDefault();
        this.measurement.toggle();
        return;
      }
      if (event.key === 'Escape') {
        this.measurement.escape();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        const active = document.activeElement;
        const inCanvas = active === this.scene.canvas;
        const inMeasureList = active instanceof Element && active.closest('[data-measure-list]') !== null;
        const noFocusedControl = active === null || active === document.body;
        if (!inCanvas && !inMeasureList && !noFocusedControl) return;
        if (!this.model) return;
        event.preventDefault();
        this.measurement.deleteSelected();
      }
    };
    const onPageHide = (event: PageTransitionEvent): void => {
      if (!event.persisted) void this.dispose();
    };

    this.ui.fit.addEventListener('click', onFit);
    this.ui.viewSelect.addEventListener('change', onView);
    for (const input of this.ui.modeInputs) input.addEventListener('change', onMode);
    for (const input of this.ui.backgroundInputs) input.addEventListener('change', onBackground);
    this.ui.snapshot.addEventListener('click', onSnapshot);
    this.ui.fullscreen.addEventListener('click', onFullscreen);
    this.ui.copy.addEventListener('click', onCopy);
    this.ui.cancel.addEventListener('click', onCancel);
    this.ui.retry.addEventListener('click', onRetry);
    this.ui.sourceUnit.addEventListener('change', onSourceUnit);
    this.ui.displayUnit.addEventListener('change', onDisplayUnit);
    this.scene.canvas.addEventListener('pointerdown', onCanvasPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', onPageHide);

    this.cleanups.push(
      () => this.ui.fit.removeEventListener('click', onFit),
      () => this.ui.viewSelect.removeEventListener('change', onView),
      ...this.ui.modeInputs.map((input) => () => input.removeEventListener('change', onMode)),
      ...this.ui.backgroundInputs.map((input) => () => input.removeEventListener('change', onBackground)),
      () => this.ui.snapshot.removeEventListener('click', onSnapshot),
      () => this.ui.fullscreen.removeEventListener('click', onFullscreen),
      () => this.ui.copy.removeEventListener('click', onCopy),
      () => this.ui.cancel.removeEventListener('click', onCancel),
      () => this.ui.retry.removeEventListener('click', onRetry),
      () => this.ui.sourceUnit.removeEventListener('change', onSourceUnit),
      () => this.ui.displayUnit.removeEventListener('change', onDisplayUnit),
      () => this.scene.canvas.removeEventListener('pointerdown', onCanvasPointerDown),
      () => document.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('pagehide', onPageHide),
    );
  }

  private setPhase(phase: ViewerPhase): void {
    this.state.phase = phase;
    this.shell.dataset.viewerState = phase;
  }

  private setStatus(text: string): void {
    this.ui.status.textContent = text;
  }

  private setProgress(stage: ParseStage, ratio?: number): void {
    const labels: Record<ParseStage, string> = {
      Reading: 'Reading file',
      Parsing: 'Parsing model',
      Building: 'Building acceleration data',
    };
    if (ratio === undefined) {
      this.ui.progress.hidden = true;
      this.setStatus(`${labels[stage]}…`);
      return;
    }
    this.ui.progress.hidden = false;
    this.ui.progress.value = Math.max(0, Math.min(1, ratio));
    this.setStatus(`${labels[stage]}… ${Math.round(ratio * 100)}%`);
  }

  private hideProgress(): void {
    this.ui.progress.hidden = true;
  }

  private beginTask(source: 'sample' | 'user'): number {
    const previous = this.activeTaskId;
    const taskId = this.state.beginTask();
    this.activeTaskId = taskId;
    this.lastAction = source === 'sample' ? 'sample' : 'file';
    this.busy = true;
    this.retryAvailable = false;
    this.sampleAbort?.abort();
    this.sampleAbort = null;
    if (previous > 0 && previous !== taskId) this.worker.cancel(previous);
    delete this.shell.dataset.errorCode;
    this.updateUiEnabled();
    return taskId;
  }

  async loadSample(): Promise<void> {
    if (this.disposed) return;
    const taskId = this.beginTask('sample');
    this.setPhase('sample-loading');
    this.setStatus('Loading the sample model…');
    this.hideProgress();
    const controller = new AbortController();
    this.sampleAbort = controller;
    try {
      const response = await fetch(SAMPLE_URL, { signal: controller.signal });
      if (!response.ok) throw new Error(`Sample HTTP ${response.status}`);
      const blob = await response.blob();
      if (!this.state.isCurrent(taskId) || controller.signal.aborted) return;
      const file = new File([blob], SAMPLE_FILE_NAME, { type: 'model/stl' });
      await this.parseFile(file, taskId, 'sample');
    } catch {
      if (!this.state.isCurrent(taskId) || controller.signal.aborted) return;
      this.fail('ERR_SAMPLE');
    } finally {
      if (this.sampleAbort === controller) this.sampleAbort = null;
    }
  }

  async loadFile(file: File): Promise<void> {
    if (this.disposed) return;
    const taskId = this.beginTask('user');
    this.lastUserFile = file;
    if (!isStlFileName(file.name)) {
      this.fail('ERR_EXT');
      return;
    }
    if (file.size === 0) {
      this.fail('ERR_EMPTY');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      this.fail('ERR_TOO_LARGE');
      return;
    }
    this.setPhase('file-reading');
    this.setStatus(`Opening ${safeName(file.name)}…`);
    this.hideProgress();
    await this.parseFile(file, taskId, 'user');
  }

  private async parseFile(file: File, taskId: number, source: 'sample' | 'user'): Promise<void> {
    try {
      const payload = await this.worker.parse(file, {
        taskId,
        timeoutMs: PARSE_TIMEOUT_MS,
        onProgress: (stage, ratio) => {
          if (!this.state.isCurrent(taskId)) return;
          if (stage === 'Reading') {
            this.setPhase(source === 'sample' ? 'sample-loading' : 'file-reading');
            this.setProgress('Reading');
          } else if (stage === 'Parsing') {
            this.setPhase('parsing');
            this.setProgress('Parsing', ratio);
          } else {
            this.setPhase('building');
            this.setProgress('Building');
          }
        },
      });
      if (!this.state.isCurrent(taskId)) return;

      this.setPhase('building');
      this.setStatus('Uploading to GPU…');
      this.hideProgress();
      await nextFrame();
      if (!this.state.isCurrent(taskId)) return;

      this.attachModel(payload, source, file.name);
      this.busy = false;
      this.activeTaskId = 0;
      this.setPhase(source === 'sample' ? 'ready-sample' : 'ready-user');
      this.setStatus(
        source === 'sample'
          ? 'Sample model loaded. Drag to rotate, right-drag to pan, scroll to zoom.'
          : 'Model loaded. Drag to rotate, right-drag to pan, scroll to zoom.',
      );
      this.updateUiEnabled();
    } catch (error) {
      if (!this.state.isCurrent(taskId)) return;
      const code = (error as { code?: StlErrorCode }).code ?? 'ERR_SIGNATURE';
      if (code === 'ERR_CANCELED') return;
      const message = error instanceof Error ? error.message : undefined;
      this.fail(code, message);
    }
  }

  private fail(code: StlErrorCode, message?: string): void {
    this.busy = false;
    this.activeTaskId = 0;
    this.shell.dataset.errorCode = code;
    this.setPhase('error');
    this.setStatus(message || STL_ERROR_MESSAGES[code] || STL_ERROR_MESSAGES.ERR_SIGNATURE);
    this.hideProgress();
    if (this.lastAction === 'sample') {
      this.retryAvailable = true;
    } else if (this.lastAction === 'file' && this.lastUserFile) {
      this.retryAvailable = RETRYABLE_FILE_ERRORS.includes(code);
    } else {
      this.retryAvailable = false;
    }
    this.updateUiEnabled();
  }

  private attachModel(payload: ParseResultPayload, source: 'sample' | 'user', name: string): void {
    this.releaseModel();
    const model = new StlModel(payload, this.scene.getBackground());
    this.scene.clippingGroup.add(model.mesh);
    this.model = model;
    this.modelSource = source;
    this.stats = payload;
    this.scene.updateHelpers(model.box);
    this.clipping.setModel(model.box);
    this.measurement.setModel(model.mesh, model.bvh, model.box);
    const mode = this.ui.modeInputs.find((input) => input.checked)?.value as DisplayMode | undefined;
    if (mode) model.setDisplayMode(mode);
    this.scene.fit(model.box);
    this.ui.placeholder.hidden = true;
    this.ui.modelLabel.textContent = source === 'sample' ? 'Sample: 10 mm cube' : `File: ${safeName(name)}`;
    this.ui.pickingStatus.textContent = model.hasAcceleration
      ? 'Picking: BVH-accelerated'
      : 'Picking: basic (BVH unavailable)';
    this.ui.pickingStatus.hidden = false;
    this.updateStats();
    this.updateUiEnabled();
  }

  private releaseModel(): void {
    this.measurement.setModel(null, null, null);
    this.clipping.setModel(null);
    if (this.model) {
      this.scene.clippingGroup.remove(this.model.mesh);
      this.model.dispose();
      this.model = null;
    }
    this.modelSource = null;
    this.stats = null;
    this.scene.updateHelpers(null);
    this.ui.placeholder.hidden = false;
    this.ui.modelLabel.textContent = 'No model loaded';
    this.ui.pickingStatus.hidden = true;
    this.hideClipboardFallback();
    this.updateStats();
  }

  private updateStats(): void {
    if (!this.stats) {
      this.ui.triangles.textContent = '—';
      this.ui.bbox.textContent = '—';
      this.ui.surfaceArea.textContent = '—';
      this.ui.volume.textContent = '—';
      this.ui.statsNote.hidden = true;
      this.ui.statsNote.textContent = '';
      return;
    }

    const factor = conversionFactor(this.units.source, this.units.display);
    const display = this.units.display;
    const sizeX = this.stats.bbox.max[0] - this.stats.bbox.min[0];
    const sizeY = this.stats.bbox.max[1] - this.stats.bbox.min[1];
    const sizeZ = this.stats.bbox.max[2] - this.stats.bbox.min[2];

    this.ui.triangles.textContent = this.stats.triangleCount.toLocaleString('en-US');
    this.ui.bbox.textContent = [
      formatLength(sizeX, factor, display),
      formatLength(sizeY, factor, display),
      formatLength(sizeZ, factor, display),
    ].join(' × ');
    this.ui.surfaceArea.textContent = formatArea(this.stats.surfaceArea, factor, display);
    this.ui.volume.textContent = this.stats.isWatertight
      ? this.stats.orientationConsistent
        ? formatVolume(this.stats.volume, factor, display)
        : 'Approx. (inconsistent winding)'
      : 'Approx. (open mesh)';

    if (this.stats.warnings.length > 0) {
      this.ui.statsNote.textContent = this.stats.warnings.join(' ');
      this.ui.statsNote.hidden = false;
    } else {
      this.ui.statsNote.textContent = '';
      this.ui.statsNote.hidden = true;
    }
  }

  private updateUnitsUi(): void {
    this.ui.sourceUnitLabel.textContent = this.units.source === 'inch' ? 'inch' : this.units.source;
    this.ui.sourceUnit.value = this.units.source;
    this.ui.displayUnit.value = this.units.display;
    this.measurement.updateUnits();
    this.updateStats();
  }

  private updateUiEnabled(): void {
    const hasModel = this.model !== null;
    this.ui.fit.disabled = !hasModel;
    this.ui.viewSelect.disabled = !hasModel;
    for (const input of this.ui.modeInputs) input.disabled = !hasModel;
    this.ui.sourceUnit.disabled = !hasModel;
    this.ui.displayUnit.disabled = !hasModel;
    this.ui.copy.disabled = !hasModel;
    this.ui.snapshot.disabled = !hasModel || this.exporting;
    this.ui.cancel.disabled = !this.busy;
    this.ui.retry.hidden = !this.retryAvailable;
    this.ui.retry.disabled = !this.retryAvailable;
    this.ui.retry.textContent = this.lastAction === 'sample' ? 'Retry sample' : 'Retry';
    this.ui.toolbar.dataset.ready = String(hasModel);
  }

  private getVolumeText(): string {
    if (!this.stats) return '—';
    if (!this.stats.isWatertight) return 'Approx. (open mesh)';
    if (!this.stats.orientationConsistent) return 'Approx. (inconsistent winding)';
    const factor = conversionFactor(this.units.source, this.units.display);
    return formatVolume(this.stats.volume, factor, this.units.display);
  }

  private buildCopyText(): string {
    if (!this.stats) return '';
    const factor = conversionFactor(this.units.source, this.units.display);
    const display = this.units.display;
    const sizeX = this.stats.bbox.max[0] - this.stats.bbox.min[0];
    const sizeY = this.stats.bbox.max[1] - this.stats.bbox.min[1];
    const sizeZ = this.stats.bbox.max[2] - this.stats.bbox.min[2];
    const bbox = [
      formatLength(sizeX, factor, display),
      formatLength(sizeY, factor, display),
      formatLength(sizeZ, factor, display),
    ].join(' × ');
    const lines = [
      'Triovu STL measurements',
      `Assumed source unit: ${this.units.source === 'inch' ? 'inch' : this.units.source}`,
      `Display unit: ${UNIT_LABEL[display]}`,
      `Bounding box (X × Y × Z): ${bbox}`,
      `Surface area: ${formatArea(this.stats.surfaceArea, factor, display)}`,
      `Volume: ${this.getVolumeText()}`,
    ];
    const measurements = this.measurement.getCopyLines();
    if (measurements.length === 0) {
      lines.push('Measurements: none');
    } else {
      lines.push(...measurements);
    }
    return lines.join('\n');
  }

  private showClipboardFallback(text: string): void {
    this.ui.clipboardFallback.hidden = false;
    this.ui.clipboardText.textContent = text;
    this.ui.clipboardText.focus();
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(this.ui.clipboardText);
      selection.addRange(range);
    }
  }

  private hideClipboardFallback(): void {
    this.ui.clipboardFallback.hidden = true;
    this.ui.clipboardText.textContent = '';
  }

  private async copyMeasurements(): Promise<void> {
    if (!this.stats) {
      this.setStatus('Open an STL file first.');
      return;
    }
    const text = this.buildCopyText();
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard API unavailable.');
      }
      await navigator.clipboard.writeText(text);
      this.hideClipboardFallback();
      this.setStatus('Measurements copied to the clipboard.');
    } catch {
      this.showClipboardFallback(text);
      this.setStatus('Clipboard access was denied. Select the text below and copy it manually.');
    }
  }

  private async snapshot(): Promise<void> {
    if (!this.model || this.exporting) return;
    this.exporting = true;
    this.ui.snapshot.setAttribute('aria-busy', 'true');
    this.updateUiEnabled();
    this.setStatus('Rendering snapshot…');
    try {
      const labels = this.measurement.getSnapshotLabels();
      this.measurement.setLabelsVisible(false);
      this.scene.renderNow();
      const blob = await createSnapshotBlob({
        sourceCanvas: this.scene.canvas,
        camera: this.scene.camera,
        labels,
        maxEdge: SNAPSHOT_MAX_EDGE,
        maxPixels: SNAPSHOT_MAX_PIXELS,
      });
      this.measurement.setLabelsVisible(true);
      this.scene.renderNow();
      downloadBlob(blob, SNAPSHOT_FILENAME);
      this.setStatus(`Snapshot saved as ${SNAPSHOT_FILENAME}.`);
    } catch {
      this.measurement.setLabelsVisible(true);
      this.scene.renderNow();
      this.shell.dataset.errorCode = 'ERR_SNAPSHOT';
      this.setStatus(STL_ERROR_MESSAGES.ERR_SNAPSHOT);
    } finally {
      this.exporting = false;
      this.ui.snapshot.removeAttribute('aria-busy');
      this.updateUiEnabled();
    }
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      await this.scene.toggleFullscreen();
    } catch {
      this.setStatus('Fullscreen is not available in this browser.');
    }
  }

  private retry(): void {
    if (!this.retryAvailable) return;
    if (this.lastAction === 'sample') {
      void this.loadSample();
    } else if (this.lastUserFile) {
      void this.loadFile(this.lastUserFile);
    }
  }

  cancel(): void {
    if (!this.busy) return;
    const taskId = this.activeTaskId;
    this.state.invalidate();
    this.activeTaskId = 0;
    this.busy = false;
    this.sampleAbort?.abort();
    this.sampleAbort = null;
    if (taskId > 0) this.worker.cancel(taskId);
    this.retryAvailable = false;
    this.hideProgress();
    if (this.model) {
      this.setPhase(this.modelSource === 'sample' ? 'ready-sample' : 'ready-user');
      this.setStatus('Cancelled. The previous model is still loaded.');
    } else {
      this.setPhase('idle');
      this.setStatus('Cancelled.');
    }
    this.updateUiEnabled();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.busy = false;
    this.sampleAbort?.abort();
    this.sampleAbort = null;
    if (this.activeTaskId > 0) this.worker.cancel(this.activeTaskId);
    this.worker.dispose();
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    if (this.model) {
      this.scene.clippingGroup.remove(this.model.mesh);
      this.model.dispose();
      this.model = null;
    }
    this.modelSource = null;
    this.stats = null;
    this.measurement.dispose();
    this.clipping.dispose();
    this.measurementGroup.removeFromParent();
    await this.scene.dispose();
    this.hideClipboardFallback();
    this.shell.dataset.viewerState = 'destroyed';
  }
}

export async function createViewer(shell: HTMLElement, options: CreateViewerOptions = {}): Promise<ViewerHandle> {
  const app = new ViewerApp(shell, options);
  try {
    await app.init();
    return app;
  } catch (error) {
    await app.dispose();
    throw error;
  }
}
