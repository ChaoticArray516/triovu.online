import type { StlErrorCode } from '../formats/stl';
import { STL_ERROR_MESSAGES } from '../formats/stl';
import type { ParseStage, ParseResultPayload } from './protocol';

const FACET_PATTERN =
  /facet\s+normal\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+outer\s+loop\s+vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+endloop\s+endfacet/gi;
const FACET_TOKEN_PATTERN = /\bfacet\b/gi;

const WELD_LIMIT = 2 ** 21;
const EDGE_DIR_OFFSET = 32768;
const EDGE_COUNT_UNIT = 65536;

export type CancelCheck = () => void;
export type ProgressReporter = (stage: ParseStage, ratio?: number) => void;

export class ParseStoppedError extends Error {
  constructor() {
    super('Parse cancelled');
    this.name = 'ParseStoppedError';
  }
}

export class StlParseError extends Error {
  readonly code: StlErrorCode;

  constructor(code: StlErrorCode, message = STL_ERROR_MESSAGES[code]) {
    super(message);
    this.name = 'StlParseError';
    this.code = code;
  }
}

export interface ParsedStl {
  positions: Float32Array;
  triangleCount: number;
  storedNormalZeros: number;
  trailingBytes: number;
}

export interface GeometryStats {
  surfaceArea: number;
  volume: number;
  isWatertight: boolean;
  orientationConsistent: boolean;
  topologyChecked: boolean;
  warnings: string[];
  bbox: ParseResultPayload['bbox'];
}

function toNumber(token: string): number {
  const value = Number.parseFloat(token);
  if (!Number.isFinite(value)) {
    throw new StlParseError('ERR_ASCII_TOKEN');
  }
  return value;
}

function headerKind(bytes: Uint8Array): 'ascii' | 'solid' | null {
  const sampleLength = Math.min(bytes.length, 65536);
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, sampleLength));
  if (!/^\s*solid\b/i.test(sample)) return null;
  return /facet\s+normal/i.test(sample) ? 'ascii' : 'solid';
}

function binaryDeclaration(bytes: Uint8Array): { count: number; expected: number } | null {
  if (bytes.length < 84) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  return { count, expected: 84 + count * 50 };
}

