import { MaterialType, MATERIALS, RouterSource, SimulationStats, VisualizationMode, ClientDevice, getRealFrequencyValue } from './types';

export class SimulationEngine {
  public width: number;
  public height: number;

  // Numerical simulation grids (Float32Array)
  public u: Float32Array;       // Current wave amplitude
  public prev_u: Float32Array;  // Previous wave amplitude
  public next_u: Float32Array;  // Buffer for next wave step (double-buffering)
  public c_sq: Float32Array;    // Grid of wave speed squared (c^2)
  public damping: Float32Array; // Grid of wave damping / attenuation
  public heatmap: Float32Array; // Accumulated time-average wave intensity
  public obstacle: Uint8Array;  // Grid of obstacle material type ids

  // Map obstacle code to numeric representation
  public readonly airCode = 0;
  public readonly woodCode = 1;
  public readonly glassCode = 2;
  public readonly brickCode = 3;
  public readonly concreteCode = 4;

  public sources: RouterSource[] = [];
  public time = 0;
  public dbThreshold = -65; // dB threshold for determining dead-zone vs coverage
  public suggestedRouterPos: { x: number; y: number; score: number } | null = null;
  private boundaryPadding = 15; // Absorbing Boundary Layer thickness

  // Custom Floorplan Settings
  public backgroundImage: HTMLImageElement | HTMLCanvasElement | null = null;
  public backgroundOpacity = 0.5;
  public wallOpacity = 0.7;
  public signalOpacity = 0.6;
  public smoothRendering = true;
  
  // Blueprint parsing mode
  public lineMode = false;
  public lineThreshold = 150;
  public invertLineMode = false;
  public blueprintMaterial: MaterialType = 'concrete';

  // 2-Point Calibration Guide
  public isCalibrating = false;
  public calibrationStart: { x: number; y: number } | null = null;
  public calibrationEnd: { x: number; y: number } | null = null;

  // Offscreen canvas for double-buffered rendering
  private offscreenCanvas: HTMLCanvasElement | null = null;
  private offscreenCtx: CanvasRenderingContext2D | null = null;

  constructor(width = 200, height = 130) {
    this.width = width;
    this.height = height;

    const size = width * height;
    this.u = new Float32Array(size);
    this.prev_u = new Float32Array(size);
    this.next_u = new Float32Array(size);
    this.c_sq = new Float32Array(size);
    this.damping = new Float32Array(size);
    this.heatmap = new Float32Array(size);
    this.obstacle = new Uint8Array(size);

    this.resetSimulationState();
  }

  // Resets only the wave amplitudes and heatmap, keeping obstacles
  public resetWaveField(): void {
    this.u.fill(0);
    this.prev_u.fill(0);
    this.next_u.fill(0);
    this.heatmap.fill(0);
    this.time = 0;
  }

  // Resets everything, including obstacles, back to default blank air
  public resetSimulationState(): void {
    this.resetWaveField();
    this.obstacle.fill(this.airCode);
    this.recalculatePhysicsGrids();
  }

