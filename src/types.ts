export type MaterialType = 'air' | 'wood' | 'glass' | 'brick' | 'concrete';

export interface MaterialProperties {
  id: MaterialType;
  name: string;
  color: string;
  borderColor: string;
  rgb: [number, number, number];
  refractiveIndex: number; // For wave speed, c_factor = 1 / refractiveIndex
  attenuation: number; // Damping absorption factor
  description: string;
  epsilon_r: number;        // Relative permittivity from IEEE research
  conductivity: number;     // Conductivity in Siemens/meter
  lossTangent: number;      // Loss tangent
  thickness: number;        // Standard architectural wall thickness in meters
}

export const MATERIALS: Record<MaterialType, MaterialProperties> = {
  air: {
    id: 'air',
    name: 'Ar',
    color: 'rgba(0, 0, 0, 0)',
    borderColor: 'transparent',
    rgb: [0, 0, 0],
    refractiveIndex: 1.0,
    attenuation: 0.001,
    description: 'Ar livre, ideal para propagação de sinal sem entraves.',
    epsilon_r: 1.0,
    conductivity: 0.0,
    lossTangent: 0.0,
    thickness: 1.0
  },
  wood: {
    id: 'wood',
    name: 'Madeira',
    color: 'rgb(239, 68, 68)', // Red
    borderColor: 'border-red-500',
    rgb: [255, 0, 0],
    refractiveIndex: 1.4,
    attenuation: 0.03,
    description: 'Atenuação moderada. Portas, painéis e móveis de madeira.',
    epsilon_r: 3.0,
    conductivity: 0.003,
    lossTangent: 0.012,
    thickness: 0.05
  },
  glass: {
    id: 'glass',
    name: 'Vidro',
    color: 'rgb(34, 197, 94)', // Green
    borderColor: 'border-green-500',
    rgb: [0, 255, 0],
    refractiveIndex: 1.5,
    attenuation: 0.008,
    description: 'Baixa atenuação, mas causa forte reflexão e refração.',
    epsilon_r: 6.0,
    conductivity: 0.0015,
    lossTangent: 0.008,
    thickness: 0.012
  },
  brick: {
    id: 'brick',
    name: 'Tijolo',
    color: 'rgb(59, 130, 246)', // Blue
    borderColor: 'border-blue-500',
    rgb: [0, 0, 255],
    refractiveIndex: 2.0,
    attenuation: 0.09,
    description: 'Atenuação forte. Paredes externas e paredes internas estruturais.',
    epsilon_r: 4.4,
    conductivity: 0.018,
    lossTangent: 0.035,
    thickness: 0.12
  },
  concrete: {
    id: 'concrete',
    name: 'Concreto',
    color: 'rgb(241, 245, 249)', // White-ish / gray
    borderColor: 'border-gray-300',
    rgb: [255, 255, 255],
    refractiveIndex: 3.0,
    attenuation: 0.25,
    description: 'Atenuação altíssima. Colunas de concreto armado e vigas.',
    epsilon_r: 6.5,
    conductivity: 0.045,
    lossTangent: 0.08,
    thickness: 0.20
  }
};

export const getRealFrequencyValue = (band: '2.4GHz' | '5GHz', channel: number): number => {
  if (band === '2.4GHz') {
    // Standard Wi-Fi 2.4GHz channels: 1 (2.412 GHz), 6 (2.437 GHz), 11 (2.462 GHz)
    if (channel === 1) return 2.412;
    if (channel === 6) return 2.437;
    if (channel === 11) return 2.462;
    return 2.412 + (channel - 1) * 0.005;
  } else {
    // 5GHz channels: 36 (5.18 GHz), 40 (5.20 GHz), 44 (5.22 GHz), 48 (5.24 GHz), 149 (5.745 GHz), 153 (5.765 GHz), 157 (5.785 GHz), 161 (5.805 GHz)
    if (channel === 36) return 5.180;
    if (channel === 40) return 5.200;
    if (channel === 44) return 5.220;
    if (channel === 48) return 5.240;
    if (channel === 149) return 5.745;
    if (channel === 153) return 5.765;
    if (channel === 157) return 5.785;
    if (channel === 161) return 5.805;
    return 5.180 + (channel - 36) * 0.020;
  }
};

export interface RouterSource {
  id: string;
  x: number; // Grid coordinate X
  y: number; // Grid coordinate Y
  name: string;
  power: number; // Amplitude multiplier (e.g. 0.5 to 2.0)
  frequency: number; // Wave frequency (related to 2.4 / 5 / 6 GHz)
  enabled: boolean;
  color: string; // Color identifier for source visualizations
  phaseOffset: number; // For simulating multiple antennas / interference manipulation
  ssids?: string[]; // Up to 4 SSIDs representing different networks
  channel?: number; // Wi-Fi channel (e.g. 1, 6, 11 for 2.4GHz OR 36, 40 etc for 5GHz)
  frequencyBand?: '2.4GHz' | '5GHz'; // Operational band
}

export type ToolType = 'move' | 'source' | 'client' | 'wood' | 'glass' | 'brick' | 'concrete' | 'eraser';

export interface ClientDevice {
  id: string;
  name: string;
  x: number;
  y: number;
  color: string;
}

export type VisualizationMode = 'waves' | 'heatmap' | 'blended';

export interface FloatingPanelState {
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  zIndex: number;
}

export interface SimulationStats {
  coveragePercent: number; // % of grid with signal > threshold
  deadZonePercent: number; // % of grid with signal < threshold
  avgSignalDb: number; // average signal intensity
  maxSignalDb: number;
  totalObstaclesPercent: number;
}
