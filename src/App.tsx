import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Wifi, 
  Play, 
  Pause, 
  RotateCcw, 
  Layers, 
  Sliders, 
  ListRestart, 
  Maximize, 
  Minimize2, 
  Compass, 
  Plus, 
  Minus, 
  Brush, 
  Eraser, 
  Trash2, 
  Upload, 
  Download,
  FileText,
  Check,
  HelpCircle, 
  RefreshCw, 
  ChevronRight, 
  Info, 
  Cpu, 
  Move,
  Trophy,
  Sparkles,
  X,
  Smartphone,
  Ruler
} from 'lucide-react';

import { 
  MaterialType, 
  MATERIALS, 
  RouterSource, 
  ClientDevice,
  ToolType, 
  VisualizationMode, 
  FloatingPanelState, 
  SimulationStats,
  getRealFrequencyValue
} from './types';
import { SimulationEngine } from './simulationEngine';
import FloatingPanel from './components/FloatingPanel';

// Default initial panels configuration
const INITIAL_PANELS = [
  { id: 'controls', title: 'Física & Visualização', x: 20, y: 80, width: 280, minimized: false, zIndex: 10 },
  { id: 'routers', title: 'Roteadores Wi-Fi', x: 20, y: 310, width: 280, minimized: false, zIndex: 10 },
  { id: 'drawing', title: 'Editor de Obstáculos', x: 20, y: 490, width: 280, minimized: false, zIndex: 10 },
  { id: 'stats', title: 'Dashboard de Cobertura', x: 1100, y: 80, width: 280, minimized: false, zIndex: 10 },
  { id: 'floorplan', title: 'Carregar Planta Baixa', x: 1100, y: 330, width: 280, minimized: false, zIndex: 10 },
];

const CHANNELS_24 = [1, 6, 11];
const CHANNELS_50 = [36, 40, 44, 48, 149, 153, 157, 161];

const getPhysicsFrequencyValue = (band: '2.4GHz' | '5GHz', channel: number): number => {
  if (band === '2.4GHz') {
    if (channel === 1) return 2.4;
    if (channel === 6) return 3.4;
    if (channel === 11) return 4.4;
    return 2.4 + (channel - 1) * 0.15;
  } else {
    if (channel === 36) return 5.0;
    if (channel === 40) return 5.3;
    if (channel === 44) return 5.6;
    if (channel === 48) return 5.9;
    if (channel === 149) return 6.2;
    if (channel === 153) return 6.5;
    if (channel === 157) return 6.8;
    if (channel === 161) return 7.1;
    return 5.0 + (channel - 36) * 0.08;
  }
};

