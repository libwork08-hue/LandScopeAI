import React, { useState, useEffect, useMemo } from 'react';
import { Button } from '../Button';
import { CanvasEditor } from '../CanvasEditor';
import { Constraints, Polygon, EdgeType, Point } from '../../types';
import { offsetPolygon, calculateArea, createRotatedRectangle, getLineAngle } from '../../utils/geometry';
import { Image as ImageIcon, Layers, MousePointerClick, Car, Trash2, Plus, RotateCw, Move, Copy, X, Building2, Sparkles, RotateCcw, Download, CheckCircle, AlertCircle, Sliders, Pencil, ChevronRight, ChevronLeft, Cuboid, MousePointer2 } from 'lucide-react';
import { generateArchitecturalImage, generateVolumeStudyImage } from '../../services/geminiService';

interface Step4AnalysisProps {
  imageUri: string;
  boundary: Polygon;
  scaleRatio: number;
  initialConstraints: Constraints;
  address?: string;
  onBack: () => void;
  onReset: () => void;
}

interface ParkingSpace {
  id: string;
  center: Point;
  width: number; // Meters
  height: number; // Meters
  angle: number; // Radians
}

// 4-Step Analysis Workflow
enum AnalysisStep {
  SHAPE = 0,    // 1. 敷地形状修正 (Vertices)
  TYPE = 1,     // 2. 境界設定・後退 (Edges & Setback)
  PARKING = 2,  // 3. 駐車場配置 (Parking)
  RESULT = 3    // 4. 最終結果 (Result)
}

