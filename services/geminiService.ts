import { GoogleGenAI, Type } from "@google/genai";
import { Point, GeminiParseResult } from "../types";

// Helper to clean base64 string
const cleanBase64 = (dataUrl: string) => {
  return dataUrl.split(',')[1] || dataUrl;
};

// Helper to clean JSON string from Markdown code blocks
const cleanJsonString = (text: string): string => {
  if (!text) return "{}";
  // Remove ```json and ``` wrapping if present
  let cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
  return cleaned;
};

export const analyzeImageWithGemini = async (
  imageDataUrl: string, 
  userPrompt: string
): Promise<GeminiParseResult> => {
  
  if (!process.env.API_KEY) {
    console.warn("API Key is missing. Using mock response.");
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          text: "モック解析: 長方形の区画を検出しました。",
          address: "東京都千代田区千代田1-1",
          polygons: [[
            { x: 100, y: 100 },
            { x: 900, y: 100 },
            { x: 900, y: 900 },
            { x: 100, y: 900 }
          ]],
          coordinates: [
            { label: "左上トンボ", realX: -34000, realY: -55000, imgX: 50, imgY: 50 },
            { label: "右下トンボ", realX: -34100, realY: -55100, imgX: 950, imgY: 950 }
          ]
        });
      }, 1500);
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const modelId = 'gemini-3-flash-preview';

    const systemInstruction = `
あなたは、画像処理と図面トレースの専門家AIです。
提供された公図・測量図の画像（ラスター）から、指定された地番の「筆界線（敷地境界線）」をベクター化（座標抽出）してください。

【最優先事項】
**画像に描かれている「線（インク）」の上を正確になぞってください。**
抽象的な枠や、文字を囲むだけのボックスは無効です。

【トレース手順】
1. **対象の特定**: 画像内の地番 "${userPrompt}" を見つけます。
2. **境界線の追跡**: その地番の土地を囲んでいる「実線」を目で追うようにトレースします。
   - ⚠️重要: 座標点は必ず「黒い線の上（中心）」に配置してください。線のない空白部分に点を打たないでください。
3. **頂点の抽出**: 線が折れ曲がる箇所（コーナー）や、線と線が交差する点（交点）を座標リストとして出力してください。
   - 道路境界や隣地境界との接点を正確に拾ってください。

【除外すべきもの】
- 地番の文字列自体のバウンディングボックス（文字の周りの四角）は出力しないでください。
- 引き出し線（矢印）や、寸法線は境界線ではありません。
- 破線（道路中心線など）は、敷地境界でない場合は除外してください。

【座標系】
画像の左上(0,0)、右下(1000,1000)の正規化座標系。
`;

    const response = await ai.models.generateContent({
      model: modelId,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/jpeg', 
              data: cleanBase64(imageDataUrl)
            }
          },
          {
            text: `地番 "${userPrompt}" の敷地境界線(boundary_vertices)をトレースしてください。\n必ず画像上の「線」の上に点を打ってください。`
          }
        ]
      },
      config: {
        systemInstruction: systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            description: { type: Type.STRING, description: "解析プロセスの説明（どの線を採用したか等）" },
            address: { type: Type.STRING, description: "図面から読み取れた住所（あれば）" },
            coordinates: {
              type: Type.ARRAY,
              description: "対象地番を囲む筆界線の頂点リスト（時計回り）。必ず線上の点であること。",
              items: {
                type: Type.OBJECT,
                properties: {
                  x: { type: Type.NUMBER, description: "0-1000" },
                  y: { type: Type.NUMBER, description: "0-1000" }
                }
              }
            },
            reference_points: {
              type: Type.ARRAY,
              description: "縮尺補正に使える図面上の基準点（トンボや明確な座標記載点）",
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  realX: { type: Type.NUMBER },
                  realY: { type: Type.NUMBER },
                  imgX: { type: Type.NUMBER },
                  imgY: { type: Type.NUMBER }
                }
              }
            }
          }
        }
      }
    });

    const resultText = cleanJsonString(response.text);
    let json;
    try {
      json = JSON.parse(resultText);
    } catch (e) {
      console.error("JSON Parse Error:", e, resultText);
      return {
        text: "解析データの読み込みに失敗しました。",
        polygons: undefined
      };
    }

    return {
      text: json.description || "解析が完了しました。",
      address: json.address,
      polygons: json.coordinates ? [json.coordinates] : undefined,
      coordinates: json.reference_points
    };

  } catch (error) {
    console.error("Gemini API Error:", error);
    throw new Error("Geminiによる画像解析に失敗しました。");
  }
};

/**
 * Generates an architectural visualization from a layout sketch.
 */