function yieldToMessages(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function parseBinaryStl(bytes: Uint8Array, count: number, checkCancel: CancelCheck, report: ProgressReporter): Promise<ParsedStl> {
  const expected = 84 + count * 50;
  if (count === 0) throw new StlParseError('ERR_EMPTY');
  if (expected > bytes.length) throw new StlParseError('ERR_BINARY_LENGTH');

  let positions: Float32Array;
  try {
    positions = new Float32Array(count * 9);
  } catch {
    throw new StlParseError('ERR_MEMORY');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 84;
  let storedNormalZeros = 0;

  for (let triangle = 0; triangle < count; triangle += 1) {
    const nx = view.getFloat32(offset, true);
    const ny = view.getFloat32(offset + 4, true);
    const nz = view.getFloat32(offset + 8, true);
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
      throw new StlParseError('ERR_SIGNATURE');
    }
    if (nx === 0 && ny === 0 && nz === 0) storedNormalZeros += 1;

    const base = triangle * 9;
    for (let component = 0; component < 9; component += 1) {
      const value = view.getFloat32(offset + 12 + component * 4, true);
      if (!Number.isFinite(value)) throw new StlParseError('ERR_SIGNATURE');
      positions[base + component] = value;
    }

    offset += 50;

    if (triangle % 20000 === 0) {
      checkCancel();
      report('Parsing', (triangle + 1) / count);
      await yieldToMessages();
    }
  }

  report('Parsing', 1);
  return { positions, triangleCount: count, storedNormalZeros, trailingBytes: bytes.length - expected };
}

async function parseAsciiStl(bytes: Uint8Array, checkCancel: CancelCheck, report: ProgressReporter): Promise<ParsedStl> {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const declaredFacets = (text.match(FACET_TOKEN_PATTERN) ?? []).length;
  if (declaredFacets === 0) throw new StlParseError('ERR_ASCII_TOKEN');

  let positions: Float32Array;
  try {
    positions = new Float32Array(declaredFacets * 9);
  } catch {
    throw new StlParseError('ERR_MEMORY');
  }

  FACET_PATTERN.lastIndex = 0;
  let parsed = 0;
  let storedNormalZeros = 0;
  let match = FACET_PATTERN.exec(text);

  while (match) {
    const nx = toNumber(match[1]);
    const ny = toNumber(match[2]);
    const nz = toNumber(match[3]);
    if (nx === 0 && ny === 0 && nz === 0) storedNormalZeros += 1;

    const base = parsed * 9;
    positions[base] = toNumber(match[4]);
    positions[base + 1] = toNumber(match[5]);
    positions[base + 2] = toNumber(match[6]);
    positions[base + 3] = toNumber(match[7]);
    positions[base + 4] = toNumber(match[8]);
    positions[base + 5] = toNumber(match[9]);
    positions[base + 6] = toNumber(match[10]);
    positions[base + 7] = toNumber(match[11]);
    positions[base + 8] = toNumber(match[12]);

    parsed += 1;

    if (parsed % 5000 === 0) {
      checkCancel();
      report('Parsing', parsed / declaredFacets);
      await yieldToMessages();
    }

    match = FACET_PATTERN.exec(text);
  }

  if (parsed !== declaredFacets) throw new StlParseError('ERR_ASCII_TOKEN');
  if (parsed === 0) throw new StlParseError('ERR_EMPTY');

  report('Parsing', 1);
  return {
    positions: parsed === declaredFacets ? positions : positions.slice(0, parsed * 9),
    triangleCount: parsed,
    storedNormalZeros,
    trailingBytes: 0,
  };
}

export async function parseStlBytes(
  bytes: Uint8Array,
  checkCancel: CancelCheck,
  report: ProgressReporter,
): Promise<ParsedStl> {
  if (bytes.length === 0) throw new StlParseError('ERR_EMPTY');
  checkCancel();

  const declaration = binaryDeclaration(bytes);
  const header = headerKind(bytes);

  if (declaration && declaration.expected === bytes.length) {
    return parseBinaryStl(bytes, declaration.count, checkCancel, report);
  }
  if (header === 'ascii') {
    return parseAsciiStl(bytes, checkCancel, report);
  }
  if (!declaration) {
    if (header === 'solid') return parseAsciiStl(bytes, checkCancel, report);
    throw new StlParseError('ERR_SIGNATURE');
  }
  if (declaration.expected > bytes.length) throw new StlParseError('ERR_BINARY_LENGTH');
  return parseBinaryStl(bytes, declaration.count, checkCancel, report);
}

export async function computeGeometryStats(
  positions: Float32Array,
  triangleCount: number,
  storedNormalZeros: number,
  trailingBytes: number,
  checkCancel: CancelCheck,
): Promise<GeometryStats> {
  if (triangleCount === 0) throw new StlParseError('ERR_EMPTY');

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const bbox: ParseResultPayload['bbox'] = {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };

  const sizeX = maxX - minX;
  const sizeY = maxY - minY;
  const sizeZ = maxZ - minZ;
  const diagonal = Math.hypot(sizeX, sizeY, sizeZ);
  const weldQuantum = diagonal > 0 ? diagonal * 1e-6 : 1e-6;

  const weldIds = new Map<string, number>();
  const edges = new Map<number, number>();
  const topologyChecked = triangleCount * 3 < WELD_LIMIT;

  let surfaceArea = 0;
  let signedVolume = 0;
  let degenerateTriangles = 0;
  let boundaryEdges = 0;
  let nonManifoldEdges = 0;
  let orientationMismatches = 0;

  const vertexId = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x / weldQuantum)},${Math.round(y / weldQuantum)},${Math.round(z / weldQuantum)}`;
    const existing = weldIds.get(key);
    if (existing !== undefined) return existing;
    const next = weldIds.size;
    weldIds.set(key, next);
    return next;
  };

  const addEdge = (from: number, to: number): void => {
    if (from === to) return;
    const low = from < to ? from : to;
    const high = from < to ? to : from;
    const key = low * WELD_LIMIT + high;
    const direction = from < to ? 1 : -1;
    const packed = edges.get(key);
    if (packed === undefined) {
      edges.set(key, EDGE_COUNT_UNIT + (direction + EDGE_DIR_OFFSET));
      return;
    }
    const count = Math.floor(packed / EDGE_COUNT_UNIT);
    const dirSum = (packed % EDGE_COUNT_UNIT) - EDGE_DIR_OFFSET;
    if (count < 65535) {
      edges.set(key, (count + 1) * EDGE_COUNT_UNIT + (dirSum + direction + EDGE_DIR_OFFSET));
    }
  };

  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const base = triangle * 9;
    const ax = positions[base];
    const ay = positions[base + 1];
    const az = positions[base + 2];
    const bx = positions[base + 3];
    const by = positions[base + 4];
    const bz = positions[base + 5];
    const cx = positions[base + 6];
    const cy = positions[base + 7];
    const cz = positions[base + 8];

    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    const crossX = aby * acz - abz * acy;
    const crossY = abz * acx - abx * acz;
    const crossZ = abx * acy - aby * acx;
    const area = Math.hypot(crossX, crossY, crossZ) * 0.5;
    surfaceArea += area;
    if (area === 0) degenerateTriangles += 1;

    signedVolume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;

    if (topologyChecked) {
      const ia = vertexId(ax, ay, az);
      const ib = vertexId(bx, by, bz);
      const ic = vertexId(cx, cy, cz);
      if (ia === ib || ib === ic || ic === ia) {
        degenerateTriangles += 1;
      } else {
        addEdge(ia, ib);
        addEdge(ib, ic);
        addEdge(ic, ia);
      }
    }

    if (triangle % 20000 === 0) {
      checkCancel();
      await yieldToMessages();
    }
  }

  if (topologyChecked) {
    for (const packed of edges.values()) {
      const count = Math.floor(packed / EDGE_COUNT_UNIT);
      const dirSum = (packed % EDGE_COUNT_UNIT) - EDGE_DIR_OFFSET;
      if (count === 1) {
        boundaryEdges += 1;
      } else if (count > 2) {
        nonManifoldEdges += 1;
      } else if (count === 2 && dirSum !== 0) {
        orientationMismatches += 1;
      }
    }
  }

  const warnings: string[] = [];
  if (storedNormalZeros > 0) {
    warnings.push(`${storedNormalZeros} triangle(s) had a missing or zero normal; geometric normals were used.`);
  }
  if (trailingBytes > 0) {
    warnings.push(`The binary STL had ${trailingBytes} trailing byte(s), which were ignored.`);
  }
  if (degenerateTriangles > 0) {
    warnings.push(`${degenerateTriangles} degenerate or zero-area triangle(s) were found.`);
  }
  if (!topologyChecked) {
    warnings.push('Topology checking was skipped because the mesh is too large for this safety pass.');
  } else {
    if (boundaryEdges > 0) warnings.push(`${boundaryEdges} open edge(s) were found; the mesh is not watertight.`);
    if (nonManifoldEdges > 0) warnings.push(`${nonManifoldEdges} non-manifold edge(s) were found.`);
    if (orientationMismatches > 0) warnings.push(`${orientationMismatches} edge(s) had inconsistent winding.`);
  }

  return {
    surfaceArea,
    volume: Math.abs(signedVolume),
    isWatertight: topologyChecked && boundaryEdges === 0 && nonManifoldEdges === 0,
    orientationConsistent: topologyChecked && orientationMismatches === 0 && nonManifoldEdges === 0,
    topologyChecked,
    warnings,
    bbox,
  };
}
