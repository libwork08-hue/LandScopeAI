import React, { useState, useRef, useEffect } from 'react';
import { Button } from '../Button';
import { analyzeImageWithGemini } from '../../services/geminiService';
import { Polygon, DetectedCoordinate, Point } from '../../types';
import { Search, PenTool, RotateCcw, Undo, Check, MousePointerClick, ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import * as d3 from 'd3';

interface Step2ParcelProps {
  imageUri: string;
  onConfirm: (polygon: Polygon, address?: string, coordinates?: DetectedCoordinate[]) => void;
}

type SelectionMode = 'ai' | 'manual';

export const Step2Parcel: React.FC<Step2ParcelProps> = ({ imageUri, onConfirm }) => {
  const [mode, setMode] = useState<SelectionMode>('ai');
  const [chiban, setChiban] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  // Manual Mode State
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  
  const [points, setPoints] = useState<Point[]>([]);
  const [isClosed, setIsClosed] = useState(false);
  const [cursorPos, setCursorPos] = useState<Point | null>(null);

  // Zoom State
  const zoomBehavior = useRef<d3.ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const transformRef = useRef<d3.ZoomTransform>(d3.zoomIdentity);

  // Initialize Zoom
  useEffect(() => {
    if (!containerRef.current || !contentRef.current) return;

    const zoom = d3.zoom<HTMLDivElement, unknown>()
      .scaleExtent([0.1, 20])
      .on('zoom', (event) => {
        transformRef.current = event.transform;
        if (contentRef.current) {
          contentRef.current.style.transform = `translate(${event.transform.x}px, ${event.transform.y}px) scale(${event.transform.k})`;
          // Force canvas redraw if needed, or CSS transform handles visual
        }
      });

    d3.select(containerRef.current).call(zoom);
    zoomBehavior.current = zoom;
    
    // Initial Fit
    const fitZoom = () => {
       // Simple fit logic deferred to image load
    };
    fitZoom();

  }, []);

  // Initialize Canvas & Image Load
  useEffect(() => {
    if (mode === 'manual' && canvasRef.current && imageRef.current) {
      const canvas = canvasRef.current;
      const img = imageRef.current;
      // Match canvas size to image natural size for accuracy
      if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
      }
      renderCanvas();
    }
  }, [mode, imageUri, points, isClosed, cursorPos]);

  // Handle Image Load for Fit Zoom
  const handleImageLoad = () => {
    if (containerRef.current && imageRef.current && zoomBehavior.current) {
      const container = containerRef.current;
      const img = imageRef.current;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;

      if (iw === 0 || ih === 0) return;

      const scale = Math.min(cw / iw, ch / ih); // Maximized fit
      const x = (cw - iw * scale) / 2;
      const y = (ch - ih * scale) / 2;

      const t = d3.zoomIdentity.translate(x, y).scale(scale);
      d3.select(containerRef.current).call(zoomBehavior.current.transform, t);
    }
  };

  // Render the manual polygon
  const renderCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Style
    // Adjust line width based on zoom level to keep lines visible but not too thick?
    // For now, keep constant in image space
    const scale = transformRef.current.k;
    ctx.lineWidth = 3 / Math.max(0.1, Math.min(scale, 5)); // Slightly adjust width based on zoom
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Draw completed edges
    if (points.length > 0) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      
      if (isClosed) {
        ctx.closePath();
        ctx.fillStyle = 'rgba(59, 130, 246, 0.3)';
        ctx.fill();
        ctx.strokeStyle = '#2563eb'; // Blue-600
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#2563eb';
        ctx.stroke();

        // Draw rubber band line to cursor
        if (cursorPos) {
           ctx.beginPath();
           ctx.moveTo(points[points.length - 1].x, points[points.length - 1].y);
           ctx.lineTo(cursorPos.x, cursorPos.y);
           ctx.strokeStyle = 'rgba(59, 130, 246, 0.5)'; // Lighter blue
           ctx.setLineDash([5, 5]);
           ctx.stroke();
           ctx.setLineDash([]);
        }
      }
    }

    // Draw Vertices
    const pointRadius = 6 / Math.max(0.1, Math.min(scale, 5));
    points.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, i === 0 && !isClosed ? pointRadius * 1.5 : pointRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'white';
      ctx.fill();
      ctx.strokeStyle = i === 0 && !isClosed ? '#ef4444' : '#2563eb'; // Start point is red if not closed
      ctx.lineWidth = 2 / Math.max(0.1, Math.min(scale, 5));
      ctx.stroke();
    });
  };

  // AI Analysis Handler
  const handleAnalyze = async () => {
    if (!chiban.trim()) {
      setError("地番を入力してください");
      return;
    }
    setError('');
    setIsLoading(true);

    try {
      const img = new Image();
      img.src = imageUri;
      await new Promise((resolve) => { img.onload = resolve; });
      const w = img.naturalWidth;
      const h = img.naturalHeight;

      const prompt = `${chiban}`; 
      
      // Set a timeout race for AI
      const aiPromise = analyzeImageWithGemini(imageUri, prompt);
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error("Timeout")), 30000)
      );

      const result: any = await Promise.race([aiPromise, timeoutPromise]);
      
      if (result.polygons && result.polygons.length > 0) {
        const normalizedPoly = result.polygons[0];
        const scaledPoly = normalizedPoly.map((p: any) => ({
          x: (p.x / 1000) * w,
          y: (p.y / 1000) * h
        }));
        
        const scaledCoordinates: DetectedCoordinate[] = (result.coordinates || []).map((c: any) => ({
          label: c.label,
          realX: c.realX,
          realY: c.realY,
          imgX: (c.imgX / 1000) * w,
          imgY: (c.imgY / 1000) * h
        }));

        onConfirm(scaledPoly, result.address, scaledCoordinates);
      } else {
        throw new Error("No polygon detected");
      }
    } catch (e) {
      console.error(e);
      setError("自動検出できませんでした。「手動トレース」モードをお試しください。");
    } finally {
      setIsLoading(false);
    }
  };

  // Manual Mode Helpers
  const getCoords = (e: React.MouseEvent | React.TouchEvent): Point | null => {
    if (!canvasRef.current || !imageRef.current || !containerRef.current) return null;
    
    const container = containerRef.current;
    const rect = container.getBoundingClientRect();
    const t = transformRef.current;
    
    let clientX, clientY;
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = (e as React.MouseEvent).clientX;
      clientY = (e as React.MouseEvent).clientY;
    }

    // Relative to container
    const xRel = clientX - rect.left;
    const yRel = clientY - rect.top;

    // Apply inverse zoom transform to get image coordinates
    // Image CSS size might match natural size or not? 
    // In our case, the image is rendered at natural size inside the content div, 
    // and the content div is scaled. So (x - t.x) / t.k gives pixel coordinates.
    
    return {
      x: (xRel - t.x) / t.k,
      y: (yRel - t.y) / t.k
    };
  };

  const handleCanvasClick = (e: React.MouseEvent | React.TouchEvent) => {
    if (mode !== 'manual') return;
    e.preventDefault();
    if (isClosed) return; // Already finished

    const p = getCoords(e);
    if (!p) return;

    // Check if closing polygon (clicked near start)
    if (points.length >= 3) {
      const start = points[0];
      const dist = Math.sqrt(Math.pow(p.x - start.x, 2) + Math.pow(p.y - start.y, 2));
      // Snap radius: 20px / current zoom scale
      const threshold = 20 / transformRef.current.k;
      if (dist < threshold) {
        setIsClosed(true);
        setCursorPos(null);
        return;
      }
    }

    setPoints([...points, p]);
  };

  const handleMouseMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (mode !== 'manual') return;
    if (isClosed) return;
    const p = getCoords(e);
    if (p) setCursorPos(p);
  };

  const handleUndo = () => {
    if (isClosed) {
      setIsClosed(false);
    } else if (points.length > 0) {
      setPoints(points.slice(0, -1));
    }
  };

  const handleReset = () => {
    setPoints([]);
    setIsClosed(false);
    setCursorPos(null);
  };

  const handleManualConfirm = () => {
    if (points.length < 3) {
      setError("最低3つの点を指定して形状を作成してください。");
      return;
    }
    // Auto-close if not closed
    onConfirm(points, "手動選択", []);
  };

  // Zoom Controls
  const handleZoomIn = () => {
    if (containerRef.current && zoomBehavior.current) {
      d3.select(containerRef.current).transition().duration(300).call(zoomBehavior.current.scaleBy, 1.5);
    }
  };
  const handleZoomOut = () => {
    if (containerRef.current && zoomBehavior.current) {
      d3.select(containerRef.current).transition().duration(300).call(zoomBehavior.current.scaleBy, 0.66);
    }
  };
  const handleZoomFit = () => handleImageLoad(); // Re-run fit logic

  return (
    <div className="h-full flex flex-col p-4 md:p-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-4">
        <h2 className="text-xl font-bold">対象区画の特定</h2>
        
        <div className="flex bg-gray-100 p-1 rounded-lg">
          <button
            onClick={() => setMode('ai')}
            className={`px-4 py-2 text-sm font-medium rounded-md flex items-center transition-colors ${
              mode === 'ai' ? 'bg-white shadow text-blue-600' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Search className="w-4 h-4 mr-2" />
            AI自動検出
          </button>
          <button
            onClick={() => setMode('manual')}
            className={`px-4 py-2 text-sm font-medium rounded-md flex items-center transition-colors ${
              mode === 'manual' ? 'bg-white shadow text-blue-600' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <PenTool className="w-4 h-4 mr-2" />
            手動トレース
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-6 h-full min-h-0">
        <div className="w-full md:w-80 flex flex-col gap-4 shrink-0">
          
          {mode === 'ai' ? (
            <div className="bg-white p-4 rounded-lg border shadow-sm">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                地番 (複数可)
              </label>
              <div className="relative rounded-md shadow-sm mb-4">
                <input
                  type="text"
                  value={chiban}
                  onChange={(e) => setChiban(e.target.value)}
                  className="block w-full pr-10 border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500 sm:text-sm p-2 border"
                  placeholder="例: 10-1, 10-2"
                />
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                  <Search className="h-5 w-5 text-gray-400" />
                </div>
              </div>
              <p className="text-xs text-gray-500 mb-4">
                AIが図面の文字を読み取り、対象区画を自動検出します。
              </p>
              <Button onClick={handleAnalyze} isLoading={isLoading} className="w-full">
                区画を検出
              </Button>
            </div>
          ) : (
            <div className="bg-white p-4 rounded-lg border shadow-sm space-y-4 animate-fadeIn">
              <div className="text-sm text-gray-600 font-medium border-b pb-2 mb-2">
                手動トレース操作
              </div>
              
              <div className="text-xs text-gray-500 space-y-2">
                <p>1. 図面上の角（頂点）をクリックしていきます。</p>
                <p>2. 線が直線で結ばれます。</p>
                <p>3. 最後に<span className="text-red-500 font-bold">開始点（赤丸）</span>をクリックすると形状が閉じます。</p>
              </div>

              <div className="flex gap-2 pt-2">
                <Button 
                  variant="secondary" 
                  onClick={handleUndo}
                  disabled={points.length === 0}
                  className="flex-1 text-xs"
                >
                  <Undo className="w-3 h-3 mr-1" /> 戻る
                </Button>
                <Button 
                  variant="ghost" 
                  onClick={handleReset}
                  disabled={points.length === 0}
                  className="flex-1 text-xs text-red-500 hover:text-red-700"
                >
                  <RotateCcw className="w-3 h-3 mr-1" /> リセット
                </Button>
              </div>

              <div className="pt-4 border-t">
                 <Button 
                   onClick={handleManualConfirm} 
                   className="w-full"
                   disabled={points.length < 3}
                 >
                   <Check className="w-4 h-4 mr-2" />
                   {isClosed ? "確定して次へ" : "未閉合で確定(自動で閉じます)"}
                 </Button>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 text-red-700 rounded text-sm border border-red-100">
              {error}
            </div>
          )}
          
          <div className="bg-blue-50 p-3 rounded text-xs text-blue-800 border border-blue-100">
             {mode === 'ai' ? 
               "ヒント: 自動検出がうまくいかない場合は、右上の切り替えボタンから「手動トレース」をご利用ください。" :
               "ヒント: 多少のズレは次のステップで修正可能です。右下のズームボタンで拡大して調整してください。"
             }
          </div>
        </div>

        <div className="flex-1 bg-gray-200 rounded-lg border overflow-hidden relative flex flex-col min-h-[400px]">
           
           <div 
             ref={containerRef}
             className="flex-1 w-full h-full cursor-grab active:cursor-grabbing overflow-hidden relative"
           >
              <div 
                ref={contentRef}
                className="origin-top-left"
                style={{ transformOrigin: '0 0' }}
              >
                <img 
                  ref={imageRef}
                  src={imageUri} 
                  alt="Source" 
                  className={`pointer-events-none select-none ${mode === 'manual' ? '' : 'opacity-80'}`}
                  onLoad={handleImageLoad}
                />

                {mode === 'manual' && (
                  <canvas
                    ref={canvasRef}
                    className="absolute top-0 left-0 touch-none"
                    onClick={handleCanvasClick}
                    onMouseMove={handleMouseMove}
                    onTouchEnd={handleCanvasClick}
                    onTouchMove={handleMouseMove}
                  />
                )}
              </div>
           </div>

           {/* Zoom Controls */}
           <div className="absolute bottom-4 right-4 flex flex-col gap-2 z-10">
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

           {mode === 'ai' && (
             <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="bg-white/90 p-6 rounded shadow-lg text-center max-w-sm backdrop-blur-sm pointer-events-auto">
                  <Search className="w-8 h-8 mx-auto text-blue-500 mb-2" />
                  <p className="font-medium text-gray-700">AI検出モード</p>
                  <p className="text-xs text-gray-500 mt-1">左のパネルに地番を入力してください</p>
                </div>
             </div>
           )}

           {/* Start Point Hint */}
           {mode === 'manual' && points.length > 2 && !isClosed && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-black/70 text-white px-3 py-1 rounded-full text-xs pointer-events-none z-10">
                開始点（赤丸）をクリックして形状を閉じてください
              </div>
           )}
        </div>
      </div>
    </div>
  );
};