export const generateArchitecturalImage = async (
  imageBase64: string,
  metadata: { tsubo: number, areaM2: number, numParkingUnits: number }
): Promise<string | null> => {
  if (!process.env.API_KEY) {
    console.warn("API Key is missing for image generation.");
    return null;
  }

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  // Use gemini-2.5-flash-image to avoid permission issues with gemini-3-pro-image-preview
  const model = 'gemini-2.5-flash-image';
  
  const prompt = `
  Generate a high-quality 2D architectural site plan image.
  
  **Source Layout:**
  - Blue line: Road frontage.
  - Light Green polygon: Buildable area.
  - Gray rectangles: Parking spaces.
  
  **Task:**
  Transform the sketch into a "Watercolor Style" architectural rendering.
  1. **Road**: Render realistic asphalt texture along the Blue line.
  2. **Building**: Draw a building roof plan inside the Green area (Target area: approx ${metadata.areaM2.toFixed(0)} sqm).
  3. **Parking**: Place cars in the Gray rectangles.
  4. **Landscape**: Add garden/trees in the remaining Green area.
  5. **Style**: Soft watercolor, top-down view, professional.
  
  **IMPORTANT:** Output ONLY the generated image. Do not provide text descriptions.
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/png', 
              data: cleanBase64(imageBase64)
            }
          },
          { text: prompt }
        ]
      }
    });

    // Check for image in response parts
    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData && part.inlineData.data) {
          return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        }
      }
    }
    
    console.warn("No image found in generation response. Response text:", response.text);
    return null;

  } catch (error) {
    console.error("Gemini Image Generation Error:", error);
    throw new Error("画像の生成に失敗しました。");
  }
};

/**
 * Generates a building volume study image based on the site plan and user constraints.
 */
export const generateVolumeStudyImage = async (
  imageBase64: string,
  params: { shape: string, targetAreaStr?: string }
): Promise<string | null> => {
  if (!process.env.API_KEY) return null;

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const model = 'gemini-2.5-flash-image'; 
  
  // Construct English instructions based on Japanese params
  let shapeEnglish = "Rectilinear shape (Rectangle or L-Shape)";
  if (params.shape === '長方形') shapeEnglish = "Simple Rectangle (4 corners)";
  if (params.shape === 'L字型') shapeEnglish = "L-Shaped Polygon (6 corners)";

  const prompt = `
  Role: Professional Architect.
  Task: Overlay a building footprint (Thick Black Line) on the provided site plan image.

  **VISUAL PRESERVATION (CRITICAL):**
  - **DO NOT ERASE** the "Light Green Polygon" (Buildable Area) or "Gray Boxes" (Parking).
  - The output image MUST clearly show the Green Area and Gray Parking so the user can verify the building is inside.
  - Just draw the Black Line on top of the existing image context.

  **INPUT RECOGNITION:**
  1. **Light Green Polygon**: The "Buildable Area".
  2. **Gray Boxes**: Parking spaces.
  3. **Blue Line**: Road Frontage (if present).

  **STRICT GEOMETRIC RULES (ZERO TOLERANCE):**
  1. **CONTAINMENT**:
     - The building footprint (Black Line) must be **ENTIRELY INSIDE** the Light Green Area.
     - **DO NOT** cross the green boundary line.
     - **DO NOT** overlap with any white background or gray parking spaces.

  2. **ORTHOGONAL GEOMETRY (90 DEGREES ONLY)**:
     - The building must be a **Rectilinear Polygon**.
     - **EVERY CORNER MUST BE 90 DEGREES**.
     - **ABSOLUTELY NO DIAGONAL WALLS**.
     - **ABSOLUTELY NO SLANTED LINES**.
     - Even if the site is irregular, the building itself must be composed of orthogonal rectangles (box-like).

  3. **ALIGNMENT**:
     - Align the building with the **Blue Road Line** or the longest straight edge of the Green Area.
     - Ensure the building is parallel/perpendicular to the main site axis.

  4. **SHAPE & SIZE**:
     - Shape: ${shapeEnglish}.
     - **Target Area**: ${params.targetAreaStr || "Maximize the footprint area inside the Green Zone"}.
     - If a specific area is requested, try to match that visual area size relative to the green zone. If it doesn't fit, maximize the area instead.

  **OUTPUT**: Return the image with the **Black** footprint overlay, keeping the Green Area visible.
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/png',
              data: cleanBase64(imageBase64)
            }
          },
          { text: prompt }
        ]
      }
    });

    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData && part.inlineData.data) {
          return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        }
      }
    }
    
    console.warn("No image found in generation response. Response text:", response.text);
    return null;
  } catch (error) {
    console.error("Gemini Volume Generation Error:", error);
    throw new Error("ボリューム検討画像の生成に失敗しました。");
  }
};