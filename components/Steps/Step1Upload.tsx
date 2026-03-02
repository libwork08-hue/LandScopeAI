import React, { useRef } from 'react';
import { Upload, FileText } from 'lucide-react';

interface Step1UploadProps {
  onFileSelect: (file: File) => void;
}

export const Step1Upload: React.FC<Step1UploadProps> = ({ onFileSelect }) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onFileSelect(e.target.files[0]);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center h-full p-8">
      <div className="max-w-md w-full text-center">
        <div className="bg-blue-50 p-6 rounded-full inline-block mb-6">
          <FileText className="w-12 h-12 text-blue-600" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">測量図・公図のアップロード</h2>
        <p className="text-gray-500 mb-8">
          地積測量図、公図、字図などの画像 (PDF, PNG, JPG) をアップロードしてください。
        </p>

        <div 
          className="border-2 border-dashed border-gray-300 rounded-xl p-10 hover:border-blue-500 hover:bg-blue-50 transition-colors cursor-pointer flex flex-col items-center"
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="w-8 h-8 text-gray-400 mb-3" />
          <span className="text-sm font-medium text-gray-700">クリックしてアップロード、またはドラッグ＆ドロップ</span>
          <span className="text-xs text-gray-500 mt-1">PDF, JPG, PNG (最大 10MB)</span>
        </div>
        
        <input 
          type="file" 
          ref={inputRef} 
          className="hidden" 
          accept="image/*,.pdf"
          onChange={handleFileChange}
        />

        <div className="mt-8 text-left bg-yellow-50 p-4 rounded-md border border-yellow-200">
          <h4 className="text-sm font-semibold text-yellow-800 mb-1">セキュリティについて</h4>
          <p className="text-xs text-yellow-700">
            アップロードされたドキュメントは、ローカルまたはセキュアなエンタープライズAPI経由で処理されます。データが外部に公開されることはありません。
          </p>
        </div>
      </div>
    </div>
  );
};