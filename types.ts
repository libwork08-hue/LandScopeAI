
export interface Point {
  x: number;
  y: number;
}

export type Polygon = Point[];

export enum ProjectStatus {
  DRAFT = 'DRAFT',
  ANALYZING = 'ANALYZING',
  COMPLETED = 'COMPLETED',
}

export enum EdgeType {
  ROAD = 'ROAD',         // 道路境界
  NEIGHBOR = 'NEIGHBOR', // 隣地境界
  OTHER = 'OTHER'        // その他
}

export interface DetectedCoordinate {
  label: string;      // e.g., "TopRight Cross", "K1"
  realX: number;      // The coordinate value written on the map (World X)
  realY: number;      // The coordinate value written on the map (World Y)
  imgX: number;       // Normalized X position on image (0-1000)
  imgY: number;       // Normalized Y position on image (0-1000)
}

export interface Project {
  id: string;
  name: string;
  updatedAt: Date;
  status: ProjectStatus;
  imageUri?: string; // Data URL
  scaleRatio?: number; // Pixels per Meter
  polygons: {
    boundary: Polygon;
    buildable?: Polygon;
  };
  constraints: Constraints;
  address?: string; // Analyzed address
}

export interface Constraints {
  setback: number; // Meters (Road setback)
  wallSetback: number; // Meters (Neighbor setback)
  optionalClearance: number; // Meters (Civil code, etc.)
  kenpeiRate: number; // Percentage (建蔽率)
  yosekiRate: number; // Percentage (容積率)
}

export interface AnalysisResult {
  totalAreaM2: number;
  buildableAreaM2: number;
  reductionRatio: number;
}

// Gemini specific types if needed internally
export interface GeminiParseResult {
  text: string;
  polygons?: Point[][];
  address?: string;
  coordinates?: DetectedCoordinate[]; // Array of found coordinates
}