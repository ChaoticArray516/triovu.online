export interface FormatEntry {
  readonly id: string;
  readonly label: string;
  readonly status: 'available';
  readonly batch: '3a' | '3b' | '3c' | '3d' | '3e';
  readonly extensions: readonly string[];
  readonly accept: string;
}

export const STL_FORMAT: FormatEntry = {
  id: 'stl',
  label: 'STL',
  status: 'available',
  batch: '3a',
  extensions: ['.stl'],
  accept: '.stl,model/stl',
};

export const FORMATS: readonly FormatEntry[] = [STL_FORMAT];

export function getFormat(id: string): FormatEntry | undefined {
  return FORMATS.find((format) => format.id === id);
}
