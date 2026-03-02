import { Constraints } from './types';

export const DEFAULT_CONSTRAINTS: Constraints = {
  setback: 0.5, // Standard setback from road center often results in ~0.5m effect on boundary if narrow
  wallSetback: 0.5, // Common civil code default
  optionalClearance: 0,
  kenpeiRate: 60, // Default 60%
  yosekiRate: 200, // Default 200%
};

export const MOCK_POLYGON_DATA = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 350, y: 300 },
  { x: 150, y: 350 },
  { x: 50, y: 200 },
];

export const APP_NAME = "LandScope AI";