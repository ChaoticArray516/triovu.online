export const STL_EXTENSION = '.stl';
export const SAMPLE_URL = '/samples/example-cube.stl';
export const SAMPLE_FILE_NAME = 'example-cube.stl';

/**
 * Temporary local safety ceiling for Batch 3a testing. This is not a verified
 * device maximum; the UI states that device validation is still pending.
 */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_LABEL = '20 MiB';
export const PARSE_TIMEOUT_MS = 60_000;
export const WORKER_CANCEL_GRACE_MS = 500;

export type StlErrorCode =
  | 'ERR_EXT'
  | 'ERR_EMPTY'
  | 'ERR_TOO_LARGE'
  | 'ERR_SIGNATURE'
  | 'ERR_BINARY_LENGTH'
  | 'ERR_ASCII_TOKEN'
  | 'ERR_MEMORY'
  | 'ERR_TIMEOUT'
  | 'ERR_CANCELED'
  | 'ERR_WORKER'
  | 'ERR_RENDERER'
  | 'ERR_SAMPLE'
  | 'ERR_SNAPSHOT'
  | 'ERR_BOUNDS';

export const STL_ERROR_MESSAGES: Record<StlErrorCode, string> = {
  ERR_EXT: 'This file is not an STL file.',
  ERR_EMPTY: 'This STL file is empty.',
  ERR_TOO_LARGE: `This file is larger than the current limit (${MAX_FILE_LABEL}).`,
  ERR_SIGNATURE: 'This file does not look like a valid STL file.',
  ERR_BINARY_LENGTH: 'This STL file appears truncated or corrupted.',
  ERR_ASCII_TOKEN: 'This ASCII STL file could not be parsed.',
  ERR_MEMORY: 'Not enough memory to open this file on this device.',
  ERR_TIMEOUT: 'Parsing took too long and was stopped.',
  ERR_CANCELED: 'The operation was cancelled.',
  ERR_WORKER: 'The viewer worker could not start. Reload the page to try again.',
  ERR_RENDERER: 'The 3D renderer could not start. Reload the page to try again.',
  ERR_SAMPLE: 'The sample model could not be loaded. Choose a local STL file or try again.',
  ERR_SNAPSHOT: 'Snapshot failed. Try again.',
  ERR_BOUNDS: 'The model has no measurable bounds.',
};

export function isStlFileName(name: string): boolean {
  return name.toLowerCase().endsWith(STL_EXTENSION);
}
