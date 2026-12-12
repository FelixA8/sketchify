import type { Point } from './types';

export const GRID_SIZE = 20;
export const GRID_MAJOR_INTERVAL = 5;

export function snapToGrid(point: Point): Point {
  return { x: Math.round(point.x / GRID_SIZE) * GRID_SIZE, y: Math.round(point.y / GRID_SIZE) * GRID_SIZE };
}
