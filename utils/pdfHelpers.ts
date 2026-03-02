import * as pdfjsLib from 'pdfjs-dist';

// Configure the worker source for pdf.js
// We use the same version from esm.sh to ensure compatibility
// @ts-ignore
if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  // @ts-ignore
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://esm.sh/pdfjs-dist@4.0.379/build/pdf.worker.min.mjs';
}

/**
 * Converts a File object (Image or PDF) to a Data URL string.
 * If PDF, renders the first page as a high-resolution image.
 */
export const convertFileToImageUri = async (file: File): Promise<string> => {
  // Handle PDF files
  if (file.type === 'application/pdf') {
    try {
      const arrayBuffer = await file.arrayBuffer();
      // Load the PDF document
      const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
      const pdf = await loadingTask.promise;

      // Get the first page
      const page = await pdf.getPage(1);

      // Set scale. 2.5 provides good quality for OCR without excessive memory usage.
      // Standard 72DPI * 2.5 = 180DPI approx.
      const viewport = page.getViewport({ scale: 2.5 });
      
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Canvas context could not be created');
      }

      // Render PDF page into canvas context
      await page.render({
        canvasContext: context,
        viewport: viewport
      }).promise;

      // Convert canvas to image Data URL (PNG)
      return canvas.toDataURL('image/png');
    } catch (error) {
      console.error("PDF Conversion Error:", error);
      throw new Error("PDFの読み込みに失敗しました。ファイルが破損しているか、パスワードで保護されている可能性があります。");
    }
  } 
  
  // Handle standard images (JPG, PNG, etc.)
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result;
      if (typeof result === 'string') {
        resolve(result);
      } else {
        reject(new Error("Failed to read image file"));
      }
    };
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
};