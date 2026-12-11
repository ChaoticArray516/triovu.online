import type { ViewerHandle } from '../viewer/types';

const shell = document.querySelector<HTMLElement>('[data-viewer-shell]');

if (shell) {
  const canvasHost = shell.querySelector<HTMLElement>('[data-canvas-host]');
  const fileInput = shell.querySelector<HTMLInputElement>('[data-file-input]');
  const dropZone = shell.querySelector<HTMLElement>('[data-drop-zone]');
  const status = shell.querySelector<HTMLElement>('[data-status]');
  const progress = shell.querySelector<HTMLProgressElement>('[data-progress]');

  let viewer: ViewerHandle | null = null;
  let pendingFile: File | null = null;
  let started = false;
  let importing = false;
  let observer: IntersectionObserver | null = null;
  let forceWebGL = import.meta.env.DEV && new URLSearchParams(window.location.search).has('forceWebGL');

  const setStatus = (text: string): void => {
    if (status) status.textContent = text;
  };

  const hideProgress = (): void => {
    if (progress) progress.hidden = true;
  };

  const reportStartError = (): void => {
    shell.dataset.viewerState = 'error';
    if (!shell.dataset.errorCode) shell.dataset.errorCode = 'ERR_RENDERER';
    setStatus('The viewer could not start. Reload the page to try again.');
    hideProgress();
  };

  const startViewer = async (): Promise<void> => {
    importing = true;
    shell.dataset.viewerState = 'importing';
    setStatus('Preparing the viewer…');
    hideProgress();
    try {
      const { createViewer } = await import('../viewer/bootstrap');
      const handle = await createViewer(shell, { forceWebGL });
      viewer = handle;
      shell.dataset.viewerReady = 'true';
      if (pendingFile) {
        const file = pendingFile;
        pendingFile = null;
        await handle.loadFile(file);
      } else {
        await handle.loadSample();
      }
    } catch {
      reportStartError();
    } finally {
      importing = false;
    }
  };

  const startOnce = (): void => {
    if (started) return;
    started = true;
    observer?.disconnect();
    observer = null;
    void startViewer();
  };

  const handleFile = (file: File): void => {
    pendingFile = file;
    if (!started) startOnce();
    if (viewer) {
      const queued = pendingFile;
      pendingFile = null;
      if (queued) void viewer.loadFile(queued);
      return;
    }
    if (importing) {
      setStatus('Your file will open as soon as the viewer is ready.');
    } else if (shell.dataset.viewerState === 'error') {
      setStatus('The viewer could not start. Reload the page to try again.');
    } else {
      setStatus('Your file will open when the viewer starts.');
    }
  };

  if (canvasHost) {
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) startOnce();
        },
        { threshold: 0.01 },
      );
      observer.observe(canvasHost);
    } else {
      startOnce();
    }
  }

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const files = fileInput.files;
      if (!files || files.length === 0) return;
      const file = files[0];
      fileInput.value = '';
      if (files.length > 1) setStatus('Only the first file was opened.');
      handleFile(file);
    });
  }

  if (dropZone) {
    const onDragOver = (event: DragEvent): void => {
      event.preventDefault();
      dropZone.classList.add('is-dragging');
    };
    const onDragLeave = (): void => {
      dropZone.classList.remove('is-dragging');
    };
    const onDrop = (event: DragEvent): void => {
      event.preventDefault();
      dropZone.classList.remove('is-dragging');
      const files = event.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const file = files[0];
      if (files.length > 1) setStatus('Only the first file was opened.');
      handleFile(file);
    };
    dropZone.addEventListener('dragover', onDragOver);
    dropZone.addEventListener('dragleave', onDragLeave);
    dropZone.addEventListener('drop', onDrop);
  }

  if (import.meta.env.DEV) {
    const debugWindow = window as unknown as {
      __triovu?: {
        viewer: ViewerHandle | null;
        reload: (options?: { forceWebGL?: boolean }) => Promise<void>;
        openUrl: (url: string, name?: string) => Promise<void>;
      };
    };
    debugWindow.__triovu = {
      get viewer() {
        return viewer;
      },
      async reload(options?: { forceWebGL?: boolean }) {
        if (viewer) {
          await viewer.dispose();
          viewer = null;
        }
        shell.dataset.viewerReady = 'false';
        pendingFile = null;
        started = true;
        forceWebGL = options?.forceWebGL ?? true;
        await startViewer();
      },
      async openUrl(url: string, name = 'debug.stl') {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        handleFile(new File([blob], name, { type: 'model/stl' }));
      },
    };
  }

  window.addEventListener('pagehide', (event: PageTransitionEvent) => {
    if (event.persisted) return;
    observer?.disconnect();
    observer = null;
    void viewer?.dispose();
  });
}
