
import { Point, Polygon } from '../types';
import * as d3 from 'd3';

// Calculate polygon area in pixels squared, then convert to meters squared
export const calculateArea = (polygon: Polygon, scaleRatio: number): number => {
  if (!polygon || polygon.length < 3) return 0;
  // D3 polygonArea returns signed area, take absolute
  const pixelArea = Math.abs(d3.polygonArea(polygon.map(p => [p.x, p.y])));
  // Convert px² to m²: Area_m = Area_px / (scale^2)
  return pixelArea / (scaleRatio * scaleRatio);
};

// Vector math helpers
const normalize = (v: Point): Point => {
  const len = Math.sqrt(v.x * v.x + v.y * v.y);
  return len === 0 ? { x: 0, y: 0 } : { x: v.x / len, y: v.y / len };
};

const perpendicular = (v: Point): Point => ({ x: -v.y, y: v.x });

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const scale = (v: Point, s: number): Point => ({ x: v.x * s, y: v.y * s });

export const getDistance = (p1: Point, p2: Point) => {
  return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
};

/**
 * Creates a rectangle polygon centered at a point.
 */
export const createRectangle = (center: Point, width: number, height: number): Polygon => {
  const halfW = width / 2;
  const halfH = height / 2;
  return [
    { x: center.x - halfW, y: center.y - halfH }, // Top-Left
    { x: center.x + halfW, y: center.y - halfH }, // Top-Right
    { x: center.x + halfW, y: center.y + halfH }, // Bottom-Right
    { x: center.x - halfW, y: center.y + halfH }, // Bottom-Left
  ];
};

/**
 * Creates a rotated rectangle polygon.
 * angle is in radians.
 */
export const createRotatedRectangle = (center: Point, width: number, height: number, angleRad: number): Polygon => {
  const halfW = width / 2;
  const halfH = height / 2;
  
  // Unrotated corners relative to center
  const corners = [
    { x: -halfW, y: -halfH },
    { x: halfW, y: -halfH },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH },
  ];

  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  return corners.map(p => ({
    x: center.x + (p.x * cos - p.y * sin),
    y: center.y + (p.x * sin + p.y * cos)
  }));
};

/**
 * Calculates the angle of a line segment (p1 -> p2) in radians.
 */
export const getLineAngle = (p1: Point, p2: Point): number => {
  return Math.atan2(p2.y - p1.y, p2.x - p1.x);
};

/**
 * Finds the closest point on a line segment (a-b) to point p.
 */
export const getClosestPointOnSegment = (p: Point, a: Point, b: Point): Point => {
  const atob = { x: b.x - a.x, y: b.y - a.y };
  const atop = { x: p.x - a.x, y: p.y - a.y };
  const len2 = atob.x * atob.x + atob.y * atob.y;
  let dot = atop.x * atob.x + atop.y * atob.y;
  const t = Math.min(1, Math.max(0, dot / len2));
  return {
    x: a.x + atob.x * t,
    y: a.y + atob.y * t
  };
};

/**
 * Offsets a polygon. 
 * distances: can be a single number (uniform offset) or an array of numbers (per edge).
 * If array, distances[i] applies to the edge from polygon[i] to polygon[i+1].
 */
export const offsetPolygon = (polygon: Polygon, distances: number | number[]): Polygon => {
  if (!polygon || polygon.length < 3) return [];

  const edges = [];
  const len = polygon.length;
  const isUniform = typeof distances === 'number';

  for (let i = 0; i < len; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % len];
    
    const edgeDir = sub(p2, p1);
    const normal = normalize(perpendicular(edgeDir));
    
    const dist = isUniform ? (distances as number) : (distances as number[])[i];
    const offset = scale(normal, dist); 
    
    edges.push({
      p: add(p1, offset), // Point on the shifted line
      dir: normalize(edgeDir) // Direction of the shifted line (same as original)
    });
  }

  const newPoly: Polygon = [];
  for (let i = 0; i < len; i++) {
    const line1 = edges[i];
    const line2 = edges[(i + 1) % len];

    const det = line1.dir.x * line2.dir.y - line1.dir.y * line2.dir.x;
    
    // Parallel lines or colinear (should not happen in valid simple polygon corners usually)
    if (Math.abs(det) < 1e-10) {
      newPoly.push(line1.p); 
      continue;
    }
    
    const dx = line2.p.x - line1.p.x;
    const dy = line2.p.y - line1.p.y;
    
    const u = (dx * line1.dir.y - dy * line1.dir.x) / det;
    
    const intersection = {
      x: line2.p.x + u * line2.dir.x,
      y: line2.p.y + u * line2.dir.y
    };

    newPoly.push(intersection);
  }

  return newPoly;
};

// --- Polygon Tracing from Bitmap (Moore-Neighbor Tracing) ---

// Simplify polygon using a basic distance threshold (Ramer-Douglas-Peucker lite)
export const simplifyPolygon = (points: Point[], tolerance: number): Point[] => {
  if (points.length <= 2) return points;

  const sqTolerance = tolerance * tolerance;
  
  // Always keep first point
  const newPoints = [points[0]];
  let lastPoint = points[0];

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const dx = p.x - lastPoint.x;
    const dy = p.y - lastPoint.y;
    const sqDist = dx * dx + dy * dy;

    if (sqDist > sqTolerance) {
      newPoints.push(p);
      lastPoint = p;
    }
  }

  return newPoints;
};

export const traceMaskToPolygon = (
  imageData: Uint8ClampedArray,
  width: number,
  height: number
): Polygon => {
  // 1. Find a starting foreground pixel (alpha > 0)
  let startX = -1;
  let startY = -1;
  
  // Scan line by line
  outer: for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = imageData[(y * width + x) * 4 + 3];
      if (alpha > 128) { // threshold
        startX = x;
        startY = y;
        break outer;
      }
    }
  }

  if (startX === -1) return []; // Empty mask

  // 2. Moore-Neighbor Tracing
  const points: Point[] = [];
  const startPoint = { x: startX, y: startY };
  points.push(startPoint);

  let cx = startX;
  let cy = startY;
  
  // Directions: N, NE, E, SE, S, SW, W, NW (Clockwise)
  const neighbors = [
    { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 }, { x: 1, y: 1 },
    { x: 0, y: 1 }, { x: -1, y: 1 }, { x: -1, y: 0 }, { x: -1, y: -1 }
  ];

  let backtrack = 6; // West relative to current
  
  let maxIter = width * height * 2; // Safety break
  let iter = 0;

  while (iter < maxIter) {
    let foundNext = false;
    
    // Check neighbors in clockwise order starting from backtrack
    for (let i = 0; i < 8; i++) {
      const idx = (backtrack + 1 + i) % 8; // Start checking clockwise from after backtrack
      const nx = cx + neighbors[idx].x;
      const ny = cy + neighbors[idx].y;

      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const alpha = imageData[(ny * width + nx) * 4 + 3];
        if (alpha > 128) {
          cx = nx;
          cy = ny;
          points.push({ x: cx, y: cy });
          backtrack = (idx + 4) % 8;
          foundNext = true;
          break;
        }
      }
    }

    if (!foundNext) break; // Isolated pixel or error
    if (cx === startX && cy === startY) break;
    iter++;
  }

  return simplifyPolygon(points, 2.0); // 2px tolerance
};