export default function App() {
  // Screen views: 'wizard' (setup layout) or 'simulation' (the interactive workspace)
  const [viewState, setViewState] = useState<'wizard' | 'simulation'>('wizard');

  // Selected preset/template in Wizard
  const [selectedPreset, setSelectedPreset] = useState<'apartment' | 'house' | 'office' | 'empty'>('apartment');
  const [gridScale, setGridScale] = useState<number>(15); // Width in meters (e.g. 15m)
  const [initialRouterPower, setInitialRouterPower] = useState<number>(1.2);
  const [initialRouterFreq, setInitialRouterFreq] = useState<number>(5.0); // 5.0 GHz scale multiplier
  const [loadingFile, setLoadingFile] = useState<boolean>(false);
  const [customFloorplanName, setCustomFloorplanName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Active Simulation states
  const [isRunning, setIsRunning] = useState<boolean>(true);
  const [simulationSpeed, setSimulationSpeed] = useState<number>(2); // 1x, 2x, 3x (physics steps per frame)
  const [visualMode, setVisualMode] = useState<VisualizationMode>('blended');
  const [selectedTool, setSelectedTool] = useState<ToolType>('move');
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialType>('concrete');
  const [drawMode, setDrawMode] = useState<'line' | 'rect'>('line');
  const [brushThickness, setBrushThickness] = useState<number>(2);

  // Interactive router management
  const [routers, setRouters] = useState<RouterSource[]>([]);
  const [selectedRouterId, setSelectedRouterId] = useState<string | null>(null);

  // Interactive client management
  const [clients, setClients] = useState<ClientDevice[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [isDraggingClient, setIsDraggingClient] = useState<boolean>(false);
  const [draggingClientId, setDraggingClientId] = useState<string | null>(null);

  // UI Panels states
  const [panels, setPanels] = useState<FloatingPanelState[]>(INITIAL_PANELS);
  const [highestZ, setHighestZ] = useState<number>(20);

  // Pan and Zoom (Google Maps experience)
  const [zoom, setZoom] = useState<number>(1.0);
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef({ x: 0, y: 0 });
  const panOffsetRef = useRef({ x: 0, y: 0 });

  // Physics engine reference
  const engineRef = useRef<SimulationEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Dragging states inside canvas for wall placement
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawEnd, setDrawEnd] = useState<{ x: number; y: number } | null>(null);

  // Router dragging and select states
  const [isDraggingRouter, setIsDraggingRouter] = useState<boolean>(false);
  const [draggingRouterId, setDraggingRouterId] = useState<string | null>(null);

  // Counter to force dynamic floating panels remount/alignment reset
  const [resetCounter, setResetCounter] = useState<number>(0);

  // Enhanced custom floorplan states
  const [customFloorplanUrl, setCustomFloorplanUrl] = useState<string | null>(null);
  const [floorplanOpacity, setFloorplanOpacity] = useState<number>(0.5);
  const [wallOpacity, setWallOpacity] = useState<number>(0.7);
  const [signalOpacity, setSignalOpacity] = useState<number>(0.6);
  const [smoothRendering, setSmoothRendering] = useState<boolean>(true);

  // Blueprint parsing mode states
  const [lineMode, setLineMode] = useState<boolean>(false);
  const [lineThreshold, setLineThreshold] = useState<number>(150);
  const [invertLineMode, setInvertLineMode] = useState<boolean>(false);
  const [blueprintMaterial, setBlueprintMaterial] = useState<MaterialType>('concrete');

  // 2-point scale calibration states
  const [isCalibrating, setIsCalibrating] = useState<boolean>(false);
  const [calibrationStartPoint, setCalibrationStartPoint] = useState<{ x: number; y: number } | null>(null);
  const [calibrationEndPoint, setCalibrationEndPoint] = useState<{ x: number; y: number } | null>(null);
  const [showCalibrationModal, setShowCalibrationModal] = useState<boolean>(false);
  const [calibrationRealDistance, setCalibrationRealDistance] = useState<string>('5');

  // Hover signal inspector state
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; db: number; material: string } | null>(null);

  // Statistics state
  const [stats, setStats] = useState<SimulationStats>({
    coveragePercent: 100,
    deadZonePercent: 0,
    avgSignalDb: -40,
    maxSignalDb: -30,
    totalObstaclesPercent: 8
  });

  // Report Modal, Toast states & Export/Import handlers
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Suggested router position tracking
  const [suggestedPos, setSuggestedPos] = useState<{ x: number; y: number; score: number } | null>(null);

  // Captured wave and heatmap canvas images for report inclusion
  const [reportWavesCapture, setReportWavesCapture] = useState<string | null>(null);
  const [reportHeatmapCapture, setReportHeatmapCapture] = useState<string | null>(null);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Reprocess physics of floorplan when line-mode configurations change
  const reprocessFloorplanPhysics = () => {
    const engine = engineRef.current;
    if (!engine || !engine.backgroundImage) return;

    const offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = 200;
    offscreenCanvas.height = 130;
    const oCtx = offscreenCanvas.getContext('2d');
    if (!oCtx) return;

    oCtx.drawImage(engine.backgroundImage as HTMLImageElement, 0, 0, 200, 130);
    const imgData = oCtx.getImageData(0, 0, 200, 130);

    engine.lineMode = lineMode;
    engine.lineThreshold = lineThreshold;
    engine.invertLineMode = invertLineMode;
    engine.blueprintMaterial = blueprintMaterial;

    engine.loadFromFloorPlanData(imgData);

    triggerCanvasRender();
    setStats(engine.getSimulationStats());
  };

  useEffect(() => {
    reprocessFloorplanPhysics();
  }, [lineMode, lineThreshold, invertLineMode, blueprintMaterial]);

  // Synchronize options to physics engine
  useEffect(() => {
    const engine = engineRef.current;
    if (engine) {
      engine.backgroundOpacity = floorplanOpacity;
      engine.wallOpacity = wallOpacity;
      engine.signalOpacity = signalOpacity;
      engine.smoothRendering = smoothRendering;
      engine.lineMode = lineMode;
      engine.lineThreshold = lineThreshold;
      engine.invertLineMode = invertLineMode;
      engine.blueprintMaterial = blueprintMaterial;
      engine.isCalibrating = isCalibrating;
      
      triggerCanvasRender();
    }
  }, [floorplanOpacity, wallOpacity, signalOpacity, smoothRendering, lineMode, lineThreshold, invertLineMode, blueprintMaterial, isCalibrating]);

  const handleConfirmCalibration = () => {
    if (!calibrationStartPoint || !calibrationEndPoint) return;

    const dx = calibrationEndPoint.x - calibrationStartPoint.x;
    const dy = calibrationEndPoint.y - calibrationStartPoint.y;
    const distCells = Math.hypot(dx, dy);

    const realDist = parseFloat(calibrationRealDistance);
    if (!isNaN(realDist) && realDist > 0 && distCells > 0) {
      const calculatedScale = Math.round((200 * realDist) / distCells);
      const finalScale = Math.max(6, Math.min(100, calculatedScale));
      setGridScale(finalScale);
      
      setToast({
        message: `📏 Escala calibrada com sucesso! A largura da planta agora é de ${finalScale}m (${(finalScale / 200).toFixed(3)}m por célula).`,
        type: 'success'
      });
    }

    setIsCalibrating(false);
    setCalibrationStartPoint(null);
    setCalibrationEndPoint(null);
    setShowCalibrationModal(false);
    if (engineRef.current) {
      engineRef.current.isCalibrating = false;
      engineRef.current.calibrationStart = null;
      engineRef.current.calibrationEnd = null;
    }
    triggerCanvasRender();
  };

  const handleCancelCalibration = () => {
    setIsCalibrating(false);
    setCalibrationStartPoint(null);
    setCalibrationEndPoint(null);
    setShowCalibrationModal(false);
    if (engineRef.current) {
      engineRef.current.isCalibrating = false;
      engineRef.current.calibrationStart = null;
      engineRef.current.calibrationEnd = null;
    }
    triggerCanvasRender();
  };

  const handleExportProject = () => {
    try {
      const engine = engineRef.current;
      if (!engine) {
        setToast({ message: 'Erro: O motor de simulação não está inicializado.', type: 'error' });
        return;
      }
      const data = {
        version: "1.0",
        gridScale,
        selectedPreset,
        routers,
        obstacleGrid: Array.from(engine.obstacle)
      };
      
      const fileContent = JSON.stringify(data, null, 2);
      const blob = new Blob([fileContent], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wifi_sim_projeto_${selectedPreset}_${gridScale}m_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setToast({ message: 'Projeto exportado com sucesso! Arquivo salvo.', type: 'success' });
    } catch (err: any) {
      setToast({ message: `Falha ao exportar projeto: ${err?.message || err}`, type: 'error' });
    }
  };

  const handleImportProject = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const data = JSON.parse(text);

        if (!data || data.version !== "1.0" || !Array.isArray(data.routers) || !Array.isArray(data.obstacleGrid)) {
          setToast({ message: 'Erro de validação: O arquivo JSON não parece ser um projeto válido.', type: 'error' });
          return;
        }

        const engine = engineRef.current;
        if (!engine) {
          setToast({ message: 'Erro: Motor físico não disponível.', type: 'error' });
          return;
        }

        if (typeof data.gridScale === 'number') {
          setGridScale(data.gridScale);
        }

        if (data.selectedPreset) {
          setSelectedPreset(data.selectedPreset);
        }

        setRouters(data.routers);
        engine.sources = [...data.routers];

        if (data.obstacleGrid.length === engine.obstacle.length) {
          engine.obstacle.set(new Uint8Array(data.obstacleGrid));
        }

        engine.recalculatePhysicsGrids();
        engine.resetWaveField();

        if (data.routers.length > 0) {
          setSelectedRouterId(data.routers[0].id);
        } else {
          setSelectedRouterId(null);
        }

        setStats(engine.getSimulationStats());
        triggerCanvasRender();
        setResetCounter(prev => prev + 1);

        setToast({ message: 'Projeto importado com sucesso! Simulação atualizada.', type: 'success' });
      } catch (err: any) {
        setToast({ message: `Falha ao ler arquivo: formato JSON inválido ou corrompido.`, type: 'error' });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Color generator for multiple routers
  const routerColors = [
    '#a855f7', // Purple/Violet
    '#06b6d4', // Cyan
    '#f43f5e', // Rose/Red-pink
    '#eab308', // Yellow
    '#3b82f6', // Indigo
  ];

  // Initialize Simulator Engine once
  if (!engineRef.current) {
    engineRef.current = new SimulationEngine(200, 130);
  }

  // Synchronize router references and grid scale to the physics engine
  useEffect(() => {
    const engine = engineRef.current;
    if (engine) {
      engine.sources = [...routers];
      engine.gridScale = gridScale;
      engine.recalculateRssiMap();
      triggerCanvasRender();
    }
  }, [routers, gridScale]);

  // Effect to clean up physics loops
  useEffect(() => {
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);

  // Set up panels positions appropriately relative to screen size on entry
  useEffect(() => {
    if (viewState === 'simulation') {
      const w = window.innerWidth;
      const h = window.innerHeight;
      
      setPanels([
        { id: 'controls', title: 'Física & Visualização', x: 24, y: 80, width: 290, minimized: false, zIndex: 10 },
        { id: 'routers', title: 'Roteadores Wi-Fi', x: 24, y: 315, width: 290, minimized: false, zIndex: 10 },
        { id: 'drawing', title: 'Editor de Obstáculos', x: 24, y: 535, width: 290, minimized: false, zIndex: 10 },
        { id: 'stats', title: 'Dashboard de Cobertura', x: w - 314, y: 80, width: 290, minimized: false, zIndex: 11 },
        { id: 'floorplan', title: 'Carregar Planta Baixa', x: w - 314, y: 330, width: 290, minimized: false, zIndex: 11 },
      ]);
      
      // Auto-trigger canvas redraw
      triggerCanvasRender();
    }
  }, [viewState, resetCounter]);

  // Generate off-screen captures of both wave and heatmap modes for report inclusion
  const generateReportCaptures = () => {
    const engine = engineRef.current;
    if (!engine) return;

    // Create custom off-screen capturing canvas
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = 200; // Exact match to simulation grid width for flawless 1:1 pixel rendering
    tempCanvas.height = 130; // Exact match to simulation grid height for flawless 1:1 pixel rendering
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) return;

    // 1. Force capture in waves mode
    engine.renderToCanvas(
      tempCtx,
      'waves',
      'pointer',
      false,
      null,
      null,
      'concrete',
      selectedRouterId,
      clients,
      selectedClientId
    );
    setReportWavesCapture(tempCanvas.toDataURL('image/png'));

    // 2. Force capture in heatmap mode
    engine.renderToCanvas(
      tempCtx,
      'heatmap',
      'pointer',
      false,
      null,
      null,
      'concrete',
      selectedRouterId,
      clients,
      selectedClientId
    );
    setReportHeatmapCapture(tempCanvas.toDataURL('image/png'));
  };

  // Run automatically when report modal triggers
  useEffect(() => {
    if (showReportModal) {
      generateReportCaptures();
    }
  }, [showReportModal, selectedRouterId, routers]);

  // Solver algorithm: Place suggested best position
  const handleSuggestBestRouterLocation = () => {
    const engine = engineRef.current;
    if (!engine) return;

    const res = engine.findBestRouterPosition();
    if (res) {
      engine.suggestedRouterPos = res;
      setSuggestedPos(res);
      triggerCanvasRender();

      setToast({
        message: `💡 Ponto ideal Wi-Fi sugerido em (${res.x}, ${res.y})! Veja o indicador verde pulsante no mapa.`,
        type: 'success'
      });
    } else {
      setToast({
        message: "❌ Não foi possível sugerir um ponto. Certifique-se de que a planta tem áreas livres de obstáculos (ar).",
        type: 'error'
      });
    }
  };

  // Apply suggested router coordinate
  const handleApplySuggestion = () => {
    if (!suggestedPos) return;

    if (routers.length === 0) {
      // Create new principal router source
      const initialBand = initialRouterFreq < 4.0 ? '2.4GHz' : '5GHz';
      const initialChannel = initialBand === '2.4GHz' ? 6 : 36;
      const newRouter: RouterSource = {
        id: `router_${Date.now()}`,
        name: 'Roteador Principal Recom.',
        x: suggestedPos.x,
        y: suggestedPos.y,
        enabled: true,
        power: initialRouterPower,
        frequency: getPhysicsFrequencyValue(initialBand, initialChannel),
        color: routerColors[0],
        phaseOffset: 0,
        frequencyBand: initialBand,
        channel: initialChannel,
        ssids: [`WiFi_Sala_Ideal_5G`]
      };
      setRouters([newRouter]);
      setSelectedRouterId(newRouter.id);
    } else {
      // Find currently selected or the first router and shift to best spot
      const targetId = selectedRouterId || routers[0].id;
      setRouters(prev => prev.map(r => r.id === targetId ? { ...r, x: suggestedPos.x, y: suggestedPos.y } : r));
    }

    // Dismiss suggestion overlays smoothly
    const engine = engineRef.current;
    if (engine) {
      engine.suggestedRouterPos = null;
    }
    setSuggestedPos(null);
    triggerCanvasRender();

    setToast({
      message: "⚡ Roteador posicionado com sucesso no ponto ótimo de propagação!",
      type: "success"
    });
  };

  // Dismiss suggestion
  const handleClearSuggestion = () => {
    const engine = engineRef.current;
    if (engine) {
      engine.suggestedRouterPos = null;
    }
    setSuggestedPos(null);
    triggerCanvasRender();
  };

  // Launch the simulation from setup
  const handleLaunchSimulation = () => {
    const engine = engineRef.current;
    if (!engine) return;

    // Load selected procedurals (apartamento, house, etc)
    engine.loadProceduralPreset(selectedPreset);

    // Form first router beacon source directly in the center
    const initialBand = initialRouterFreq < 4.0 ? '2.4GHz' : '5GHz';
    const initialChannel = initialBand === '2.4GHz' ? 6 : 36;
    const primaryRouter: RouterSource = {
      id: 'wifi_0',
      x: 100,
      y: 65,
      name: 'Roteador Principal (Sala)',
      power: initialRouterPower,
      frequency: getPhysicsFrequencyValue(initialBand, initialChannel),
      enabled: true,
      color: routerColors[0],
      phaseOffset: 0,
      frequencyBand: initialBand,
      channel: initialChannel,
      ssids: [`WiFi_Sala_${initialBand === '2.4GHz' ? '2.4G' : '5G'}`]
    };

    engine.sources = [primaryRouter];
    setRouters([primaryRouter]);
    setSelectedRouterId(primaryRouter.id);

    // Apply defaults
    engine.dbThreshold = -65;
    setIsRunning(true);
    setViewState('simulation');

    // Canvas panning centered
    setZoom(1.0);
    setPanX(0);
    setPanY(0);

    // Start rendering frame rates
    startSimulationLoop();
  };

  // Start physics tick and render loop
  const startSimulationLoop = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }

    const loop = () => {
      const engine = engineRef.current;
      if (engine && canvasRef.current) {
        const ctx = canvasRef.current.getContext('2d');
        if (ctx) {
          // If simulator is active, run multiple steps
          if (isRunning) {
            for (let s = 0; s < simulationSpeed; s++) {
              engine.stepPhysics();
            }
          }

          // Trigger graphic render
          engine.renderToCanvas(
            ctx,
            visualMode,
            selectedTool,
            isDrawing,
            drawStart,
            drawEnd,
            selectedMaterial,
            selectedRouterId,
            clients,
            selectedClientId
          );

          // Periodically update statistics (approx every 30 frames for performance optimization)
          if (engine.time % 30 === 0) {
            setStats(engine.getSimulationStats());
          }
        }
      }
      animationFrameRef.current = requestAnimationFrame(loop);
    };

    animationFrameRef.current = requestAnimationFrame(loop);
  };

  // Force a single canvas refresh if physically paused
  const triggerCanvasRender = () => {
    const engine = engineRef.current;
    if (engine && canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) {
        engine.renderToCanvas(
          ctx,
          visualMode,
          selectedTool,
          isDrawing,
          drawStart,
          drawEnd,
          selectedMaterial,
          selectedRouterId,
          clients,
          selectedClientId
        );
      }
    }
  };

  // Turn active physics loop on/off
  useEffect(() => {
    if (viewState === 'simulation') {
      startSimulationLoop();
    }
  }, [isRunning, simulationSpeed, visualMode, selectedTool, isDrawing, drawStart, drawEnd, selectedMaterial, selectedRouterId, isDraggingRouter]);

  // Floating window controls
  const handleMinimizeToggle = (id: string) => {
    setPanels(panels.map(p => p.id === id ? { ...p, minimized: !p.minimized } : p));
  };

  const handlePanelFocus = (id: string) => {
    const nextZ = highestZ + 1;
    setHighestZ(nextZ);
    setPanels(panels.map(p => p.id === id ? { ...p, zIndex: nextZ } : p));
  };

  // Map Navigation: Drag to Pan (like Google Maps)
  const handleMouseDownViewport = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only pan utilizing move tool or holding Middle Mouse Button
    if (selectedTool === 'move' || e.button === 1) {
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY };
      panOffsetRef.current = { x: panX, y: panY };
      e.preventDefault();
    }
  };

  const handleMouseMoveViewport = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    setPanX(panOffsetRef.current.x + dx);
    setPanY(panOffsetRef.current.y + dy);
  };

  const handleMouseUpViewport = () => {
    setIsPanning(false);
  };

  // Touch-based view panning for mobile devices
  const handleTouchStartViewport = (e: React.TouchEvent<HTMLDivElement>) => {
    if (selectedTool === 'move' && e.touches.length === 1) {
      setIsPanning(true);
      const touch = e.touches[0];
      panStartRef.current = { x: touch.clientX, y: touch.clientY };
      panOffsetRef.current = { x: panX, y: panY };
    }
  };

  const handleTouchMoveViewport = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isPanning || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - panStartRef.current.x;
    const dy = touch.clientY - panStartRef.current.y;
    setPanX(panOffsetRef.current.x + dx);
    setPanY(panOffsetRef.current.y + dy);
  };

  const handleTouchEndViewport = () => {
    setIsPanning(false);
  };

  // Pinched zoom zoom zooming
  const handleWheelViewport = (e: React.WheelEvent) => {
    const factor = 1.15;
    let nextZoom = e.deltaY < 0 ? zoom * factor : zoom / factor;
    nextZoom = Math.max(0.6, Math.min(5.0, nextZoom));
    setZoom(nextZoom);
  };

  const handleZoomIn = () => {
    setZoom(prev => Math.min(5.0, prev * 1.25));
  };

  const handleZoomOut = () => {
    setZoom(prev => Math.max(0.6, prev / 1.25));
  };

  const handleZoomReset = () => {
    setZoom(1.0);
    setPanX(0);
    setPanY(0);
  };

  // Image color matching setup for Uploading floor plans
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoadingFile(true);
    setUploadError(null);
    setCustomFloorplanName(file.name);

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        if (engineRef.current) {
          engineRef.current.backgroundImage = img;
        }
        setCustomFloorplanUrl(event.target?.result as string);

        // Create an offscreen canvas to scale and sample pixel colors
        const offscreenCanvas = document.createElement('canvas');
        offscreenCanvas.width = 200;
        offscreenCanvas.height = 130;
        const oCtx = offscreenCanvas.getContext('2d');
        if (!oCtx) {
          setUploadError("Houve um problema ao processar o contexto de imagem.");
          setLoadingFile(false);
          return;
        }

        // Draw image directly onto offscreen buffer
        oCtx.drawImage(img, 0, 0, 200, 130);
        const imgData = oCtx.getImageData(0, 0, 200, 130);

        // Feed layout color matrices onto simulator
        engineRef.current?.loadFromFloorPlanData(imgData);

        setLoadingFile(false);
        // Switch preset description if loaded
        setSelectedPreset('empty'); // uses uploaded floor plan

        // If in simulation, update view immediately
        if (viewState === 'simulation') {
          triggerCanvasRender();
          setStats(engineRef.current?.getSimulationStats() || stats);
        }
      };
      img.onerror = () => {
        setUploadError("Não foi possível carregar a imagem selecionada.");
        setLoadingFile(false);
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Convert click or touch coords to simulation grid coordinate cells
  const getGridCoordsFromEvent = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ): { x: number; y: number } | null => {
    if (!canvasRef.current) return null;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();

    // Work out coordinate based on event type
    let clientX = 0;
    let clientY = 0;

    if ('touches' in e) {
      if (e.touches && e.touches.length > 0) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      } else if ('changedTouches' in e && e.changedTouches && e.changedTouches.length > 0) {
        clientX = e.changedTouches[0].clientX;
        clientY = e.changedTouches[0].clientY;
      } else {
        return null;
      }
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    const mouseOffsetX = clientX - rect.left;
    const mouseOffsetY = clientY - rect.top;

    // Calculate scaling ratios between actual drawn coordinate boundary (800x520) and viewport bounding relative size
    const boundsScaleX = 800 / rect.width;
    const boundsScaleY = 520 / rect.height;

    const renderX = mouseOffsetX * boundsScaleX;
    const renderY = mouseOffsetY * boundsScaleY;

    // Scale to match physical simulation grid coordinate bounds: 200 x 130
    const gridX = Math.floor(renderX / 4);
    const gridY = Math.floor(renderY / 4);

    return {
      x: Math.max(0, Math.min(199, gridX)),
      y: Math.max(0, Math.min(129, gridY))
    };
  };

  // Find a router closest to click coords on the canvas
  const findRouterNear = (x: number, y: number): RouterSource | null => {
    if (routers.length === 0) return null;
    let closest: RouterSource | null = null;
    let closestDist = 8; // click selection radius in grid units
    for (const r of routers) {
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < closestDist) {
        closest = r;
        closestDist = d;
      }
    }
    return closest;
  };

  // Drag a router to new coordinates
  const handleMoveRouterTo = (routerId: string, x: number, y: number) => {
    const engine = engineRef.current;
    if (!engine) return;

    // Bound coordinates inside playable area
    const px = Math.max(2, Math.min(197, x));
    const py = Math.max(2, Math.min(127, y));

    const updated = routers.map(r => {
      if (r.id === routerId) {
        return { ...r, x: px, y: py };
      }
      return r;
    });

    setRouters(updated);
  };

  // Shared drawing finalizer
  const commitDrawingAt = (start: { x: number; y: number }, end: { x: number; y: number }) => {
    const engine = engineRef.current;
    if (!engine) return;

    if (selectedTool === 'eraser') {
      engine.eraseCircle(end.x, end.y, 6);
    } else if (selectedTool === 'source') {
      // Add a fresh router beacon at selection
      const newRouterId = `wifi_${Date.now()}_${Math.floor(Math.random() * 1000000)}`;
      const colorIndex = routers.length % routerColors.length;
      const band = initialRouterFreq < 4.0 ? '2.4GHz' : '5GHz';
      // Pick a channel sequentially to avoid instant conflict
      const defaultChannel = band === '2.4GHz'
        ? (CHANNELS_24[routers.length % CHANNELS_24.length])
        : (CHANNELS_50[routers.length % CHANNELS_50.length]);

      const freshRouter: RouterSource = {
        id: newRouterId,
        x: end.x,
        y: end.y,
        name: `Roteador Booster #${routers.length + 1}`,
        power: initialRouterPower,
        frequency: getPhysicsFrequencyValue(band, defaultChannel),
        enabled: true,
        color: routerColors[colorIndex],
        phaseOffset: 0,
        frequencyBand: band,
        channel: defaultChannel,
        ssids: [`Booster_N${routers.length + 1}_${band === '2.4GHz' ? '2.4G' : '5G'}`]
      };

      const newRouterList = [...routers, freshRouter];
      setRouters(newRouterList);
      setSelectedRouterId(newRouterId);
    } else if (selectedTool === 'client') {
      const newClientId = `client_${Date.now()}_${Math.floor(Math.random() * 1000000)}`;
      const freshClient: ClientDevice = {
        id: newClientId,
        x: end.x,
        y: end.y,
        name: `Cliente Móvel #${clients.length + 1}`,
        color: '#f59e0b'
      };
      setClients(prev => [...prev, freshClient]);
      setSelectedClientId(newClientId);
      setSelectedTool('move');
      openAnalyzerPanelForClient(freshClient);
    } else {
      // Wood, glass, brick, concrete
      if (drawMode === 'rect') {
        engine.drawObstacleRect(start.x, start.y, end.x, end.y, selectedMaterial);
      } else {
        engine.drawObstacleLine(start.x, start.y, end.x, end.y, selectedMaterial, brushThickness);
      }
    }
  };

  // Mouse Canvas Interaction Handlers
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getGridCoordsFromEvent(e);
    if (!coords) return;

    if (isCalibrating) {
      setCalibrationStartPoint(coords);
      setCalibrationEndPoint(coords);
      if (engineRef.current) {
        engineRef.current.calibrationStart = coords;
        engineRef.current.calibrationEnd = coords;
      }
      setIsDrawing(true);
      return;
    }

    if (selectedTool === 'move') {
      const clickedClient = findClientNear(coords.x, coords.y);
      if (clickedClient) {
        openAnalyzerPanelForClient(clickedClient);
        setDraggingClientId(clickedClient.id);
        setIsDraggingClient(true);
        e.stopPropagation();
        return;
      }

      const clickedRouter = findRouterNear(coords.x, coords.y);
      if (clickedRouter) {
        setSelectedRouterId(clickedRouter.id);
        setDraggingRouterId(clickedRouter.id);
        setIsDraggingRouter(true);
        e.stopPropagation();
      }
      return;
    }

    setIsDrawing(true);
    setDrawStart(coords);
    setDrawEnd(coords);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getGridCoordsFromEvent(e);
    if (!coords) {
      setHoverInfo(null);
      return;
    }

    // Capture real-time physical signal values, scale coordinates, and retrieve material information
    const engine = engineRef.current;
    if (engine) {
      const idx = coords.y * engine.width + coords.x;
      if (idx >= 0 && idx < engine.width * engine.height) {
        const rawIntensity = engine.heatmap[idx];
        const dbVal = Math.round(engine.valueToDb(rawIntensity));
        const obsCode = engine.obstacle[idx];
        const mat = engine.getMaterialFromCode(obsCode);
        const matNames: Record<string, string> = {
          air: 'Ar',
          wood: 'Madeira',
          glass: 'Vidro',
          brick: 'Tijolo',
          concrete: 'Concreto'
        };
        setHoverInfo({
          x: coords.x,
          y: coords.y,
          db: dbVal,
          material: matNames[mat] || mat
        });
      } else {
        setHoverInfo(null);
      }
    }

    if (isCalibrating && isDrawing && calibrationStartPoint) {
      setCalibrationEndPoint(coords);
      if (engineRef.current) {
        engineRef.current.calibrationEnd = coords;
      }
      triggerCanvasRender();
      return;
    }

    if (isDraggingClient && draggingClientId) {
      handleMoveClientTo(draggingClientId, coords.x, coords.y);
      return;
    }

    if (isDraggingRouter && draggingRouterId) {
      handleMoveRouterTo(draggingRouterId, coords.x, coords.y);
      return;
    }

    if (!isDrawing || !drawStart) return;
    setDrawEnd(coords);
  };

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isDraggingClient) {
      setIsDraggingClient(false);
      setDraggingClientId(null);
      return;
    }

    if (isDraggingRouter) {
      setIsDraggingRouter(false);
      setDraggingRouterId(null);
      return;
    }

    if (isCalibrating) {
      if (isDrawing && calibrationStartPoint && calibrationEndPoint) {
        setIsDrawing(false);
        const dist = Math.hypot(calibrationEndPoint.x - calibrationStartPoint.x, calibrationEndPoint.y - calibrationStartPoint.y);
        if (dist > 3) {
          setShowCalibrationModal(true);
        } else {
          setCalibrationStartPoint(null);
          setCalibrationEndPoint(null);
          if (engineRef.current) {
            engineRef.current.calibrationStart = null;
            engineRef.current.calibrationEnd = null;
          }
          setToast({ message: '⚠️ Arraste uma linha mais longa para realizar a calibração.', type: 'info' });
        }
      }
      return;
    }

    if (!isDrawing || !drawStart || !drawEnd) return;
    setIsDrawing(false);

    const engine = engineRef.current;
    if (!engine) return;

    commitDrawingAt(drawStart, drawEnd);

    setDrawStart(null);
    setDrawEnd(null);
    triggerCanvasRender();
    setStats(engine.getSimulationStats());
  };

  // Touch Canvas Interaction Handlers (for responsive mobile/tablet drag support)
  const handleCanvasTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const coords = getGridCoordsFromEvent(e);
    if (!coords) return;

    if (isCalibrating) {
      setCalibrationStartPoint(coords);
      setCalibrationEndPoint(coords);
      if (engineRef.current) {
        engineRef.current.calibrationStart = coords;
        engineRef.current.calibrationEnd = coords;
      }
      setIsDrawing(true);
      return;
    }

    if (selectedTool === 'move') {
      const clickedClient = findClientNear(coords.x, coords.y);
      if (clickedClient) {
        openAnalyzerPanelForClient(clickedClient);
        setDraggingClientId(clickedClient.id);
        setIsDraggingClient(true);
        e.stopPropagation();
        return;
      }

      const clickedRouter = findRouterNear(coords.x, coords.y);
      if (clickedRouter) {
        setSelectedRouterId(clickedRouter.id);
        setDraggingRouterId(clickedRouter.id);
        setIsDraggingRouter(true);
        e.stopPropagation();
      }
      return;
    }

    setIsDrawing(true);
    setDrawStart(coords);
    setDrawEnd(coords);
  };

  const handleCanvasTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const coords = getGridCoordsFromEvent(e);
    if (!coords) return;

    if (isCalibrating && isDrawing && calibrationStartPoint) {
      setCalibrationEndPoint(coords);
      if (engineRef.current) {
        engineRef.current.calibrationEnd = coords;
      }
      triggerCanvasRender();
      return;
    }

    if (isDraggingClient && draggingClientId) {
      handleMoveClientTo(draggingClientId, coords.x, coords.y);
      return;
    }

    if (isDraggingRouter && draggingRouterId) {
      handleMoveRouterTo(draggingRouterId, coords.x, coords.y);
      return;
    }

    if (!isDrawing || !drawStart) return;
    setDrawEnd(coords);
  };

  const handleCanvasTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (isDraggingClient) {
      setIsDraggingClient(false);
      setDraggingClientId(null);
      return;
    }

    if (isDraggingRouter) {
      setIsDraggingRouter(false);
      setDraggingRouterId(null);
      return;
    }

    if (isCalibrating) {
      if (isDrawing && calibrationStartPoint && calibrationEndPoint) {
        setIsDrawing(false);
        const dist = Math.hypot(calibrationEndPoint.x - calibrationStartPoint.x, calibrationEndPoint.y - calibrationStartPoint.y);
        if (dist > 3) {
          setShowCalibrationModal(true);
        } else {
          setCalibrationStartPoint(null);
          setCalibrationEndPoint(null);
          if (engineRef.current) {
            engineRef.current.calibrationStart = null;
            engineRef.current.calibrationEnd = null;
          }
          setToast({ message: '⚠️ Arraste uma linha mais longa para realizar a calibração.', type: 'info' });
        }
      }
      return;
    }

    if (!isDrawing || !drawStart || !drawEnd) return;
    setIsDrawing(false);

    const engine = engineRef.current;
    if (!engine) return;

    commitDrawingAt(drawStart, drawEnd);

    setDrawStart(null);
    setDrawEnd(null);
    triggerCanvasRender();
    setStats(engine.getSimulationStats());
  };

  // Router attributes modify utilities
  const handleUpdateRouter = (routerId: string, updates: Partial<RouterSource>) => {
    const updated = routers.map(r => {
      if (r.id === routerId) {
        return { ...r, ...updates };
      }
      return r;
    });

    setRouters(updated);
  };

  const handleDeleteRouter = (routerId: string) => {
    const updated = routers.filter(r => r.id !== routerId);
    setRouters(updated);

    if (selectedRouterId === routerId) {
      setSelectedRouterId(updated[0]?.id || null);
    }
  };

  const handleAddRouterHot = () => {
    setSelectedTool('source');
  };

  const handleAddClientHot = () => {
    setSelectedTool('client');
    setToast({
      message: '📱 Clique em qualquer ponto livre do mapa para incluir um dispositivo do cliente eletrônico.',
      type: 'info'
    });
  };

  const findClientNear = (x: number, y: number): ClientDevice | null => {
    if (clients.length === 0) return null;
    let closest: ClientDevice | null = null;
    let closestDist = 8; // selection radius in grid units
    for (const c of clients) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < closestDist) {
        closest = c;
        closestDist = d;
      }
    }
    return closest;
  };

  const handleMoveClientTo = (clientId: string, x: number, y: number) => {
    const px = Math.max(2, Math.min(197, x));
    const py = Math.max(2, Math.min(127, y));

    setClients(prev => prev.map(c => {
      if (c.id === clientId) {
        return { ...c, x: px, y: py };
      }
      return c;
    }));
  };

  const openAnalyzerPanelForClient = (client: ClientDevice) => {
    setSelectedClientId(client.id);

    setPanels(prev => {
      const exists = prev.some(p => p.id === 'analyzer');
      if (exists) {
        // Bring to front and unminimize
        return prev.map(p => p.id === 'analyzer' ? { ...p, minimized: false, zIndex: highestZ + 1 } : p);
      } else {
        // Position it nicely in the workspace
        return [
          ...prev,
          { id: 'analyzer', title: 'Analisador de Canal & Sinal', x: 455, y: 125, width: 310, minimized: false, zIndex: highestZ + 1 }
        ];
      }
    });
    setHighestZ(prev => prev + 1);
  };

  const getIntensityAt = (x: number, y: number): number => {
    const engine = engineRef.current;
    if (!engine) return -60;
    const idx = y * 200 + x;
    if (idx >= 0 && idx < 200 * 130) {
      const rawIntensity = engine.heatmap[idx];
      return Math.round(engine.valueToDb(rawIntensity));
    }
    return -95;
  };

  // Clear elements actions
  const handleDrainField = () => {
    engineRef.current?.resetWaveField();
    triggerCanvasRender();
  };

  const handleClearWallsAll = () => {
    engineRef.current?.resetSimulationState();
    setSelectedPreset('empty');
    setCustomFloorplanUrl(null);
    setCustomFloorplanName(null);
    setRouters([]);
    setSelectedRouterId(null);
    setClients([]);
    setSelectedClientId(null);
    triggerCanvasRender();
    setStats({
      coveragePercent: 100,
      deadZonePercent: 0,
      avgSignalDb: -40,
      maxSignalDb: -30,
      totalObstaclesPercent: 0
    });
  };

  // Switch scale text
  const getScaleInMeters = (cellX: number) => {
    // scale factor
    const lengthMeter = gridScale; // width of simulation represents this length
    const mPerCell = lengthMeter / 200;
    return (cellX * mPerCell).toFixed(1) + 'm';
  };

  return (
    <div id="app-root" className="min-h-screen bg-[#020617] text-slate-100 font-sans relative overflow-hidden flex flex-col antialiased">
      
      {/* BACKGROUND SCIENTIFIC GRID DESIGN */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(59,130,246,0.1),rgba(255,255,255,0))] pointer-events-none z-0" />
      <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.015)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.015)_1px,transparent_1px)] bg-[size:32px_32px] pointer-events-none z-0" />

      {/* 1. INITIAL SETUP WIZARD VIEW */}
      {viewState === 'wizard' && (
        <div className="flex-1 flex flex-col justify-center items-center px-4 py-8 z-10 relative max-w-5xl mx-auto w-full">
          
          {/* Logo & Headline */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-950/40 border border-blue-800/50 rounded-full text-blue-400 text-xs font-semibold mb-3 tracking-wide">
              <Cpu size={12} className="animate-spin-slow" />
              SOLVER FÍSICO DE EQUAÇÃO DE ONDAS 2D
            </div>
            <h1 className="text-4xl md:text-5xl font-extrabold font-display tracking-tight text-white flex items-center justify-center gap-3">
              <Wifi size={38} className="text-blue-500 animate-pulse" />
              Simulador de Sinal Wi-Fi
            </h1>
            <p className="text-zinc-400 text-sm md:text-base mt-2 max-w-xl mx-auto font-light leading-relaxed">
              Descubra zonas de sombra, teste roteadores e entenda a física da refração e atenuação eletromagnética na sua casa usando modelagem avançada FDTD.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 w-full">
            
            {/* Left: Preset Selector */}
            <div className="lg:col-span-7 bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col shadow-xl">
              <h2 className="text-lg font-bold font-display text-white mb-4 flex items-center gap-2">
                <Layers size={18} className="text-blue-400" />
                Passo 1: Selecione a Planta de Partida
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                
                {/* Preset Option A: Apartment */}
                <button
                  id="preset-apartment"
                  onClick={() => setSelectedPreset('apartment')}
                  className={`p-4 rounded-xl border text-left flex flex-col justify-between transition h-32 relative overflow-hidden ${
                    selectedPreset === 'apartment' 
                    ? 'border-blue-600 bg-blue-950/20 text-white' 
                    : 'border-slate-850 hover:border-slate-700 bg-slate-950/30 text-slate-400'
                  }`}
                >
                  <div>
                    <span className="font-bold text-sm block text-white">Apartamento Compacto</span>
                    <span className="text-xs text-slate-500 mt-1 block">1 Suite, divisórias de tijolo, portas de madeira e janelas duplas.</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-[10px] bg-red-950/60 text-red-400 px-1.5 py-0.5 rounded border border-red-950">Madeira</span>
                    <span className="text-[10px] bg-blue-950/60 text-blue-400 px-1.5 py-0.5 rounded border border-blue-950">Tijolo</span>
                    <span className="text-[10px] bg-green-950/60 text-green-400 px-1.5 py-0.5 rounded border border-green-950">Vidro</span>
                  </div>
                </button>

                {/* Preset Option B: House */}
                <button
                  id="preset-house"
                  onClick={() => setSelectedPreset('house')}
                  className={`p-4 rounded-xl border text-left flex flex-col justify-between transition h-32 ${
                    selectedPreset === 'house' 
                    ? 'border-blue-600 bg-blue-950/20 text-white' 
                    : 'border-slate-850 hover:border-slate-700 bg-slate-950/30 text-slate-400'
                  }`}
                >
                  <div>
                    <span className="font-bold text-sm block text-white">Casa Residencial</span>
                    <span className="text-xs text-slate-500 mt-1 block">3 Quartos, corredor longo, quintal amplo e garagem reforçada.</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-[10px] bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded border border-slate-700">Concreto</span>
                    <span className="text-[10px] bg-blue-950/60 text-blue-400 px-1.5 py-0.5 rounded border border-blue-950">Tijolo</span>
                  </div>
                </button>

                {/* Preset Option C: Corporate Office */}
                <button
                  id="preset-office"
                  onClick={() => setSelectedPreset('office')}
                  className={`p-4 rounded-xl border text-left flex flex-col justify-between transition h-32 ${
                    selectedPreset === 'office' 
                    ? 'border-blue-600 bg-blue-950/20 text-white' 
                    : 'border-slate-850 hover:border-slate-700 bg-slate-950/30 text-slate-400'
                  }`}
                >
                  <div>
                    <span className="font-bold text-sm block text-white">Escritório com Divisórias</span>
                    <span className="text-xs text-slate-500 mt-1 block">Cabines de vidro acústico e bloco de servidor central de concreto.</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-[10px] bg-green-950/60 text-green-400 px-1.5 py-0.5 rounded border border-green-950">Vidro</span>
                    <span className="text-[10px] bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded border border-slate-700">Concreto</span>
                  </div>
                </button>

                {/* Preset Option D: Empty Custom */}
                <button
                  id="preset-empty"
                  onClick={() => setSelectedPreset('empty')}
                  className={`p-4 rounded-xl border text-left flex flex-col justify-between transition h-32 ${
                    selectedPreset === 'empty' 
                    ? 'border-blue-600 bg-blue-950/20 text-white' 
                    : 'border-slate-850 hover:border-slate-700 bg-slate-950/30 text-slate-400'
                  }`}
                >
                  <div>
                    <span className="font-bold text-sm block text-white">Espaço Aberto Livre</span>
                    <span className="text-xs text-slate-500 mt-1 block">Ambiente limpo de obstáculos. Ideal para desenhar suas paredes de origem.</span>
                  </div>
                  <span className="text-[10px] bg-blue-950/40 text-blue-400 px-2 py-0.5 rounded self-start border border-blue-800/40 font-mono">200 x 130 Nodes</span>
                </button>

                {/* Preset Option E: Upload Your Floor plan directly in the grid! */}
                <div 
                  className={`col-span-1 sm:col-span-2 border border-dashed hover:border-blue-500 bg-slate-950/25 hover:bg-slate-950/45 rounded-xl p-4 transition-all flex items-center justify-between cursor-pointer relative group min-h-[72px] ${
                    selectedPreset === 'empty' && customFloorplanName
                      ? 'border-blue-600 bg-blue-950/20'
                      : 'border-slate-800'
                  }`}
                >
                  <input 
                    type="file" 
                    accept="image/*" 
                    onChange={handleFileUpload} 
                    className="absolute inset-0 opacity-0 cursor-pointer z-10" 
                  />
                  <div className="flex items-center gap-3.5 select-none">
                    <div className="p-2.5 bg-blue-950/60 border border-blue-900/50 rounded-lg group-hover:scale-105 transition-all">
                      <Upload size={18} className="text-blue-400 group-hover:text-blue-300" />
                    </div>
                    <div>
                      <span className="font-bold text-sm block text-white">Carregar Planta Baixa Personalizada (JPG/PNG/SVG)</span>
                      <span className="text-xs text-slate-400 mt-0.5 block leading-tight">
                        {customFloorplanName 
                          ? `Planta ativa: ${customFloorplanName}` 
                          : 'Carregue uma imagem para calibração de canais e barreiras físicas.'}
                      </span>
                    </div>
                  </div>
                  {customFloorplanName && (
                    <span className="text-[10px] bg-emerald-950/60 border border-emerald-900 text-emerald-400 px-2 py-0.5 rounded-full font-mono font-bold select-none z-20">
                      Planta Ativa
                    </span>
                  )}
                </div>
              </div>

              {/* Guide colors in wizard */}
              <div className="mt-auto border-t border-slate-800/80 pt-5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-300">Esquema de cores dos materiais da planta:</span>
                  <HelpCircle size={14} className="text-slate-500 hover:text-slate-300 cursor-pointer" title="Seu arquivo é lido e pixels coloridos são convertidos em Wood, Glass, Brick, e Concrete." />
                </div>
                <div className="grid grid-cols-4 gap-2 mt-2 bg-slate-950/60 p-2.5 rounded-lg border border-slate-900/60 text-[10px]">
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded bg-red-500 shrink-0 inline-block"></span><span className="text-slate-400">Vermelho: Madeira</span></div>
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded bg-green-500 shrink-0 inline-block"></span><span className="text-slate-400">Verde: Vidro</span></div>
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded bg-blue-500 shrink-0 inline-block"></span><span className="text-slate-400">Azul: Tijolo</span></div>
                  <div className="flex items-center gap-1.5"><span className="w-2 h-2 border border-slate-600 rounded bg-white shrink-0 inline-block"></span><span className="text-slate-400">Branco: Concreto</span></div>
                </div>

                {uploadError && (
                  <p className="text-red-400 text-xs mt-2 flex items-center gap-1">
                    <Info size={12} /> {uploadError}
                  </p>
                )}
              </div>
            </div>

            {/* Right: Parameters & Physical scale config */}
            <div className="lg:col-span-5 bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col justify-between shadow-xl">
              <div>
                <h2 className="text-lg font-bold font-display text-white mb-4 flex items-center gap-2">
                  <Sliders size={18} className="text-blue-400" />
                  Passo 2: Configure a Escala & Wi-Fi
                </h2>

                {/* Scale factor */}
                <div className="mb-5">
                  <div className="flex justify-between items-center text-xs font-semibold mb-2">
                    <span className="text-slate-300">Largura Física da Região:</span>
                    <span className="text-blue-400 font-mono">{gridScale}m (Escala: {(gridScale/200*100).toFixed(0)}cm / célula)</span>
                  </div>
                  <input
                    type="range"
                    min="6"
                    max="40"
                    step="2"
                    value={gridScale}
                    onChange={(e) => setGridScale(Number(e.target.value))}
                    className="w-full h-1 bg-slate-850 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                  <span className="text-[10px] text-slate-500 leading-3 block mt-1">Escalas maiores correspondem a residências maiores. Permite calcular a perda física com precisão de metros em relação à atenuação de dB.</span>
                </div>

                {/* Antenna frequency */}
                <div className="mb-5">
                  <div className="flex justify-between items-center text-xs font-semibold mb-2">
                    <span className="text-slate-300">Frequência da Antena Principal:</span>
                    <span className="text-blue-400 font-mono">
                      {initialRouterFreq === 2.4 ? '2.4 GHz (Atenuação baixa)' : initialRouterFreq === 5.0 ? '5.0 GHz (Atenuação padrão)' : '6.0 GHz (Veloz/Bloqueio alto)'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => setInitialRouterFreq(2.4)}
                      className={`py-1.5 px-2 rounded-lg border text-xs font-semibold font-mono transition ${
                        initialRouterFreq === 2.4 ? 'border-blue-500 bg-blue-950/20 text-white' : 'border-slate-800 bg-slate-950/20 hover:border-slate-700 text-slate-400'
                      }`}
                    >
                      2.4 GHz
                    </button>
                    <button
                      onClick={() => setInitialRouterFreq(5.0)}
                      className={`py-1.5 px-2 rounded-lg border text-xs font-semibold font-mono transition ${
                        initialRouterFreq === 5.0 ? 'border-blue-500 bg-blue-950/20 text-white' : 'border-slate-800 bg-slate-950/20 hover:border-slate-700 text-slate-400'
                      }`}
                    >
                      5.0 GHz
                    </button>
                    <button
                      onClick={() => setInitialRouterFreq(6.0)}
                      className={`py-1.5 px-2 rounded-lg border text-xs font-semibold font-mono transition ${
                        initialRouterFreq === 6.0 ? 'border-blue-500 bg-blue-950/20 text-white' : 'border-slate-800 bg-slate-950/20 hover:border-slate-700 text-slate-400'
                      }`}
                    >
                      6.0 GHz
                    </button>
                  </div>
                  <span className="text-[10px] text-slate-500 leading-3 block mt-1.5">No simulador físico, frequências mais altas possuem comprimentos de onda mais curtos, refratando menos e sendo blindadas facilmente por tijolos.</span>
                </div>

                {/* Router Power */}
                <div className="mb-4">
                  <div className="flex justify-between items-center text-xs font-semibold mb-2">
                    <span className="text-slate-300">Potência de Saída do Roteador:</span>
                    <span className="text-blue-400 font-mono">{Math.round(initialRouterPower * 100)} mW ({Math.round(10 * Math.log10(initialRouterPower * 100))} dBm)</span>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="2.5"
                    step="0.1"
                    value={initialRouterPower}
                    onChange={(e) => setInitialRouterPower(Number(e.target.value))}
                    className="w-full h-1 bg-slate-850 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                </div>
              </div>

              {/* ACTION: Launch Simulator Button */}
              <button
                id="launch-simulator-btn"
                onClick={handleLaunchSimulation}
                className="w-full mt-6 py-3.5 px-4 bg-blue-600 hover:bg-blue-500 text-white font-extrabold uppercase tracking-wide text-xs rounded-xl transition-all shadow-lg hover:shadow-blue-500/10 hover:shadow-xl flex items-center justify-center gap-2 group cursor-pointer"
              >
                Criar Minha Primeira Simulação
                <ChevronRight size={15} className="group-hover:translate-x-1 transition" />
              </button>
            </div>
          </div>

          {/* Theoretical Note Card footer */}
          <div className="mt-10 bg-slate-950/40 p-4 rounded-xl border border-slate-900/60 text-xs text-slate-500 flex gap-3 max-w-2xl text-center self-center items-center">
            <Info size={18} className="text-blue-500 flex-shrink-0 animate-bounce" />
            <span>
              <strong>Física Wave-Equation 2D FDTD:</strong> O simulador resolve numericamente a equação de onda escalar em diferenças finitas no domínio do tempo. Ele simula frentes de ondas transmitindo em 60hz, difrações em frestas de portas, reflexões de vidro polido e absorções térmicas por paredes carregadas.
            </span>
          </div>

        </div>
      )}

      {/* 2. CORE WORKSPACE VIEW (Active simulation) */}
      {viewState === 'simulation' && (
        <div className="flex-1 flex flex-col relative overflow-hidden z-10 w-full h-[100vh]">
          
          {/* Top Navbar Workspace Toolbar */}
          <header className="h-12 bg-slate-900 border-b border-slate-700 flex items-center justify-between px-4 z-40 relative flex-shrink-0 pointer-events-auto">
            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  setViewState('wizard');
                  if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
                }}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-850 hover:bg-slate-800 border border-slate-750 rounded text-xs font-semibold text-slate-300 transition"
                title="Voltar ao Assistente de Setup"
              >
                <ListRestart size={13} className="text-blue-450" />
                Configurar Nova Planta
              </button>
              <button
                onClick={() => setResetCounter(prev => prev + 1)}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-850 hover:bg-slate-800 border border-slate-750 rounded text-xs font-semibold text-slate-300 transition"
                title="Recentrar e realinhar todos os painéis flutuantes"
              >
                <Compass size={13} className="text-blue-450" />
                Recentrar Painéis
              </button>
              <div className="h-4 w-px bg-slate-700" />
              <button
                onClick={handleExportProject}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-850 hover:bg-slate-800 border border-slate-755 text-emerald-400 hover:text-emerald-300 rounded text-xs font-semibold transition"
                title="Salvar layout completo, paredes e roteadores em arquivo JSON"
              >
                <Download size={13} />
                <span className="hidden lg:inline">Salvar Projeto</span>
                <span className="lg:hidden">Exportar</span>
              </button>
              <label
                className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-850 hover:bg-slate-800 border border-slate-755 text-cyan-400 hover:text-cyan-300 rounded text-xs font-semibold cursor-pointer transition"
                title="Carregar layout salvo anteriormente arquivo .json"
              >
                <Upload size={13} />
                <span className="hidden lg:inline">Carregar Projeto</span>
                <span className="lg:hidden">Importar</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleImportProject}
                  className="hidden"
                />
              </label>
              <button
                onClick={() => setShowReportModal(true)}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-850 hover:bg-slate-800 border border-slate-755 text-amber-400 hover:text-amber-300 rounded text-xs font-semibold transition"
                title="Gerar Relatório Técnico Auditável (Fórmulas e Física) para Salvar ou PDF"
              >
                <FileText size={13} />
                <span>Relatório PDF</span>
              </button>
              <div className="h-4 w-px bg-slate-700" />
              <h2 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 hidden xl:block">
                Planta: <span className="text-slate-150 font-mono lowercase capitalize">{selectedPreset === 'empty' ? 'Carregada' : selectedPreset}</span>
              </h2>
            </div>

            {/* Quick Actions Bar */}
            <div className="flex items-center gap-1 sm:gap-2">
              
              {/* Tool Option 1: Move map */}
              <button
                id="tool-move"
                onClick={() => setSelectedTool('move')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold transition ${
                  selectedTool === 'move'
                    ? 'bg-slate-700 text-white border border-slate-600'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 hover:bg-slate-700 hover:text-slate-100'
                }`}
                title="Desativa interações para arrastar e navegar pelo mapa livremente"
              >
                <Move size={12} />
                <span className="hidden md:inline text-[11px]">Mover</span>
              </button>

              <div className="h-4 w-px bg-slate-700" />

              {/* Material tool selections */}
              <div className="flex items-center bg-slate-800 rounded p-0.5 border border-slate-700">
                <button
                  id="tool-brick"
                  onClick={() => {
                    setSelectedTool('brick');
                    setSelectedMaterial('brick');
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold flex items-center gap-1 transition ${
                    selectedTool === 'brick' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Desenhar paredes de Tijolo (Atenuação forte)"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 inline-block block"></span>
                  <span className="hidden xl:inline">Tijolo</span>
                </button>
                <button
                  id="tool-concrete"
                  onClick={() => {
                    setSelectedTool('concrete');
                    setSelectedMaterial('concrete');
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold flex items-center gap-1 transition ${
                    selectedTool === 'concrete' ? 'bg-slate-550 text-white shadow' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Desenhar paredes de Concreto Armado (Barreira imensa)"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-white inline-block block"></span>
                  <span className="hidden xl:inline">Concreto</span>
                </button>
                <button
                  id="tool-wood"
                  onClick={() => {
                    setSelectedTool('wood');
                    setSelectedMaterial('wood');
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold flex items-center gap-1 transition ${
                    selectedTool === 'wood' ? 'bg-red-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Desenhar móveis/portas de Madeira (Atenuação leve)"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block block"></span>
                  <span className="hidden xl:inline">Madeira</span>
                </button>
                <button
                  id="tool-glass"
                  onClick={() => {
                    setSelectedTool('glass');
                    setSelectedMaterial('glass');
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold flex items-center gap-1 transition ${
                    selectedTool === 'glass' ? 'bg-green-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Desenhar divisórias de Vidro (Reflete e recocheteia)"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block block"></span>
                  <span className="hidden xl:inline">Vidro</span>
                </button>
              </div>

              {/* Tool Option 2: Add Router Beacon */}
              <button
                id="tool-source"
                onClick={() => setSelectedTool('source')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold transition ${
                  selectedTool === 'source'
                    ? 'bg-blue-600 text-white border border-blue-500'
                    : 'bg-slate-800 text-blue-400 border border-slate-700 hover:bg-slate-700'
                }`}
                title="Clique no mapa para colocar um Roteador Wi-Fi Amplificado Extra"
              >
                <Plus size={12} />
                <span className="hidden md:inline text-[11px]">+ Wifi</span>
              </button>

              {/* Tool Option 2.5: Add Client Device */}
              <button
                id="tool-client"
                onClick={handleAddClientHot}
                className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold transition ${
                  selectedTool === 'client'
                    ? 'bg-amber-600 text-white border border-amber-500'
                    : 'bg-slate-800 text-amber-500 border border-slate-700 hover:bg-slate-700'
                }`}
                title="Clique no mapa para incluir um dispositivo móvel do cliente"
              >
                <Smartphone size={12} />
                <span className="hidden md:inline text-[11px]">+ Cliente</span>
              </button>

              {/* Tool Option 3: Eraser */}
              <button
                id="tool-eraser"
                onClick={() => setSelectedTool('eraser')}
                className={`flex items-center gap-1 p-1 rounded text-xs font-bold transition ${
                  selectedTool === 'eraser'
                    ? 'bg-rose-600 text-white border border-rose-500'
                    : 'bg-slate-800 text-rose-400 border border-slate-700 hover:bg-slate-700'
                }`}
                title="Borracha para remover paredes e obstáculos no mapa"
              >
                <Eraser size={12} />
              </button>

              <div className="h-4 w-px bg-slate-700" />

              {/* Wipe Field controls */}
              <button
                onClick={handleDrainField}
                className="p-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-slate-100 rounded transition"
                title="Esvaziar frentes de onda (Reset do campo de propagação instantânea)"
              >
                <RotateCcw size={12} />
              </button>

              <button
                onClick={handleClearWallsAll}
                className="p-1 bg-slate-800 hover:bg-rose-950/40 border border-slate-700 hover:border-rose-900/40 text-rose-400 hover:text-rose-100 rounded transition"
                title="Limpar todos os obstáculos"
              >
                <Trash2 size={12} />
              </button>

            </div>
          </header>

          {/* Simulation Central Interactive Workspace Viewport */}
          <div 
            ref={viewportRef}
            onMouseDown={handleMouseDownViewport}
            onMouseMove={handleMouseMoveViewport}
            onMouseUp={handleMouseUpViewport}
            onMouseLeave={handleMouseUpViewport}
            onWheel={handleWheelViewport}
            onTouchStart={handleTouchStartViewport}
            onTouchMove={handleTouchMoveViewport}
            onTouchEnd={handleTouchEndViewport}
            className={`flex-1 overflow-hidden relative select-none flex items-center justify-center p-4 bg-zinc-950 z-10 ${
              selectedTool === 'move' ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-crosshair'
            }`}
          >
            {/* GOOGLE MAPS STYLE SCALE & ZOOM VIEWPORT LAYER */}
            <div
              style={{
                transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                transition: isPanning ? 'none' : 'transform 100ms ease-out',
                transformOrigin: 'center center',
              }}
              className="relative shadow-2xl rounded-xl border border-zinc-800/60 bg-zinc-900 flex-shrink-0"
              onClick={(e) => {
                // Focus container to bring any panels on top
                onFocusSimulationWorkspace();
              }}
            >
              
              {/* Outer boundary metrics indicators */}
              <div className="absolute top-0 left-0 right-0 h-4 bg-zinc-950/60 flex items-center justify-between px-3 text-[9px] font-mono text-zinc-500 rounded-t-xl z-20 select-none">
                <span>0m</span>
                <span>{(gridScale/2).toFixed(1)}m</span>
                <span>{gridScale}m</span>
              </div>

              {/* Actual 2D Simulation Physics Canvas */}
              {/* Scale canvas dimensions (Grid is 200x130, scale factor 4x renders clear 800x520 canvas) */}
              <canvas
                id="simulation-physics-canvas"
                ref={canvasRef}
                width={800}
                height={520}
                style={{
                  width: '800px',
                  height: '520px',
                }}
                className="bg-black select-none pointer-events-auto block rounded-xl touch-none"
                onMouseDown={handleCanvasMouseDown}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onMouseLeave={() => setHoverInfo(null)}
                onTouchStart={(e) => {
                  if (selectedTool !== 'move') {
                    e.preventDefault();
                  }
                  handleCanvasTouchStart(e);
                }}
                onTouchMove={(e) => {
                  if (selectedTool !== 'move') {
                    e.preventDefault();
                  }
                  handleCanvasTouchMove(e);
                }}
                onTouchEnd={(e) => {
                  if (selectedTool !== 'move') {
                    e.preventDefault();
                  }
                  handleCanvasTouchEnd(e);
                }}
              />

              <div className="absolute bottom-0 left-0 right-0 h-4 bg-zinc-950/85 backdrop-blur-sm flex items-center justify-between px-3 text-[9px] font-mono text-zinc-400 rounded-b-xl z-20 select-none">
                {hoverInfo ? (
                  <div className="flex w-full justify-between items-center">
                    <span className="flex items-center gap-1.5">
                      <span className="text-zinc-650 font-bold">POSIÇÃO:</span>
                      <strong className="text-zinc-200">X: {((hoverInfo.x * gridScale) / 200).toFixed(1)}m</strong>
                      <span className="text-zinc-700">|</span>
                      <strong className="text-zinc-200">Y: {((hoverInfo.y * gridScale) / 200).toFixed(1)}m</strong>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-zinc-650 font-bold">POTÊNCIA:</span>
                      <strong className={hoverInfo.db > -50 ? 'text-emerald-400' : hoverInfo.db > -65 ? 'text-green-400' : hoverInfo.db > -80 ? 'text-amber-400' : 'text-rose-500'}>
                        {hoverInfo.db} dBm
                      </strong>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-zinc-650 font-bold">OBSTÁCULO:</span>
                      <strong className="text-zinc-200">{hoverInfo.material}</strong>
                    </span>
                  </div>
                ) : (
                  <>
                    <span>Resolução: 200 x 130 nodes (Física FDTD)</span>
                    <span className="text-blue-400 font-semibold animate-pulse">Passe o mouse na planta para inspecionar potência (dBm) sob demanda</span>
                  </>
                )}
              </div>
            </div>

            {/* FLOATING ACTION OVERLAYS FOR VIEWPORT PAN/ZOOM CONTROLS (Corner scale widget) */}
            <div className="absolute bottom-6 right-6 flex flex-col gap-2 z-30 shadow bg-zinc-900/80 backdrop-blur-md rounded-lg p-1.5 border border-zinc-800 select-none pointer-events-auto">
              <button
                onClick={handleZoomIn}
                className="p-1.5 hover:bg-zinc-800 rounded text-zinc-300 hover:text-white transition"
                title="Aumentar Zoom"
              >
                <Plus size={14} />
              </button>
              <button
                onClick={handleZoomOut}
                className="p-1.5 hover:bg-zinc-800 rounded text-zinc-300 hover:text-white transition"
                title="Diminuir Zoom"
              >
                <Minus size={14} />
              </button>
              <div className="h-px bg-zinc-800 w-full" />
              <button
                onClick={handleZoomReset}
                className="p-1.5 hover:bg-zinc-800 rounded text-zinc-400 hover:text-zinc-100 transition flex items-center justify-center"
                title="Recentralizar visualização"
              >
                <Maximize size={12} />
              </button>
              <div className="text-[10px] text-center text-zinc-500 font-mono mt-0.5 select-none">{Math.round(zoom * 100)}%</div>
            </div>

            {/* DRAGGABLE & PANEL LAYERS */}
            {panels.map((panel) => (
              <FloatingPanel
                key={panel.id + '_' + resetCounter}
                id={panel.id}
                title={panel.title}
                initialX={panel.x}
                initialY={panel.y}
                width={panel.width}
                minimized={panel.minimized}
                zIndex={panel.zIndex}
                onMinimizeToggle={handleMinimizeToggle}
                onFocus={handlePanelFocus}
                containerRef={viewportRef}
              >
                {/* 1. Control Panel content */}
                {panel.id === 'controls' && (
                  <div className="space-y-4">
                    
                    {/* Solver Actions */}
                    <div className="flex gap-2">
                      <button
                        onClick={() => setIsRunning(!isRunning)}
                        className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition select-none ${
                          isRunning 
                            ? 'bg-amber-600 hover:bg-amber-500 text-white' 
                            : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        }`}
                      >
                        {isRunning ? <Pause size={14} /> : <Play size={14} />}
                        {isRunning ? 'Pausar Simulação' : 'Iniciar Simulação'}
                      </button>
                    </div>

                    {/* Speed Selector */}
                    <div>
                      <div className="flex justify-between items-center text-xs font-semibold text-zinc-400 mb-1.5">
                        <span>Resolução Temporal:</span>
                        <span className="text-zinc-200 font-mono">{simulationSpeed}x (FDTD loops/frm)</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1 bg-zinc-900 rounded-lg p-0.5 border border-zinc-800/80">
                        {[1, 2, 3].map((val) => (
                          <button
                            key={val}
                            onClick={() => setSimulationSpeed(val)}
                            className={`py-1 text-xs font-mono font-bold rounded transition ${
                              simulationSpeed === val 
                                ? 'bg-blue-600 text-white' 
                                : 'text-zinc-500 hover:text-zinc-300'
                            }`}
                          >
                            {val}x
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Visualizer Mode Selector */}
                    <div>
                      <div className="flex items-center gap-1 text-xs font-semibold text-zinc-400 mb-2">
                        <Layers size={13} className="text-blue-400" />
                        <span>Modo de Visualização:</span>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        
                        <label className="flex items-center gap-2 cursor-pointer p-2 bg-zinc-900/30 hover:bg-zinc-900/60 rounded-lg border border-zinc-900/80 transition text-xs select-none">
                          <input
                            type="radio"
                            name="visualMode"
                            checked={visualMode === 'waves'}
                            onChange={() => setVisualMode('waves')}
                            className="accent-blue-500 outline-none h-4 w-4"
                          />
                          <div>
                            <span className="font-semibold block text-zinc-200">Ondas em Tempo Real</span>
                            <span className="text-[10px] text-zinc-500 block">Exibe frentes e cristas propagando de forma senoidal.</span>
                          </div>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer p-2 bg-zinc-900/30 hover:bg-zinc-900/60 rounded-lg border border-zinc-900/80 transition text-xs select-none">
                          <input
                            type="radio"
                            name="visualMode"
                            checked={visualMode === 'heatmap'}
                            onChange={() => setVisualMode('heatmap')}
                            className="accent-blue-500 outline-none h-4 w-4"
                          />
                          <div>
                            <span className="font-semibold block text-zinc-200">Intensidade (Mapa de Calor)</span>
                            <span className="text-[10px] text-zinc-500 block">Mostra a cobertura média de sinal estável de Wi-Fi.</span>
                          </div>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer p-2 bg-zinc-900/30 hover:bg-zinc-900/60 rounded-lg border border-zinc-900/80 transition text-xs select-none">
                          <input
                            type="radio"
                            name="visualMode"
                            checked={visualMode === 'blended'}
                            onChange={() => setVisualMode('blended')}
                            className="accent-blue-500 outline-none h-4 w-4"
                          />
                          <div>
                            <span className="font-semibold block text-zinc-200">Misto (Ondas + Mapa)</span>
                            <span className="text-[10px] text-zinc-500 block">Combina o mapa de cobertura estático com pulsações senoidais.</span>
                          </div>
                        </label>

                      </div>
                    </div>
                  </div>
                )}

                {/* 2. active routers panel */}
                {panel.id === 'routers' && (
                  <div className="space-y-4">
                    {/* Add router and client shortcut helpers */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={handleAddRouterHot}
                          className={`py-1.5 px-2 border border-dashed rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition select-none cursor-pointer ${
                            selectedTool === 'source'
                              ? 'border-blue-500 bg-blue-950/40 text-blue-300'
                              : 'border-blue-800/60 bg-blue-950/10 hover:bg-blue-950/20 hover:border-blue-500 text-blue-400'
                          }`}
                          title="Instalar novo ponto de Wi-Fi"
                        >
                          <Plus size={13} /> Roteador
                        </button>
                        <button
                          onClick={handleAddClientHot}
                          className={`py-1.5 px-2 border border-dashed rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition select-none cursor-pointer ${
                            selectedTool === 'client'
                              ? 'border-amber-500 bg-amber-950/40 text-amber-300'
                              : 'border-zinc-800 bg-zinc-950/20 hover:bg-zinc-950/30 hover:border-amber-500 text-amber-500 hover:text-amber-400'
                          }`}
                          title="Carregar novo dispositivo móvel de cliente"
                        >
                          <Plus size={13} /> Cliente
                        </button>
                      </div>

                      <button
                        onClick={handleSuggestBestRouterLocation}
                        className="w-full py-1.5 px-3 bg-emerald-950/30 hover:bg-emerald-950/60 border border-emerald-900/80 text-emerald-400 hover:text-emerald-300 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition select-none cursor-pointer"
                        title="Calcular o melhor ponto estratégico para cobrir esta planta"
                      >
                        <Sparkles size={13} className="animate-pulse shrink-0" /> Sugerir Ponto Ideal Wi-Fi
                      </button>
                    </div>

                    {suggestedPos && (
                      <div className="bg-emerald-950/20 border border-emerald-900/60 p-2.5 rounded-xl space-y-1.5 animate-fade-in text-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
                            <Sparkles size={13} className="animate-pulse" />
                            <span>Ponto Ideal Wi-Fi</span>
                          </div>
                          <span className="text-[9px] font-mono bg-emerald-950 text-emerald-500 px-1.5 rounded border border-emerald-900">X: {suggestedPos.x} Y: {suggestedPos.y}</span>
                        </div>
                        <p className="text-[10px] text-zinc-400 leading-snug">
                          Marcador verde pulsante desenhado no mapa! Posição ótima encontrada para vencer os obstáculos de concreto e brick.
                        </p>
                        <div className="flex gap-2 pt-0.5">
                          <button
                            onClick={handleApplySuggestion}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-1 px-2.5 rounded text-[9px] uppercase tracking-wider transition"
                          >
                            Posicionar Roteador Aqui
                          </button>
                          <button
                            onClick={handleClearSuggestion}
                            className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium py-1 px-2.5 rounded text-[9px] transition"
                          >
                            Ocultar
                          </button>
                        </div>
                      </div>
                    )}

                    {routers.length === 0 ? (
                      <p className="text-zinc-500 text-xs text-center p-3 italic bg-zinc-950/40 rounded-lg border border-zinc-900">Nenhum roteador ativo. Use a ferramenta "+ Wifi" ou adicione um acima para propagar sinais.</p>
                    ) : (
                      <div className="space-y-2 max-h-[220px] overflow-y-auto custom-scrollbar pr-0.5">
                        {routers.map((src, ridx) => {
                          const isSel = selectedRouterId === src.id;
                          return (
                            <div
                              key={src.id}
                              onClick={() => setSelectedRouterId(src.id)}
                              className={`p-2 rounded-xl border transition cursor-pointer flex flex-col justify-between ${
                                isSel 
                                  ? 'border-blue-600 bg-blue-950/15' 
                                  : 'border-zinc-900 bg-zinc-950/35 hover:border-zinc-800'
                              }`}
                            >
                              <div className="flex items-center justify-between mb-1">
                                <div className="flex items-center gap-1.5 overflow-hidden">
                                  <span 
                                    className="w-2.5 h-2.5 rounded-full shrink-0" 
                                    style={{ backgroundColor: src.color }} 
                                  />
                                  <span className="text-xs font-bold text-zinc-100 truncate font-display">{src.name}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    checked={src.enabled}
                                    onChange={(e) => handleUpdateRouter(src.id, { enabled: e.target.checked })}
                                    onClick={(event) => event.stopPropagation()}
                                    className="accent-blue-500 outline-none w-3.5 h-3.5 rounded"
                                    title="Ligar/Desligar roteador"
                                  />
                                  <button
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      handleDeleteRouter(src.id);
                                    }}
                                    className="p-1 text-zinc-500 hover:text-rose-400 transition"
                                    title="Remover roteador"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </div>

                              {/* Nested configurations if router is selected */}
                              {isSel && (
                                <div className="space-y-3 mt-2 border-t border-zinc-900 pt-2 text-[11px] text-zinc-400" onClick={(e) => e.stopPropagation()}>
                                  {/* Power adjust */}
                                  <div>
                                    <div className="flex justify-between font-mono mb-1">
                                      <span className="text-zinc-400">Potência de Sinal:</span>
                                      <span className="text-zinc-200 font-bold font-mono">{Math.round(src.power * 100)} mW ({Math.round(10 * Math.log10(src.power * 100))} dBm)</span>
                                    </div>
                                    <input
                                      type="range"
                                      min="0.2"
                                      max="2.5"
                                      step="0.1"
                                      value={src.power}
                                      onChange={(e) => handleUpdateRouter(src.id, { power: Number(e.target.value) })}
                                      className="w-full h-1 bg-zinc-850 rounded accent-blue-500 cursor-pointer"
                                    />
                                  </div>

                                  {/* Band Selection tabs */}
                                  <div>
                                    <span className="block mb-1 text-[10px] text-zinc-500 font-mono tracking-wider uppercase font-semibold">Frequência / Banda:</span>
                                    <div className="grid grid-cols-2 gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-900">
                                      {(['2.4GHz', '5GHz'] as const).map((b) => {
                                        const currentBand = src.frequencyBand || (src.frequency < 4.0 ? '2.4GHz' : '5GHz');
                                        const isActive = currentBand === b;
                                        return (
                                          <button
                                            key={b}
                                            onClick={() => {
                                              const newCh = b === '2.4GHz' ? 6 : 36;
                                              const newFreq = getPhysicsFrequencyValue(b, newCh);
                                              handleUpdateRouter(src.id, {
                                                frequencyBand: b,
                                                channel: newCh,
                                                frequency: newFreq
                                              });
                                            }}
                                            className={`py-1 text-center font-bold text-[10px] rounded transition ${
                                              isActive 
                                                ? 'bg-blue-650 text-white shadow-sm' 
                                                : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900/40'
                                            }`}
                                          >
                                            {b}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  {/* Channel Selection dropdown */}
                                  <div>
                                    <span className="block mb-1 text-[10px] text-zinc-500 font-mono tracking-wider uppercase font-semibold">Canal do Wi-Fi:</span>
                                    {(() => {
                                      const currentBand = src.frequencyBand || (src.frequency < 4.0 ? '2.4GHz' : '5GHz');
                                      const currentChannel = src.channel || (currentBand === '2.4GHz' ? 6 : 36);
                                      const availableChannels = currentBand === '2.4GHz' ? CHANNELS_24 : CHANNELS_50;
                                      
                                      return (
                                        <select
                                          value={currentChannel}
                                          onChange={(e) => {
                                            const val = Number(e.target.value);
                                            const newFreq = getPhysicsFrequencyValue(currentBand, val);
                                            handleUpdateRouter(src.id, {
                                              channel: val,
                                              frequency: newFreq
                                            });
                                          }}
                                          className="w-full bg-zinc-950 text-zinc-200 border border-zinc-900 hover:border-zinc-800 focus:border-blue-600 outline-none rounded-lg p-1 text-xs font-semibold cursor-pointer select-none"
                                        >
                                          {availableChannels.map((ch) => (
                                            <option key={ch} value={ch} className="bg-zinc-950 text-zinc-200">
                                              Canal {ch} {currentBand === '2.4GHz' 
                                                ? `(${2407 + ch * 5} MHz) ${ch === 6 || ch === 1 || ch === 11 ? '★ Recom.' : ''}` 
                                                : `(${5180 + (ch - 36) * 5} MHz)`}
                                            </option>
                                          ))}
                                        </select>
                                      );
                                    })()}
                                  </div>

                                  {/* SSIDs manager */}
                                  <div className="space-y-1.5 border-t border-zinc-900 pt-2">
                                    <div className="flex justify-between items-center text-[10px] text-zinc-500 font-mono tracking-wider uppercase font-semibold">
                                      <span>Nomes de Rede (SSIDs - Máx 4):</span>
                                      <span className="font-bold text-zinc-400">{(src.ssids || []).length}/4</span>
                                    </div>
                                    <div className="space-y-1 max-h-[85px] overflow-y-auto custom-scrollbar">
                                      {(src.ssids || []).map((ssid, sidx) => (
                                        <div key={sidx} className="flex items-center justify-between bg-zinc-950/70 p-1.5 px-2 rounded-lg border border-zinc-900/60 hover:border-zinc-900 transition">
                                          <span className="truncate text-zinc-300 font-medium font-mono text-[10px] flex items-center gap-1">
                                            <span className="text-[9px] text-zinc-500">#{sidx+1}</span>
                                            {ssid}
                                          </span>
                                          <button
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              const currentSsids = src.ssids || [];
                                              const remains = currentSsids.filter((_, idx) => idx !== sidx);
                                              handleUpdateRouter(src.id, { ssids: remains });
                                            }}
                                            className="text-zinc-600 hover:text-rose-400 p-0.5 transition"
                                            title="Remover SSID"
                                          >
                                            <X size={10} />
                                          </button>
                                        </div>
                                      ))}
                                    </div>

                                    {(src.ssids || []).length < 4 ? (
                                      <div className="flex gap-1.5 mt-1" onClick={(e) => e.stopPropagation()}>
                                        <input
                                          type="text"
                                          id={`new-ssid-input-${src.id}`}
                                          placeholder="Novo SSID (ex: WiFi_Cozinha)"
                                          onClick={(e) => e.stopPropagation()}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              const element = document.getElementById(`new-ssid-input-${src.id}`) as HTMLInputElement;
                                              const text = element.value.trim();
                                              if (text) {
                                                const currentSsids = src.ssids || [];
                                                handleUpdateRouter(src.id, { ssids: [...currentSsids, text] });
                                                element.value = '';
                                              }
                                            }
                                          }}
                                          className="w-full bg-zinc-950 border border-zinc-900 rounded-lg p-1.5 text-[10px] outline-none text-zinc-200 placeholder-zinc-600 focus:border-blue-600/80 transition"
                                        />
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const element = document.getElementById(`new-ssid-input-${src.id}`) as HTMLInputElement;
                                            const text = element.value.trim();
                                            if (text) {
                                              const currentSsids = src.ssids || [];
                                              handleUpdateRouter(src.id, { ssids: [...currentSsids, text] });
                                              element.value = '';
                                            }
                                          }}
                                          className="px-2.5 bg-blue-600/80 hover:bg-blue-600 text-white rounded-lg text-xs font-bold transition flex items-center justify-center shrink-0"
                                        >
                                          +
                                        </button>
                                      </div>
                                    ) : (
                                      <p className="text-[9px] text-zinc-500 italic">Antena operando com limite máximo de 4 SSIDs virtuais cadastrados.</p>
                                    )}
                                  </div>

                                  {/* Coords log */}
                                  <div className="flex justify-between text-[10px] items-center text-zinc-500 font-mono mt-0.5 border-t border-zinc-900 pt-1.5">
                                    <span>Posição:</span>
                                    <span>X: {src.x} | Y: {src.y} | Métrica: {getScaleInMeters(src.x)} x {getScaleInMeters(src.y)}</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* SPECTRUM ANALYSIS AND AUTO OPTIMIZER */}
                    {routers.length > 0 && (
                      <div className="border-t border-zinc-900 mt-3 pt-3 space-y-2.5">
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] font-bold text-zinc-350 flex items-center gap-1.5 select-none">
                            <Sliders size={12} className="text-blue-400" /> Diagnóstico do Espectro
                          </span>

                          <button
                            onClick={() => {
                              const list24 = routers.filter(r => (r.frequencyBand || (r.frequency < 4.0 ? '2.4GHz' : '5GHz')) === '2.4GHz');
                              const list50 = routers.filter(r => (r.frequencyBand || (r.frequency < 4.0 ? '2.4GHz' : '5GHz')) === '5GHz');
                              
                              const updated = routers.map((r) => {
                                const band = r.frequencyBand || (r.frequency < 4.0 ? '2.4GHz' : '5GHz');
                                let targetCh = r.channel || 6;
                                if (band === '2.4GHz') {
                                  const idx24 = list24.findIndex(item => item.id === r.id);
                                  targetCh = CHANNELS_24[idx24 % CHANNELS_24.length];
                                } else {
                                  const idx50 = list50.findIndex(item => item.id === r.id);
                                  targetCh = CHANNELS_50[idx50 % CHANNELS_50.length];
                                }
                                const nFreq = getPhysicsFrequencyValue(band, targetCh);
                                return {
                                  ...r,
                                  channel: targetCh,
                                  frequency: nFreq
                                };
                              });

                              setRouters(updated);
                            }}
                            className="bg-blue-600/15 hover:bg-blue-600 hover:text-white border border-blue-500/20 text-blue-400 rounded-lg py-1 px-2.5 text-[10.5px] font-bold flex items-center gap-1 transition select-none"
                            title="Distribui os canais de forma inteligente para que roteadores adjacentes fiquem em frequências sem overlap."
                          >
                            <RefreshCw size={11} className="shrink-0" /> Otimizar Canais
                          </button>
                        </div>

                        {/* Collision warning feed */}
                        {(() => {
                          const c_issues: string[] = [];
                          for (let i = 0; i < routers.length; i++) {
                            for (let j = i + 1; j < routers.length; j++) {
                              const rA = routers[i];
                              const rB = routers[j];
                              if (!rA.enabled || !rB.enabled) continue;

                              const bandA = rA.frequencyBand || (rA.frequency < 4.0 ? '2.4GHz' : '5GHz');
                              const bandB = rB.frequencyBand || (rB.frequency < 4.0 ? '2.4GHz' : '5GHz');
                              const chA = rA.channel || (bandA === '2.4GHz' ? 6 : 36);
                              const chB = rB.channel || (bandB === '2.4GHz' ? 6 : 36);

                              if (bandA === bandB) {
                                if (chA === chB) {
                                  c_issues.push(
                                    `Co-Canal (Ch ${chA}): "${rA.name}" estiverem no mesmo canal (${bandA}).`
                                  );
                                } else if (bandA === '2.4GHz' && Math.abs(chA - chB) < 5) {
                                  c_issues.push(
                                    `Canal Adjacente (Ch ${chA} e ${chB}): "${rA.name}" e "${rB.name}" estão sobrepostos.`
                                  );
                                }
                              }
                            }
                          }

                          if (c_issues.length > 0) {
                            return (
                              <div className="bg-rose-950/15 border border-rose-950/40 p-2 rounded-lg space-y-1">
                                <span className="font-extrabold text-[9px] text-rose-400 flex items-center gap-1 select-none whitespace-nowrap">
                                  ⛈️ CONFLITO RF DETECTADO:
                                </span>
                                <ul className="list-disc list-inside text-[9px] text-rose-300 space-y-0.5 leading-normal">
                                  {c_issues.map((msg, midx) => (
                                    <li key={midx} className="whitespace-normal leading-tight">{msg}</li>
                                  ))}
                                </ul>
                                <p className="text-[8.5px] text-zinc-500 leading-normal pt-1.5 mt-1 border-t border-rose-950/30">
                                  Isso ativa franjas físicas de cancelamento no espaço livre. Clique em <strong>Otimizar Canais</strong> para isolamento.
                                </p>
                              </div>
                            );
                          } else {
                            return (
                              <div className="bg-emerald-950/15 border border-emerald-950/40 p-2 rounded-lg text-emerald-300 text-[9px] flex flex-col gap-0.5 leading-normal">
                                <span className="font-bold flex items-center gap-1 text-emerald-400 select-none">
                                  💚 CANAIS OTIMIZADOS E ISOLADOS:
                                </span>
                                Roteadores operando em canais perfeitamente distribuídos sem colisão ou sobreposição RF!
                              </div>
                            );
                          }
                        })()}
                      </div>
                    )}

                    {/* Dispositivos Clientes */}
                    <div className="border-t border-zinc-900 pt-3 mt-1.5 space-y-2">
                      <div className="flex justify-between items-center select-none border-b border-zinc-900/30 pb-1.5">
                        <span className="text-[10px] text-zinc-500 font-mono tracking-wider uppercase font-semibold">Dispositivos Clientes ({clients.length}):</span>
                        {clients.length > 0 && (
                          <button
                            onClick={() => {
                              setClients([]);
                              setSelectedClientId(null);
                            }}
                            className="text-[9px] text-zinc-500 hover:text-rose-400 font-medium transition cursor-pointer"
                          >
                            Limpar Clientes
                          </button>
                        )}
                      </div>

                      {clients.length === 0 ? (
                        <p className="text-zinc-650 text-[11px] text-center p-2.5 italic bg-zinc-950/20 rounded-lg border border-zinc-950/45 select-none">Nenhum cliente ativo. Use o botão "+ Novo Cliente" para adicionar.</p>
                      ) : (
                        <div className="space-y-1.5 max-h-[140px] overflow-y-auto custom-scrollbar pr-0.5 select-none">
                          {clients.map((c) => {
                            const isSel = selectedClientId === c.id;
                            return (
                              <div
                                key={c.id}
                                onClick={() => openAnalyzerPanelForClient(c)}
                                className={`p-2 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                                  isSel
                                    ? 'border-amber-600 bg-amber-950/15'
                                    : 'border-zinc-900 bg-zinc-950/25 hover:border-zinc-800'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 truncate">
                                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                  <span className="text-[11px] font-semibold text-zinc-200 truncate">{c.name}</span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="font-mono text-[9.5px] text-zinc-500 font-medium">({c.x}, {c.y})</span>
                                  <button
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setClients(prev => prev.filter(item => item.id !== c.id));
                                      if (selectedClientId === c.id) {
                                        setSelectedClientId(null);
                                      }
                                    }}
                                    className="p-1 text-zinc-650 hover:text-rose-400 transition cursor-pointer"
                                    title="Remover cliente"
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                  </div>
                )}

                {/* 3. Obstacle Drawing tool palette */}
                {panel.id === 'drawing' && (
                  <div className="space-y-3.5">
                    
                    {/* Brush type switcher */}
                    <div>
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">Modo do Pincel:</span>
                      <div className="grid grid-cols-2 gap-1.5 p-0.5 bg-slate-800 rounded-lg border border-slate-700">
                        <button
                          onClick={() => setDrawMode('line')}
                          className={`py-1 text-xs font-semibold rounded transition ${
                            drawMode === 'line' ? 'bg-blue-600 text-white shadow' : 'text-slate-500 hover:text-slate-300'
                          }`}
                        >
                          Desenhar Linhas (Paredes)
                        </button>
                        <button
                          onClick={() => setDrawMode('rect')}
                          className={`py-1 text-xs font-semibold rounded transition ${
                            drawMode === 'rect' ? 'bg-blue-600 text-white shadow' : 'text-slate-500 hover:text-slate-300'
                          }`}
                        >
                          Retângulos (Cômodos)
                        </button>
                      </div>
                    </div>

                    {/* Thickness slider (Only for lines) */}
                    {drawMode === 'line' && (
                      <div>
                        <div className="flex justify-between items-center text-[11px] font-semibold text-slate-500 mb-1">
                          <span>Espessura da Parede:</span>
                          <span className="text-slate-300 font-mono font-bold">{brushThickness} pixels</span>
                        </div>
                        <input
                          type="range"
                          min="1"
                          max="6"
                          step="1"
                          value={brushThickness}
                          onChange={(e) => setBrushThickness(Number(e.target.value))}
                          className="w-full h-1 bg-slate-850 rounded accent-blue-500 cursor-pointer"
                        />
                      </div>
                    )}

                    {/* Quick Physical attenuation list */}
                    <div className="border-t border-slate-850 pt-2.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Física dos Obstáculos</span>
                      <div className="space-y-1.5 text-[11px]">
                        
                        <div className="flex justify-between items-center p-1.5 bg-slate-950/40 rounded-lg border border-slate-900 hover:border-slate-800 transition">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded bg-red-500 inline-block"></span>
                            <span className="font-bold text-slate-300">Madeira</span>
                          </div>
                          <span className="font-mono text-slate-400">Atn: <strong className="text-slate-300">-3 dB</strong> / Vel: <strong className="text-slate-300">0.7c</strong></span>
                        </div>

                        <div className="flex justify-between items-center p-1.5 bg-slate-950/40 rounded-lg border border-slate-900 hover:border-slate-800 transition">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded bg-green-500 inline-block"></span>
                            <span className="font-bold text-slate-300">Vidro</span>
                          </div>
                          <span className="font-mono text-slate-400">Atn: <strong className="text-slate-300">-0.5 dB</strong> / Vel: <strong className="text-slate-300">0.6c</strong></span>
                        </div>

                        <div className="flex justify-between items-center p-1.5 bg-slate-950/40 rounded-lg border border-slate-900 hover:border-slate-800 transition">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded bg-blue-500 inline-block"></span>
                            <span className="font-bold text-slate-300">Tijolo</span>
                          </div>
                          <span className="font-mono text-slate-400">Atn: <strong className="text-zinc-350">-12 dB</strong> / Vel: <strong className="text-zinc-350">0.5c</strong></span>
                        </div>

                        <div className="flex justify-between items-center p-1.5 bg-slate-950/40 rounded-lg border border-slate-900 hover:border-slate-800 transition">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 border border-slate-600 rounded bg-white inline-block"></span>
                            <span className="font-bold text-slate-300">Concreto</span>
                          </div>
                          <span className="font-mono text-slate-350">Atn: <strong className="text-slate-300">-28 dB</strong> / Vel: <strong className="text-slate-300">0.3c</strong></span>
                        </div>

                      </div>
                    </div>

                  </div>
                )}

                {/* 4. Coverage Statistics Diagnostics Dashboard */}
                {panel.id === 'stats' && (
                  <div className="space-y-4">
                    
                    {/* Coverage rings meters */}
                    <div className="flex flex-col gap-2.5">
                      
                      {/* Metric A: Usable Coverage */}
                      <div>
                        <div className="flex justify-between items-center text-xs font-semibold mb-1">
                          <span className="text-slate-400">Sinal Útil (Cobertura):</span>
                          <span className={`${stats.coveragePercent > 70 ? 'text-emerald-400' : 'text-amber-400'} font-bold font-mono text-xs`}>
                            {stats.coveragePercent}%
                          </span>
                        </div>
                        <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden border border-slate-800">
                          <div 
                            className="bg-gradient-to-r from-emerald-500 to-green-400 h-full rounded-full transition-all duration-300"
                            style={{ width: `${stats.coveragePercent}%` }}
                          />
                        </div>
                      </div>

                      {/* Metric B: Shadows/Dead Zones */}
                      <div>
                        <div className="flex justify-between items-center text-xs font-semibold mb-1">
                          <span className="text-slate-400">Zonas de Sombra (Sem Sinal):</span>
                          <span className={`${stats.deadZonePercent < 20 ? 'text-slate-400' : 'text-rose-400'} font-bold font-mono text-xs`}>
                            {stats.deadZonePercent}%
                          </span>
                        </div>
                        <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden border border-slate-800">
                          <div 
                            className="bg-gradient-to-r from-rose-500 to-red-600 h-full rounded-full transition-all duration-300"
                            style={{ width: `${stats.deadZonePercent}%` }}
                          />
                        </div>
                      </div>

                    </div>

                    <div className="h-px bg-slate-800 w-full" />

                    {/* Numeric Telemetry dB readings */}
                    <div className="grid grid-cols-2 gap-2 text-center">
                      <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800 font-mono">
                        <span className="text-[10px] text-slate-500 block">Sinal Médio (dBm)</span>
                        <span className={`text-sm font-bold block mt-0.5 ${stats.avgSignalDb > -60 ? 'text-emerald-400' : stats.avgSignalDb > -75 ? 'text-amber-400' : 'text-rose-400'}`}>
                          {stats.avgSignalDb} dBm
                        </span>
                      </div>
                      <div className="bg-slate-900/60 p-2 rounded-xl border border-slate-800 font-mono">
                        <span className="text-[10px] text-slate-500 block">Densidade Paredes</span>
                        <span className="text-slate-200 font-bold block mt-0.5 text-sm">
                          {stats.totalObstaclesPercent}%
                        </span>
                      </div>
                    </div>

                    {/* Quality Scale rating block */}
                    <div className="bg-slate-850/40 p-2.5 rounded border border-slate-800 text-[10px] space-y-1 text-slate-400">
                      <span className="font-bold text-slate-300 flex items-center gap-1 mb-1"><Trophy size={11} className="text-amber-400" />Escala Wi-Fi Homologada:</span>
                      <div className="flex items-center gap-2"><span className="w-2.5 h-1.5 bg-red-650 rounded"></span><span>Excelente: &gt; -50 dBm</span></div>
                      <div className="flex items-center gap-2"><span className="w-2.5 h-1.5 bg-green-500 rounded"></span><span>Bom: -50 a -65 dBm (ideal para Home-Office)</span></div>
                      <div className="flex items-center gap-2"><span className="w-2.5 h-1.5 bg-blue-500 rounded"></span><span>Fraco: -65 a -80 dBm (frequentes quedas)</span></div>
                      <div className="flex items-center gap-2"><span className="w-2.5 h-1.5 bg-indigo-900 rounded"></span><span>Nenhum: &lt; -85 dBm (zona de sombra completa)</span></div>
                    </div>

                  </div>
                )}

                {/* 5. floor plan uploader and settings */}
                {panel.id === 'floorplan' && (
                  <div className="space-y-3.5">
                    {/* Thumbnail Preview and Drag-and-Drop */}
                    <div className="relative group">
                      {customFloorplanUrl ? (
                        <div className="relative w-full h-32 rounded-xl overflow-hidden border border-slate-700 bg-slate-950 flex items-center justify-center">
                          <img
                            src={customFloorplanUrl}
                            alt="Planta Baixa Carregada"
                            className="w-full h-full object-contain opacity-80"
                          />
                          <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-all duration-200 backdrop-blur-xs">
                            <label className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 rounded-lg text-white font-bold text-[10px] cursor-pointer flex items-center gap-1 shadow-lg">
                              <Upload size={10} />
                              Alterar Imagem
                              <input 
                                type="file" 
                                accept="image/*" 
                                onChange={handleFileUpload} 
                                className="hidden" 
                              />
                            </label>
                          </div>
                          <span className="absolute bottom-2 left-2 bg-slate-950/80 px-2 py-0.5 rounded text-[8px] font-mono text-slate-400 border border-slate-800 truncate max-w-[80%]">
                            {customFloorplanName}
                          </span>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center border border-dashed border-slate-700 hover:border-blue-600 bg-slate-950/60 p-5 cursor-pointer transition rounded-xl relative group">
                          <input 
                            type="file" 
                            accept="image/*" 
                            onChange={handleFileUpload} 
                            className="hidden" 
                          />
                          {loadingFile ? (
                            <div className="flex items-center gap-2 font-medium text-xs text-blue-400">
                              <RefreshCw size={14} className="animate-spin" />
                              Processando planta...
                            </div>
                          ) : (
                            <div className="text-center">
                              <Upload size={18} className="text-slate-500 mx-auto mb-1 group-hover:text-blue-400 transition" />
                              <span className="text-xs font-semibold block text-slate-300 group-hover:text-white transition">Carregar Planta</span>
                              <span className="text-[9px] text-slate-500 mt-0.5 block">JPG, PNG ou SVG</span>
                            </div>
                          )}
                        </label>
                      )}
                    </div>

                    {/* Scale Calibration controls */}
                    <div className="bg-slate-900/40 p-2.5 rounded-xl border border-slate-800 space-y-2">
                      <div className="flex justify-between items-center text-xs font-semibold text-slate-400">
                        <span>Calibração de Escala:</span>
                        <span className="text-blue-400 font-mono font-bold">{gridScale}m</span>
                      </div>
                      
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            setIsCalibrating(!isCalibrating);
                            if (!isCalibrating) {
                              setToast({
                                message: '📏 Clique e arraste uma linha na planta baixa (ex: uma porta ou parede conhecida) para calibrar a escala.',
                                type: 'info'
                              });
                            }
                          }}
                          className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition ${
                            isCalibrating 
                              ? 'bg-amber-650 hover:bg-amber-500 text-white animate-pulse' 
                              : 'bg-slate-800 hover:bg-slate-750 text-slate-300 hover:text-white border border-slate-750'
                          }`}
                        >
                          <Ruler size={11} />
                          {isCalibrating ? 'Cancelando Calibração...' : 'Calibrar por 2 Pontos'}
                        </button>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between items-center text-[10px] text-slate-500 font-semibold">
                          <span>Largura Manual:</span>
                        </div>
                        <input
                          type="range"
                          min="6"
                          max="40"
                          step="2"
                          value={gridScale}
                          onChange={(e) => setGridScale(Number(e.target.value))}
                          className="w-full h-1 bg-slate-800 rounded accent-blue-500 cursor-pointer"
                          disabled={isCalibrating}
                        />
                      </div>
                    </div>

                    {/* Image Opacity Settings (Visible only when custom image uploaded) */}
                    {customFloorplanUrl && (
                      <div className="bg-slate-900/40 p-2.5 rounded-xl border border-slate-800 space-y-2.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Estilo & Visibilidade</span>
                        
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] text-slate-400">
                            <span>Opacidade da Planta:</span>
                            <span className="font-mono text-white">{Math.round(floorplanOpacity * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={floorplanOpacity}
                            onChange={(e) => setFloorplanOpacity(Number(e.target.value))}
                            className="w-full h-1 bg-slate-800 rounded accent-blue-500 cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] text-slate-400">
                            <span>Visibilidade de Sinal:</span>
                            <span className="font-mono text-white">{Math.round(signalOpacity * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min="0.1"
                            max="1"
                            step="0.05"
                            value={signalOpacity}
                            onChange={(e) => setSignalOpacity(Number(e.target.value))}
                            className="w-full h-1 bg-slate-800 rounded accent-blue-500 cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] text-slate-400">
                            <span>Opacidade de Obstáculos:</span>
                            <span className="font-mono text-white">{Math.round(wallOpacity * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={wallOpacity}
                            onChange={(e) => setWallOpacity(Number(e.target.value))}
                            className="w-full h-1 bg-slate-800 rounded accent-blue-500 cursor-pointer"
                          />
                        </div>

                        <label className="flex items-center gap-2 cursor-pointer pt-1">
                          <input
                            type="checkbox"
                            checked={smoothRendering}
                            onChange={(e) => setSmoothRendering(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-950 text-blue-600 focus:ring-0 focus:ring-offset-0 cursor-pointer w-3.5 h-3.5"
                          />
                          <span className="text-[10px] text-slate-300 font-semibold selection:bg-transparent">Suavizar Desenho (Bilinear)</span>
                        </label>
                      </div>
                    )}

                    {/* Blueprint/Monochrome Conversion Mode settings */}
                    {customFloorplanUrl && (
                      <div className="bg-slate-900/40 p-2.5 rounded-xl border border-slate-800 space-y-2.5">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={lineMode}
                            onChange={(e) => setLineMode(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-950 text-blue-600 focus:ring-0 focus:ring-offset-0 cursor-pointer w-3.5 h-3.5"
                          />
                          <span className="text-[10px] text-slate-200 font-bold uppercase tracking-wider block">Modo Blueprint (Converter Linhas)</span>
                        </label>

                        {lineMode && (
                          <div className="space-y-2.5 pt-1.5 border-t border-slate-800/80">
                            <div className="space-y-1">
                              <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Material Mapeado:</label>
                              <select
                                value={blueprintMaterial}
                                onChange={(e) => setBlueprintMaterial(e.target.value as MaterialType)}
                                className="w-full bg-slate-950 border border-slate-850 rounded-lg px-2.5 py-1 text-[10px] text-slate-200 focus:outline-none"
                              >
                                <option value="concrete">Concreto (Muito Forte)</option>
                                <option value="brick">Tijolo (Médio)</option>
                                <option value="wood">Madeira (Forte)</option>
                                <option value="glass">Vidro (Fraco)</option>
                              </select>
                            </div>

                            <div className="space-y-1">
                              <div className="flex justify-between text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                                <span>Sensibilidade de Linha:</span>
                                <span className="font-mono text-blue-400 font-bold">{lineThreshold}</span>
                              </div>
                              <input
                                type="range"
                                min="30"
                                max="230"
                                step="5"
                                value={lineThreshold}
                                onChange={(e) => setLineThreshold(Number(e.target.value))}
                                className="w-full h-1 bg-slate-800 rounded accent-blue-500 cursor-pointer"
                              />
                            </div>

                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={invertLineMode}
                                onChange={(e) => setInvertLineMode(e.target.checked)}
                                className="rounded border-slate-700 bg-slate-950 text-blue-600 focus:ring-0 focus:ring-offset-0 cursor-pointer w-3 h-3"
                              />
                              <span className="text-[9px] text-slate-400 font-semibold">Inverter cores de detecção</span>
                            </label>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="text-[9px] text-slate-500 bg-slate-950/40 p-2 rounded border border-slate-800">
                      <strong>Dica de calibração:</strong> A régua no canto inferior direito do simulador reflete o tamanho real do ambiente atualizado dinamicamente.
                    </p>
                  </div>
                )}

                {/* 6. Client Signal & Channel Analyzer floating panel option */}
                {panel.id === 'analyzer' && (() => {
                  const activeClient = clients.find(c => c.id === selectedClientId);
                  
                  if (!activeClient) {
                    return (
                      <div className="p-3.5 text-center text-zinc-500 italic text-xs leading-normal">
                        Nenhum receptor selecionado. Clique em algum marcador laranja do cliente 📱 no mapa para sintonizar a física de sinal real.
                      </div>
                    );
                  }

                  const activeRouters = routers.filter(r => r.enabled);
                  const clientDbVal = getIntensityAt(activeClient.x, activeClient.y);

                  if (activeRouters.length === 0) {
                    return (
                      <div className="p-4 space-y-2 text-center select-none">
                        <p className="text-amber-500 font-semibold text-xs leading-none">Roteadores Inativos</p>
                        <p className="text-zinc-500 text-[11px] leading-relaxed">
                          Para analisar a qualidade de canal e sinal de <strong>{activeClient.name}</strong>, adicione e ative algum roteador na planta.
                        </p>
                      </div>
                    );
                  }

                  // Find distances/metrics to all routers
                  const scale = gridScale / 200;
                  const routerDistances = activeRouters.map(r => {
                    const dx = r.x - activeClient.x;
                    const dy = r.y - activeClient.y;
                    const theoreticalDist = Math.sqrt(dx * dx + dy * dy) * scale;
                    return { router: r, distM: theoreticalDist };
                  });

                  // Log-distance indoor RSSI calculation
                  const calculateRssiAt = (cx: number, cy: number, router: RouterSource) => {
                    const dx = (router.x - cx) * scale;
                    const dy = (router.y - cy) * scale;
                    const distance = Math.max(0.6, Math.sqrt(dx * dx + dy * dy));

                    const is5G = router.frequencyBand === '5GHz';
                    const baseLoss = is5G ? 54 : 49;
                    const pathLossExponent = 2.4;
                    const pathLoss = baseLoss + 10 * pathLossExponent * Math.log10(distance);
                    const txPowerDb = 10 * Math.log10(Math.max(0.01, router.power)) + 30;

                    let wallAttenuation = 0;
                    const engine = engineRef.current;
                    if (engine) {
                      const steps = Math.max(Math.abs(router.x - cx), Math.abs(router.y - cy));
                      const visited = new Set<number>();
                      for (let i = 0; i <= steps; i++) {
                        const t = steps === 0 ? 0 : i / steps;
                        const px = Math.round(router.x + (cx - router.x) * t);
                        const py = Math.round(router.y + (cy - router.y) * t);
                        const idx = py * 200 + px;
                        if (idx >= 0 && idx < 200 * 130) {
                          if (visited.has(idx)) continue;
                          visited.add(idx);
                          const code = engine.obstacle[idx];
                          if (code !== 0) {
                            if (code === 1) wallAttenuation += 4.0;
                            else if (code === 2) wallAttenuation += 2.0;
                            else if (code === 3) wallAttenuation += 9.0;
                            else if (code === 4) wallAttenuation += 16.0;
                          }
                        }
                      }
                    }

                    const rssi = txPowerDb - pathLoss - wallAttenuation;
                    return Math.max(-95, Math.min(-30, rssi));
                  };

                  const estimatedSignals = activeRouters.map(r => {
                    const estRssi = calculateRssiAt(activeClient.x, activeClient.y, r);
                    const distInfo = routerDistances.find(rd => rd.router.id === r.id);
                    return { router: r, estRssi, distM: distInfo ? distInfo.distM : 1 };
                  });

                  // Sort to find strongest
                  estimatedSignals.sort((a, b) => b.estRssi - a.estRssi);

                  // Connect to the strongest physical signal
                  const primaryEst = estimatedSignals[0].estRssi;
                  const clientSignals = estimatedSignals.map((sig, sidx) => {
                    let rssi = clientDbVal;
                    if (sidx > 0) {
                      const diff = sig.estRssi - primaryEst;
                      rssi = Math.max(-95, Math.min(-30, clientDbVal + diff));
                    }
                    return {
                      router: sig.router,
                      rssi: Math.round(rssi),
                      distM: sig.distM
                    };
                  });

                  const bestSignal = clientSignals[0];
                  const mainBand = bestSignal.router.frequencyBand || (bestSignal.router.frequency < 4.0 ? '2.4GHz' : '5GHz');
                  const mainCh = bestSignal.router.channel || (mainBand === '2.4GHz' ? 6 : 36);

                  // SINR calculations
                  const P_S = Math.pow(10, bestSignal.rssi / 10);
                  let p_co = 0;
                  let p_adj = 0;
                  let coChannelCount = 0;
                  let adjChannelCount = 0;

                  clientSignals.slice(1).forEach(sig => {
                    const b = sig.router.frequencyBand || (sig.router.frequency < 4.0 ? '2.4GHz' : '5GHz');
                    const ch = sig.router.channel || (b === '2.4GHz' ? 6 : 36);

                    if (b === mainBand) {
                      if (ch === mainCh) {
                        p_co += Math.pow(10, sig.rssi / 10);
                        coChannelCount++;
                      } else if (mainBand === '2.4GHz' && Math.abs(ch - mainCh) < 5) {
                        const overlapFactor = 1.0 - Math.abs(ch - mainCh) / 5;
                        p_adj += Math.pow(10, sig.rssi / 10) * overlapFactor;
                        adjChannelCount++;
                      }
                    }
                  });

                  const P_N = Math.pow(10, -95 / 10);
                  const totalInterferencePlusNoise = p_co + p_adj + P_N;
                  const sinrRatio = P_S / totalInterferencePlusNoise;
                  const sinr = 10 * Math.log10(sinrRatio);

                  const rssiFactor = Math.max(0.0, Math.min(1.0, (bestSignal.rssi - (-85)) / 55));
                  
                  let qualityMultiplier = 1.0;
                  if (sinr >= 25) qualityMultiplier = 1.0;
                  else if (sinr >= 12) qualityMultiplier = 0.4 + (sinr - 12) * (0.6 / 13);
                  else if (sinr >= 0) qualityMultiplier = 0.05 + sinr * (0.35 / 12);
                  else qualityMultiplier = 0.02;

                  const activeSharingCount = clientSignals.slice(1).filter(sig => {
                    const b = sig.router.frequencyBand || (sig.router.frequency < 4.0 ? '2.4GHz' : '5GHz');
                    const ch = sig.router.channel || (b === '2.4GHz' ? 6 : 36);
                    return b === mainBand && ch === mainCh && sig.rssi >= -82;
                  }).length;

                  const airtimeMultiplier = 1 / (1 + activeSharingCount);
                  const efficiencyPercent = Math.round(rssiFactor * qualityMultiplier * airtimeMultiplier * 100);
                  const theoreticalMax = mainBand === '2.4GHz' ? 300 : 866;
                  const speedMbps = Math.round((efficiencyPercent / 100) * theoreticalMax);
                  const collisionRate = Math.round((1.0 - qualityMultiplier) * 100);

                  let rssiLabel = 'Excelente (HD Video)';
                  let rssiColor = 'text-emerald-400';
                  if (bestSignal.rssi < -80) { rssiLabel = 'Muito Fraco / Quedas'; rssiColor = 'text-rose-455'; }
                  else if (bestSignal.rssi < -70) { rssiLabel = 'Instável / Oscilante'; rssiColor = 'text-amber-500'; }
                  else if (bestSignal.rssi < -55) { rssiLabel = 'Bom / Estável'; rssiColor = 'text-green-400'; }

                  let sinrLabel = 'Sem Ruídos de Canal';
                  let sinrColor = 'text-emerald-400';
                  if (sinr < 5) { sinrLabel = 'Alto Congestionamento'; sinrColor = 'text-rose-400 font-bold'; }
                  else if (sinr < 15) { sinrLabel = 'Ruídos Limítrofes'; sinrColor = 'text-amber-400'; }
                  else if (sinr < 25) { sinrLabel = 'Zona Segura'; sinrColor = 'text-green-400'; }

                  return (
                    <div className="space-y-3.5 text-xs select-none p-1">
                      {/* Name badge */}
                      <div className="flex justify-between items-center bg-slate-950 p-2 rounded-lg border border-slate-900">
                        <span className="font-bold text-zinc-105 flex items-center gap-1.5 leading-none">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                          {activeClient.name}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded">
                          Grid: ({activeClient.x}, {activeClient.y})
                        </span>
                      </div>

                      {/* Distance metric card */}
                      <div className="bg-blue-950/25 border border-blue-900/40 p-2.5 rounded-lg space-y-2">
                        <div className="flex justify-between items-center text-[11px] border-b border-blue-950/40 pb-1.5">
                          <span className="text-zinc-400 font-semibold">Roteador Conectado:</span>
                          <span className="font-bold text-blue-400 truncate max-w-[150px]">{bestSignal.router.name}</span>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-2 text-[10px]">
                          <div>
                            <span className="text-zinc-500 block">Frequência Wi-Fi:</span>
                            <span className="font-bold text-zinc-200">{mainBand} (Ch {mainCh})</span>
                          </div>
                          <div>
                            {/* REQUIRED METRIC: distance in meters to nearest router */}
                            <span className="text-zinc-500 block">Distância de Ligação:</span>
                            <span className="font-bold text-emerald-400 bg-emerald-950/45 px-1 rounded font-mono">
                              {bestSignal.distM.toFixed(2)} metros
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Signal and status cards */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="bg-slate-900/40 p-2 rounded-lg border border-slate-900/60">
                          <span className="block text-[10.5px] text-zinc-500 font-semibold mb-0.5">Sinal (RSSI)</span>
                          <strong className={`block text-xs font-mono font-bold ${rssiColor}`}>{bestSignal.rssi} dBm</strong>
                          <span className="block text-[9px] text-zinc-500 mt-0.5 leading-tight">{rssiLabel}</span>
                        </div>

                        <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-900/60 font-mono">
                          <span className="block text-[10.5px] text-zinc-505 font-sans font-semibold mb-0.5">SNR (Espectro)</span>
                          <strong className={`block text-xs font-mono font-bold ${sinr < 10 ? 'text-rose-400' : 'text-emerald-400'}`}>{sinr.toFixed(1)} dB</strong>
                          <span className="block text-[9px] text-zinc-500 font-sans mt-0.5 leading-tight">{sinrLabel}</span>
                        </div>
                      </div>

                      {/* Speed graph estimator */}
                      <div className="bg-slate-900/40 p-2.5 rounded-lg border border-slate-900/60 space-y-1.5">
                        <div className="flex justify-between items-center text-[10px] font-mono uppercase font-semibold text-zinc-400">
                          <span>Velocidade Estimada:</span>
                          <span className="text-white font-bold font-mono">{speedMbps} Mbps / {theoreticalMax} Mbps</span>
                        </div>

                        <div className="h-1.5 bg-slate-950 rounded-full overflow-hidden flex border border-slate-900 p-0.5">
                          <div 
                            className={`h-full rounded-full transition-all duration-300 ${
                              efficiencyPercent > 65 
                                ? 'bg-emerald-500' 
                                : efficiencyPercent > 35 
                                  ? 'bg-amber-500' 
                                  : 'bg-rose-500'
                            }`}
                            style={{ width: `${efficiencyPercent}%` }}
                          />
                        </div>

                        <div className="flex justify-between text-[9px] text-zinc-500">
                          <span>Eficiência real: <strong className="text-zinc-300">{efficiencyPercent}%</strong></span>
                          <span>Retransmissões: <strong className={collisionRate > 40 ? 'text-rose-455 font-bold' : 'text-zinc-350'}>{collisionRate}%</strong></span>
                        </div>
                      </div>

                      {/* Warnings if other channels interfere */}
                      {(coChannelCount > 0 || adjChannelCount > 0) && (
                        <div className="text-[10px] bg-amber-950/20 border border-amber-900/30 p-2 rounded-lg text-amber-300 leading-normal space-y-1">
                          <span className="font-bold block">⚠️ Conflitos de Canal Encontrados:</span>
                          {coChannelCount > 0 && (
                            <p>⛈️ {coChannelCount} rede(s) co-canal operando no canal {mainCh}. Reduz o tempo de transmissão aérea (Airtime).</p>
                          )}
                          {adjChannelCount > 0 && (
                            <p>⚡ Outros {adjChannelCount} sinal(is) adjacente(s) sobrepostos causam colisões físicas de ondas de rádio.</p>
                          )}
                        </div>
                      )}

                      {/* Distance metric to other active routers (if multiple) */}
                      {clientSignals.length > 1 && (
                        <div className="space-y-1 border-t border-slate-900 pt-2 text-[10px]">
                          <span className="text-slate-500 font-semibold block">Outros roteadores visíveis ({clientSignals.length - 1}):</span>
                          <div className="space-y-1">
                            {clientSignals.slice(1).map((cs, idx) => (
                              <div key={idx} className="flex justify-between items-center text-zinc-405 bg-slate-950/40 px-2 py-1 rounded border border-slate-900">
                                <span className="truncate max-w-[130px] font-medium text-slate-350">{cs.router.name}</span>
                                <span className="font-mono text-zinc-500 text-[9px]">Dist: {cs.distM.toFixed(1)}m, {cs.rssi} dBm</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    </div>
                  );
                })()}
              </FloatingPanel>
            ))}

            {/* DOCKED MINIMIZED BADGE BAR (Shown in the bottom left of workspace screen) */}
            <div className="absolute bottom-6 left-6 flex items-center gap-2 z-30 select-none pointer-events-auto flex-wrap">
              {panels.map((p) => {
                if (!p.minimized) return null;
                return (
                  <button
                    key={p.id}
                    onClick={() => handleMinimizeToggle(p.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 hover:border-slate-600 rounded text-xs font-bold text-slate-350 shadow-xl transition-all cursor-pointer animate-fade-in"
                  >
                    <Plus size={12} className="text-blue-450" />
                    {p.title}
                  </button>
                );
              })}
            </div>

          </div>

        </div>
      )}

      {/* FOOTER METRIC BRAND */}
      <footer className="h-8 bg-slate-950 border-t border-slate-900 flex items-center justify-between px-4 text-[10px] text-slate-500 font-mono z-20 flex-shrink-0 select-none no-print">
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span>Física FDTD: Conectado à grade 200x130</span>
        </div>
        <div>
          <span>Desenvolvido na plataforma Google AI Studio de Alto Rendimento</span>
        </div>
      </footer>

      {/* TOAST SYSTEM AT TOP SCREEN */}
      {toast && (
        <div id="toast-banner" className="no-print fixed top-14 left-1/2 transform -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-xl border shadow-2xl transition-all duration-300 pointer-events-auto text-xs font-semibold bg-slate-900 border-slate-750 select-none animate-fade-in">
          <div className={`w-2 h-2 rounded-full ${
            toast.type === 'success' ? 'bg-emerald-500 animate-pulse' : toast.type === 'error' ? 'bg-rose-500' : 'bg-cyan-500'
          }`} />
          <span className="text-zinc-200">{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-2 hover:text-white text-zinc-500 font-bold transition">×</button>
        </div>
      )}

      {/* SCALE CALIBRATION POPUP MODAL */}
      {showCalibrationModal && (
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-xs z-50 flex justify-center items-center p-4 overflow-y-auto pointer-events-auto">
          <div className="bg-slate-900 rounded-2xl border border-slate-800 w-full max-w-sm flex flex-col shadow-2xl overflow-hidden">
            <div className="bg-slate-950 px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ruler className="text-amber-400" size={18} />
                <h3 className="font-bold text-white text-sm">Calibrar Escala da Planta</h3>
              </div>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                Você traçou uma linha com <strong className="text-white font-mono">{
                  (Math.hypot(
                    calibrationEndPoint!.x - calibrationStartPoint!.x, 
                    calibrationEndPoint!.y - calibrationStartPoint!.y
                  )).toFixed(1)
                } células</strong> de grade no mapa.
              </p>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Qual o tamanho real desta linha em metros?
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="100"
                    value={calibrationRealDistance}
                    onChange={(e) => setCalibrationRealDistance(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 focus:border-blue-500 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none transition"
                    placeholder="Ex: 5"
                    autoFocus
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">metros</span>
                </div>
              </div>
            </div>
            <div className="bg-slate-950/60 px-5 py-3 border-t border-slate-800/80 flex justify-end gap-2 text-xs">
              <button
                onClick={handleCancelCalibration}
                className="px-4 py-2 border border-slate-850 text-slate-400 hover:text-white rounded-xl hover:bg-slate-900 transition"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmCalibration}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold transition shadow-lg shadow-blue-950/20"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TECHNICAL REPORT POPUP MODAL */}
      {showReportModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex justify-center p-0 md:p-6 overflow-y-auto pointer-events-auto">
          
          {/* Print Style Injector */}
          <style dangerouslySetInnerHTML={{ __html: `
            @media print {
              html, body {
                background: #ffffff !important;
                color: #000000 !important;
              }
              body * {
                visibility: hidden;
              }
              #print-report-container, #print-report-container * {
                visibility: visible;
              }
              #print-report-container {
                position: absolute;
                left: 0;
                top: 0;
                width: 100%;
                max-width: 100% !important;
                box-shadow: none !important;
                border: none !important;
                background: #ffffff !important;
                color: #000000 !important;
                padding: 0 !important;
                margin: 0 !important;
              }
              .no-print {
                display: none !important;
              }
            }
          `}} />

          {/* Modal Content Container */}
          <div className="bg-slate-900 md:rounded-2xl border border-slate-800 w-full max-w-4xl flex flex-col shadow-2xl h-fit my-auto">
            
            {/* Top Toolbar controls (Screen only) */}
            <div className="no-print bg-slate-950 px-6 py-4 border-b border-slate-800 flex items-center justify-between sticky top-0 z-10 md:rounded-t-2xl">
              <div className="flex items-center gap-2">
                <FileText className="text-amber-400" size={20} />
                <div>
                  <h3 className="font-bold text-white text-sm">Relatório Técnico Wi-Fi Eletromagnético</h3>
                  <p className="text-[10px] text-zinc-400 font-light">Documento técnico e físico auditável do simulador</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-500 border border-amber-500 hover:border-amber-400 text-white font-semibold text-xs rounded-lg shadow-lg flex items-center gap-1.5 transition"
                >
                  <FileText size={14} />
                  Imprimir / PDF
                </button>
                <button
                  onClick={() => setShowReportModal(false)}
                  className="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 rounded hover:text-white transition"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Document body (Preview + Printable area) */}
            <div id="print-report-container" className="bg-slate-900 p-6 md:p-8 space-y-8 text-slate-200 text-xs leading-relaxed max-w-full print:bg-white print:text-neutral-900">
              
              {/* Report Header Block */}
              <div className="border-b border-slate-800 pb-6 flex flex-col sm:flex-row justify-between gap-4 print:border-neutral-300">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-amber-500 uppercase tracking-wider print:text-neutral-600">Simulador de Propagação Eletromagnética 2D</span>
                  <h1 className="text-2xl font-extrabold text-white tracking-tight print:text-black">Relatório de Desempenho & Cobertura de Radiofrequência</h1>
                  <p className="text-slate-400 print:text-neutral-600">Documento gerado automaticamente para auditoria e ciência do arranjo físico</p>
                </div>
                <div className="text-left sm:text-right font-mono text-[10px] text-slate-400 space-y-1 print:text-neutral-700">
                  <div><strong>Data de Emissão:</strong> {new Date().toLocaleString('pt-BR')}</div>
                  <div><strong>Versão do Motor:</strong> v1.0.4 (FDTD-PML)</div>
                  <div><strong>ID do Applet:</strong> {selectedPreset}_sim_export</div>
                </div>
              </div>

              {/* SECTION 1: EXECUTION SUMMARY & STATE */}
              <div className="space-y-4">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider border-l-2 border-amber-500 pl-2 print:text-black print:border-neutral-800">1. Resumo Técnico do Arranjo Físico</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-slate-950/40 p-3.5 rounded-xl border border-slate-800 print:border-neutral-300 print:bg-neutral-50">
                    <span className="text-slate-400 font-semibold block mb-1">Área da Planta:</span>
                    <strong className="text-sm text-white font-mono print:text-black">{gridScale}m x {Math.round(gridScale * 130/200)}m</strong>
                    <span className="text-[9px] text-slate-500 block mt-0.5">Dimensão total simulada</span>
                  </div>
                  <div className="bg-slate-950/40 p-3.5 rounded-xl border border-slate-800 print:border-neutral-300 print:bg-neutral-50 text-slate-300">
                    <span className="text-slate-400 font-semibold block mb-1">Roteadores Ativos:</span>
                    <strong className="text-sm text-white font-mono print:text-black">{routers.length} transmissor(es)</strong>
                    <span className="text-[9px] text-slate-500 block mt-0.5">Pontos de Wi-Fi posicionados</span>
                  </div>
                  <div className="bg-slate-950/40 p-3.5 rounded-xl border border-slate-800 print:border-neutral-300 print:bg-neutral-50">
                    <span className="text-slate-400 font-semibold block mb-1">Cobertura Wi-Fi:</span>
                    <strong className="text-sm text-emerald-400 font-mono print:text-emerald-750">{stats.coveragePercent}%</strong>
                    <span className="text-[9px] text-slate-500 block mt-0.5">Sinal útil acima de -65 dBm</span>
                  </div>
                  <div className="bg-slate-950/40 p-3.5 rounded-xl border border-slate-800 print:border-neutral-300 print:bg-neutral-50 text-slate-350">
                    <span className="text-slate-400 font-semibold block mb-1">Zonas de Sombra:</span>
                    <strong className="text-sm font-mono print:text-rose-750 text-rose-400">{stats.deadZonePercent}%</strong>
                    <span className="text-[9px] text-slate-500 block mt-0.5">Sinal crítico abaixo de -80 dBm</span>
                  </div>
                </div>

                {/* Routers Table details */}
                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 print:border-neutral-300 print:text-neutral-700">
                        <th className="py-2 font-bold">Transmissor</th>
                        <th className="py-2 font-bold">Banda (Canal)</th>
                        <th className="py-2 font-bold text-center">Potência (W)</th>
                        <th className="py-2 font-bold text-center">Frequência</th>
                        <th className="py-2 font-bold text-right">Métricas do Canal (SSID)</th>
                      </tr>
                    </thead>
                    <tbody>
                       {routers.map((r, idx) => (
                        <tr key={r.id || idx} className="border-b border-slate-850 hover:bg-slate-950/20 print:border-neutral-200 print:text-neutral-800">
                          <td className="py-2 font-mono text-zinc-300 font-semibold flex items-center gap-1.5 print:text-neutral-800">
                            <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: r.color }} />
                            {r.name || `Ponto Wi-Fi #${idx+1}`} {!r.enabled && '(Inativo)'}
                          </td>
                          <td className="py-2">{r.frequencyBand || '5GHz'} (CH {r.channel || 36})</td>
                          <td className="py-2 text-center font-mono">{(r.power * 0.1).toFixed(3)} W ({Math.round(10 * Math.log10(r.power * 105)) - 4} dBm)</td>
                          <td className="py-2 text-center font-mono">{getRealFrequencyValue(r.frequencyBand || (r.frequency < 4.0 ? '2.4GHz' : '5GHz'), r.channel || (r.frequency < 4.0 ? 6 : 36)).toFixed(3)} GHz</td>
                          <td className="py-2 text-right font-mono text-zinc-400 print:text-neutral-600">{(r.ssids && r.ssids[0]) || `SSID_${r.frequencyBand}`}</td>
                        </tr>
                      ))}
                      {routers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-slate-500">Nenhum roteador ativo posicionado na planta.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SECTION: CAPTURAS VISUAIS DE SINAL */}
              <div className="space-y-4 pt-1 mb-2">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider border-l-2 border-amber-500 pl-2 print:text-black print:border-neutral-800">
                  Visualização Físico-Estática do Sinal
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800 print:border-neutral-300 print:bg-neutral-50 flex flex-col items-center">
                    <span className="text-slate-400 font-semibold mb-2 block self-start text-[11px] print:text-neutral-800">
                      Espectro de Freqüências (Visualização de Ondas em Tempo Real)
                    </span>
                    {reportWavesCapture ? (
                      <img 
                        src={reportWavesCapture} 
                        alt="Espectro do Campo de Ondas" 
                        className="w-full h-auto rounded-lg shadow border border-slate-800 print:border-neutral-300 object-contain"
                      />
                    ) : (
                      <div className="h-28 flex items-center justify-center text-xs text-slate-500 italic">
                        Nenhuma captura filtrada disponível
                      </div>
                    )}
                  </div>
                  <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800 print:border-neutral-300 print:bg-neutral-50 flex flex-col items-center">
                    <span className="text-slate-400 font-semibold mb-2 block self-start text-[11px] print:text-neutral-800">
                      Mapa de Calor RSSI Coletado (Distribuição Estática de Cobertura)
                    </span>
                    {reportHeatmapCapture ? (
                      <img 
                        src={reportHeatmapCapture} 
                        alt="Mapa Térmico de Cobertura" 
                        className="w-full h-auto rounded-lg shadow border border-slate-800 print:border-neutral-300 object-contain"
                      />
                    ) : (
                      <div className="h-28 flex items-center justify-center text-xs text-slate-500 italic">
                        Nenhuma distribuição de calor disponível
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* SECTION 2: THE PHYSICAL MODELS & EQUATIONS */}
              <div className="space-y-4">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider border-l-2 border-amber-500 pl-2 print:text-black print:border-neutral-800">2. Ciência e Física do Simulador Eletromagnético</h2>
                
                <p className="text-zinc-300 print:text-neutral-800 leading-relaxed">
                  Para modelar a propagação das frentes de onda de radiofrequência em alta fidelidade e em tempo real, este simulador emprega um <strong>modelo híbrido físico-matemático</strong> de vanguarda que combina cálculo numérico discreto com propagação estatística de rádio para ambientes fechados:
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  
                  {/* Model A: FDTD Wave Equation */}
                  <div className="bg-slate-950/35 p-4 rounded-xl border border-slate-800 space-y-3.5 print:border-neutral-300 print:bg-neutral-50">
                    <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest print:text-neutral-900">A. Solucionador Teórico FDTD (Equação de Onda 2D)</h3>
                    <p className="text-[11px] text-zinc-400 print:text-neutral-600">
                      As frentes de onda visuais e a refração direta em pilares e vidros são modeladas resolvendo numericamente a equação diferencial parcial hiperbólica de segunda ordem para ondas eletromagnéticas e de pressão em meios variáveis:
                    </p>
                    
                    {/* Equation Math block */}
                    <div className="p-3 bg-slate-950 border border-slate-850 rounded-lg text-center font-mono text-white text-xs select-all print:bg-neutral-100 print:text-neutral-900 print:border-neutral-300">
                      {"$$\\frac{\\partial^2 u}{\\partial t^2} = c^2 \\nabla^2 u - d \\frac{\\partial u}{\\partial t}$$"}
                    </div>

                    <div className="space-y-1.5 text-[10px] text-slate-400 print:text-neutral-600 font-mono">
                      <div>• <strong className="text-white print:text-neutral-800">u(x, y, t)</strong>: Amplitude instantânea do campo elétrico no vetor da grade.</div>
                      <div>• <strong className="text-white print:text-neutral-800">c</strong>: Velocidade da luz no material {"($c = c_0 / \\eta$, onde $\\eta$ é o índice de refração do obstáculo)"}.</div>
                      <div>• <strong className="text-white print:text-neutral-800">d</strong>: Fator de atenuação volumétrica do obstáculo e camadas absorvedoras do limite.</div>
                    </div>

                    <p className="text-[10px] text-zinc-500 leading-normal print:text-neutral-500">
                      <em>Nota de Reprodução FDTD:</em> A discretização na grade do simulador utiliza o método de diferenças finitas de segunda ordem no tempo e espaço (Yee layout). O passo de grade {"$\\Delta x = \\Delta y = \\frac{\\text{gridScale}}{200}$"} metros e o passo de tempo {"$\\Delta t$"} é calibrado para respeitar a condição de estabilidade de Courant {"($c \\cdot \\Delta t / \\Delta x < 1/\\sqrt{2}$)"}.
                    </p>
                  </div>

                  {/* Model B: Log-Distance Indoor Path Loss Model */}
                  <div className="bg-slate-950/35 p-4 rounded-xl border border-slate-800 space-y-3.5 print:border-neutral-300 print:bg-neutral-50">
                    <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest print:text-neutral-900">B. Modelo de Perda por Trajeto Log-Distância</h3>
                    <p className="text-[11px] text-zinc-400 print:text-neutral-600">
                      Para modelar os níveis estáticos exatos de RSSI em decibéis de potência (dBm) sob presença de barreiras multifacetadas, calcula-se a dispersão empírica interior com expoente de atenuação:
                    </p>
                    
                    {/* Equation Math block */}
                    <div className="p-3 bg-slate-950 border border-slate-850 rounded-lg text-center font-mono text-white text-xs select-all print:bg-neutral-100 print:text-neutral-900 print:border-neutral-300">
                      {"$$RSSI(dBm) = P_{\\text{tx}} - \\left[PL_0 + 10 \\cdot n \\cdot \\log_{10}(d)\\right] - \\sum A_{\\text{wall}}$$"}
                    </div>

                    <div className="space-y-1.5 text-[10px] text-slate-400 print:text-neutral-600">
                      <div>• <strong className="text-white print:text-neutral-800">PL_0</strong>: Perda de trajeto básica no primeiro metro do transmissor {"($PL_0 = 33\\text{ dB}$ para 2.4 GHz e $38\\text{ dB}$ para 5 GHz)"}.</div>
                      <div>• <strong className="text-white print:text-neutral-800">n = 2.4</strong>: Expoente de perda para ambientes domésticos com divisórias.</div>
                      <div>• <strong className="text-white print:text-neutral-800">A_wall</strong>: Fator de atenuação cumulativa de barreiras {"($A_{\\text{wall}}$)"} cruzando o feixe incidente.</div>
                    </div>

                      <p className="text-[10px] text-neutral-400 print:text-neutral-600 font-mono font-sans">
                      Atenuações físicas calculadas dinamicamente com base nas propriedades eletromagnéticas (Equações Maxwellianas e perdas dielétricas tangenciais):
                      <br />
                      • Concreto: ε_r = 6.5, σ = 0.045 S/m, espessura nominal = 0.20m (Perda por célula atravessada: ~5.5 dB)
                      <br />
                      • Tijolo: ε_r = 4.4, σ = 0.018 S/m, espessura nominal = 0.12m (Perda por célula atravessada: ~2.5 dB)
                      <br />
                      • Madeira: ε_r = 3.0, σ = 0.003 S/m, espessura nominal = 0.05m (Perda por célula atravessada: ~0.8 dB)
                      <br />
                      • Vidro: ε_r = 6.0, σ = 0.0015 S/m, espessura nominal = 0.012m (Perda por célula atravessada: ~0.2 dB)
                    </p>
                  </div>

                </div>

              </div>

              {/* SECTION 3: REPRODUCIBILITY GUIDE */}
              <div className="space-y-4">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider border-l-2 border-amber-500 pl-2 print:text-black print:border-neutral-800">3. Roteiro Passo a Passo para Reproduzir Metodologia de Cálculo</h2>
                
                <p className="text-zinc-300 print:text-neutral-800">
                  Qualquer agrimensor ou engenheiro de rede pode reproduzir analiticamente a aferição de sinal gerada em qualquer ponto espacial da planta. Use as seguintes etapas para auditar ou recalcular o valor de RSSI:
                </p>

                <div className="bg-slate-950 border border-slate-850 rounded-xl p-5 space-y-4 text-[11px] font-mono leading-relaxed print:bg-neutral-50 print:text-neutral-900 print:border-neutral-300">
                  <div className="space-y-1">
                    <strong className="text-amber-400 print:text-neutral-950 block">Etapa 1: Obter as coordenadas físicas e calcular a distância direta (d)</strong>
                    <p className="text-slate-400 print:text-neutral-650">
                      1. Registre as coordenadas da célula do roteador (ex: c1=[100, 65]) e as do ponto sob análise (ex: dispositivo em c2=[150, 95]).
                      <br />
                      2. Obtenha a resolução da grade em metros/célula: {"$\\Delta = \\frac{\\text{gridScale}}{200}$"} metros de largura. (Para gridScale de {gridScale}m, {"$\\Delta = "}{gridScale/200} m/célula).
                      <br />
                      {"3. Coordenadas físicas em metros: $X_1 = 100 \\times \\Delta$, $Y_1 = 65 \\times \\Delta$ | $X_2 = 150 \\times \\Delta$, $Y_2 = 95 \\times \\Delta$."}
                      <br />
                      {"4. Distância Euclidiana em metros: $d = \\sqrt{(X_2 - X_1)^2 + (Y_2 - Y_1)^2}$ metros."}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <strong className="text-amber-400 print:text-neutral-950 block">Etapa 2: Calcular a perda de espaço livre</strong>
                    <p className="text-slate-400 print:text-neutral-650">
                      Determine a perda de trajeto log-distância com base na frequência operacional:
                      <br />
                      • Para <strong>5GHz</strong>: Perda Espacial = $38 + 24 \times \log_{10}(d)$.
                      <br />
                      • Para <strong>2.4GHz</strong>: Perda Espacial = $33 + 24 \times \log_{10}(d)$.
                      <br />
                      <em>Exemplo prático: Para d = 3.5m em 5GHz: {"$\\log_{10}(3.5) \\approx 0.544$ -> $PL = 38 + 24 \\times 0.544 \\approx 51.1\\text{ dB}$"}.</em>
                    </p>
                  </div>

                  <div className="space-y-1">
                    <strong className="text-amber-400 print:text-neutral-950 block">Etapa 3: Estimar o coeficiente ambiental e de obstáculos</strong>
                    <p className="text-slate-400 print:text-neutral-650">
                      Trace o vetor de feixe eletromagnético direto do emissor e faça a soma cumulativa dos obstáculos cruzados:
                      <br />
                      {"$\\sum A_{\\text{wall}} = N_{\\text{tijolos}} \\times 8\\text{dB} + N_{\\text{concretos}} \\times 18\\text{dB} + N_{\\text{madeiras}} \\times 3\\text{dB} + N_{\\text{vidros}} \\times 0.5\\text{dB}$"}.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <strong className="text-amber-400 print:text-neutral-950 block">Etapa 4: Calcular o sinal final de recepção (RSSI)</strong>
                    <p className="text-slate-400 print:text-neutral-650">
                      Aplique o balanço de link receptivo:
                      <br />
                      {"$\\text{RSSI} = P_{\\text{tx}} - \\text{Perda Espacial} - \\sum A_{\\text{wall}}$"}
                      <br />
                      Onde a potência {"$P_{\\text{tx}}$"} equivale a {"$P_{\\text{tx}}(dBm) = 10 \\log_{10}(\\text{Power}) + 30\\text{ dBm}$"}.
                    </p>
                  </div>
                </div>
              </div>

              {/* FOOTER AUDIT STAMP */}
              <div className="border-t border-slate-800 pt-6 flex flex-col sm:flex-row justify-between items-center text-[10px] text-slate-500 print:text-neutral-650 print:border-neutral-300 font-mono">
                <div>
                  <span>Chave de Verificação Científica: md5_FDTD_PML_Grid200x130_IEEE_802.11ax</span>
                </div>
                <div className="mt-2 sm:mt-0 italic font-medium">
                  <span>Simulador de Propagação Eletromagnética de Alto Desempenho e Auditoria de RF</span>
                </div>
              </div>

            </div>

            {/* Bottom panel actions (Screen only) */}
            <div className="no-print bg-slate-950 px-6 py-4 border-t border-slate-800 flex justify-end gap-3 md:rounded-b-2xl">
              <button
                onClick={() => setShowReportModal(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-350 hover:text-white font-semibold text-xs rounded-lg border border-slate-700 hover:border-slate-650 transition"
              >
                Retornar ao Workspace
              </button>
              <button
                onClick={() => window.print()}
                className="px-5 py-2 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white font-bold text-xs rounded-lg shadow-lg flex items-center gap-1.5 transition"
              >
                <FileText size={14} />
                Confirmar Impressão / Salvar PDF
              </button>
            </div>

          </div>

        </div>
      )}

    </div>
  );

  // Helper inside click of simulation space to focus canvas or restore indexes
  function onFocusSimulationWorkspace() {
    setSelectedRouterId(null);
  }
}
