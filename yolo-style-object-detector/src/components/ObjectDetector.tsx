import { GoogleGenAI } from "@google/genai";
import { useState, useRef, useEffect, type ChangeEvent } from "react";
import { Upload, X, Image as ImageIcon, Loader2, ScanEye, HardHat, Box, LayoutDashboard, Download, AlertTriangle, CheckCircle } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

// Initialize Gemini
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

interface Detection {
  label: string;
  box_2d: [number, number, number, number]; // ymin, xmin, ymax, xmax (0-1000)
  color?: string;
}

type AnalysisMode = 'general' | 'construction';

const COLORS = [
  "#EF4444", // red-500
  "#F97316", // orange-500
  "#EAB308", // yellow-500
  "#22C55E", // green-500
  "#06B6D4", // cyan-500
  "#3B82F6", // blue-500
  "#8B5CF6", // violet-500
  "#EC4899", // pink-500
];

export default function ObjectDetector() {
  const [image, setImage] = useState<string | null>(null);
  const [detections, setDetections] = useState<Detection[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<AnalysisMode>('general');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const processFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      setImage(dataUrl);
      setDetections([]);
      setError(null);
      analyzeImage(dataUrl, mode);
    };
    reader.readAsDataURL(file);
  };

  // Re-analyze if mode changes and we have an image
  useEffect(() => {
    if (image && detections.length === 0 && !isAnalyzing) {
       analyzeImage(image, mode);
    } else if (image && detections.length > 0) {
       // Optional: Auto-reanalyze on mode switch? 
       // For now, let's just let the user re-upload or add a "Re-analyze" button.
       // Actually, a "Re-analyze" button is better UX.
    }
  }, [mode]);

  const analyzeImage = async (base64Image: string, currentMode: AnalysisMode) => {
    setIsAnalyzing(true);
    setDetections([]);
    setError(null);
    
    try {
      // Extract base64 data (remove "data:image/jpeg;base64," prefix)
      const base64Data = base64Image.split(",")[1];
      const mimeType = base64Image.split(";")[0].split(":")[1];

      const model = "gemini-3-flash-preview";
      
      let prompt = "";
      if (currentMode === 'construction') {
        prompt = `
          Analyze this construction site image for safety and progress monitoring.
          
          1. Detect standard objects:
             - Workers (Label: "Worker")
             - PPE: Hard Hat, Safety Vest
             - Machinery: Excavator, Crane, Truck, Bulldozer
             - Materials: Bricks, Pipes, Rebar, Pallets
          
          2. CRITICAL: Detect Safety Violations. Look for workers NOT wearing PPE.
             - Label as "No Hard Hat" if a worker is clearly missing a helmet.
             - Label as "No Vest" if a worker is clearly missing a high-vis vest.
          
          Return a JSON object with a key "detections".
          Each object must have:
          - "label": string
          - "box_2d": [ymin, xmin, ymax, xmax] (0-1000 scale)
          
          Detect as many items as possible.
        `;
      } else {
        prompt = `
          Detect objects in this image. 
          Return a JSON object with a key "detections" which is an array of objects.
          Each object must have:
          - "label": string (name of the object)
          - "box_2d": [ymin, xmin, ymax, xmax] where coordinates are integers on a scale of 0 to 1000.
          
          Example output:
          {
            "detections": [
              { "label": "cat", "box_2d": [100, 200, 500, 600] }
            ]
          }
          
          Detect as many objects as you can clearly see, similar to a YOLO model.
        `;
      }

      const response = await ai.models.generateContent({
        model: model,
        contents: {
          parts: [
            { inlineData: { mimeType: mimeType, data: base64Data } },
            { text: prompt }
          ]
        },
        config: {
          responseMimeType: "application/json"
        }
      });

      const text = response.text;
      if (!text) throw new Error("No response from AI");

      const result = JSON.parse(text);
      
      if (result.detections) {
        // Assign colors based on label
        const labelColors = new Map<string, string>();
        let nextColorIndex = 0;

        const coloredDetections = result.detections.map((d: Detection) => {
          let color = labelColors.get(d.label);
          if (!color) {
            color = COLORS[nextColorIndex % COLORS.length];
            labelColors.set(d.label, color);
            nextColorIndex++;
          }
          return {
            ...d,
            color
          };
        });
        setDetections(coloredDetections);
      } else {
        setDetections([]);
      }

    } catch (err) {
      console.error("Analysis failed:", err);
      setError("Failed to analyze image. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const clearImage = () => {
    setImage(null);
    setDetections([]);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const objectCounts = detections.reduce((acc, det) => {
    acc[det.label] = (acc[det.label] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const downloadReport = () => {
    if (!detections.length) return;
    
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const summary = Object.entries(objectCounts).map(([k,v]) => `${k}: ${v}`).join('\n');
    const details = detections.map(d => `- ${d.label} [${d.box_2d.join(', ')}]`).join('\n');
    
    const content = `YOLO-Vision Analysis Report
Date: ${new Date().toLocaleString()}
Mode: ${mode.toUpperCase()}

SUMMARY:
${summary}

DETECTIONS:
${details}
`;

    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `analysis-report-${timestamp}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const safetyRisks = detections.filter(d => 
    d.label.toLowerCase().includes('no hard hat') || 
    d.label.toLowerCase().includes('no vest') ||
    d.label.toLowerCase().includes('unsafe')
  );

  return (
    <div className="min-h-screen bg-stone-950 text-stone-200 font-sans selection:bg-indigo-500/30">
      <header className="border-b border-white/10 bg-stone-900/50 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ScanEye className="w-6 h-6 text-indigo-400" />
            <h1 className="font-bold text-lg tracking-tight">YOLO-Vision <span className="text-stone-500 font-normal text-sm ml-2">Powered by Gemini 3</span></h1>
          </div>
          <div className="flex items-center gap-4">
             <div className="flex bg-stone-800 p-1 rounded-lg border border-white/5">
                <button 
                  onClick={() => setMode('general')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-2 ${mode === 'general' ? 'bg-indigo-600 text-white shadow-lg' : 'text-stone-400 hover:text-stone-200'}`}
                >
                  <Box className="w-3.5 h-3.5" />
                  General
                </button>
                <button 
                  onClick={() => setMode('construction')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-2 ${mode === 'construction' ? 'bg-orange-600 text-white shadow-lg' : 'text-stone-400 hover:text-stone-200'}`}
                >
                  <HardHat className="w-3.5 h-3.5" />
                  Construction
                </button>
             </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <AnimatePresence mode="wait">
          {!image ? (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center justify-center min-h-[60vh] border-2 border-dashed border-white/10 rounded-3xl bg-stone-900/20 hover:bg-stone-900/40 transition-colors cursor-pointer group"
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="w-20 h-20 rounded-full bg-stone-800 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300 shadow-xl shadow-black/20">
                <Upload className="w-8 h-8 text-indigo-400" />
              </div>
              <h2 className="text-2xl font-medium mb-2 text-white">Upload an Image</h2>
              <p className="text-stone-500 mb-8 text-center max-w-md">
                Drag and drop or click to upload. <br/>
                {mode === 'construction' ? 'Detecting PPE, machinery, and safety hazards.' : 'Detecting objects using state-of-the-art computer vision.'}
              </p>
              <button className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-medium transition-all shadow-lg shadow-indigo-500/20">
                Select File
              </button>
            </motion.div>
          ) : (
            <div className="grid lg:grid-cols-[1fr_300px] gap-8 items-start">
              {/* Image Canvas Area */}
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="relative rounded-2xl overflow-hidden bg-black shadow-2xl shadow-black/50 border border-white/10 group"
              >
                <img 
                  src={image} 
                  alt="Analyzed content" 
                  className="w-full h-auto block"
                />
                
                {/* Bounding Boxes Overlay */}
                <div className="absolute inset-0 pointer-events-none">
                  {detections.map((det, idx) => {
                    // Gemini returns 0-1000 scale
                    const [ymin, xmin, ymax, xmax] = det.box_2d;
                    const top = ymin / 10;
                    const left = xmin / 10;
                    const height = (ymax - ymin) / 10;
                    const width = (xmax - xmin) / 10;
                    
                    const isRisk = det.label.toLowerCase().includes('no ') || det.label.toLowerCase().includes('unsafe');
                    const boxColor = isRisk ? '#EF4444' : det.color; // Force red for risks

                    return (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: idx * 0.05 }}
                        className="absolute border-2"
                        style={{
                          top: `${top}%`,
                          left: `${left}%`,
                          width: `${width}%`,
                          height: `${height}%`,
                          borderColor: boxColor,
                          boxShadow: `0 0 20px ${boxColor}40` // Glow effect
                        }}
                      >
                        <span 
                          className="absolute -top-7 left-[-2px] px-2 py-0.5 text-xs font-bold text-white uppercase tracking-wider rounded-t-sm shadow-sm whitespace-nowrap flex items-center gap-1"
                          style={{ backgroundColor: boxColor }}
                        >
                          {isRisk && <AlertTriangle className="w-3 h-3" />}
                          {det.label}
                        </span>
                      </motion.div>
                    );
                  })}
                </div>

                {/* Loading Overlay */}
                {isAnalyzing && (
                  <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-20">
                    <div className="flex flex-col items-center">
                      <Loader2 className="w-10 h-10 text-indigo-500 animate-spin mb-4" />
                      <p className="text-indigo-200 font-mono text-sm animate-pulse">
                        {mode === 'construction' ? 'INSPECTING SITE SAFETY...' : 'ANALYZING SCENE...'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Controls Overlay (Hover) */}
                <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex gap-2">
                   <button 
                    onClick={(e) => { e.stopPropagation(); if(image) analyzeImage(image, mode); }}
                    className="p-2 bg-black/50 hover:bg-indigo-500/80 text-white rounded-lg backdrop-blur-md transition-colors"
                    title="Re-analyze"
                  >
                    <ScanEye className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={(e) => { e.stopPropagation(); clearImage(); }}
                    className="p-2 bg-black/50 hover:bg-red-500/80 text-white rounded-lg backdrop-blur-md transition-colors"
                    title="Close"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </motion.div>

              {/* Sidebar Results */}
              <motion.div 
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                {/* Safety Status Card (Construction Mode Only) */}
                {mode === 'construction' && detections.length > 0 && (
                  <div className={`border rounded-2xl p-4 backdrop-blur-sm ${safetyRisks.length > 0 ? 'bg-red-500/10 border-red-500/20' : 'bg-green-500/10 border-green-500/20'}`}>
                    <div className="flex items-center gap-3 mb-2">
                      {safetyRisks.length > 0 ? (
                        <AlertTriangle className="w-6 h-6 text-red-500" />
                      ) : (
                        <CheckCircle className="w-6 h-6 text-green-500" />
                      )}
                      <div>
                        <h3 className={`font-bold ${safetyRisks.length > 0 ? 'text-red-400' : 'text-green-400'}`}>
                          {safetyRisks.length > 0 ? 'Safety Risks Detected' : 'Site Looks Safe'}
                        </h3>
                        <p className="text-xs text-stone-400">
                          {safetyRisks.length > 0 
                            ? `${safetyRisks.length} potential violations found.` 
                            : 'No immediate PPE violations detected.'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Summary Card */}
                <div className="bg-stone-900/50 border border-white/5 rounded-2xl p-6 backdrop-blur-sm">
                   <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <LayoutDashboard className="w-4 h-4 text-stone-400" />
                        <h3 className="font-medium text-white">Summary</h3>
                      </div>
                      <button 
                        onClick={downloadReport}
                        disabled={detections.length === 0}
                        className="text-xs flex items-center gap-1 text-indigo-400 hover:text-indigo-300 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Download className="w-3 h-3" />
                        Export
                      </button>
                   </div>
                   
                   {Object.keys(objectCounts).length > 0 ? (
                     <div className="grid grid-cols-2 gap-3">
                        {Object.entries(objectCounts).map(([label, count]) => (
                          <div key={label} className="bg-stone-800/50 p-3 rounded-lg border border-white/5">
                            <div className="text-xs text-stone-500 uppercase tracking-wider mb-1 truncate" title={label}>{label}</div>
                            <div className="text-xl font-mono font-semibold text-white">{count}</div>
                          </div>
                        ))}
                     </div>
                   ) : (
                     <div className="text-sm text-stone-600 italic">No objects detected.</div>
                   )}
                </div>

                {/* Detailed List */}
                <div className="bg-stone-900/50 border border-white/5 rounded-2xl p-6 backdrop-blur-sm sticky top-24 max-h-[50vh] flex flex-col">
                  <div className="flex items-center justify-between mb-6 shrink-0">
                    <h3 className="font-medium text-white">Detections Log</h3>
                    <span className="text-xs font-mono text-stone-500 bg-stone-800 px-2 py-1 rounded-md">
                      {detections.length} ITEMS
                    </span>
                  </div>

                  {error && (
                    <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm mb-4">
                      {error}
                    </div>
                  )}

                  <div className="space-y-3 overflow-y-auto pr-2 custom-scrollbar flex-1">
                    {detections.map((det, idx) => {
                       const isRisk = det.label.toLowerCase().includes('no ') || det.label.toLowerCase().includes('unsafe');
                       const displayColor = isRisk ? '#EF4444' : det.color;

                       return (
                        <motion.div 
                          key={idx}
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.03 }}
                          className="flex items-center gap-3 p-3 rounded-xl bg-stone-800/50 hover:bg-stone-800 transition-colors border border-transparent hover:border-white/5 group"
                        >
                          <div 
                            className="w-3 h-3 rounded-full shadow-[0_0_8px]"
                            style={{ 
                              backgroundColor: displayColor,
                              boxShadowColor: displayColor 
                            }}
                          />
                          <span className={`text-sm font-medium capitalize group-hover:text-white transition-colors ${isRisk ? 'text-red-400' : 'text-stone-300'}`}>
                            {det.label}
                          </span>
                          <div className="ml-auto text-[10px] font-mono text-stone-600">
                            #{idx + 1}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <input 
          type="file" 
          ref={fileInputRef}
          onChange={handleFileChange}
          accept="image/*"
          className="hidden"
        />
      </main>
    </div>
  );
}