  // Recalculates speeds and damping layers based on obstacles and boundary absorbing layers
  public recalculatePhysicsGrids(): void {
    const w = this.width;
    const h = this.height;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const matType = this.getMaterialFromCode(this.obstacle[idx]);
        const props = MATERIALS[matType];

        // Derive electromagnetic refractive index strictly from real physical relative permittivity: n = sqrt(epsilon_r)
        const refractiveIndex = props.epsilon_r > 1.0 ? Math.sqrt(props.epsilon_r) : 1.0;
        const c = 0.52 / refractiveIndex;
        let cell_c_sq = c * c;

        // Base attenuation/damping for material
        let cell_damping = props.attenuation;

        // ABSORBING BOUNDARY LAYER (PML-like Damping Layer to prevent reflection at borders)
        // Check distance to closest boundary
        const dx = Math.min(x, w - 1 - x);
        const dy = Math.min(y, h - 1 - y);
        const distToBorder = Math.min(dx, dy);

        if (distToBorder < this.boundaryPadding) {
          // Damping rises non-linearly towards the outer border
          const t = (this.boundaryPadding - distToBorder) / this.boundaryPadding; // 0 to 1
          const boundaryDamping = 0.42 * (t * t); // Quadratically increasing damping
          cell_damping = Math.max(cell_damping, boundaryDamping);

          // Slowly reduce wave velocity near the border to absorb waves and prevent backscatter
          const speedReduction = 1.0 - 0.4 * t;
          cell_c_sq *= speedReduction * speedReduction;
        }

        this.c_sq[idx] = cell_c_sq;
        this.damping[idx] = cell_damping;
      }
    }
    this.recalculateRssiMap();
  }

  // FDTD Core Wave Propagation Equation Solver Step
  public stepPhysics(): void {
    this.time++;
    const w = this.width;
    const h = this.height;

    // 1. Solve Wave Equation update for all internal grid points with double-buffering
    // Skip borders to avoid out-of-bounds, since the absorbing layer handles margin points
    for (let y = 1; y < h - 1; y++) {
      const rowOffset = y * w;
      const prevRowOffset = rowOffset - w;
      const nextRowOffset = rowOffset + w;

      for (let x = 1; x < w - 1; x++) {
        const idx = rowOffset + x;

        const u_curr = this.u[idx];
        const u_prev = this.prev_u[idx];
        const c_2 = this.c_sq[idx];
        const g = this.damping[idx];

        // Isotropic discrete Laplacian operator using values from current timestep 'u'
        const laplacian = (
          this.u[idx + 1] +
          this.u[idx - 1] +
          this.u[prevRowOffset + x] +
          this.u[nextRowOffset + x] -
          4.0 * u_curr
        );

        // Standard second-order accurate wave equation with absorption:
        // u_next = (2 * u_curr - (1 - g) * u_prev + c_sq * laplacian) / (1 + g)
        let u_next = (2.0 * u_curr - (1.0 - g) * u_prev + c_2 * laplacian) / (1.0 + g);

        // Clamping to avoid numerical blowups in floating points near intense sources:
        if (u_next > 6.0) u_next = 6.0;
        else if (u_next < -6.0) u_next = -6.0;

        this.next_u[idx] = u_next;
      }
    }

    // 1b. Apply First-Order Mur Absorbing Boundary Conditions (ABC) to perfectly absorb outgoing waves
    const beta = (0.52 - 1.0) / (0.52 + 1.0); // -0.3158 boundary coefficient matched to c=0.52
    
    // Top and Bottom Boundaries
    for (let x = 1; x < w - 1; x++) {
      // Top boundary (y = 0)
      this.next_u[x] = this.u[x + w] + beta * (this.next_u[x + w] - this.u[x]);
      
      // Bottom boundary (y = h - 1)
      const bIdx = (h - 1) * w + x;
      this.next_u[bIdx] = this.u[bIdx - w] + beta * (this.next_u[bIdx - w] - this.u[bIdx]);
    }

    // Left and Right Boundaries
    for (let y = 1; y < h - 1; y++) {
      // Left boundary (x = 0)
      const lIdx = y * w;
      this.next_u[lIdx] = this.u[lIdx + 1] + beta * (this.next_u[lIdx + 1] - this.u[lIdx]);
      
      // Right boundary (x = w - 1)
      const rIdx = y * w + (w - 1);
      this.next_u[rIdx] = this.u[rIdx - 1] + beta * (this.next_u[rIdx - 1] - this.u[rIdx]);
    }

    // Corner points smoothing
    this.next_u[0] = (this.next_u[1] + this.next_u[w]) * 0.5;
    this.next_u[w - 1] = (this.next_u[w - 2] + this.next_u[2 * w - 1]) * 0.5;
    this.next_u[(h - 1) * w] = (this.next_u[(h - 1) * w + 1] + this.next_u[(h - 2) * w]) * 0.5;
    this.next_u[h * w - 1] = (this.next_u[h * w - 2] + this.next_u[(h - 1) * w - 1]) * 0.5;

    // Swap wave buffer arrays: prev_u <- u <- next_u
    const temp = this.prev_u;
    this.prev_u = this.u;
    this.u = this.next_u;
    this.next_u = temp;

    // 2. Drive the active Wifi sources (routers) with sinusoidal signal
    const frequencyFactor = 0.16; // constant for scaling UI frequencies
    
    // Detect channel conflicts for co-channel interference simulation
    const channelConflicts = new Set<string>();
    this.sources.forEach(s1 => {
      if (!s1.enabled) return;
      this.sources.forEach(s2 => {
        if (s1.id !== s2.id && s2.enabled) {
          const band1 = s1.frequencyBand || (s1.frequency < 4.0 ? '2.4GHz' : '5GHz');
          const band2 = s2.frequencyBand || (s2.frequency < 4.0 ? '2.4GHz' : '5GHz');
          const ch1 = s1.channel || (band1 === '2.4GHz' ? 6 : 36);
          const ch2 = s2.channel || (band2 === '2.4GHz' ? 6 : 36);
          if (band1 === band2 && ch1 === ch2) {
            channelConflicts.add(s1.id);
            channelConflicts.add(s2.id);
          }
        }
      });
    });

    this.sources.forEach(src => {
      if (!src.enabled) return;
      const idx = src.y * w + src.x;
      if (idx >= 0 && idx < w * h) {
        // Source function: A * sin(omega * t + phase)
        const omega = src.frequency * frequencyFactor;
        
        let ampFactor = 1.0;
        let phaseShift = 0;
        
        const hasConflict = channelConflicts.has(src.id);
        if (hasConflict) {
          // WiFi CSMA/CA contention simulation:
          // Under same-channel conflicts, routers compete for transmission time, causing
          // randomized active transmission, brief retries, and rapid physical beating.
          const numericId = parseInt(src.id.replace(/\D/g, '') || '0') % 10;
          const slowContentionPulse = Math.sin(this.time * 0.015 + numericId * 2.0);
          
          if (slowContentionPulse < -0.1) {
            // BACKOFF contention state: quiet waiting or brief retry probe
            ampFactor = 0.12 + Math.random() * 0.08;
          } else {
            // COLLISION/TRANSMISSION state: high noise and rapid phase beating
            ampFactor = 0.85 + Math.random() * 0.25;
            phaseShift = Math.sin(this.time * 0.1) * 0.5;
          }
        }

        const waveValue = (src.power * ampFactor) * Math.sin(omega * this.time + src.phaseOffset + phaseShift);
        
        // Soft-source injection: we append/limit values to allow reflections to pass through naturally,
        // matching real physical antennas instead of treating them like metal reflectors/hard obstacles.
        this.u[idx] = Math.max(-6.0, Math.min(6.0, this.u[idx] + waveValue));
      }
    });

    // 3. Dynamic Heatmap Update
    // In our hybrid model, our high-fidelity indoor path loss equations define the heatmap values.
    // We update it dynamically when running the simulation to keep perfect real-time sync.
    if (this.time % 2 === 0) {
      this.recalculateRssiMap();
    }
  }

  // Draw obstacles using coordinates
  public drawObstacleLine(x1: number, y1: number, x2: number, y2: number, mat: MaterialType, thickness = 2): void {
    const code = this.getMaterialCode(mat);
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) * 2;
    const w = this.width;
    const h = this.height;

    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      const rx = Math.round(x1 + (x2 - x1) * t);
      const ry = Math.round(y1 + (y2 - y1) * t);

      // Draw obstacle with designated thickness
      const th = Math.max(0, Math.floor((thickness - 1) / 2));
      for (let dy = -th; dy <= th; dy++) {
        for (let dx = -th; dx <= th; dx++) {
          const px = rx + dx;
          const py = ry + dy;
          if (px >= 0 && px < w && py >= 0 && py < h) {
            this.obstacle[py * w + px] = code;
          }
        }
      }
    }

    this.recalculatePhysicsGrids();
  }

  // Draw obstacle rectangles
  public drawObstacleRect(x1: number, y1: number, x2: number, y2: number, mat: MaterialType): void {
    const code = this.getMaterialCode(mat);
    const startX = Math.min(x1, x2);
    const endX = Math.max(x1, x2);
    const startY = Math.min(y1, y2);
    const endY = Math.max(y1, y2);

    const w = this.width;
    const h = this.height;

    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        if (x >= 0 && x < w && y >= 0 && y < h) {
          this.obstacle[y * w + x] = code;
        }
      }
    }

    this.recalculatePhysicsGrids();
  }

  // Erases obstacles in a radius
  public eraseCircle(cx: number, cy: number, radius: number): void {
    const w = this.width;
    const h = this.height;
    const r2 = radius * radius;

    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < w && y >= 0 && y < h) {
          if (dx * dx + dy * dy <= r2) {
            this.obstacle[y * w + x] = this.airCode;
          }
        }
      }
    }

    this.recalculatePhysicsGrids();
  }

  // Helper code translators
  public getMaterialCode(mat: MaterialType): number {
    switch (mat) {
      case 'wood': return this.woodCode;
      case 'glass': return this.glassCode;
      case 'brick': return this.brickCode;
      case 'concrete': return this.concreteCode;
      default: return this.airCode;
    }
  }

  public getMaterialFromCode(code: number): MaterialType {
    switch (code) {
      case this.woodCode: return 'wood';
      case this.glassCode: return 'glass';
      case this.brickCode: return 'brick';
      case this.concreteCode: return 'concrete';
      default: return 'air';
    }
  }

  // Maps floorplan image onto simulation grid
  public loadFromFloorPlanData(imageData: ImageData): void {
    const canvasWidth = imageData.width;
    const canvasHeight = imageData.height;
    const pixels = imageData.data;

    const targetWidth = this.width;
    const targetHeight = this.height;

    // Resample the floorplan onto our simulation grid coordinates
    for (let y = 0; y < targetHeight; y++) {
      for (let x = 0; x < targetWidth; x++) {
        // Map target grid to source floorplan coords
        const srcX = Math.floor((x / targetWidth) * canvasWidth);
        const srcY = Math.floor((y / targetHeight) * canvasHeight);
        const srcIdx = (srcY * canvasWidth + srcX) * 4;

        const r = pixels[srcIdx];
        const g = pixels[srcIdx + 1];
        const b = pixels[srcIdx + 2];
        const a = pixels[srcIdx + 3];

        let finalMaterial: MaterialType = 'air';

        if (a < 65) {
          // Highly transparent is treated as air
          finalMaterial = 'air';
        } else if (this.lineMode) {
          // Blueprint monocromatic mode: parse dark pixels as walls
          const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
          const isWall = this.invertLineMode 
            ? (luminance > this.lineThreshold)
            : (luminance < this.lineThreshold);
          
          finalMaterial = isWall ? this.blueprintMaterial : 'air';
        } else {
          // Calculate Euclidean distances to canonical colors
          // 1. Red: Wood - rgb(255, 0, 0)
          // 2. Green: Glass - rgb(0, 255, 0)
          // 3. Blue: Brick - rgb(0, 0, 255)
          // 4. White: Concrete - rgb(255, 255, 255)
          // 5. Dark Air / Null Space - rgb(18, 18, 18) (to avoid converting background lines)

          const dWood = Math.pow(r - 255, 2) + Math.pow(g - 0, 2) + Math.pow(b - 0, 2);
          const dGlass = Math.pow(r - 0, 2) + Math.pow(g - 255, 2) + Math.pow(b - 0, 2);
          const dBrick = Math.pow(r - 0, 2) + Math.pow(g - 0, 2) + Math.pow(b - 255, 2);
          const dConcrete = Math.pow(r - 255, 2) + Math.pow(g - 255, 2) + Math.pow(b - 255, 2);
          const dAir = Math.pow(r - 18, 2) + Math.pow(g - 18, 2) + Math.pow(b - 18, 2);

          // Find the minimum distance
          const minDist = Math.min(dWood, dGlass, dBrick, dConcrete, dAir);

          if (minDist === dAir) {
            finalMaterial = 'air';
          } else if (minDist === dWood) {
            finalMaterial = 'wood';
          } else if (minDist === dGlass) {
            finalMaterial = 'glass';
          } else if (minDist === dBrick) {
            finalMaterial = 'brick';
          } else {
            finalMaterial = 'concrete';
          }
        }

        this.obstacle[y * targetWidth + x] = this.getMaterialCode(finalMaterial);
      }
    }

    this.recalculatePhysicsGrids();
    this.resetWaveField();
  }

  // Generate Procedural Presets (Apartamento, Big House, or Office Divisórias)
  public loadProceduralPreset(presetId: 'apartment' | 'house' | 'office' | 'empty'): void {
    this.resetSimulationState();
    this.backgroundImage = null; // Clear background image on preset change
    const w = this.width;
    const h = this.height;

    // Outer boundary walls (Concrete pillars on the corners, brick outer walls)
    // Draw thick concrete columns in corners
    this.drawObstacleRect(0, 0, 8, 8, 'concrete');
    this.drawObstacleRect(w - 9, 0, w - 1, 8, 'concrete');
    this.drawObstacleRect(0, h - 9, 8, h - 1, 'concrete');
    this.drawObstacleRect(w - 9, h - 9, w - 1, h - 1, 'concrete');

    // Outer boundary walls: Concrete
    this.drawObstacleLine(8, 2, w - 9, 2, 'concrete', 3);
    this.drawObstacleLine(8, h - 3, w - 9, h - 3, 'concrete', 3);
    this.drawObstacleLine(2, 8, 2, h - 9, 'concrete', 3);
    this.drawObstacleLine(w - 3, 8, w - 3, h - 9, 'concrete', 3);

    // Empty template does not place interior walls
    if (presetId === 'empty') {
      this.recalculatePhysicsGrids();
      return;
    }

    if (presetId === 'apartment') {
      // APARTAMENTO COMPACTO
      // Structural pillars
      this.drawObstacleRect(Math.floor(w * 0.33), 0, Math.floor(w * 0.33) + 4, 6, 'concrete');
      this.drawObstacleRect(Math.floor(w * 0.66), 0, Math.floor(w * 0.66) + 4, 6, 'concrete');
      this.drawObstacleRect(Math.floor(w * 0.33), h - 7, Math.floor(w * 0.33) + 4, h - 1, 'concrete');
      this.drawObstacleRect(Math.floor(w * 0.66), h - 7, Math.floor(w * 0.66) + 4, h - 1, 'concrete');

      // Suite Bedroom (Upper Right, 60% wide, 50% high)
      // Bedroom Wall from right to left
      const bedWallX = Math.floor(w * 0.55);
      const bedWallY = Math.floor(h * 0.45);
      this.drawObstacleLine(bedWallX, 3, bedWallX, bedWallY, 'brick', 4);
      this.drawObstacleLine(bedWallX, bedWallY, w - 3, bedWallY, 'brick', 4);
      // Bedroom door (Wood - red)
      this.drawObstacleLine(bedWallX, bedWallY - 14, bedWallX, bedWallY - 2, 'wood', 3); // door

      // Bathroom (In suite: bottom right corner, let's say X from 0.75w to w, Y from 0.45h to h)
      const bathWallX = Math.floor(w * 0.75);
      this.drawObstacleLine(bathWallX, bedWallY, bathWallX, h - 3, 'brick', 4);
      // Bathroom door
      this.drawObstacleLine(bathWallX + 3, bedWallY, bathWallX + 13, bedWallY, 'wood', 3);

      // Living Room & Kitchen (Left side and bottom center)
      // Separation of Kitchen / Hall (Left center wall)
      const kitchenY = Math.floor(h * 0.5);
      this.drawObstacleLine(3, kitchenY, Math.floor(w * 0.35), kitchenY, 'brick', 4);
      // Kitchen pass door
      this.drawObstacleLine(Math.floor(w * 0.23), kitchenY, Math.floor(w * 0.34), kitchenY, 'wood', 2);

      // Large glass window on Living Room left wall (Green)
      this.drawObstacleLine(2, Math.floor(h * 0.15), 2, Math.floor(h * 0.4), 'glass', 4);

      // Bedroom balcony glass sliding door
      this.drawObstacleLine(w - 3, Math.floor(h * 0.15), w - 3, Math.floor(h * 0.35), 'glass', 4);

    } else if (presetId === 'house') {
      // CASA GRANDE (3 Rooms, central corridor)
      const corrY = Math.floor(h * 0.4);
      const corrY2 = Math.floor(h * 0.58);

      // Hallway longitudinal walls
      this.drawObstacleLine(3, corrY, Math.floor(w * 0.8), corrY, 'brick', 4);
      this.drawObstacleLine(Math.floor(w * 0.2), corrY2, w - 3, corrY2, 'brick', 4);

      // Room 1 (Upper Left)
      const room1X = Math.floor(w * 0.35);
      this.drawObstacleLine(room1X, 3, room1X, corrY, 'brick', 4);
      // Door room 1
      this.drawObstacleLine(room1X - 10, corrY, room1X - 2, corrY, 'wood', 3);

      // Room 2 (Upper Middle)
      const room2X = Math.floor(w * 0.7);
      this.drawObstacleLine(room2X, 3, room2X, corrY, 'brick', 4);
      // Door room 2
      this.drawObstacleLine(room2X - 10, corrY, room2X - 2, corrY, 'wood', 3);

      // Room 3 (Lower Left, X from 0 to 0.45w, Y from corrY2 to h)
      const room3X = Math.floor(w * 0.45);
      this.drawObstacleLine(room3X, corrY2, room3X, h - 3, 'brick', 4);
      // Door room 3
      this.drawObstacleLine(room3X + 2, corrY2, room3X + 11, corrY2, 'wood', 3);

      // Big concrete garage separation wall on the left
      this.drawObstacleLine(Math.floor(w * 0.2), corrY2, Math.floor(w * 0.2), h - 3, 'concrete', 5);

      // Double Glass windows in structural segments
      this.drawObstacleLine(Math.floor(w * 0.15), 2, Math.floor(w * 0.28), 2, 'glass', 3);
      this.drawObstacleLine(Math.floor(w * 0.5), 2, Math.floor(w * 0.62), 2, 'glass', 3);
      this.drawObstacleLine(w - 3, Math.floor(h * 0.65), w - 3, Math.floor(h * 0.85), 'glass', 4);

    } else if (presetId === 'office') {
      // ESCRITÓRIO COM DIVISÓRIAS (Pillars and Glass Cabins)
      // Central Concrete Server Room Core (where Wifi high attenuation is interesting to test)
      const coreX1 = Math.floor(w * 0.42);
      const coreX2 = Math.floor(w * 0.58);
      const coreY1 = Math.floor(h * 0.35);
      const coreY2 = Math.floor(h * 0.65);

      this.drawObstacleRect(coreX1, coreY1, coreX2, coreY2, 'concrete');
      // Thin wooden doors for server room
      this.drawObstacleLine(coreX1 + 5, coreY2, coreX1 + 13, coreY2, 'wood', 2);

      // Rows of Glass cabins (Office open spaces with glass partitions)
      // Left side cabins (3 cabins separated by glass)
      const cabin1X = Math.floor(w * 0.25);
      this.drawObstacleLine(cabin1X, 3, cabin1X, h - 3, 'brick', 2); // Central corridor divider

      // Compartments on left
      const c1Y = Math.floor(h * 0.33);
      const c2Y = Math.floor(h * 0.66);
      this.drawObstacleLine(3, c1Y, cabin1X, c1Y, 'glass', 3);
      this.drawObstacleLine(3, c2Y, cabin1X, c2Y, 'glass', 3);

      // Wooden doors for left cabins
      this.drawObstacleLine(cabin1X, c1Y - 10, cabin1X, c1Y - 2, 'wood', 2);
      this.drawObstacleLine(cabin1X, c2Y - 10, cabin1X, c2Y - 2, 'wood', 2);

      // Right side cabins (divided with wood and glass mix)
      const cabin2X = Math.floor(w * 0.75);
      this.drawObstacleLine(cabin2X, 3, cabin2X, h - 3, 'glass', 3);

      this.drawObstacleLine(cabin2X, c1Y, w - 3, c1Y, 'wood', 3);
      this.drawObstacleLine(cabin2X, c2Y, w - 3, c2Y, 'glass', 3);

      // Modern conference room sliding glass door on the bottom right
      this.drawObstacleLine(cabin2X + 6, h - 3, w - 10, h - 3, 'glass', 4);
    }

    this.recalculatePhysicsGrids();
  }

  // Generates real-time statistics of the Wifi signal distribution across the grid
  public getSimulationStats(): SimulationStats {
    const w = this.width;
    const h = this.height;
    const size = w * h;

    let usableCellsCount = 0;
    let signalCellsCount = 0; // count of cells with intensity above coverage limit
    let deadZoneCellsCount = 0; // count of cells with dead zone intensity
    let totalSignalSum = 0;
    let maxSignal = 0;
    let obstacleCellsCount = 0;

    // Loop through cells inside bound box to exclude outer frame boundary
    const pad = 1;
    for (let y = pad; y < h - pad; y++) {
      for (let x = pad; x < w - pad; x++) {
        const idx = y * w + x;
        const o = this.obstacle[idx];

        if (o !== this.airCode) {
          obstacleCellsCount++;
          continue; // Don't count signal inside thick walls
        }

        usableCellsCount++;
        const val = this.heatmap[idx];
        totalSignalSum += val;
        if (val > maxSignal) maxSignal = val;

        // Convert the exponential intensity to a relative dB signal value
        // Standard mapping: let's map heat = 0..1 to dB range from -95dB (worst) to -30dB (best)
        const db = this.valueToDb(val);

        if (db >= this.dbThreshold) {
          signalCellsCount++;
        } else {
          deadZoneCellsCount++;
        }
      }
    }

    const totalStatsCells = (w - 2 * pad) * (h - 2 * pad);
    const avgSignalValue = usableCellsCount > 0 ? totalSignalSum / usableCellsCount : 0;

    return {
      coveragePercent: usableCellsCount > 0 ? Math.round((signalCellsCount / usableCellsCount) * 100) : 0,
      deadZonePercent: usableCellsCount > 0 ? Math.round((deadZoneCellsCount / usableCellsCount) * 100) : 0,
      avgSignalDb: Math.round(this.valueToDb(avgSignalValue)),
      maxSignalDb: Math.round(this.valueToDb(maxSignal)),
      totalObstaclesPercent: Math.round((obstacleCellsCount / totalStatsCells) * 100)
    };
  }

  // Grid scale in meters, default 15.0m
  public gridScale = 15.0;

  // Converts raw simulation heat intensity values to a human readable dB scale
  public valueToDb(val: number): number {
    // val is normalized active RSSI from 0.0 to 1.0 (corresponding to -95dBm to -30dBm)
    return -95.0 + val * 65.0;
  }

  // Dynamically calculate the attenuation (in dB/meter) using standard electromagnetics wave equations for lossy dielectrics
  public calculatePhysicalAttenuationDbPerMeter(matType: MaterialType, freqGhz: number): number {
    const props = MATERIALS[matType];
    if (matType === 'air' || props.conductivity === 0) {
      return 0.001; // extremely minor air loss
    }

    const freqHz = freqGhz * 1e9;
    const omega = 2 * Math.PI * freqHz;
    const epsilon0 = 8.854187817e-12; // F/m
    const mu0 = 4.0 * Math.PI * 1e-7;    // H/m (approx 1.256e-6)
    const epsilon = epsilon0 * props.epsilon_r;

    // Lossy dielectric attenuation constant alpha (Nepers/meter) formula:
    // alpha = omega * sqrt( (mu * epsilon / 2) * ( sqrt( 1 + (sigma / (omega * epsilon))^2 ) - 1 ) )
    const sigma = props.conductivity;
    const ratio = sigma / (omega * epsilon);
    const complexFactor = Math.sqrt(1.0 + ratio * ratio) - 1.0;
    const alpha = omega * Math.sqrt((mu0 * epsilon / 2.0) * complexFactor);

    // Convert from Nepers/m to dB/m (1 Nep = 8.68588 dB)
    const dbPerMeter = alpha * 8.685889638;

    return dbPerMeter;
  }

  // Returns the DB attenuation of a single cell of the given material traversed at a specific frequency
  public getMaterialAttenuationRf(mat: MaterialType, freqGhz: number): number {
    const dbPerMeter = this.calculatePhysicalAttenuationDbPerMeter(mat, freqGhz);
    const props = MATERIALS[mat];
    // Scale standard path-loss attenuation by the nominal architectural thickness of the material (e.g., 0.20m for concrete, 0.12m for brick)
    const travelLength = props && props.thickness ? props.thickness : (this.gridScale / this.width);
    return dbPerMeter * travelLength;
  }

  // Fast integer-based ray marching using DDA to trace wall attenuation
  public calculateRayWallAttenuation(x1: number, y1: number, x2: number, y2: number, freqGhz: number): number {
    const w = this.width;
    const h = this.height;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    if (steps === 0) return 0;

    const xInc = dx / steps;
    const yInc = dy / steps;

    let cx = x1;
    let cy = y1;
    let attenuation = 0;

    // Track visited cells to avoid counting same cell multiple times
    let lastIdx = -1;

    for (let i = 0; i <= steps; i++) {
      const rx = Math.round(cx);
      const ry = Math.round(cy);

      if (rx >= 0 && rx < w && ry >= 0 && ry < h) {
        const idx = ry * w + rx;
        if (idx !== lastIdx) {
          lastIdx = idx;
          const code = this.obstacle[idx];
          if (code !== this.airCode) {
            const matType = this.getMaterialFromCode(code);
            attenuation += this.getMaterialAttenuationRf(matType, freqGhz);
          }
        }
      }

      cx += xInc;
      cy += yInc;
    }

    return attenuation;
  }

  // Fully-featured ITU-R P.1238 / Log-distance path loss indoor site-survey propagation engine
  public recalculateRssiMap(): void {
    const w = this.width;
    const h = this.height;
    const size = w * h;

    this.heatmap.fill(0);

    const activeRouters = this.sources.filter(s => s.enabled);
    if (activeRouters.length === 0) {
      return;
    }

    const scale = this.gridScale / w;

    for (let y = 0; y < h; y++) {
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        const idx = rowOffset + x;

        let maxRssi = -95;

        for (let rIdx = 0; rIdx < activeRouters.length; rIdx++) {
          const router = activeRouters[rIdx];
          const rx = router.x;
          const ry = router.y;

          const dxCells = x - rx;
          const dyCells = y - ry;
          const distCells = Math.sqrt(dxCells * dxCells + dyCells * dyCells);

          // Calibrate direct physical distance in meters (clamp to minimum 0.5m near AP core)
          const distance = Math.max(0.5, distCells * scale);

          // Compute precise channel frequency using the official Wi-Fi channel spectrum mapping
          const band = router.frequencyBand || (router.frequency < 4.0 ? '2.4GHz' : '5GHz');
          const is5G = band === '5GHz';
          const ch = router.channel || (is5G ? 36 : 6);
          const freqGhz = getRealFrequencyValue(band, ch);

          // Calibrate standard free-space path loss (FSPL) at the first meter using Friis equation: FSPL(1m) = 20*log10(f_GHz) + 32.44 dB
          const baseLoss = 20.0 * Math.log10(freqGhz) + 32.44;

          // Standard indoor path loss exponent (ITU-R P.1238, average partition load)
          const pathLossExponent = 2.4;
          const pathLoss = baseLoss + 10.0 * pathLossExponent * Math.log10(distance);

          // Transmitter Power in dBm: dBm = 10 * log10(Power in Watts) + 30
          const txPowerDb = 10.0 * Math.log10(Math.max(0.01, router.power)) + 30.0;

          // Electromagnetics loss: DDA raytracing over real relative permittivity & conductivity
          const wallAttenuation = this.calculateRayWallAttenuation(rx, ry, x, y, freqGhz);

          const rssi = txPowerDb - pathLoss - wallAttenuation;

          if (rssi > maxRssi) {
            maxRssi = rssi;
          }
        }

        // Clamp to physical standard Wi-Fi scale [-95dBm, -30dBm]
        const clampedRssi = Math.max(-95, Math.min(-30, maxRssi));

        // Linear scaling mapping into [0..1] range for heatmap rendering
        const normalizedRssi = (clampedRssi - (-95)) / 65.0;
        this.heatmap[idx] = normalizedRssi;
      }
    }
  }

  // Core Canvas rendering routine
  // Renders the combined layers onto an HTML Canvas 2D Context
  public renderToCanvas(
    ctx: CanvasRenderingContext2D,
    mode: VisualizationMode,
    selectedTool: string,
    isDrawing: boolean,
    drawStart: { x: number; y: number } | null,
    drawEnd: { x: number; y: number } | null,
    selectedMaterial: MaterialType,
    selectedRouterId?: string | null,
    clients?: ClientDevice[],
    selectedClientId?: string | null
  ): void {
    const w = this.width;
    const h = this.height;

    const isHighRes = ctx.canvas.width > w;
    const targetScale = isHighRes ? ctx.canvas.width / w : 1.0;

    // 1. Create or reuse offscreen canvas for rendering the simulation grid
    if (!this.offscreenCanvas) {
      this.offscreenCanvas = document.createElement('canvas');
      this.offscreenCanvas.width = w;
      this.offscreenCanvas.height = h;
      this.offscreenCtx = this.offscreenCanvas.getContext('2d');
    }

    const imgData = this.offscreenCtx!.createImageData(w, h);
    const d = imgData.data;

    // Heatmap color mapper helper
    // Returns [r, g, b] based on thermal map gradient: Blue -> Cyan -> Green -> Yellow -> Orange -> Red -> White
    const getHeatColor = (val: number): [number, number, number] => {
      // Map to 0-1
      const normalized = Math.min(1.0, Math.max(0.0, val));

      if (normalized <= 0.05) {
        // Cold space (no connection / very low signal): deep cosmic indigo/violet
        const t = normalized / 0.05;
        return [
          Math.floor(15 * (1 - t) + 12 * t),
          Math.floor(15 * (1 - t) + 12 * t),
          Math.floor(30 * (1 - t) + 55 * t)
        ];
      } else if (normalized < 0.25) {
        // Indigo to Dark Blue
        const t = (normalized - 0.05) / 0.2;
        return [
          Math.floor(12 * (1 - t) + 15 * t),
          Math.floor(12 * (1 - t) + 60 * t),
          Math.floor(55 * (1 - t) + 180 * t)
        ];
      } else if (normalized < 0.45) {
        // Blue to Vibrant Cyan/Teal
        const t = (normalized - 0.25) / 0.2;
        return [
          Math.floor(15 * (1 - t) + 10 * t),
          Math.floor(60 * (1 - t) + 190 * t),
          Math.floor(180 * (1 - t) + 210 * t)
        ];
      } else if (normalized < 0.65) {
        // Cyan to bright Emerald Green
        const t = (normalized - 0.45) / 0.2;
        return [
          Math.floor(10 * (1 - t) + 34 * t),
          Math.floor(190 * (1 - t) + 197 * t),
          Math.floor(210 * (1 - t) + 94 * t)
        ];
      } else if (normalized < 0.85) {
        // Green to glowing Golden Yellow
        const t = (normalized - 0.65) / 0.2;
        return [
          Math.floor(34 * (1 - t) + 245 * t),
          Math.floor(197 * (1 - t) + 158 * t),
          Math.floor(94 * (1 - t) + 11 * t)
        ];
      } else {
        // Yellow to energetic crimson red/white
        const t = (normalized - 0.85) / 0.15;
        return [
          Math.floor(245 * (1 - t) + 239 * t),
          Math.floor(158 * (1 - t) + 35 * t),
          Math.floor(11 * (1 - t) + 35 * t)
        ];
      }
    };

    // Write pixels to ImageData
    for (let y = 0; y < h; y++) {
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        const idx = rowOffset + x;
        const pixelIdx = idx * 4;

        const obs = this.obstacle[idx];
        const uVal = this.u[idx];
        const heatVal = this.heatmap[idx];

        // 1. Determine base material color
        let r_base = 12; // Beautiful deep space grid base
        let g_base = 12;
        let b_base = 18;
        
        const isWall = obs !== this.airCode;
        let opacity_base = 255;
        if (this.backgroundImage) {
          opacity_base = isWall 
            ? Math.floor(this.wallOpacity * 255) 
            : Math.floor(this.signalOpacity * 255);
        }
        if (isWall) {
          const matType = this.getMaterialFromCode(obs);
          const matProps = MATERIALS[matType];
          r_base = matProps.rgb[0];
          g_base = matProps.rgb[1];
          b_base = matProps.rgb[2];

          // Differentiate materials according to their mapped legendary colors
          if (matType === 'concrete') {
            r_base = 241; g_base = 245; b_base = 249; // Concreto (Branco/Slate)
          } else if (matType === 'wood') {
            r_base = 239; g_base = 68; b_base = 68; // Madeira (Vermelho)
          } else if (matType === 'brick') {
            r_base = 59; g_base = 130; b_base = 246; // Tijolo (Azul)
          } else if (matType === 'glass') {
            r_base = 34; g_base = 197; b_base = 94; // Vidro (Verde)
          }
        }

        // 2. Perform math blending based on visualizer settings
        if (!isWall) {
          if (mode === 'waves') {
            // Renders instant wave front ripples
            // Positive peaks as electric blue, negative troughs as deep magenta/neon violet
            const gain = 7.0;
            const waveAmp = uVal * gain;
            const ampMax = Math.min(1.0, Math.abs(waveAmp));

            if (waveAmp > 0) {
              // Cyan/Aqua peaks
              r_base = Math.floor(r_base * (1 - ampMax) + 0 * ampMax);
              g_base = Math.floor(g_base * (1 - ampMax) + 191 * ampMax);
              b_base = Math.floor(b_base * (1 - ampMax) + 255 * ampMax);
            } else {
              // Magenta/Hot Violet troughs
              r_base = Math.floor(r_base * (1 - ampMax) + 219 * ampMax);
              g_base = Math.floor(g_base * (1 - ampMax) + 39 * ampMax);
              b_base = Math.floor(b_base * (1 - ampMax) + 119 * ampMax);
            }
          } else if (mode === 'heatmap') {
            // Thermal Map distribution only
            const [hr, hg, hb] = getHeatColor(heatVal);
            r_base = hr;
            g_base = hg;
            b_base = hb;
          } else if (mode === 'blended') {
            // Heatmap base backdrop + real-time waves overlaid on top
            const [hr, hg, hb] = getHeatColor(heatVal);
            
            // Render waves with 50% opacity blend
            const gain = 5.0;
            const waveAmp = uVal * gain;
            const ampMax = Math.min(0.65, Math.abs(waveAmp)); // Cap wave contrast

            let wr = hr, wg = hg, wb = hb;
            if (waveAmp > 0) {
              wr = 50; wg = 210; wb = 255;
            } else {
              wr = 255; wg = 50; wb = 200;
            }

            r_base = Math.floor(hr * (1 - ampMax) + wr * ampMax);
            g_base = Math.floor(hg * (1 - ampMax) + wg * ampMax);
            b_base = Math.floor(hb * (1 - ampMax) + wb * ampMax);
          }
        } else {
          // If it's a wall and in heat map, we draw a subtle glow of heat underneath the wall
          // to represent leak attenuation without fully washing out wall texture
          if (mode === 'heatmap' || mode === 'blended') {
            const glowFactor = Math.min(0.35, heatVal * 1.5);
            const [hr, hg, hb] = getHeatColor(heatVal);
            r_base = Math.floor(r_base * (1 - glowFactor) + hr * glowFactor);
            g_base = Math.floor(g_base * (1 - glowFactor) + hg * glowFactor);
            b_base = Math.floor(b_base * (1 - glowFactor) + hb * glowFactor);
          }

          // In Waves mode, draw slight ripple on top of translucent glasses
          if (obs === this.glassCode && mode === 'waves') {
            const gain = 3.0;
            const waveAmp = uVal * gain;
            const ampMax = Math.min(0.25, Math.abs(waveAmp));
            if (waveAmp > 0) {
              r_base = Math.floor(r_base * (1 - ampMax) + 50 * ampMax);
              b_base = Math.floor(b_base * (1 - ampMax) + 250 * ampMax);
            }
          }
        }

        // Draw boundary warning color overlay inside the absorbing padded margins
        const dx = Math.min(x, w - 1 - x);
        const dy = Math.min(y, h - 1 - y);
        const dist = Math.min(dx, dy);
        if (dist === 0) {
          // Absolute grid margins: solid obsidian block
          r_base = 5; g_base = 5; b_base = 8;
        } else if (dist < 3) {
          // Subtle border warning line
          const f = (3 - dist) / 3;
          r_base = Math.floor(r_base * (1 - f) + 40 * f);
          g_base = Math.floor(g_base * (1 - f) + 40 * f);
          b_base = Math.floor(b_base * (1 - f) + 55 * f);
        }

        d[pixelIdx] = r_base;
        d[pixelIdx + 1] = g_base;
        d[pixelIdx + 2] = b_base;
        d[pixelIdx + 3] = opacity_base;
      }
    }

    // Write buffer to offscreen canvas
    this.offscreenCtx!.putImageData(imgData, 0, 0);

    // Draw to destination canvas
    if (isHighRes) {
      ctx.save();
      if (this.backgroundImage) {
        ctx.save();
        ctx.globalAlpha = this.backgroundOpacity;
        ctx.drawImage(this.backgroundImage, 0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.restore();
      } else {
        ctx.fillStyle = '#0c0c12';
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      }
      ctx.imageSmoothingEnabled = this.smoothRendering;
      ctx.drawImage(this.offscreenCanvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      
      // Save state for vector scale operations
      ctx.save();
      ctx.scale(targetScale, targetScale);
    } else {
      ctx.putImageData(imgData, 0, 0);
      ctx.save(); // Dummy save to match restore
    }

    // 2.5 Draw a subtle dotted rectangle showing the physical usable boundaries of the FDTD workspace (excluding the absorbing PML boundary)
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)'; // soft cyan/sky outline
    ctx.lineWidth = 0.5;
    ctx.setLineDash([2, 2]);
    ctx.strokeRect(15, 15, w - 30, h - 30);

    // Draw discreet micro boundary helper text
    ctx.fillStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.font = '3.5px monospace';
    ctx.fillText('LIMITE ÚTIL DA SIMULAÇÃO (FDTD BOUNDARY)', 18, 12.5);
    ctx.restore();

    // 3. Draw active routers directly onto the 2D canvas with standard SSIDs and channels info
    const channelConflicts = new Set<string>();
    this.sources.forEach(s1 => {
      if (!s1.enabled) return;
      this.sources.forEach(s2 => {
        if (s1.id !== s2.id && s2.enabled) {
          const band1 = s1.frequencyBand || (s1.frequency < 4.0 ? '2.4GHz' : '5GHz');
          const band2 = s2.frequencyBand || (s2.frequency < 4.0 ? '2.4GHz' : '5GHz');
          const ch1 = s1.channel || (band1 === '2.4GHz' ? 6 : 36);
          const ch2 = s2.channel || (band2 === '2.4GHz' ? 6 : 36);
          if (band1 === band2 && ch1 === ch2) {
            channelConflicts.add(s1.id);
            channelConflicts.add(s2.id);
          }
        }
      });
    });

    this.sources.forEach((src) => {
      const band = src.frequencyBand || (src.frequency < 4.0 ? '2.4GHz' : '5GHz');
      const ch = src.channel || (band === '2.4GHz' ? 6 : 36);
      const hasConflict = channelConflicts.has(src.id);

      // Draw light antenna beacon circle around routers
      if (src.enabled) {
        // Draw elegant glowing selection indicator if this router is highlighted or being dragged
        if (selectedRouterId && src.id === selectedRouterId) {
          ctx.beginPath();
          ctx.arc(src.x, src.y, 7 + Math.sin(this.time * 0.15) * 1.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 0.5;
          ctx.save();
          ctx.setLineDash([2, 1]);
          ctx.stroke();
          ctx.restore();
        }

        // Draw pulsing red loop for co-channel interference
        if (hasConflict) {
          ctx.beginPath();
          ctx.arc(src.x, src.y, 9 + Math.sin(this.time * 0.2) * 2, 0, Math.PI * 2);
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 0.5;
          ctx.save();
          ctx.setLineDash([1.5, 1.5]);
          ctx.stroke();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(src.x, src.y, 4 + Math.sin(this.time * 0.12) * 1.5, 0, Math.PI * 2);
        ctx.strokeStyle = src.color;
        ctx.lineWidth = 0.75;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(src.x, src.y, 1.2, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 0.5;
        ctx.stroke();

        // Draw a clean text badge showing SSID and Channel
        ctx.save();
        ctx.fillStyle = hasConflict ? '#fca5a5' : '#e4e4e7';
        ctx.font = 'bold 3.8px sans-serif';
        // Shadow effect for text legibility over thermal graphs
        ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
        ctx.shadowBlur = 3.0;
        ctx.shadowOffsetX = 0.5;
        ctx.shadowOffsetY = 0.5;
        
        const displayName = src.ssids && src.ssids.length > 0 ? src.ssids[0] : src.name;
        const textLabel = `${displayName} (Ch ${ch})`;
        ctx.fillText(textLabel, src.x + 5, src.y + 1.2);
        ctx.restore();
      } else {
        // Disabled router: dark grey icon
        ctx.beginPath();
        ctx.arc(src.x, src.y, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#4b5563';
        ctx.fill();
        ctx.strokeStyle = '#27272a';
        ctx.lineWidth = 0.5;
        ctx.stroke();

        ctx.save();
        ctx.fillStyle = '#94a3b8';
        ctx.font = '3.5px sans-serif';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 2.0;
        ctx.fillText(`${src.name} (Ch ${ch} - OFF)`, src.x + 5, src.y + 1.2);
        ctx.restore();
      }
    });

    // 4. Render drawing previews in real-time
    if (isDrawing && drawStart && drawEnd) {
      ctx.save();
      ctx.strokeStyle = MATERIALS[selectedMaterial].color;
      ctx.fillStyle = MATERIALS[selectedMaterial].color + '33'; // transparent preview fill
      ctx.lineWidth = 1;

      if (selectedTool === 'wood' || selectedTool === 'glass' || selectedTool === 'brick' || selectedTool === 'concrete') {
        const x_min = Math.min(drawStart.x, drawEnd.x);
        const y_min = Math.min(drawStart.y, drawEnd.y);
        const w_draw = Math.abs(drawEnd.x - drawStart.x);
        const h_draw = Math.abs(drawEnd.y - drawStart.y);

        // Render shape outline
        ctx.strokeRect(x_min, y_min, w_draw, h_draw);
        ctx.fillRect(x_min, y_min, w_draw, h_draw);
      } else if (selectedTool === 'eraser') {
        // Show circular brush preview for eraser
        ctx.beginPath();
        ctx.arc(drawEnd.x, drawEnd.y, 6, 0, Math.PI * 2);
        ctx.strokeStyle = '#ef4444';
        ctx.setLineDash([2, 2]);
        ctx.stroke();
      } else if (selectedTool === 'source') {
        // Show Wi-Fi beacon placement guide
        ctx.beginPath();
        ctx.arc(drawEnd.x, drawEnd.y, 6, 0, Math.PI * 2);
        ctx.strokeStyle = '#a855f7';
        ctx.stroke();
      } else if (selectedTool === 'client') {
        // Show Client placement guide
        ctx.beginPath();
        ctx.arc(drawEnd.x, drawEnd.y, 6, 0, Math.PI * 2);
        ctx.strokeStyle = '#f59e0b';
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Render Suggested Router Position overlay if set
    if (this.suggestedRouterPos) {
      const sp = this.suggestedRouterPos;
      const pulse = Math.sin(this.time * 0.1) * 1.5;
      const radius1 = 6 + pulse;
      const radius2 = 12 + Math.sin(this.time * 0.1 + Math.PI/2) * 2.5;

      ctx.save();
      
      // Draw outer indicator ring
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, radius2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.lineWidth = 0.5;
      ctx.stroke();

      // Draw inner glowing ring
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, radius1, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.85)';
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // Draw center core anchor
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.5;
      ctx.stroke();

      // Text Badge
      ctx.fillStyle = '#10b981';
      ctx.font = 'bold 3.8px sans-serif';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
      ctx.shadowBlur = 3.0;
      ctx.fillText('💡 Ponto Ideal Wi-Fi', sp.x + 5, sp.y + 1.2);
      
      ctx.restore();
    }

    // 6. Draw Client Devices on the map
    if (clients) {
      clients.forEach((cli) => {
        const isSelected = selectedClientId && cli.id === selectedClientId;
        const pulse = Math.sin(this.time * 0.12) * 1.2;

        ctx.save();

        // Pulsing amber halo loop
        ctx.beginPath();
        ctx.arc(cli.x, cli.y, 4.5 + pulse, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
        ctx.lineWidth = 0.55;
        ctx.stroke();

        // White selection halo
        if (isSelected) {
          ctx.beginPath();
          ctx.arc(cli.x, cli.y, 7.0, 0, Math.PI * 2);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 0.65;
          ctx.setLineDash([1.5, 1.0]);
          ctx.stroke();
        }

        // Core marker circle
        ctx.beginPath();
        ctx.arc(cli.x, cli.y, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b'; // amber-500
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.6;
        ctx.stroke();

        // Label
        ctx.fillStyle = isSelected ? '#ffffff' : '#fcd34d';
        ctx.font = 'bold 3.8px sans-serif';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
        ctx.shadowBlur = 3.0;
        ctx.shadowOffsetX = 0.5;
        ctx.shadowOffsetY = 0.5;
        
        ctx.fillText(`📱 ${cli.name}`, cli.x + 5, cli.y + 1.2);
        ctx.restore();
      });
    }

    // Draw visual scale bar (ruler) in 200x130 coordinate space (it will auto-scale)
    ctx.save();
    let scaleDistance = 5;
    if (this.gridScale <= 10) scaleDistance = 2;
    else if (this.gridScale <= 25) scaleDistance = 5;
    else scaleDistance = 10;

    const scaleBarWidth = (scaleDistance * 200) / this.gridScale;
    const startX = 180 - scaleBarWidth;
    const endX = 180;
    const barY = 112;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
    ctx.shadowBlur = 2.0;
    ctx.shadowOffsetX = 0.5;
    ctx.shadowOffsetY = 0.5;

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(startX, barY - 1.5);
    ctx.lineTo(startX, barY);
    ctx.lineTo(endX, barY);
    ctx.lineTo(endX, barY - 1.5);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 3.8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${scaleDistance}m`, startX + scaleBarWidth / 2, barY - 2.5);
    ctx.restore();

    // Draw Calibration Line visual guide
    if (this.isCalibrating && this.calibrationStart && this.calibrationEnd) {
      ctx.save();
      ctx.strokeStyle = '#f59e0b'; // amber color
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(this.calibrationStart.x, this.calibrationStart.y);
      ctx.lineTo(this.calibrationEnd.x, this.calibrationEnd.y);
      ctx.stroke();

      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(this.calibrationStart.x, this.calibrationStart.y, 1.5, 0, Math.PI * 2);
      ctx.arc(this.calibrationEnd.x, this.calibrationEnd.y, 1.5, 0, Math.PI * 2);
      ctx.fill();

      const dx = this.calibrationEnd.x - this.calibrationStart.x;
      const dy = this.calibrationEnd.y - this.calibrationStart.y;
      const distCells = Math.hypot(dx, dy);
      
      ctx.font = 'bold 3.8px sans-serif';
      ctx.fillStyle = '#fcd34d';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
      ctx.shadowBlur = 3.0;
      ctx.fillText(
        `Calibrando: ${distCells.toFixed(1)} células`,
        (this.calibrationStart.x + this.calibrationEnd.x) / 2,
        (this.calibrationStart.y + this.calibrationEnd.y) / 2 - 3
      );
      ctx.restore();
    }

    // Restore the high-res scale context or dummy save
    ctx.restore();
  }

  // Suggest the absolute best location to place a router based on maximum coverage of air cells.
  public findBestRouterPosition(): { x: number; y: number; score: number } | null {
    const w = this.width;
    const h = this.height;
    const scale = this.gridScale / w;

    // Sample targets (for calculating satisfaction) - let's sample every 4 cells
    const targets: { x: number; y: number }[] = [];
    for (let y = 2; y < h - 2; y += 4) {
      for (let x = 2; x < w - 2; x += 4) {
        if (this.obstacle[y * w + x] === this.airCode) {
          targets.push({ x, y });
        }
      }
    }

    if (targets.length === 0) return null;

    // Sample potential router candidates - let's sample every 6 cells
    const candidates: { x: number; y: number }[] = [];
    for (let y = 4; y < h - 4; y += 6) {
      for (let x = 4; x < w - 4; x += 6) {
        if (this.obstacle[y * w + x] === this.airCode) {
          candidates.push({ x, y });
        }
      }
    }

    if (candidates.length === 0) return null;

    let bestX = Math.floor(w / 2);
    let bestY = Math.floor(h / 2);
    let bestScore = -Infinity;

    // We can evaluate each candidate
    for (const c of candidates) {
      let score = 0;
      let coveredCount = 0;
      
      for (const t of targets) {
        const dx = t.x - c.x;
        const dy = t.y - c.y;
        const distCells = Math.sqrt(dx * dx + dy * dy);
        const distance = Math.max(0.5, distCells * scale);

        // Representative indoor model propagation loss (5GHz)
        const pathLoss = 54.0 + 24.0 * Math.log10(distance);
        const wallAttenuation = this.calculateRayWallAttenuation(c.x, c.y, t.x, t.y, 5.18);
        const rssi = 30.0 - pathLoss - wallAttenuation;

        if (rssi >= -65) {
          coveredCount++;
        }
        score += rssi;
      }

      const coverageRatio = coveredCount / targets.length;
      const finalScore = coverageRatio * 10000 + (score / targets.length);

      if (finalScore > bestScore) {
        bestScore = finalScore;
        bestX = c.x;
        bestY = c.y;
      }
    }

    return { x: bestX, y: bestY, score: bestScore };
  }
}
