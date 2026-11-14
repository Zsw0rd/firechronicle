import type { Coordinate } from './types';
import type { MultiPolygon, Polygon } from 'geojson';

function turn([ax, ay]: Coordinate, [bx, by]: Coordinate, [cx, cy]: Coordinate) {
  return Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
}

function intersects(a: Coordinate, b: Coordinate, c: Coordinate, d: Coordinate) {
  const overlap = [0, 1].every((i) => Math.max(Math.min(a[i], b[i]), Math.min(c[i], d[i])) <= Math.min(Math.max(a[i], b[i]), Math.max(c[i], d[i])));
  return overlap && turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0;
}

export function readPolygon(input: string): Coordinate[] | null {
  if (input.length > 3600) return null;
  const coordinates = input.split(';').map((point) => point.split(','));
  if (coordinates.length < 3 || coordinates.length > 40 || coordinates.some((point) =>
    point.length !== 2 || point.some((value) => !/^-?\d{1,3}(?:\.\d{1,6})?$/.test(value)))) return null;
  const vertices = coordinates.map(([lon, lat]): Coordinate => [Number(lon), Number(lat)]);
  if (vertices.some(([x, y]) => Math.abs(x) > 180 || Math.abs(y) > 90) || new Set(vertices.map(String)).size !== vertices.length) return null;
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 2; j < vertices.length; j++) {
      if (i === 0 && j === vertices.length - 1) continue;
      if (intersects(vertices[i], vertices[i + 1], vertices[j], vertices[(j + 1) % vertices.length])) return null;
    }
  }
  const [origin] = vertices;
  const signedArea = vertices.reduce((sum, a, index) => {
    const b = vertices[(index + 1) % vertices.length];
    return sum + (a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1]);
  }, 0);
  return Math.abs(signedArea) < 1e-10 ? null : vertices;
}

export function containsPoint(vertices: Coordinate[], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [ax, ay] = vertices[j];
    const [bx, by] = vertices[i];
    const cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
    if (Math.abs(cross) < 1e-10 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && y >= Math.min(ay, by) && y <= Math.max(ay, by)) return true;
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function polygonBounds(vertices: Coordinate[]): [number, number, number, number] {
  return [Math.min(...vertices.map(([x]) => x)), Math.min(...vertices.map(([, y]) => y)),
    Math.max(...vertices.map(([x]) => x)), Math.max(...vertices.map(([, y]) => y))];
}

export function intersectsRegion(vertices: Coordinate[], geometry: Polygon | MultiPolygon) {
  const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as Coordinate[][][];
  const [west, south, east, north] = polygonBounds(vertices);
  return polygons.some(([shell, ...holes]) => {
    if (vertices.some(([x, y]) => containsPoint(shell, x, y) && !holes.some((hole) => containsPoint(hole, x, y)))) return true;
    if (shell.some(([x, y]) => x >= west && x <= east && y >= south && y <= north && containsPoint(vertices, x, y))) return true;
    return [shell, ...holes].some((ring) => ring.slice(1).some((b, i) => {
      const a = ring[i];
      if (Math.max(a[0], b[0]) < west || Math.min(a[0], b[0]) > east || Math.max(a[1], b[1]) < south || Math.min(a[1], b[1]) > north) return false;
      return vertices.some((p, j) => intersects(a, b, p, vertices[(j + 1) % vertices.length]));
    }));
  });
}
