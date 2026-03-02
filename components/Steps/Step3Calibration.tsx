import React, { useState, useEffect } from 'react';
import { Button } from '../Button';
import { CanvasEditor } from '../CanvasEditor';
import { Point, Polygon, DetectedCoordinate } from '../../types';

interface Step3CalibrationProps {
  imageUri: string;
  boundary: Polygon;
  detectedCoordinates?: DetectedCoordinate[];
  onConfirm: (scaleRatio: number) => void;
}

interface CalibrationPoint extends Point {
  realX: string;
  realY: string;
}

export const Step3Calibration: React.FC<Step3CalibrationProps> = ({ 
  imageUri, 
  boundary, 
  detectedCoordinates = [],
  onConfirm 
}) => {
  const [method, setMethod] = useState<'ratio' | 'points' | 'coordinates'>('coordinates');
  const [scaleText, setScaleText] = useState('1/250');
  
  // Calibration points (User clicked or AI detected)
  const [calibPoints, setCalibPoints] = useState<CalibrationPoint[]>([]);
  
  // Manual distance mode
  const [manualDistPoints, setManualDistPoints] = useState<Point[]>([]);
  const [realDist, setRealDist] = useState<string>('10'); // meters

  // Initialize AI detected points
  useEffect(() => {
    if (detectedCoordinates.length > 0) {
      const initialPoints = detectedCoordinates.map(dc => ({
        x: dc.imgX,
        y: dc.imgY,
        realX: dc.realX.toString(),
        realY: dc.realY.toString()
      }));
      // Take up to 2 points initially to avoid clutter
      setCalibPoints(initialPoints.slice(0, 2));
    }
  }, [detectedCoordinates]);

  // Calibration Logic
  const calculateDistance = (p1: Point, p2: Point) => {
    return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
  };

  const calculateRatioFromCoordinates = () => {
    if (calibPoints.length < 2) return;
    const p1 = calibPoints[0];
    const p2 = calibPoints[1];

    // Image Distance (pixels)
    const distPx = calculateDistance(p1, p2);

    // Real World Distance (meters)
    const x1 = parseFloat(p1.realX);
    const y1 = parseFloat(p1.realY);
    const x2 = parseFloat(p2.realX);
    const y2 = parseFloat(p2.realY);

    if (isNaN(x1) || isNaN(y1) || isNaN(x2) || isNaN(y2)) {
      alert("座標値を数値で入力してください");
      return;
    }

    const distM = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));

    if (distM === 0) {
      alert("2点が近すぎます（実距離が0）。異なる座標を設定してください。");
      return;
    }

    onConfirm(distPx / distM);
  };

  const calculateRatioFromDistance = () => {
    if (manualDistPoints.length !== 2) return;
    const distPx = calculateDistance(manualDistPoints[0], manualDistPoints[1]);
    const distM = parseFloat(realDist);
    if (distM > 0) {
      onConfirm(distPx / distM);
    }
  };

  const handleCanvasClick = (p: Point) => {
    if (method === 'coordinates') {
      if (calibPoints.length < 2) {
        setCalibPoints([...calibPoints, { ...p, realX: '', realY: '' }]);
      }
    } else if (method === 'points') {
      if (manualDistPoints.length < 2) {
        setManualDistPoints([...manualDistPoints, p]);
      }
    }
  };

  const updateCalibPoint = (index: number, field: 'realX' | 'realY', value: string) => {
    const newPoints = [...calibPoints];
    newPoints[index] = { ...newPoints[index], [field]: value };
    setCalibPoints(newPoints);
  };

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b bg-white flex flex-col md:flex-row justify-between items-center gap-2">
        <h2 className="text-lg font-bold">縮尺の設定</h2>
        <div className="flex gap-2 text-sm bg-gray-100 p-1 rounded">
           <button 
             onClick={() => { setMethod('coordinates'); setManualDistPoints([]); }}
             className={`px-3 py-1 rounded ${method === 'coordinates' ? 'bg-white shadow text-blue-600 font-bold' : 'text-gray-500'}`}
           >
             座標補正 (推奨)
           </button>
           <button 
             onClick={() => { setMethod('points'); setCalibPoints([]); }}
             className={`px-3 py-1 rounded ${method === 'points' ? 'bg-white shadow text-blue-600 font-bold' : 'text-gray-500'}`}
           >
             2点間距離 (m)
           </button>
           <button 
             onClick={() => setMethod('ratio')}
             className={`px-3 py-1 rounded ${method === 'ratio' ? 'bg-white shadow text-blue-600 font-bold' : 'text-gray-500'}`}
           >
             縮尺値 (1/X)
           </button>
        </div>
      </div>

      <div className="flex-1 relative flex flex-col md:flex-row h-full overflow-hidden">
         {/* Sidebar for Inputs */}
         <div className="w-full md:w-80 bg-white border-r p-4 shrink-0 overflow-y-auto z-10 shadow-sm">
           
           {method === 'coordinates' && (
             <div className="space-y-4">
               <h3 className="font-bold text-gray-700">座標値による補正</h3>
               <p className="text-xs text-gray-500">
                 図面の枠外にある「トンボ」や「座標値」の交点を2箇所クリックし、その数値を入力してください。
               </p>
               
               {calibPoints.length === 0 && (
                 <div className="bg-yellow-50 p-2 text-xs text-yellow-800 border border-yellow-200 rounded">
                   マップ上の任意の点（座標値がわかる場所）をクリックしてマーカーを追加してください。
                 </div>
               )}

               {calibPoints.map((point, index) => (
                 <div key={index} className="p-3 rounded border border-blue-200 bg-blue-50 relative">
                    <div className="font-bold text-sm mb-1 flex items-center justify-between">
                       <span className="flex items-center">
                         <span className="w-5 h-5 bg-blue-600 text-white rounded-full flex items-center justify-center text-xs mr-2">{index + 1}</span>
                         基準点 {index + 1}
                       </span>
                       <button 
                         onClick={() => setCalibPoints(calibPoints.filter((_, i) => i !== index))}
                         className="text-gray-400 hover:text-red-500"
                       >
                         ×
                       </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-2">
                       <div>
                         <label className="text-xs text-gray-500">X座標 (m)</label>
                         <input 
                           type="number" 
                           value={point.realX}
                           onChange={(e) => updateCalibPoint(index, 'realX', e.target.value)}
                           className="w-full border rounded px-1 text-sm py-1"
                           placeholder="-12345.678"
                         />
                       </div>
                       <div>
                         <label className="text-xs text-gray-500">Y座標 (m)</label>
                         <input 
                           type="number" 
                           value={point.realY}
                           onChange={(e) => updateCalibPoint(index, 'realY', e.target.value)}
                           className="w-full border rounded px-1 text-sm py-1"
                           placeholder="-56789.012"
                         />
                       </div>
                    </div>
                 </div>
               ))}

               {calibPoints.length < 2 && (
                 <div className="text-center py-4 text-gray-400 text-sm border-2 border-dashed rounded">
                   あと{2 - calibPoints.length}点追加してください
                 </div>
               )}

               <Button 
                onClick={calculateRatioFromCoordinates} 
                disabled={calibPoints.length < 2}
                className="w-full"
               >
                 縮尺を計算して適用
               </Button>
               
               <div className="text-xs text-gray-400 mt-2">
                 ※座標系（世界測地系/任意座標）に関わらず、2点間の距離を用いて正確な縮尺を計算します。
               </div>
             </div>
           )}

           {method === 'points' && (
             <div className="space-y-4">
               <h3 className="font-bold text-gray-700">距離による補正</h3>
               <p className="text-xs text-gray-500">図面上の2点をクリックし、その間の実際の距離を入力してください。</p>
               
               <div className="p-3 bg-gray-50 rounded border">
                 <label className="block text-sm font-medium text-gray-700 mb-1">実際の距離 (m)</label>
                 <input 
                   type="number" step="0.01"
                   className="w-full border rounded p-2"
                   value={realDist}
                   onChange={e => setRealDist(e.target.value)}
                 />
               </div>
               
               <Button onClick={calculateRatioFromDistance} disabled={manualDistPoints.length < 2} className="w-full">
                 距離で補正を実行
               </Button>
               <Button variant="ghost" onClick={() => setManualDistPoints([])} className="w-full text-xs">
                 ポイントをリセット
               </Button>
             </div>
           )}

           {method === 'ratio' && (
             <div className="space-y-4 flex flex-col items-center justify-center h-full">
               <h3 className="font-bold text-gray-700">縮尺値による指定</h3>
               <input 
                 className="border p-2 rounded w-40 text-center text-lg"
                 value={scaleText}
                 onChange={e => setScaleText(e.target.value)} 
                 placeholder="1/250"
               />
               <Button onClick={() => {
                 const denom = parseInt(scaleText.split('/')[1] || "250");
                 const ppm = (300 / 0.0254) / denom; 
                 onConfirm(ppm);
               }}>適用</Button>
             </div>
           )}
         </div>

         {/* Canvas Area */}
         <div className="flex-1 relative bg-gray-100">
            {/* Overlay Markers for Calibration Points */}
            {method === 'coordinates' && calibPoints.map((p, i) => (
               <div 
                 key={i}
                 className="absolute w-6 h-6 -ml-3 -mt-3 bg-blue-600 rounded-full border-2 border-white flex items-center justify-center text-white text-xs font-bold pointer-events-none z-20 shadow-lg"
                 style={{ 
                   // We need to map the raw image coordinate point to the current screen/canvas transform?
                   // The CanvasEditor handles zoom/pan via D3 inside SVG. 
                   // To keep it simple, we draw these markers INSIDE the SVG in CanvasEditor via prop or let CanvasEditor handle clicks.
                   // The CanvasEditor currently doesn't accept "markers to draw".
                   // Let's rely on CanvasEditor to show the points if we pass them? 
                   // For now, let's keep it simple: CanvasEditor receives detectedCoordinates but we are managing state here.
                   display: 'none' // We will implement drawing inside CanvasEditor instead.
                 }}
               >
                 {i + 1}
               </div>
            ))}
            
            <CanvasEditor 
              imageUri={imageUri}
              boundary={boundary}
              scaleRatio={1} 
              isEditing={false}
              onBoundaryChange={() => {}}
              mode="calibrate"
              onCalibrationClick={handleCanvasClick}
            />
            
            {/* Helper Overlays */}
            <div className="absolute top-2 left-2 right-2 z-10 flex justify-center pointer-events-none">
              <div className="bg-white/90 px-4 py-2 rounded-full shadow-lg text-sm font-bold border border-gray-200 text-gray-700 backdrop-blur-sm">
                {method === 'coordinates' && calibPoints.length < 2 && "基準点（トンボや座標値）をクリックしてください"}
                {method === 'coordinates' && calibPoints.length >= 2 && "左のパネルで座標値を入力してください"}
                {method === 'points' && manualDistPoints.length < 2 && "距離計測の始点と終点をクリックしてください"}
                {method === 'points' && manualDistPoints.length >= 2 && "実際の距離を入力して実行してください"}
              </div>
            </div>
         </div>
      </div>
    </div>
  );
};