export type ChartToolId =
  | 'pointer'
  | 'crosshair'
  | 'hline'
  | 'vline'
  | 'trendline'
  | 'text'
  | 'measure';

export interface ChartAnchorPoint {
  brickIndex: number;
  price: number;
  time?: string;
}

export interface HLineDrawing {
  id: string;
  type: 'hline';
  price: number;
}

export interface VLineDrawing {
  id: string;
  type: 'vline';
  brickIndex: number;
  time?: string;
}

export interface TrendlineDrawing {
  id: string;
  type: 'trendline';
  p1: ChartAnchorPoint;
  p2: ChartAnchorPoint;
}

export interface TextDrawing {
  id: string;
  type: 'text';
  brickIndex: number;
  price: number;
  text: string;
}

export interface MeasureDrawing {
  id: string;
  type: 'measure';
  p1: ChartAnchorPoint;
  p2: ChartAnchorPoint;
}

export type ChartDrawing =
  | HLineDrawing
  | VLineDrawing
  | TrendlineDrawing
  | TextDrawing
  | MeasureDrawing;

export interface ChartViewportState {
  visibleBrickCount: number;
  panOffsetFromRight: number;
  followLatest: boolean;
  pricePanOffset?: number;
  priceScaleFactor?: number;
}
