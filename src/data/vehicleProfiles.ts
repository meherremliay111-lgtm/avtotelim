import type { VehicleModelId } from '../sim/types';

export interface VehicleProfile {
  id: VehicleModelId;
  name: string;
  description: string;
  drivingStyle: string;
  plate: string;
  // Stylized geometry and approximate tuning for practice, not manufacturer specifications.
  scale: readonly [number, number, number];
  wheelbase: number;
  acceleration: number;
  maxSpeedKmh: number;
  steering: number;
  grille: readonly [number, number];
  lamp: readonly [number, number];
}

export const VEHICLE_PROFILES: Record<VehicleModelId, VehicleProfile> = {
  bmw_m5: {id:'bmw_m5', name:'BMW M5', description:'Sport sedan', drivingStyle:'Çevik, güclü sürətlənmə', plate:'90-MB-202',scale:[1,1,1],wheelbase:2.98,acceleration:7.8,maxSpeedKmh:252,steering:0.58,grille:[0.75,0.22],lamp:[1,1]},
  mercedes_e: {id:'mercedes_e', name:'Mercedes-Benz E-Class', description:'Komfort sedan', drivingStyle:'Yumşaq, stabil sürüş', plate:'10-ME-202',scale:[1.01,1.035,1.015],wheelbase:2.96,acceleration:5.6,maxSpeedKmh:225,steering:0.55,grille:[1.08,0.27],lamp:[1.12,1.15]},
  toyota_prius: {id:'toyota_prius', name:'Toyota Prius', description:'Hibrid liftbek', drivingStyle:'Qənaətcil, tədrici sürətlənmə', plate:'99-TP-202',scale:[0.94,1.02,0.93],wheelbase:2.75,acceleration:3.9,maxSpeedKmh:175,steering:0.59,grille:[0.76,0.09],lamp:[1.16,0.65]},
  hyundai_elantra: {id:'hyundai_elantra', name:'Hyundai Elantra', description:'Müasir sedan', drivingStyle:'Balanslı, rahat idarəetmə', plate:'77-HE-202',scale:[0.94,0.99,0.94],wheelbase:2.72,acceleration:4.2,maxSpeedKmh:195,steering:0.57,grille:[1.39,0.29],lamp:[1.17,0.7]},
  kia_rio: {id:'kia_rio', name:'Kia Rio', description:'Kompakt sedan', drivingStyle:'Şəhərdə çevik manevr', plate:'20-KR-202',scale:[0.9,1.01,0.88],wheelbase:2.58,acceleration:3.6,maxSpeedKmh:180,steering:0.61,grille:[0.88,0.14],lamp:[0.91,1.24]},
  lada_2107: {id:'lada_2107', name:'Lada 2107', description:'Klassik sedan', drivingStyle:'Tədrici, klassik sürüş', plate:'50-LA-202',scale:[0.86,1.04,0.85],wheelbase:2.43,acceleration:2.8,maxSpeedKmh:145,steering:0.62,grille:[1.13,0.24],lamp:[0.94,1.7]},
};
export function getVehicleProfile(id?: VehicleModelId): VehicleProfile {
  return (id && VEHICLE_PROFILES[id]) || VEHICLE_PROFILES.bmw_m5;
}

// Original, model-inspired visual and audio presets for the training simulator.
export const VEHICLE_STYLE = {
  bmw_m5: { cabin: 'İdman salonu', upholstery: 0x202631, accent: 0x93a6b9, screen: 'wide', spokes: 10, shoulder: 1.0, nose: 0.94, deck: 0.83, sound: { pulses: 4, pitch: 0.82, bass: 0.96, brightness: 0.62, volume: 0.9 } },
  mercedes_e: { cabin: 'Komfort salonu', upholstery: 0x9d7759, accent: 0xb9b2a4, screen: 'wide', spokes: 12, shoulder: 0.99, nose: 0.9, deck: 0.88, sound: { pulses: 3, pitch: 0.93, bass: 0.8, brightness: 0.45, volume: 0.67 } },
  toyota_prius: { cabin: 'Hibrid salonu', upholstery: 0x374c52, accent: 0x80dfd7, screen: 'center', spokes: 5, shoulder: 0.96, nose: 0.84, deck: 0.88, sound: { pulses: 2, pitch: 1.28, bass: 0.36, brightness: 0.26, volume: 0.32 } },
  hyundai_elantra: { cabin: 'Rəqəmsal salon', upholstery: 0x313b48, accent: 0x82b1e5, screen: 'wide', spokes: 7, shoulder: 1.0, nose: 0.87, deck: 0.84, sound: { pulses: 2, pitch: 1.08, bass: 0.67, brightness: 0.62, volume: 0.55 } },
  kia_rio: { cabin: 'Kompakt salon', upholstery: 0x42464d, accent: 0xc9d0d8, screen: 'center', spokes: 4, shoulder: 0.95, nose: 0.91, deck: 0.81, sound: { pulses: 2, pitch: 1.17, bass: 0.52, brightness: 0.76, volume: 0.57 } },
  lada_2107: { cabin: 'Klassik analoq salon', upholstery: 0x674938, accent: 0xc4a177, screen: 'analog', spokes: 6, shoulder: 0.99, nose: 0.99, deck: 0.96, sound: { pulses: 2, pitch: 0.97, bass: 0.86, brightness: 0.94, volume: 0.79 } },
} as const;
