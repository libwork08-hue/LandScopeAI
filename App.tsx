import React, { useState } from 'react';
import { Step1Upload } from './components/Steps/Step1Upload';
import { Step2Parcel } from './components/Steps/Step2Parcel';
import { Step3Calibration } from './components/Steps/Step3Calibration';
import { Step4Analysis } from './components/Steps/Step4Analysis';
import { Polygon, Constraints, DetectedCoordinate } from './types';
import { DEFAULT_CONSTRAINTS } from './constants';
import { Layers, Layout } from 'lucide-react';
import { convertFileToImageUri } from './utils/pdfHelpers';

enum Step {
  UPLOAD = 1,
  PARCEL = 2,
  CALIBRATION = 3,
  ANALYSIS = 4,
}

const App: React.FC = () => {
  const [step, setStep] = useState<Step>(Step.UPLOAD);
  
  // App State
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [boundary, setBoundary] = useState<Polygon>([]);
  const [address, setAddress] = useState<string | undefined>(undefined); 
  const [coordinates, setCoordinates] = useState<DetectedCoordinate[]>([]); // New State
  const [scaleRatio, setScaleRatio] = useState<number>(10); 
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  
  const handleFileSelect = async (file: File) => {
    setIsProcessingFile(true);
    try {
      const uri = await convertFileToImageUri(file);
      setImageUri(uri);
      setStep(Step.PARCEL);
    } catch (error) {
      console.error(error);
      alert("ファイルの読み込みに失敗しました。PDFまたは画像ファイルを確認してください。");
    } finally {
      setIsProcessingFile(false);
    }
  };

  const handleParcelConfirm = (poly: Polygon, detectedAddress?: string, detectedCoords?: DetectedCoordinate[]) => {
    setBoundary(poly);
    if (detectedAddress) setAddress(detectedAddress);
    if (detectedCoords) setCoordinates(detectedCoords);
    setStep(Step.CALIBRATION);
  };

  const handleCalibrationConfirm = (ratio: number) => {
    setScaleRatio(ratio);
    setStep(Step.ANALYSIS);
  };

  const handleReset = () => {
    if (window.confirm("全てのデータをリセットして最初の画面に戻りますか？")) {
      // Reset all states
      setStep(Step.UPLOAD);
      
      // Delay state clearing slightly to ensure UI transition happens smoothly
      setTimeout(() => {
        setImageUri(null);
        setBoundary([]);
        setAddress(undefined);
        setCoordinates([]);
        setScaleRatio(10);
      }, 100);
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden text-gray-800">
      {/* Sidebar - Hidden on Print */}
      <aside className="w-64 bg-slate-900 text-white flex flex-col flex-shrink-0 print:hidden">
        <div className="p-6 flex items-center space-x-3">
          <div className="bg-blue-600 p-2 rounded-lg">
            <Layout className="w-6 h-6" />
          </div>
          <span className="font-bold text-xl tracking-tight">LandScope AI</span>
        </div>

        <nav className="flex-1 px-4 space-y-2 mt-4">
          <div className={`flex items-center p-3 rounded-lg transition-colors ${step >= Step.UPLOAD ? 'text-white bg-slate-800' : 'text-slate-500'}`}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold border mr-3 ${step === Step.UPLOAD ? 'bg-blue-600 border-blue-600' : 'border-slate-600'}`}>1</span>
            <span className="text-sm font-medium">図面取込</span>
          </div>
          <div className={`flex items-center p-3 rounded-lg transition-colors ${step >= Step.PARCEL ? 'text-white bg-slate-800' : 'text-slate-500'}`}>
             <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold border mr-3 ${step === Step.PARCEL ? 'bg-blue-600 border-blue-600' : 'border-slate-600'}`}>2</span>
            <span className="text-sm font-medium">区画選択</span>
          </div>
          <div className={`flex items-center p-3 rounded-lg transition-colors ${step >= Step.CALIBRATION ? 'text-white bg-slate-800' : 'text-slate-500'}`}>
             <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold border mr-3 ${step === Step.CALIBRATION ? 'bg-blue-600 border-blue-600' : 'border-slate-600'}`}>3</span>
            <span className="text-sm font-medium">縮尺設定</span>
          </div>
          <div className={`flex items-center p-3 rounded-lg transition-colors ${step >= Step.ANALYSIS ? 'text-white bg-slate-800' : 'text-slate-500'}`}>
             <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold border mr-3 ${step === Step.ANALYSIS ? 'bg-blue-600 border-blue-600' : 'border-slate-600'}`}>4</span>
            <span className="text-sm font-medium">解析実行</span>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs text-slate-400">
          <p>Version 1.0.0 (MVP)</p>
          <p className="mt-1">© 2025 社外秘 / 社内利用限定</p>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 bg-white print:w-full print:h-auto">
        {/* Header - Hidden on Print */}
        <header className="h-16 border-b flex items-center justify-between px-8 bg-white shadow-sm z-10 print:hidden">
          <h1 className="text-lg font-semibold text-gray-800 flex items-center">
            {step === Step.UPLOAD && "新規案件作成"}
            {step === Step.PARCEL && "対象地選択"}
            {step === Step.CALIBRATION && "縮尺調整"}
            {step === Step.ANALYSIS && "解析結果・制約入力"}
          </h1>
          <div className="flex items-center space-x-4">
             {/* Loading Indicator for File Processing */}
             {isProcessingFile && (
               <div className="flex items-center text-sm text-blue-600">
                  <svg className="animate-spin -ml-1 mr-2 h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  ファイルを処理中...
               </div>
             )}
             <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center text-sm font-bold text-gray-600">
               JS
             </div>
          </div>
        </header>

        {/* Dynamic Content Area */}
        <div className="flex-1 overflow-hidden relative print:overflow-visible print:h-auto">
          {step === Step.UPLOAD && (
            <Step1Upload onFileSelect={handleFileSelect} />
          )}
          {step === Step.PARCEL && imageUri && (
            <Step2Parcel 
              imageUri={imageUri} 
              onConfirm={handleParcelConfirm} 
            />
          )}
          {step === Step.CALIBRATION && imageUri && (
            <Step3Calibration 
              imageUri={imageUri} 
              boundary={boundary}
              detectedCoordinates={coordinates}
              onConfirm={handleCalibrationConfirm}
            />
          )}
          {step === Step.ANALYSIS && imageUri && (
            <Step4Analysis
              imageUri={imageUri}
              boundary={boundary}
              scaleRatio={scaleRatio}
              initialConstraints={DEFAULT_CONSTRAINTS}
              address={address}
              onBack={() => setStep(Step.CALIBRATION)}
              onReset={handleReset}
            />
          )}
        </div>
      </main>
    </div>
  );
};

export default App;