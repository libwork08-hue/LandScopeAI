import React, { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import { Point, Polygon, EdgeType } from '../types';
import { ZoomIn, ZoomOut, Maximize, MousePointer2, Crosshair } from 'lucide-react';
import { Button } from './Button';

interface CanvasEditorProps {
  imageUri: string;
  boundary: Polygon;
  buildable?: Polygon;
  parkingPolygons?: Polygon[];
  parkingClearancePolygons?: Polygon[]; // Used for masking the buildable area
  scaleRatio: number; // px per meter
  isEditing: boolean;
  onBoundaryChange: (newBoundary: Polygon) => void;
  onParkingChange?: (newParkingPolygons: Polygon[]) => void;
  mode: 'view' | 'edit_boundary' | 'calibrate' | 'edit_edge' | 'edit_parking' | 'select_buildable_edge';
  onCalibrationClick?: (point: Point) => void;
  overlayMode?: boolean; 
  edgeTypes?: EdgeType[];
  onEdgeClick?: (index: number) => void;
  onBuildableEdgeClick?: (index: number) => void;
  selectedBuildableEdgeIndex?: number | null;
}

export const CanvasEditor: React.FC<CanvasEditorProps> = ({
  imageUri,
  boundary,
  buildable,
  parkingPolygons = [],
  parkingClearancePolygons = [],
  isEditing,
  onBoundaryChange,
  onParkingChange,
  mode,
  onCalibrationClick,
  overlayMode = false,
  edgeTypes,
  onEdgeClick,
  onBuildableEdgeClick,
  selectedBuildableEdgeIndex
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomBehavior = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const loadedImageUri = useRef<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number, h: number } | null>(null);
  
  const [markers, setMarkers] = useState<Point[]>([]);
  
  // Magnifier State
  const [magnifier, setMagnifier] = useState<{
    show: boolean;
    imgX: number;
    imgY: number;
    screenX: number;
    screenY: number;
  }>({ show: false, imgX: 0, imgY: 0, screenX: 0, screenY: 0 });

  // Refs for stable access in D3 callbacks
  const boundaryRef = useRef(boundary);
  const parkingRef = useRef(parkingPolygons);
  const onBoundaryChangeRef = useRef(onBoundaryChange);
  const onParkingChangeRef = useRef(onParkingChange);
  const onEdgeClickRef = useRef(onEdgeClick);
  const onBuildableEdgeClickRef = useRef(onBuildableEdgeClick);
  const containerRefStable = useRef<HTMLDivElement>(null);

  // Sync refs
  useEffect(() => {
    containerRefStable.current = containerRef.current;
  });

  useEffect(() => {
    boundaryRef.current = boundary;
    parkingRef.current = parkingPolygons;
    onBoundaryChangeRef.current = onBoundaryChange;
    onParkingChangeRef.current = onParkingChange;
    onEdgeClickRef.current = onEdgeClick;
    onBuildableEdgeClickRef.current = onBuildableEdgeClick;
  }, [boundary, parkingPolygons, onBoundaryChange, onParkingChange, onEdgeClick, onBuildableEdgeClick]);

  useEffect(() => {
    if (mode !== 'calibrate') {
      setMarkers([]);
    }
  }, [mode]);

  // --- Zoom & Pan Setup ---
  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return;
    const svg = d3.select(svgRef.current);
    const g = svg.select(".content-group");

    // Initialize zoom behavior
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.05, 50])
      .filter((event) => {
        return !event.button && event.type !== 'dblclick';
      })
      .on("zoom", (event) => {
        g.attr("transform", event.transform);
        const k = event.transform.k;
        
        g.selectAll(".calibration-marker")
          .attr("transform", (d: any) => `translate(${d.x},${d.y}) scale(${1/k})`);
        g.selectAll(".handle")
          .attr("r", 6 / k)
          .attr("stroke-width", 2 / k);
        g.selectAll("path, line")
          .attr("stroke-width", 3 / k);
        
        // Update specific stroke widths for selection mode
        g.selectAll(".buildable-edge-stroke")
           .attr("stroke-width", 6 / k);
      });

    svg.call(zoom);
    zoomBehavior.current = zoom;
  }, []);

  // --- Manual Zoom Controls ---
  const handleZoomIn = () => {
    if (svgRef.current && zoomBehavior.current) {
      d3.select(svgRef.current).transition().duration(300).call(zoomBehavior.current.scaleBy, 1.5);
    }
  };

  const handleZoomOut = () => {
    if (svgRef.current && zoomBehavior.current) {
      d3.select(svgRef.current).transition().duration(300).call(zoomBehavior.current.scaleBy, 0.66);
    }
  };

  const handleZoomFit = () => {
    if (svgRef.current && zoomBehavior.current && containerRef.current && loadedImageUri.current) {
      const img = new Image();
      img.src = loadedImageUri.current;
      img.onload = () => {
         const w = img.naturalWidth;
         const h = img.naturalHeight;
         const container = containerRef.current!;
         const cw = container.clientWidth;
         const ch = container.clientHeight;
         const scale = Math.min(cw / w, ch / h) * 0.90;
         const x = (cw - w * scale) / 2;
         const y = (ch - h * scale) / 2;
         
         d3.select(svgRef.current!)
           .transition().duration(500)
           .call(zoomBehavior.current!.transform, d3.zoomIdentity.translate(x, y).scale(scale));
      };
    }
  };


  // --- Drag Behavior (Vertices & Polygons) ---
  const dragBehavior = useMemo(() => {
    return d3.drag()
      .subject(function(event, d: any) {
          // If it's a handle (has 'p'), return its coordinate
          if (d.p) return { x: d.p.x, y: d.p.y };
          // If it's a polygon body, we use the event coordinate (relative movement)
          return { x: event.x, y: event.y };
      })
      .on("start", function(event, d: any) {
        // Data format can be:
        // Handle: { p: Point, index: number, polyIndex?: number, type: 'boundary' | 'parking' }
        // Body: { points: Polygon, polyIndex: number, type: 'parking' }
        const handleData = d;
        (this as any).__dragInfo = handleData;

        d3.select(this).attr("fill", "yellow");
        
        // Only show magnifier if NOT parking
        if (handleData.type !== 'parking') {
          setMagnifier({
            show: true,
            imgX: event.x,
            imgY: event.y,
            screenX: 0,
            screenY: 0
          });
        }
      })
      .on("drag", function(event, d) {
        const info = (this as any).__dragInfo;
        if (!info) return;

        let screenX = 0;
        let screenY = 0;
        if (containerRefStable.current) {
           const sourceEvent = event.sourceEvent || event;
           const [sx, sy] = d3.pointer(sourceEvent, containerRefStable.current);
           screenX = sx;
           screenY = sy;
        }

        // Only show magnifier if NOT parking
        if (info.type !== 'parking') {
          setMagnifier({
            show: true,
            imgX: event.x,
            imgY: event.y,
            screenX: screenX,
            screenY: screenY
          });
        } else {
          setMagnifier(prev => ({ ...prev, show: false }));
        }

        // Update Position based on Type
        if (info.type === 'boundary') {
            const idx = info.index;
            if (idx === undefined || idx < 0 || idx >= boundaryRef.current.length) return;
            const currentBoundary = boundaryRef.current;
            const newBoundary = [...currentBoundary];
            newBoundary[idx] = { x: event.x, y: event.y };
            onBoundaryChangeRef.current(newBoundary);
            // Update the dragged element
            d3.select(this).attr("cx", event.x).attr("cy", event.y);

        } else if (info.type === 'parking') {
            const polyIdx = info.polyIndex;
            if (polyIdx === undefined) return;
            
            const currentParking = parkingRef.current;
            if (!currentParking || !currentParking[polyIdx]) return;
            
            // Move Whole Polygon Logic for Parking
            let dx = event.dx;
            let dy = event.dy;
            const oldPoly = currentParking[polyIdx];
            
            // 1. Initial Translation
            let tempPoly = oldPoly.map(p => ({ x: p.x + dx, y: p.y + dy }));

            // --- Snapping Logic ---
            const SNAP_DISTANCE = 15 / (d3.zoomTransform(svgRef.current!).k || 1);
            let snapped = false;

            // A. Snap to Other Parking Spaces OR Boundary Vertices (Vertex Snap)
            for (const pMove of tempPoly) {
              if (snapped) break;
              
              // 1. Parking-to-Parking
              for (let i = 0; i < currentParking.length; i++) {
                if (i === polyIdx) continue;
                const otherPoly = currentParking[i];
                for (const pStatic of otherPoly) {
                  const dist = Math.sqrt(Math.pow(pMove.x - pStatic.x, 2) + Math.pow(pMove.y - pStatic.y, 2));
                  if (dist < SNAP_DISTANCE) {
                    dx += (pStatic.x - pMove.x);
                    dy += (pStatic.y - pMove.y);
                    snapped = true;
                    break;
                  }
                }
                if (snapped) break;
              }

              // 2. Parking-to-Boundary (Vertex)
              if (!snapped && boundaryRef.current.length > 0) {
                 for (const pStatic of boundaryRef.current) {
                    const dist = Math.sqrt(Math.pow(pMove.x - pStatic.x, 2) + Math.pow(pMove.y - pStatic.y, 2));
                    if (dist < SNAP_DISTANCE) {
                        dx += (pStatic.x - pMove.x);
                        dy += (pStatic.y - pMove.y);
                        snapped = true;
                        break;
                    }
                 }
              }
            }

            // Recalculate tempPoly if snapped by vertex
            if (snapped) {
               tempPoly = oldPoly.map(p => ({ x: p.x + dx, y: p.y + dy }));
            }

            // B. Snap to Boundary (Line Snap + Auto Rotate)
            // If NOT snapped to parking/vertex, try snapping to boundary edges
            if (!snapped && boundaryRef.current.length > 2) {
               const bPoly = boundaryRef.current;
               
               let bestSnapDist = SNAP_DISTANCE;
               let snapAdjust = { x: 0, y: 0 };
               let bestRotatedPoly = null;

               for (let i = 0; i < tempPoly.length; i++) {
                 const p1 = tempPoly[i];
                 const p2 = tempPoly[(i+1)%tempPoly.length];
                 
                 for (let j = 0; j < bPoly.length; j++) {
                   const b1 = bPoly[j];
                   const b2 = bPoly[(j+1)%bPoly.length];
                   
                   // Find distance of p1 and p2 to infinite line b1-b2
                   const proj1 = getClosestPointOnLine(p1, b1, b2);
                   const proj2 = getClosestPointOnLine(p2, b1, b2);
                   
                   // Check distance of the CENTER of the edge to the line
                   const midP = { x: (p1.x + p2.x)/2, y: (p1.y + p2.y)/2 };
                   const projMid = getClosestPointOnLine(midP, b1, b2);
                   const distMid = getDistance(midP, projMid);
                   
                   if (distMid < bestSnapDist) {
                      bestSnapDist = distMid;
                      
                      // Calculate the translation to snap
                      snapAdjust = { x: projMid.x - midP.x, y: projMid.y - midP.y };
                      
                      // Calculate rotation needed
                      // Boundary Angle
                      const bAngle = Math.atan2(b2.y - b1.y, b2.x - b1.x);
                      
                      // Reconstruct the polygon rotated to bAngle, centered at current center + snapAdjust
                      const currentCenter = { 
                          x: (tempPoly[0].x + tempPoly[2].x)/2 + snapAdjust.x, 
                          y: (tempPoly[0].y + tempPoly[2].y)/2 + snapAdjust.y 
                      };
                      
                      const w = getDistance(oldPoly[0], oldPoly[1]);
                      const h = getDistance(oldPoly[1], oldPoly[2]);
                      
                      let newAngle = bAngle;
                      if (i % 2 !== 0) { // Side edge
                         newAngle = bAngle - Math.PI/2;
                      }

                      const halfW = w / 2;
                      const halfH = h / 2;
                      const cos = Math.cos(newAngle);
                      const sin = Math.sin(newAngle);
                      
                      bestRotatedPoly = [
                        { x: -halfW, y: -halfH },
                        { x: halfW, y: -halfH },
                        { x: halfW, y: halfH },
                        { x: -halfW, y: halfH },
                      ].map(p => ({
                        x: currentCenter.x + (p.x * cos - p.y * sin),
                        y: currentCenter.y + (p.x * sin + p.y * cos)
                      }));
                   }
                 }
               }

               if (bestRotatedPoly) {
                  tempPoly = bestRotatedPoly;
                  snapped = true;
               }
            }
            
            // C. Constraint: Center must be inside boundary
            if (boundaryRef.current.length > 2) {
               const center = {
                 x: (tempPoly[0].x + tempPoly[2].x) / 2,
                 y: (tempPoly[0].y + tempPoly[2].y) / 2
               };
               if (!d3.polygonContains(boundaryRef.current.map(p => [p.x, p.y]), [center.x, center.y])) {
                  // Revert if center is outside
                  return;
               }
            }

            // Apply movement
            const newParking = [...currentParking];
            newParking[polyIdx] = tempPoly;

            if (onParkingChangeRef.current) {
              onParkingChangeRef.current(newParking);
            }
        }
      })
      .on("end", function() {
        const info = (this as any).__dragInfo;
        // Restore color
        if (info && info.type === 'parking') {
           // If it was a handle
           if (info.p) d3.select(this).attr("fill", "#cbd5e1");
           // If it was the body
           else d3.select(this).attr("fill", "rgba(100, 116, 139, 0.5)");
        } else {
           d3.select(this).attr("fill", "white");
        }
        
        delete (this as any).__dragInfo;
        setMagnifier(prev => ({ ...prev, show: false }));
      });
  }, []);

  const getClosestPointOnLine = (p: Point, a: Point, b: Point) => {
    const atob = { x: b.x - a.x, y: b.y - a.y };
    const atop = { x: p.x - a.x, y: p.y - a.y };
    const len2 = atob.x * atob.x + atob.y * atob.y;
    if (len2 === 0) return a;
    const dot = atop.x * atob.x + atop.y * atob.y;
    const t = dot / len2; // Unclamped for infinite line
    return {
      x: a.x + atob.x * t,
      y: a.y + atob.y * t
    };
  };

  const getClosestPointOnSegment = (p: Point, a: Point, b: Point) => {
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

  const getDistance = (p1: Point, p2: Point) => {
    return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
  };

  // --- Main D3 Render Cycle ---
  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return;
    const svg = d3.select(svgRef.current);
    const g = svg.select(".content-group");

    // Load Image
    const img = new Image();
    img.src = imageUri;
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      setNaturalSize({ w, h });

      let svgImg = g.select<SVGImageElement>("image.main-image");
      if (svgImg.empty()) {
        svgImg = g.insert("image", ":first-child").attr("class", "main-image");
      }
      
      svgImg
        .attr("href", imageUri)
        .attr("width", w)
        .attr("height", h)
        .attr("opacity", overlayMode ? 0.7 : 1.0)
        .style("mix-blend-mode", overlayMode ? "multiply" : "normal");

      if (loadedImageUri.current !== imageUri && zoomBehavior.current) {
        const container = containerRef.current;
        if (container) {
          const cw = container.clientWidth;
          const ch = container.clientHeight;
          const scale = Math.min(cw / w, ch / h) * 0.95;
          const x = (cw - w * scale) / 2;
          const y = (ch - h * scale) / 2;
          svg.call(zoomBehavior.current.transform, d3.zoomIdentity.translate(x, y).scale(scale));
        }
        loadedImageUri.current = imageUri;
      }
    };

    const currentZoom = d3.zoomTransform(svg.node()!).k || 1;
    const pathData = d3.line<Point>().x(d => d.x).y(d => d.y).curve(d3.curveLinearClosed)(boundary);

    // --- Definition for Masking & Clipping ---
    let defs = svg.select<SVGDefsElement>("defs");
    if (defs.empty()) {
      defs = svg.insert("defs", ":first-child");
    }

    // 1. Buildable Mask (Reveals buildable, hides clearance)
    const maskId = "buildable-mask";
    const mask = defs.selectAll(`#${maskId}`).data([null]);
    const maskEnter = mask.enter().append("mask").attr("id", maskId);
    maskEnter.append("rect")
      .attr("x", -50000).attr("y", -50000)
      .attr("width", 100000).attr("height", 100000)
      .attr("fill", "white");
    const maskGroup = mask.merge(maskEnter);
    maskGroup.selectAll("path.mask-cutout").data(parkingClearancePolygons)
      .join("path")
      .attr("class", "mask-cutout")
      .attr("d", d => d3.line<Point>().x(p => p.x).y(p => p.y).curve(d3.curveLinearClosed)(d) || "")
      .attr("fill", "black");

    // 2. Boundary Clip (Clips everything to be inside the boundary)
    // Used for clipping the Red Clearance Zone so it doesn't spill out
    const clipId = "boundary-clip";
    const clipPath = defs.selectAll(`#${clipId}`).data([boundary]);
    clipPath.join(
      enter => enter.append("clipPath").attr("id", clipId).append("path"),
      update => update.select("path")
    )
    .select("path")
    .attr("d", pathData || "");


    // --- Draw Boundary ---
    // 1. Boundary Fill
    g.selectAll("path.boundary-fill").data([boundary])
      .join("path")
      .attr("class", "boundary-fill")
      .attr("d", pathData || "")
      .attr("fill", "rgba(239, 68, 68, 0.1)")
      .attr("stroke", "none")
      .attr("pointer-events", "none"); 

    // --- Draw Parking Polygons ---
    const parkingGroup = g.select("g.parking-group");
    const parkingG = parkingGroup.empty() ? g.append("g").attr("class", "parking-group") : parkingGroup;
    
    // Draw Clearance Zones (Red Zone Visualization)
    // IMPORTANT: 
    // 1. Clip to boundary (don't show outside)
    // 2. Use a Group with opacity for "Flat Color" effect on overlaps.
    //    Inside the group, paths are solid red. The group transparency makes them all uniform.
    
    const clearanceGroup = parkingG.selectAll("g.clearance-layer").data([parkingClearancePolygons]);
    const clearanceGroupEnter = clearanceGroup.enter().append("g").attr("class", "clearance-layer");
    
    clearanceGroup.merge(clearanceGroupEnter)
      .attr("clip-path", `url(#${clipId})`) // Clip to boundary
      .attr("opacity", 0.25) // Uniform opacity for the whole layer
      .selectAll("path.parking-clearance-shape")
      .data(d => d)
      .join("path")
      .attr("class", "parking-clearance-shape")
      .attr("d", d => d3.line<Point>().x(p => p.x).y(p => p.y).curve(d3.curveLinearClosed)(d) || "")
      .attr("fill", "red") // Solid fill inside the group
      .attr("stroke", "none");

    // Draw Actual Parking Spaces
    parkingG.selectAll("path.parking-poly")
      .data(parkingPolygons.map((p, i) => ({ points: p, polyIndex: i, type: 'parking' })))
      .join("path")
      .attr("class", "parking-poly")
      .attr("d", d => d3.line<Point>().x(p => p.x).y(p => p.y).curve(d3.curveLinearClosed)(d.points) || "")
      .attr("fill", "rgba(100, 116, 139, 0.5)") // Slate-500
      .attr("stroke", "#475569") // Slate-600
      .attr("stroke-width", 2 / currentZoom)
      .attr("vector-effect", "non-scaling-stroke")
      // Attach Drag Behavior to the whole polygon if in parking edit mode
      .each(function(d) {
        if (mode === 'edit_parking') {
          d3.select(this).attr("cursor", "move").call(dragBehavior);
        } else {
          d3.select(this).attr("cursor", "default").on(".drag", null);
        }
      });

    // 2. Boundary Edges (Stroke)
    // Determine if we should show colored edges
    const hasEdgeTypes = edgeTypes && edgeTypes.length === boundary.length;
    
    if (hasEdgeTypes) {
      g.selectAll("path.boundary-stroke").remove();

      const segments = boundary.map((p, i) => ({
        p1: p,
        p2: boundary[(i + 1) % boundary.length],
        type: edgeTypes[i],
        index: i
      }));

      const edges = g.selectAll("line.boundary-edge").data(segments);
      edges.join(
        enter => enter.append("line")
          .attr("class", "boundary-edge")
          .attr("vector-effect", "non-scaling-stroke"),
        update => update,
        exit => exit.remove()
      )
      .attr("x1", d => d.p1.x).attr("y1", d => d.p1.y)
      .attr("x2", d => d.p2.x).attr("y2", d => d.p2.y)
      .attr("stroke", d => {
        if (d.type === EdgeType.ROAD) return "#2563eb"; // Blue
        if (d.type === EdgeType.NEIGHBOR) return "#ef4444"; // Red
        return "#9ca3af"; // Gray
      })
      .attr("stroke-width", 4 / currentZoom)
      .attr("cursor", mode === 'edit_edge' ? "pointer" : "default")
      .on("click", (event, d) => {
        if (mode === 'edit_edge' && onEdgeClickRef.current) {
          event.stopPropagation();
          onEdgeClickRef.current(d.index);
        }
      });

    } else {
      g.selectAll("line.boundary-edge").remove(); 

      const path = g.selectAll("path.boundary-stroke").data([boundary]);
      path.join(
        enter => enter.append("path")
          .attr("class", "boundary-stroke")
          .attr("fill", "none")
          .attr("vector-effect", "non-scaling-stroke")
          .attr("opacity", 0.8),
        update => update.attr("d", pathData || "")
      )
      .attr("stroke", "red")
      .attr("stroke-width", 2 / currentZoom)
      .on("click", function(event) {
        if (isEditing && mode === 'edit_boundary') {
          event.stopPropagation();
          const [mx, my] = d3.pointer(event, g.node());
          const clickPoint = { x: mx, y: my };
          
          let minDistance = Infinity;
          let insertIndex = -1;
          
          for (let i = 0; i < boundary.length; i++) {
            const p1 = boundary[i];
            const p2 = boundary[(i + 1) % boundary.length];
            const projected = getClosestPointOnSegment(clickPoint, p1, p2);
            const dist = getDistance(clickPoint, projected);
            
            if (dist < minDistance) {
              minDistance = dist;
              insertIndex = i + 1;
            }
          }
          
          if (insertIndex !== -1 && minDistance < (20 / currentZoom)) {
            const newBoundary = [...boundary];
            newBoundary.splice(insertIndex, 0, clickPoint);
            onBoundaryChange(newBoundary);
          }
        }
      });
    }
    
    // --- Buildable Polygon ---
    if (buildable) {
      const bPathData = d3.line<Point>().x(d => d.x).y(d => d.y).curve(d3.curveLinearClosed)(buildable);
      const bPath = g.selectAll(`path.buildable-poly`).data([buildable]);
      bPath.join(
        enter => enter.append("path")
          .attr("class", "buildable-poly")
          .attr("fill", "rgba(34, 197, 94, 0.4)")
          .attr("stroke", "none") // No stroke
          .attr("vector-effect", "non-scaling-stroke")
          .attr("pointer-events", "none")
          // Apply the mask here! This subtracts the clearance zones.
          .attr("mask", `url(#${maskId})`),
        update => update.attr("d", bPathData || "")
      )
      // .attr("stroke-width", 2 / currentZoom) // Removed width
      // .attr("stroke-dasharray", "4 2"); // Removed dash

      // --- Selectable Buildable Edges (If mode enabled) ---
      if (mode === 'select_buildable_edge') {
        const buildableSegments = buildable.map((p, i) => ({
          p1: p,
          p2: buildable[(i + 1) % buildable.length],
          index: i
        }));

        const bEdges = g.selectAll("line.buildable-edge-stroke").data(buildableSegments);
        bEdges.join(
          enter => enter.append("line")
            .attr("class", "buildable-edge-stroke")
            .attr("vector-effect", "non-scaling-stroke"),
          update => update,
          exit => exit.remove()
        )
        .attr("x1", d => d.p1.x).attr("y1", d => d.p1.y)
        .attr("x2", d => d.p2.x).attr("y2", d => d.p2.y)
        .attr("stroke", d => {
          if (selectedBuildableEdgeIndex === d.index) return "#FF00FF"; // Magenta for selection
          return "transparent"; // Transparent hit target by default
        })
        .attr("stroke-width", 6 / currentZoom) // Thicker for easier clicking
        .attr("cursor", "pointer")
        .on("mouseover", function(event, d) {
           if (selectedBuildableEdgeIndex !== d.index) {
             d3.select(this).attr("stroke", "rgba(255, 0, 255, 0.5)"); // Preview
           }
        })
        .on("mouseout", function(event, d) {
           if (selectedBuildableEdgeIndex !== d.index) {
             d3.select(this).attr("stroke", "transparent");
           } else {
             d3.select(this).attr("stroke", "#FF00FF");
           }
        })
        .on("click", (event, d) => {
           event.stopPropagation();
           if (onBuildableEdgeClickRef.current) {
             onBuildableEdgeClickRef.current(d.index);
           }
        });
      } else {
        g.selectAll("line.buildable-edge-stroke").remove();
      }
    }

    // --- Handles (Vertices) ---
    // 1. Boundary Handles
    if (isEditing && mode === 'edit_boundary') {
      const handleData = boundary.map((p, i) => ({ p, index: i, type: 'boundary' }));
      const handles = g.selectAll("circle.handle-boundary").data(handleData);
      const handleRadius = 6 / currentZoom;

      handles.join(
        enter => enter.append("circle")
          .attr("class", "handle handle-boundary")
          .attr("fill", "white")
          .attr("stroke", "red")
          .attr("cursor", "move")
          .call(dragBehavior),
        update => update
      )
      .attr("cx", d => d.p.x)
      .attr("cy", d => d.p.y)
      .attr("r", handleRadius)
      .attr("stroke-width", 2 / currentZoom)
      .on("dblclick", (event, d) => {
         event.stopPropagation();
         event.preventDefault(); // Prevent zoom on double click
         if (boundary.length > 3) {
           const newBoundary = boundary.filter((_, i) => i !== d.index);
           onBoundaryChange(newBoundary);
         }
      });
    } else {
      g.selectAll("circle.handle-boundary").remove();
    }

    // 2. Parking Handles (Corners - Keep them for visibility or fine-tuning, but main move is via body)
    if (mode === 'edit_parking') {
      // Show handles for corners, but drag moves whole shape
      const parkingHandles = parkingPolygons.flatMap((poly, polyIdx) => 
        poly.map((p, ptIdx) => ({ p, index: ptIdx, polyIndex: polyIdx, type: 'parking' }))
      );

      const handles = g.selectAll("circle.handle-parking").data(parkingHandles);
      const handleRadius = 5 / currentZoom;

      handles.join(
        enter => enter.append("circle")
          .attr("class", "handle handle-parking")
          .attr("fill", "#cbd5e1")
          .attr("stroke", "#475569")
          .attr("cursor", "move")
          .call(dragBehavior),
        update => update
      )
      .attr("cx", d => d.p.x)
      .attr("cy", d => d.p.y)
      .attr("r", handleRadius)
      .attr("stroke-width", 2 / currentZoom);
    } else {
      g.selectAll("circle.handle-parking").remove();
    }


    // --- Calibration Markers ---
    if (mode === 'calibrate') {
      const markerGroup = g.selectAll(".calibration-marker").data(markers);
      
      markerGroup.join(
        (enter) => {
          const grp = enter.append("g").attr("class", "calibration-marker");
          grp.append("circle").attr("r", 10).attr("fill", "rgba(37, 99, 235, 0.8)").attr("stroke", "white").attr("stroke-width", 2);
          grp.append("line").attr("x1", -5).attr("y1", 0).attr("x2", 5).attr("y2", 0).attr("stroke", "white").attr("stroke-width", 2);
          grp.append("line").attr("x1", 0).attr("y1", -5).attr("x2", 0).attr("y2", 5).attr("stroke", "white").attr("stroke-width", 2);
          return grp;
        },
        (update) => update
      )
      .attr("transform", (p: any) => `translate(${p.x},${p.y}) scale(${1/currentZoom})`);
    } else {
      g.selectAll(".calibration-marker").remove();
    }

    // --- Interaction Click ---
    svg.on("click", (event) => {
      if (event.defaultPrevented) return;

      if (mode === 'calibrate' && onCalibrationClick) {
        const [x, y] = d3.pointer(event, g.node());
        const newPoint = { x, y };
        setMarkers(prev => {
          if (prev.length >= 2) return [newPoint];
          return [...prev, newPoint];
        });
        onCalibrationClick(newPoint);
      }
    });
    if (mode !== 'calibrate') svg.on("click", null);

  }, [imageUri, boundary, buildable, parkingPolygons, parkingClearancePolygons, isEditing, mode, onBoundaryChange, onParkingChange, onCalibrationClick, overlayMode, markers, dragBehavior, edgeTypes, onEdgeClick, onBuildableEdgeClick, selectedBuildableEdgeIndex]);

  // --- Magnifier Render Helper ---
  const MAGNIFIER_SIZE = 160;
  const MAGNIFIER_ZOOM = 3;

  const getMagnifierStyle = () => {
    if (!containerRef.current || !magnifier.show || !naturalSize) return null;
    
    const { clientWidth, clientHeight } = containerRef.current;
    
    // Initial position centered on cursor
    let left = magnifier.screenX - MAGNIFIER_SIZE / 2;
    let top = magnifier.screenY - MAGNIFIER_SIZE * 1.5; // Default above

    // Flip vertical if too close to top
    if (magnifier.screenY < MAGNIFIER_SIZE * 1.2) {
       top = magnifier.screenY + 40; 
    }

    // Clamp to container bounds
    if (left < 0) left = 0;
    if (left + MAGNIFIER_SIZE > clientWidth) left = clientWidth - MAGNIFIER_SIZE;
    
    if (top < 0) top = 0;
    if (top + MAGNIFIER_SIZE > clientHeight) top = clientHeight - MAGNIFIER_SIZE;

    return {
      left,
      top,
      width: MAGNIFIER_SIZE,
      height: MAGNIFIER_SIZE,
      backgroundImage: `url(${imageUri})`,
      backgroundRepeat: 'no-repeat',
      backgroundSize: `${naturalSize.w * MAGNIFIER_ZOOM}px ${naturalSize.h * MAGNIFIER_ZOOM}px`,
      backgroundPosition: `-${magnifier.imgX * MAGNIFIER_ZOOM - MAGNIFIER_SIZE / 2}px -${magnifier.imgY * MAGNIFIER_ZOOM - MAGNIFIER_SIZE / 2}px`
    };
  };

  const magStyle = getMagnifierStyle();

  return (
    <div ref={containerRef} className={`w-full h-full overflow-hidden relative border border-gray-300 rounded-lg group ${overlayMode ? 'bg-transparent border-none' : 'bg-gray-100'}`}>
      
      {/* Canvas */}
      <svg 
        ref={svgRef} 
        className={`w-full h-full ${overlayMode ? 'pointer-events-none' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <g className="content-group"></g>
      </svg>
      
      {/* Magnifying Loupe */}
      {magnifier.show && magStyle && (
        <div 
          className="absolute z-50 pointer-events-none rounded-full border-4 border-white shadow-xl overflow-hidden bg-gray-100"
          style={magStyle}
        >
          <div className="absolute inset-0 flex items-center justify-center opacity-50 text-red-600">
            <Crosshair className="w-8 h-8" strokeWidth={1.5} />
          </div>
        </div>
      )}

      {/* Manual Zoom Controls */}
      {!overlayMode && (
        <div className="absolute bottom-4 right-4 flex flex-col gap-2 z-40 print:hidden">
          <Button variant="secondary" onClick={handleZoomIn} className="w-10 h-10 !p-0 rounded-full shadow-lg border-gray-200" title="拡大">
            <ZoomIn className="w-5 h-5 text-gray-600" />
          </Button>
          <Button variant="secondary" onClick={handleZoomOut} className="w-10 h-10 !p-0 rounded-full shadow-lg border-gray-200" title="縮小">
            <ZoomOut className="w-5 h-5 text-gray-600" />
          </Button>
          <Button variant="secondary" onClick={handleZoomFit} className="w-10 h-10 !p-0 rounded-full shadow-lg border-gray-200" title="全体表示">
            <Maximize className="w-5 h-5 text-gray-600" />
          </Button>
        </div>
      )}

      {!overlayMode && (
        <div className="absolute top-2 right-2 bg-white/90 p-2 rounded shadow text-xs pointer-events-none print:hidden select-none z-30 border border-gray-100 backdrop-blur-sm">
          {mode === 'edit_boundary' && (
            <ul className="list-disc pl-4 space-y-1">
              <li>赤丸をドラッグ: 頂点の移動 (ルーペが表示されます)</li>
              <li>赤丸をダブルクリック: 頂点の削除</li>
              <li>赤い線をタップ: 頂点の追加</li>
            </ul>
          )}
          {mode === 'edit_edge' && "辺をクリックして種類を変更 (道路/隣地/その他)"}
          {mode === 'calibrate' && "基準点をクリックして座標を入力してください"}
          {mode === 'edit_parking' && "グレーの枠内をドラッグして移動 (自動スナップ有効)"}
          {mode === 'select_buildable_edge' && "緑色のエリアの辺をクリックして基準辺を選択してください"}
          {mode === 'view' && (
            <div className="flex items-center text-gray-500">
              <MousePointer2 className="w-3 h-3 mr-1" /> ドラッグで移動 / ホイールで拡大縮小
            </div>
          )}
        </div>
      )}
    </div>
  );
};