export const Step4Analysis: React.FC<Step4AnalysisProps> = ({ 
  imageUri, 
  boundary, 
  scaleRatio,
  initialConstraints,
  address,
  onBack,
  onReset
}) => {
  const [currentStep, setCurrentStep] = useState<AnalysisStep>(AnalysisStep.SHAPE);
  
  const [currentBoundary, setCurrentBoundary] = useState<Polygon>(boundary);
  const [constraints, setConstraints] = useState<Constraints>(initialConstraints);
  const [buildable, setBuildable] = useState<Polygon | undefined>(undefined);
  
  // Parking State
  const [parkingSpaces, setParkingSpaces] = useState<ParkingSpace[]>([]);
  const [parkingPolygons, setParkingPolygons] = useState<Polygon[]>([]);
  const [parkingClearance, setParkingClearance] = useState<number>(0.5); // Meters (Default 50cm clearance)
  const [parkingClearancePolygons, setParkingClearancePolygons] = useState<Polygon[]>([]);

  // Building Generator State
  const [targetTsubo, setTargetTsubo] = useState<string>("30");

  const [viewMode, setViewMode] = useState<'normal' | 'map_overlay'>('normal');

  // Edge Types State
  const [edgeTypes, setEdgeTypes] = useState<EdgeType[]>([]);

  // AI Generation State (Visualization)
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [generatedImage, setGeneratedImage] = useState<string | null>(null);

  // Volume Study State
  const [showVolumeModal, setShowVolumeModal] = useState(false);
  const [volumeShape, setVolumeShape] = useState<'長方形' | 'L字型' | '指定しない'>('長方形');
  const [volumeTargetTsubo, setVolumeTargetTsubo] = useState<string>(''); // Optional user input
  const [isGeneratingVolume, setIsGeneratingVolume] = useState(false);
  const [generatedVolumeImage, setGeneratedVolumeImage] = useState<string | null>(null);
  
  // Initialize Edge Types
  useEffect(() => {
    setEdgeTypes(prev => {
      const len = currentBoundary.length;
      if (prev.length === len) return prev;
      // If boundary length changed (vertex added/removed), we need to adjust edge types
      const newTypes = new Array(len).fill(EdgeType.NEIGHBOR);
      // Try to preserve existing types if possible
      prev.forEach((t, i) => { if(i < len) newTypes[i] = t; });
      return newTypes;
    });
  }, [currentBoundary.length]);

  // Sync Parking Polygons from State
  useEffect(() => {
    // 1. Create the actual parking space polygons (Visualized as Gray)
    const polys = parkingSpaces.map(space => {
      const wPx = space.width * scaleRatio;
      const hPx = space.height * scaleRatio;
      return createRotatedRectangle(space.center, wPx, hPx, space.angle);
    });
    setParkingPolygons(polys);

    // 2. Create the clearance polygons (Visualized as the Red Zone)
    // The buildable area must be OUTSIDE this polygon.
    const clearancePolys = polys.map(poly => {
      if (parkingClearance <= 0) return poly;
      const offsetPx = parkingClearance * scaleRatio;
      
      // Calculate offset
      let expanded = offsetPolygon(poly, offsetPx);
      
      // Ensure the polygon actually expanded (outwards). 
      // Depending on winding order, positive offset might shrink it.
      // If area got smaller, invert the offset to expand.
      const areaOrig = calculateArea(poly, 1);
      const areaNew = calculateArea(expanded, 1);
      
      if (areaNew < areaOrig) {
        expanded = offsetPolygon(poly, -offsetPx);
      }
      
      return expanded;
    });
    setParkingClearancePolygons(clearancePolys);

  }, [parkingSpaces, scaleRatio, parkingClearance]);

  // Handle Edge Click
  const handleEdgeClick = (index: number) => {
    // Mode: Setting Edge Types
    if (currentStep !== AnalysisStep.TYPE) return;
    
    setEdgeTypes(prev => {
      const next = [...prev];
      const current = next[index];
      // Cycle: NEIGHBOR -> ROAD -> OTHER -> NEIGHBOR
      if (current === EdgeType.NEIGHBOR) next[index] = EdgeType.ROAD;
      else if (current === EdgeType.ROAD) next[index] = EdgeType.OTHER;
      else next[index] = EdgeType.NEIGHBOR;
      return next;
    });
  };

  // Recalculate buildable area (Base geometry before parking subtraction)
  useEffect(() => {
    const roadOffsetPx = constraints.setback * scaleRatio;
    const neighborOffsetPx = constraints.wallSetback * scaleRatio;
    const otherOffsetPx = constraints.optionalClearance * scaleRatio;

    const distances = currentBoundary.map((_, i) => {
      const type = edgeTypes[i] || EdgeType.NEIGHBOR;
      if (type === EdgeType.ROAD) return roadOffsetPx;
      if (type === EdgeType.OTHER) return otherOffsetPx;
      return neighborOffsetPx;
    });

    let result = offsetPolygon(currentBoundary, distances);
    
    // Safety check for self-intersection or inversion (simplified)
    const areaOrig = calculateArea(currentBoundary, scaleRatio);
    const areaNew = calculateArea(result, scaleRatio);

    if (areaNew > areaOrig) {
        // Fallback for inverted winding order if necessary (we want to SHRINK the boundary)
        const invDistances = distances.map(d => -d);
        result = offsetPolygon(currentBoundary, invDistances);
    }

    setBuildable(result);
  }, [currentBoundary, constraints, scaleRatio, edgeTypes]);


  // Parking Logic
  const handleAddParking = () => {
    let center = { x: 100, y: 100 };
    
    // Calculate Centroid of Boundary to place parking in the center
    if (currentBoundary.length > 0) {
       const sum = currentBoundary.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
       center = { x: sum.x / currentBoundary.length, y: sum.y / currentBoundary.length };
    }

    const newSpace: ParkingSpace = {
      id: Date.now().toString(),
      center,
      width: 2.5,
      height: 5.0,
      angle: 0
    };
    
    setParkingSpaces([...parkingSpaces, newSpace]);
  };

  const handleDuplicateParking = (index: number) => {
    const original = parkingSpaces[index];
    // Shift slightly in screen coordinates so it's visible
    const shift = 20; 
    
    const newSpace: ParkingSpace = {
      ...original,
      id: Date.now().toString(),
      center: { x: original.center.x + shift, y: original.center.y + shift }
    };
    
    setParkingSpaces([...parkingSpaces, newSpace]);
  };

  const handleRemoveParking = (index: number) => {
    setParkingSpaces(prev => prev.filter((_, i) => i !== index));
  };

  const handleRotateParking = (index: number) => {
    setParkingSpaces(prev => {
      const next = [...prev];
      const temp = next[index].width;
      next[index].width = next[index].height;
      next[index].height = temp;
      return next;
    });
  };

  const handleParkingPolygonChange = (newPolys: Polygon[]) => {
    setParkingSpaces(prev => {
      return prev.map((space, i) => {
        const poly = newPolys[i];
        
        // Recalculate Center
        const sum = poly.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
        const newCenter = { x: sum.x / poly.length, y: sum.y / poly.length };
        
        // Recalculate Angle (Assume poly[0]->poly[1] is the "width" vector)
        // This allows the CanvasEditor to update rotation (snap) and persist it here.
        let newAngle = space.angle;
        if (poly.length >= 2) {
          // Calculate angle of the top edge
          newAngle = getLineAngle(poly[0], poly[1]);
        }

        return { 
          ...space, 
          center: newCenter,
          angle: newAngle 
        };
      });
    });
  };

  const stats = useMemo(() => {
    const total = calculateArea(currentBoundary, scaleRatio);
    const build = buildable ? calculateArea(buildable, scaleRatio) : 0;
    
    // Parking area impact (clearance included)
    const parkingImpactArea = parkingClearancePolygons.reduce((sum, poly) => sum + calculateArea(poly, scaleRatio), 0);
    
    // Effective Area (Simple subtraction approximation)
    const effectiveBuildable = Math.max(0, build - parkingImpactArea);

    // Legal Limits
    const kenpeiLimit = total * (constraints.kenpeiRate / 100);
    const yosekiLimit = total * (constraints.yosekiRate / 100);

    return {
      totalAreaM2: total,
      buildableAreaM2: build,
      parkingImpactAreaM2: parkingImpactArea,
      effectiveBuildableAreaM2: effectiveBuildable,
      reductionRatio: total > 0 ? (total - effectiveBuildable) / total : 0,
      kenpeiLimit,
      yosekiLimit
    };
  }, [currentBoundary, buildable, parkingClearancePolygons, scaleRatio, constraints]);

  // Max Tsubo (Architecture area limit)
  const maxTsubo = useMemo(() => {
    return stats.effectiveBuildableAreaM2 / 3.30578;
  }, [stats.effectiveBuildableAreaM2]);

  // Automatically adjust targetTsubo if it exceeds maxTsubo when calculation changes
  useEffect(() => {
    const currentTsubo = parseFloat(targetTsubo);
    // If the default "30" is larger than max, or if the current valid number is larger than max
    if (!isNaN(currentTsubo) && maxTsubo > 0 && (currentTsubo > maxTsubo || (targetTsubo === "30" && 30 > maxTsubo))) {
        setTargetTsubo(Math.floor(maxTsubo * 10) / 10 + ""); // Round down to 1 decimal place safely
    }
  }, [maxTsubo]);

  // Check if physical area exceeds legal limit
  const isOverKenpei = stats.effectiveBuildableAreaM2 > stats.kenpeiLimit;

  // --- Canvas Generation Logic ---
  const generateCanvasElement = (highlightBuildableEdgeIndex?: number): HTMLCanvasElement | null => {
    if (currentBoundary.length < 3) return null;

    // 1. Calculate Bounding Box
    const xs = currentBoundary.map(p => p.x);
    const ys = currentBoundary.map(p => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    
    const width = maxX - minX;
    const height = maxY - minY;
    const padding = 100; // More padding for thick lines

    // 2. Create Canvas
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Set resolution (High quality)
    const scale = 2; 
    canvas.width = (width + padding * 2) * scale;
    canvas.height = (height + padding * 2) * scale;
    
    // 3. Setup Context
    // Fill White Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.scale(scale, scale);
    ctx.translate(-minX + padding, -minY + padding);
    
    // Helper to path
    const pathPolygon = (poly: Polygon) => {
        if (!poly || poly.length < 3) return;
        ctx.beginPath();
        ctx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
        ctx.closePath();
    };

    // --- DRAWING LAYERS (Painter's Algorithm) ---

    // Layer 1: Buildable Area (The "Yard" / Ground / Potential Building Zone)
    if (buildable) {
        pathPolygon(buildable);
        // Important: Use a distinct color (Light Green) so AI can identify "Buildable Zone"
        ctx.fillStyle = '#bbf7d0'; // Green-200 (Distinct from white background)
        ctx.fill();
        
        // Highlight Selected Edge for Volume Study (Only if explicitly passed, usually undefined now for cleaner output)
        if (highlightBuildableEdgeIndex !== undefined && highlightBuildableEdgeIndex >= 0 && highlightBuildableEdgeIndex < buildable.length) {
          const p1 = buildable[highlightBuildableEdgeIndex];
          const p2 = buildable[(highlightBuildableEdgeIndex + 1) % buildable.length];
          
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineWidth = 15; // Very Thick line for AI recognition
          ctx.strokeStyle = '#FF00FF'; // MAGENTA
          ctx.lineCap = 'round';
          ctx.stroke();
        }
    }

    // Layer 2: Parking Clearance Zone (White Overlay to erase buildable zone)
    parkingClearancePolygons.forEach(p => {
        pathPolygon(p);
        ctx.fillStyle = '#ffffff'; 
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0)';
        ctx.lineWidth = 0;
    });

    // Layer 3: Parking Spaces (Gray)
    parkingPolygons.forEach(p => {
        pathPolygon(p);
        ctx.fillStyle = '#94a3b8'; // Slate-400 (Darker Gray for AI recognition)
        ctx.fill();
        ctx.strokeStyle = '#475569'; // Slate-600
        ctx.lineWidth = 2;
        ctx.stroke();
    });

    // Layer 4: Boundary Lines (Colored by Type)
    if (currentBoundary.length > 0) {
        const len = currentBoundary.length;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        
        for (let i = 0; i < len; i++) {
            const p1 = currentBoundary[i];
            const p2 = currentBoundary[(i + 1) % len];
            const type = edgeTypes[i] || EdgeType.NEIGHBOR;

            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            
            ctx.lineWidth = 5; // Thick visible lines
            if (type === EdgeType.ROAD) {
                ctx.strokeStyle = '#2563eb'; // Blue-600 (ROAD)
            } else {
                ctx.strokeStyle = '#ef4444'; // Red-500 (NEIGHBOR/OTHER)
            }
            ctx.stroke();
            
            // Draw Corner Vertex (White dot)
            ctx.beginPath();
            ctx.arc(p1.x, p1.y, 4, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    }

    return canvas;
  };

  const handleExportImage = () => {
    const canvas = generateCanvasElement();
    if (!canvas) return;
    
    const link = document.createElement('a');
    link.download = `landscope_layout_${Date.now()}.jpg`;
    link.href = canvas.toDataURL('image/jpeg', 0.9);
    link.click();
  };

  const handleAIImageGeneration = async () => {
    // Validate Tsubo
    let tsuboVal = parseFloat(targetTsubo);
    if (isNaN(tsuboVal) || tsuboVal <= 0) {
      alert("有効な坪数を入力してください");
      return;
    }

    if (maxTsubo > 0 && tsuboVal > maxTsubo) {
      if (!confirm(`指定された坪数(${tsuboVal}坪)は建築可能範囲(${maxTsubo.toFixed(2)}坪)を超えています。\n最大値(${maxTsubo.toFixed(2)}坪)に補正して生成しますか？`)) {
        return;
      }
      tsuboVal = maxTsubo;
      setTargetTsubo(maxTsubo.toFixed(2));
    }

    const canvas = generateCanvasElement();
    if (!canvas) return;
    
    setIsGeneratingAI(true);
    try {
      const dataUrl = canvas.toDataURL('image/png');
      
      const areaM2 = tsuboVal * 3.30578;
      const parkingUnitArea = 5.5 * 2.5; // 13.75 m2
      const numParkingUnits = areaM2 / parkingUnitArea;

      // Pass detailed metrics to the AI service
      const result = await generateArchitecturalImage(dataUrl, {
        tsubo: tsuboVal,
        areaM2: areaM2,
        numParkingUnits: numParkingUnits
      });
      
      if (result) {
        setGeneratedImage(result);
      } else {
        alert("画像の生成に失敗しました。APIキーまたは接続を確認してください。");
      }
    } catch (e) {
      console.error(e);
      alert("画像の生成中にエラーが発生しました。");
    } finally {
      setIsGeneratingAI(false);
    }
  };

  const handleVolumeStudyGeneration = async () => {
    let targetAreaStr = "";

    // Validation logic for area
    if (volumeTargetTsubo) {
      const val = parseFloat(volumeTargetTsubo);
      if (isNaN(val) || val <= 0) {
        alert("有効な建築面積(坪)を入力してください。");
        return;
      }
      if (maxTsubo > 0 && val > maxTsubo) {
         alert(`指定された建築面積(${val}坪)は、建築可能範囲(${maxTsubo.toFixed(2)}坪)を超えています。\n範囲内に収まる値を指定してください。`);
         return;
      }
      // Convert to m2 for the prompt
      const m2 = val * 3.30578;
      targetAreaStr = `Approximately ${m2.toFixed(1)} sqm (${val} tsubo)`;
    }
    
    // Generate Canvas WITHOUT highlighting any edge (pass undefined) to ensure clean output
    const canvas = generateCanvasElement(undefined);
    if (!canvas) return;

    setIsGeneratingVolume(true);
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const result = await generateVolumeStudyImage(dataUrl, {
        shape: volumeShape,
        targetAreaStr: targetAreaStr || undefined
      });

      if (result) {
        setGeneratedVolumeImage(result);
      } else {
        alert("画像の生成に失敗しました。");
      }
    } catch (e) {
      console.error(e);
      alert("エラーが発生しました。");
    } finally {
      setIsGeneratingVolume(false);
    }
  };


  // Determine Editor Mode based on current Step
  const getEditorMode = () => {
    switch (currentStep) {
      case AnalysisStep.SHAPE: return 'edit_boundary'; // Vertices editable
      case AnalysisStep.TYPE: return 'edit_edge';      // Edges clickable
      case AnalysisStep.PARKING: return 'edit_parking';
      case AnalysisStep.RESULT: return 'view';
      default: return 'view';
    }
  };

  const handleNextStep = () => {
    if (currentStep < AnalysisStep.RESULT) {
      setCurrentStep(prev => prev + 1);
    }
  };

  const handlePrevStep = () => {
    if (currentStep > AnalysisStep.SHAPE) {
      setCurrentStep(prev => prev - 1);
    } else {
      onBack(); // Back to Step 3
    }
  };

  const handleBuildableEdgeClick = (index: number) => {
    // Placeholder for future implementation of edge selection for volume alignment
    console.log("Buildable edge clicked:", index);
  };

  return (
    <div className="flex h-full flex-col md:flex-row print:block">
      {/* Sidebar Controls */}
      <div className="w-80 bg-white border-r flex flex-col overflow-y-auto print:hidden shrink-0 shadow-xl z-20">
        
        {/* Step Indicator */}
        <div className="p-4 bg-slate-50 border-b">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 mb-2">
            <span>STEP {currentStep + 1} / 4</span>
            <span>解析フロー</span>
          </div>
          <div className="flex items-center space-x-2">
             <div className={`flex-1 h-1.5 rounded-full ${currentStep >= 0 ? 'bg-blue-600' : 'bg-gray-200'}`}></div>
             <div className={`flex-1 h-1.5 rounded-full ${currentStep >= 1 ? 'bg-blue-600' : 'bg-gray-200'}`}></div>
             <div className={`flex-1 h-1.5 rounded-full ${currentStep >= 2 ? 'bg-blue-600' : 'bg-gray-200'}`}></div>
             <div className={`flex-1 h-1.5 rounded-full ${currentStep >= 3 ? 'bg-blue-600' : 'bg-gray-200'}`}></div>
          </div>
          <h3 className="font-bold text-lg mt-2 text-gray-800">
            {currentStep === AnalysisStep.SHAPE && "1. 敷地形状の修正"}
            {currentStep === AnalysisStep.TYPE && "2. 境界設定・後退"}
            {currentStep === AnalysisStep.PARKING && "3. 駐車スペース"}
            {currentStep === AnalysisStep.RESULT && "4. 最終結果確認"}
          </h3>
        </div>

        <div className="p-4 space-y-6 flex-1">
          {/* STEP 1: SHAPE EDITING */}
          {currentStep === AnalysisStep.SHAPE && (
            <div className="space-y-6 animate-fadeIn">
              <div className="bg-yellow-50 border border-yellow-200 rounded p-3 text-sm text-yellow-800">
                 <div className="flex items-center mb-2 font-bold text-yellow-900">
                    <Pencil className="w-4 h-4 mr-2" />
                    形状編集モード
                 </div>
                 <ul className="list-disc list-inside text-xs space-y-1 ml-1">
                   <li>白丸をドラッグ：頂点の移動</li>
                   <li>白丸をダブルクリック：頂点の削除</li>
                   <li>赤い線をクリック：頂点の追加</li>
                 </ul>
              </div>
              <p className="text-xs text-gray-500">
                自動検出または手動入力された敷地形状を微調整します。<br/>
                形状が確定したら「次へ」を押して、境界線の種類設定に進みます。
              </p>
            </div>
          )}

          {/* STEP 2: EDGE TYPES & SETBACKS */}
          {currentStep === AnalysisStep.TYPE && (
            <div className="space-y-6 animate-fadeIn">
              
              <div className="space-y-2">
                <div className="bg-blue-50 border border-blue-200 rounded p-3 text-sm text-blue-800 flex items-start">
                   <MousePointerClick className="w-4 h-4 mr-2 mt-0.5 shrink-0" />
                   図面上の境界線をクリックして、種類を設定してください。
                </div>
                <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mt-2">線種の凡例</div>
                <div className="grid grid-cols-1 gap-2 text-sm">
                  <div className="flex items-center"><span className="w-3 h-3 rounded-full bg-red-500 mr-2"></span> 道路境界 (セットバック対象)</div>
                  <div className="flex items-center"><span className="w-3 h-3 rounded-full bg-blue-500 mr-2"></span> 隣地境界 (民法等)</div>
                  <div className="flex items-center"><span className="w-3 h-3 rounded-full bg-gray-400 mr-2"></span> その他 (任意)</div>
                </div>
              </div>

              <hr className="border-gray-100" />

              <div className="space-y-4">
                 <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">後退距離設定</div>
                 <div>
                   <label className="flex items-center justify-between text-sm font-medium text-gray-700 mb-1">
                     <span className="text-red-600 font-bold">道路後退 (セットバック)</span>
                   </label>
                   <div className="flex items-center">
                     <input 
                       type="number" step="0.01" 
                       value={constraints.setback}
                       onChange={e => setConstraints({...constraints, setback: parseFloat(e.target.value)})}
                       className="block w-full border border-gray-300 rounded-md shadow-sm p-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                     />
                     <span className="ml-2 text-sm text-gray-500">m</span>
                   </div>
                 </div>

                 <div>
                   <label className="flex items-center justify-between text-sm font-medium text-gray-700 mb-1">
                     <span className="text-blue-600 font-bold">隣地後退 (外壁後退)</span>
                   </label>
                   <div className="flex items-center">
                     <input 
                       type="number" step="0.01" 
                       value={constraints.wallSetback}
                       onChange={e => setConstraints({...constraints, wallSetback: parseFloat(e.target.value)})}
                       className="block w-full border border-gray-300 rounded-md shadow-sm p-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                     />
                     <span className="ml-2 text-sm text-gray-500">m</span>
                   </div>
                 </div>
              </div>

              <hr className="border-gray-100" />

              <div className="space-y-4">
                <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">都市計画制限</div>
                <div>
                   <label className="flex items-center justify-between text-sm font-medium text-gray-700 mb-1">
                     <span>建蔽率</span>
                   </label>
                   <div className="flex items-center">
                     <input 
                       type="number" step="1" 
                       value={constraints.kenpeiRate}
                       onChange={e => setConstraints({...constraints, kenpeiRate: parseFloat(e.target.value)})}
                       className="block w-full border border-gray-300 rounded-md shadow-sm p-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                     />
                     <span className="ml-2 text-sm text-gray-500">%</span>
                   </div>
                </div>
                <div>
                   <label className="flex items-center justify-between text-sm font-medium text-gray-700 mb-1">
                     <span>容積率</span>
                   </label>
                   <div className="flex items-center">
                     <input 
                       type="number" step="1" 
                       value={constraints.yosekiRate}
                       onChange={e => setConstraints({...constraints, yosekiRate: parseFloat(e.target.value)})}
                       className="block w-full border border-gray-300 rounded-md shadow-sm p-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                     />
                     <span className="ml-2 text-sm text-gray-500">%</span>
                   </div>
                </div>
              </div>

            </div>
          )}

          {/* STEP 3: PARKING SETTINGS */}
          {currentStep === AnalysisStep.PARKING && (
            <div className="space-y-4 animate-fadeIn">
              <div className="bg-gray-50 border border-gray-200 rounded p-3 text-sm text-gray-700 flex items-start">
                  <Move className="w-4 h-4 mr-2 mt-0.5 shrink-0" />
                  駐車スペースを配置します。境界線に近づけると自動的に吸着します。
              </div>

              <div className="space-y-4">
                <Button onClick={handleAddParking} className="w-full text-sm py-3 shadow-sm border-gray-300" variant="secondary">
                  <Plus className="w-4 h-4 mr-2" /> 駐車場を追加
                </Button>

                <div className="bg-white p-3 rounded border border-gray-200 shadow-sm">
                  <label className="block text-xs font-bold text-gray-600 mb-1">建築禁止オフセット (離隔距離)</label>
                  <div className="flex items-center">
                     <input 
                       type="number" step="0.1" min="0"
                       value={parkingClearance}
                       onChange={e => setParkingClearance(parseFloat(e.target.value))}
                       className="block w-full border border-gray-300 rounded-md shadow-sm p-2 text-sm"
                     />
                     <span className="ml-2 text-sm text-gray-500">m</span>
                   </div>
                   <p className="text-[10px] text-gray-400 mt-1">
                     ※駐車スペースの枠からこの距離分、建築可能範囲が離れます。<br/>
                     （赤色のゾーンは建築不可範囲となります）
                   </p>
                </div>
                
                {parkingSpaces.length > 0 ? (
                  <div className="space-y-3 max-h-[40vh] overflow-y-auto pr-1">
                    {parkingSpaces.map((space, idx) => (
                      <div key={space.id} className="bg-slate-50 p-3 rounded border border-slate-200 text-sm shadow-sm hover:border-blue-300 transition-colors">
                        <div className="flex justify-between items-center mb-2">
                          <span className="flex items-center font-bold text-slate-700">
                            <Car className="w-4 h-4 mr-2" />
                            車両 {idx + 1}
                          </span>
                          <div className="flex items-center">
                             <button 
                               onClick={() => handleDuplicateParking(idx)}
                               className="text-gray-400 hover:text-blue-500 p-1 mr-1"
                               title="複製"
                             >
                               <Copy className="w-4 h-4" />
                             </button>
                             <button 
                               onClick={() => handleRemoveParking(idx)}
                               className="text-gray-400 hover:text-red-500 p-1"
                               title="削除"
                             >
                               <Trash2 className="w-4 h-4" />
                             </button>
                          </div>
                        </div>
                        
                        <div className="flex gap-2">
                          <button 
                             className="flex-1 bg-white border border-gray-300 rounded px-2 py-1.5 text-xs hover:bg-gray-50 flex items-center justify-center text-gray-700"
                             onClick={() => handleRotateParking(idx)}
                             title="縦横切り替え"
                          >
                             <RotateCw className="w-3 h-3 mr-1" /> 回転
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-gray-400 border-2 border-dashed rounded-lg bg-gray-50">
                    駐車場がありません
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: RESULT */}
          {currentStep === AnalysisStep.RESULT && (
            <div className="space-y-6 animate-fadeIn">
               
               {/* Analysis Complete Header - Subdued */}
               <div className="bg-white border-b pb-4 mb-2">
                  <div className="flex items-center justify-center space-x-2 text-green-600 mb-1">
                     <CheckCircle className="w-5 h-5" />
                     <span className="font-bold">解析プロセス完了</span>
                  </div>
                  <p className="text-center text-xs text-gray-400">
                     セットバック・離隔距離・駐車場を考慮した数値を算出しました
                  </p>
               </div>

               {/* JUDGMENT BANNER - PRIMARY ALERT */}
               <div className={`border-l-4 p-4 rounded shadow-sm ${isOverKenpei ? 'bg-red-50 border-red-500' : 'bg-blue-50 border-blue-500'}`}>
                  <div className="flex items-start">
                     <div className="flex-shrink-0">
                        {isOverKenpei ? <AlertCircle className="h-6 w-6 text-red-600" /> : <CheckCircle className="h-6 w-6 text-blue-600" />}
                     </div>
                     <div className="ml-3">
                        <h3 className={`text-base font-bold ${isOverKenpei ? 'text-red-800' : 'text-blue-800'}`}>
                           {isOverKenpei ? '【判定】建蔽率オーバー' : '【判定】建築可能範囲内'}
                        </h3>
                        <div className={`mt-1 text-sm ${isOverKenpei ? 'text-red-700' : 'text-blue-700'}`}>
                           {isOverKenpei 
                             ? `建築可能面積が建蔽率の上限を超過しています。\n(超過: +${(stats.effectiveBuildableAreaM2 - stats.kenpeiLimit).toFixed(2)}㎡)` 
                             : `建築可能面積は建蔽率(${constraints.kenpeiRate}%)の範囲内に収まっています。\n(余裕: ${(stats.kenpeiLimit - stats.effectiveBuildableAreaM2).toFixed(2)}㎡)`}
                        </div>
                     </div>
                  </div>
               </div>

               <dl className="bg-white rounded-lg border shadow-sm divide-y">
                  <div className="p-3 flex justify-between items-center">
                    <dt className="text-xs text-gray-500">敷地面積</dt>
                    <dd className="text-right">
                      <div className="font-mono font-medium text-sm">{stats.totalAreaM2.toFixed(2)} ㎡</div>
                      <div className="text-[10px] text-gray-500">({(stats.totalAreaM2 / 3.3057).toFixed(2)} 坪)</div>
                    </dd>
                  </div>
                  
                  {/* Geometric Result - Renamed to 建築可能面積 */}
                  <div className={`p-4 flex justify-between items-center ${isOverKenpei ? 'bg-red-50' : 'bg-green-50'}`}>
                    <dt className="font-bold text-gray-800 text-sm">
                      <span className="flex items-center"><Layers className="w-4 h-4 mr-1"/> 建築可能面積</span>
                      <span className="text-[10px] font-normal block text-gray-600 mt-0.5">後退・離隔を考慮した物理的な最大範囲</span>
                    </dt>
                    <dd className="text-right">
                      <div className={`font-mono font-bold text-xl ${isOverKenpei ? 'text-red-600' : 'text-green-700'}`}>
                          {stats.effectiveBuildableAreaM2.toFixed(2)} ㎡
                      </div>
                      <div className="text-[10px] text-gray-500 font-medium">({(stats.effectiveBuildableAreaM2 / 3.3057).toFixed(2)} 坪)</div>
                    </dd>
                  </div>

                  {/* Legal Limits Result */}
                  <div className="p-4 bg-yellow-50">
                     <dt className="text-xs font-bold text-yellow-800 mb-2 flex items-center">
                       <Building2 className="w-3 h-3 mr-1" /> 法令上の建築限度
                     </dt>
                     <div className="space-y-2">
                       <div className="flex justify-between items-center">
                         <span className="text-xs text-yellow-900">建蔽率 ({constraints.kenpeiRate}%) 上限</span>
                         <div className="text-right">
                            <div className="font-mono font-bold text-sm text-yellow-800">{stats.kenpeiLimit.toFixed(2)} ㎡</div>
                         </div>
                       </div>
                       <div className="flex justify-between items-center">
                         <span className="text-xs text-yellow-900">容積率 ({constraints.yosekiRate}%) 上限</span>
                         <div className="text-right">
                            <div className="font-mono font-bold text-sm text-yellow-800">{stats.yosekiLimit.toFixed(2)} ㎡</div>
                         </div>
                       </div>
                     </div>
                  </div>
               </dl>
               
               <div className="space-y-3 mt-4">
                 <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                    <span>表示モード</span>
                 </div>
                 <div className="flex bg-gray-100 p-1 rounded-lg">
                    <button 
                      onClick={() => setViewMode('normal')}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${viewMode === 'normal' ? 'bg-white shadow text-gray-900' : 'text-gray-500'}`}
                    >
                      図面のみ
                    </button>
                    <button 
                      onClick={() => setViewMode('map_overlay')}
                      disabled={!address}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${viewMode === 'map_overlay' ? 'bg-white shadow text-gray-900' : 'text-gray-500 disabled:opacity-50'}`}
                    >
                      地図重ね合わせ
                    </button>
                 </div>
               </div>
               
               {/* --- AI Image Generation Section --- */}
               <div className="border-t pt-4 mt-6">
                 <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center">
                   <Sparkles className="w-3 h-3 mr-1 text-purple-500" />
                   AI建築イメージ生成
                 </div>
                 
                 <div className="bg-purple-50 p-3 rounded-lg border border-purple-100 mb-4">
                    <label className="block text-xs font-bold text-purple-900 mb-1">
                      想定する建築面積 (坪)
                    </label>
                    <p className="text-[10px] text-purple-700 mb-2">
                      建築可能範囲内に、この坪数で建物を生成します。
                    </p>
                    <div className="relative">
                       <input 
                         type="number" 
                         value={targetTsubo}
                         max={maxTsubo.toFixed(2)}
                         onChange={(e) => setTargetTsubo(e.target.value)}
                         className="w-full border border-purple-200 rounded p-1.5 text-sm pr-8"
                         placeholder="30"
                       />
                       <span className="absolute right-2 top-1.5 text-xs text-gray-500">坪</span>
                    </div>
                    {maxTsubo > 0 && (
                      <div className="text-[10px] text-right text-purple-600 mt-1">
                        最大(建築可能): {maxTsubo.toFixed(2)} 坪
                      </div>
                    )}
                 </div>

                 <div className="flex flex-col gap-2">
                   <Button className="w-full flex items-center justify-center py-3" onClick={handleExportImage}>
                     <ImageIcon className="w-4 h-4 mr-2" /> 敷地・配置イメージ出力
                   </Button>

                   <Button 
                      className="w-full flex items-center justify-center py-3" 
                      variant="secondary"
                      onClick={handleAIImageGeneration}
                      isLoading={isGeneratingAI}
                      disabled={isGeneratingAI}
                    >
                     <Sparkles className="w-4 h-4 mr-2 text-purple-500" /> 水彩画風パース作成 (AI)
                   </Button>
                   
                   <Button 
                      className="w-full flex items-center justify-center py-3"
                      variant="secondary"
                      onClick={() => setShowVolumeModal(true)}
                      disabled={isGeneratingAI}
                    >
                      <Cuboid className="w-4 h-4 mr-2 text-blue-600" /> 建物ボリューム検討 (AI)
                   </Button>

                   <Button 
                      className="w-full flex items-center justify-center py-3 text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200" 
                      variant="ghost"
                      onClick={onReset}
                    >
                     <RotateCcw className="w-4 h-4 mr-2" /> 最初に戻る (リセット)
                   </Button>
                 </div>
               </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="p-4 border-t bg-gray-50 flex justify-between items-center">
           <Button variant="ghost" onClick={handlePrevStep} className="text-gray-600">
             <ChevronLeft className="w-4 h-4 mr-1" />
             {currentStep === AnalysisStep.SHAPE ? "縮尺へ戻る" : "戻る"}
           </Button>
           
           {currentStep < AnalysisStep.RESULT && (
             <Button onClick={handleNextStep} className="pl-6 pr-4">
               {currentStep === AnalysisStep.SHAPE && "境界設定へ"}
               {currentStep === AnalysisStep.TYPE && "駐車スペースへ"}
               {currentStep === AnalysisStep.PARKING && "結果を表示"}
               <ChevronRight className="w-4 h-4 ml-2" />
             </Button>
           )}
        </div>
      </div>

      {/* Main Canvas Area */}
      <div className="flex-1 bg-gray-100 p-4 print:p-0 print:bg-white print:h-screen print:w-full relative">
        
        {viewMode === 'map_overlay' && address && (
          <div className="absolute inset-4 rounded-lg overflow-hidden border border-gray-300 bg-white z-0">
             <iframe
                width="100%"
                height="100%"
                style={{ border: 0 }}
                loading="lazy"
                allowFullScreen
                src={`https://www.google.com/maps/embed/v1/place?key=${process.env.API_KEY}&q=${encodeURIComponent(address)}&maptype=satellite`}
             ></iframe>
             <div className="absolute top-2 left-2 bg-white/80 p-2 text-xs rounded shadow">
               マップ位置は住所「{address}」に基づいています。<br/>
               図面との正確な位置合わせは手動調整が必要です。
             </div>
          </div>
        )}

        <div className={`bg-white rounded-lg shadow h-full overflow-hidden flex flex-col print:shadow-none print:h-[80vh] print:border-none relative z-10 transition-opacity duration-300 ${viewMode === 'map_overlay' ? 'bg-transparent shadow-none pointer-events-none' : ''}`}>
           {/* Canvas Controls */}
           <div className={`p-2 border-b flex justify-between items-center bg-gray-50 print:hidden ${viewMode === 'map_overlay' ? 'opacity-0' : ''}`}>
             <span className="text-sm font-medium text-gray-600 flex items-center">
               <Sliders className="w-4 h-4 mr-2" />
               可視化プレビュー
             </span>
             <div className="text-xs space-x-4 flex items-center">
               <span className="inline-flex items-center"><span className="w-3 h-3 bg-red-200 border border-red-500 mr-1"></span> 敷地境界</span>
               <span className="inline-flex items-center"><span className="w-3 h-3 bg-green-200 border border-green-500 mr-1"></span> 建築可能範囲</span>
               {parkingPolygons.length > 0 && (
                 <span className="inline-flex items-center"><span className="w-3 h-3 bg-slate-400 border border-slate-600 mr-1"></span> 駐車場</span>
               )}
             </div>
           </div>

           <div className={`flex-1 relative ${viewMode === 'map_overlay' ? 'opacity-70' : ''}`}>
              <CanvasEditor 
                imageUri={imageUri}
                boundary={currentBoundary}
                buildable={buildable}
                parkingPolygons={parkingPolygons}
                parkingClearancePolygons={parkingClearancePolygons}
                scaleRatio={scaleRatio}
                isEditing={currentStep === AnalysisStep.SHAPE} // Enable handles ONLY in Step 1 (SHAPE)
                mode={getEditorMode() as any}
                onBoundaryChange={setCurrentBoundary}
                onParkingChange={handleParkingPolygonChange}
                overlayMode={viewMode === 'map_overlay'}
                edgeTypes={edgeTypes}
                onEdgeClick={handleEdgeClick}
                onBuildableEdgeClick={handleBuildableEdgeClick}
              />
              
              {/* Overlay Tip */}
              {currentStep === AnalysisStep.PARKING && (
                 <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-slate-800/80 text-white px-4 py-2 rounded-full text-xs shadow-lg pointer-events-none">
                   {parkingSpaces.length > 0 ? "駐車スペース同士、または境界線に近づけると自動的に吸着します" : "駐車場を追加してください"}
                 </div>
              )}
           </div>
        </div>
      </div>

      {/* Generated Image Modal */}
      {generatedImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
           <div className="bg-white rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
             <div className="p-4 border-b flex justify-between items-center">
               <h3 className="font-bold text-lg flex items-center">
                 <Sparkles className="w-5 h-5 mr-2 text-purple-500" /> 
                 AI生成イメージ (水彩画風)
               </h3>
               <button onClick={() => setGeneratedImage(null)} className="text-gray-500 hover:text-gray-800">
                 <X className="w-6 h-6" />
               </button>
             </div>
             <div className="flex-1 overflow-auto bg-gray-100 p-4 flex items-center justify-center">
                <img src={generatedImage} alt="AI Generated Architecture" className="max-w-full h-auto shadow-lg rounded" />
             </div>
             <div className="p-4 border-t flex justify-end">
               <Button onClick={() => {
                  const link = document.createElement('a');
                  link.download = `ai_layout_sketch_${Date.now()}.png`;
                  link.href = generatedImage;
                  link.click();
               }}>
                 <Download className="w-4 h-4 mr-2" /> 保存する
               </Button>
             </div>
           </div>
        </div>
      )}

      {/* Volume Study Modal */}
      {showVolumeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
           <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
             <div className="p-4 border-b bg-gray-50 flex justify-between items-center">
               <h3 className="font-bold text-lg flex items-center text-gray-800">
                 <Cuboid className="w-5 h-5 mr-2 text-blue-600" /> 
                 建物ボリューム検討
               </h3>
               <button onClick={() => setShowVolumeModal(false)} className="text-gray-500 hover:text-gray-800">
                 <X className="w-6 h-6" />
               </button>
             </div>
             
             <div className="flex-1 overflow-y-auto p-6 space-y-6">
                <div className="text-sm text-gray-600 bg-blue-50 p-3 rounded border border-blue-100">
                  一級建築士AIが、現在の敷地計画（緑色の範囲）に合わせて建物の配置案を作成します。
                </div>

                <div>
                   <label className="block text-sm font-bold text-gray-700 mb-2">1. 形状タイプ</label>
                   <div className="flex gap-4">
                      <label className="flex items-center space-x-2 cursor-pointer">
                        <input type="radio" name="shape" checked={volumeShape === '長方形'} onChange={() => setVolumeShape('長方形')} className="text-blue-600 focus:ring-blue-500" />
                        <span>長方形</span>
                      </label>
                      <label className="flex items-center space-x-2 cursor-pointer">
                        <input type="radio" name="shape" checked={volumeShape === 'L字型'} onChange={() => setVolumeShape('L字型')} className="text-blue-600 focus:ring-blue-500" />
                        <span>L字型</span>
                      </label>
                      <label className="flex items-center space-x-2 cursor-pointer">
                        <input type="radio" name="shape" checked={volumeShape === '指定しない'} onChange={() => setVolumeShape('指定しない')} className="text-blue-600 focus:ring-blue-500" />
                        <span>指定しない (最大化)</span>
                      </label>
                   </div>
                </div>

                <div>
                   <label className="block text-sm font-bold text-gray-700 mb-1">2. 建築面積 (任意)</label>
                   <p className="text-xs text-gray-500 mb-2">希望する建築面積があれば入力してください。</p>
                   
                   <div className="relative">
                      <input 
                        type="number" 
                        className="w-full border rounded-md p-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 pr-10"
                        placeholder="例: 20"
                        value={volumeTargetTsubo}
                        onChange={(e) => setVolumeTargetTsubo(e.target.value)}
                      />
                      <span className="absolute right-3 top-2 text-sm text-gray-500">坪</span>
                   </div>
                   
                   {volumeTargetTsubo && !isNaN(parseFloat(volumeTargetTsubo)) && (
                      <div className="text-xs text-gray-600 mt-1">
                        ≒ {(parseFloat(volumeTargetTsubo) * 3.30578).toFixed(2)} ㎡
                      </div>
                   )}
                   
                   {maxTsubo > 0 && (
                     <div className="text-xs text-blue-600 mt-2">
                       ※ 建築可能範囲の最大: 約{maxTsubo.toFixed(2)}坪 ({(maxTsubo * 3.30578).toFixed(2)}㎡)
                     </div>
                   )}
                </div>
             </div>

             <div className="p-4 border-t bg-gray-50 flex justify-end gap-3">
               <Button variant="secondary" onClick={() => setShowVolumeModal(false)}>キャンセル</Button>
               <Button 
                 onClick={() => {
                   setShowVolumeModal(false);
                   handleVolumeStudyGeneration();
                 }}
               >
                 <Sparkles className="w-4 h-4 mr-2" /> 生成を実行
               </Button>
             </div>
           </div>
        </div>
      )}

      {/* Generated Volume Image Modal */}
      {generatedVolumeImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
           <div className="bg-white rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
             <div className="p-4 border-b flex justify-between items-center">
               <h3 className="font-bold text-lg flex items-center">
                 <Cuboid className="w-5 h-5 mr-2 text-blue-600" /> 
                 建物ボリューム検討結果
               </h3>
               <button onClick={() => setGeneratedVolumeImage(null)} className="text-gray-500 hover:text-gray-800">
                 <X className="w-6 h-6" />
               </button>
             </div>
             <div className="flex-1 overflow-auto bg-gray-100 p-4 flex items-center justify-center">
                <img src={generatedVolumeImage} alt="Volume Study" className="max-w-full h-auto shadow-lg rounded" />
             </div>
             <div className="p-4 border-t flex justify-end">
               <Button onClick={() => {
                  const link = document.createElement('a');
                  link.download = `volume_study_${Date.now()}.png`;
                  link.href = generatedVolumeImage;
                  link.click();
               }}>
                 <Download className="w-4 h-4 mr-2" /> 保存する
               </Button>
             </div>
           </div>
        </div>
      )}

      {/* Loading Overlay */}
      {(isGeneratingVolume || isGeneratingAI) && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm">
           <div className="bg-white p-6 rounded-lg shadow-xl text-center">
             <div className="animate-spin w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-4"></div>
             <p className="font-bold text-gray-800">AIが画像を生成中...</p>
             <p className="text-xs text-gray-500 mt-2">これには数秒〜1分程度かかる場合があります</p>
           </div>
        </div>
      )}
    </div>
  );
};