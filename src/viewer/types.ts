export interface ViewerHandle {
  loadSample(): Promise<void>;
  loadFile(file: File): Promise<void>;
  cancel(): void;
  dispose(): Promise<void>;
}

export interface CreateViewerOptions {
  forceWebGL?: boolean;
}
