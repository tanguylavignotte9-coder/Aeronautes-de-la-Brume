import type { FacadeStyle } from './textures';

export type RoofKind = 'verdigris' | 'slate' | 'copper' | 'tile' | 'tin';
export type PlazaKind = 'fountain' | 'statue' | 'garden' | 'market' | 'propeller' | 'retort' | 'anchor';

/** Caractère visuel de chaque ville : matériaux, toits, place centrale. */
export interface CityStyle {
  facade: FacadeStyle;
  walls: string[];
  /** Flèches et clochers. */
  towerWalls: string[];
  towerFacade: FacadeStyle;
  roofs: RoofKind[];
  plaza: PlazaKind;
  /** Fenêtres éclairées la nuit (0..1). */
  lit: number;
  /** Hauteur des toits (multiplicateur). */
  roofPitch: number;
}

const DEFAULT: CityStyle = {
  facade: 'brick', walls: ['#7a3b2a', '#6b4232', '#5e3a2c', '#84502f'], towerWalls: ['#5a3628', '#4e3a30', '#683a26'], towerFacade: 'brick',
  roofs: ['verdigris', 'slate', 'copper'], plaza: 'fountain', lit: 0.4, roofPitch: 1,
};

export const CITY_STYLES: Record<string, CityStyle> = {
  cuivre: DEFAULT,
  // village perché des serres : enduit clair, tuiles, volets peints
  vigie: { facade: 'plaster', walls: ['#a49678', '#988a70', '#ab9c7e', '#8e8470'], towerWalls: ['#908468'], towerFacade: 'plaster', roofs: ['tile', 'tile', 'slate'], plaza: 'garden', lit: 0.45, roofPitch: 1.2 },
  // ville charbonnière : brique noircie, tôle, marché
  cendres: { facade: 'brick', walls: ['#4a2e24', '#3e2a22', '#553528', '#42302a'], towerWalls: ['#3a2a22'], towerFacade: 'brick', roofs: ['tin', 'slate', 'tin'], plaza: 'market', lit: 0.3, roofPitch: 0.7 },
  // ville d'eau : enduit gris-bleu, ardoise
  ondine: { facade: 'plaster', walls: ['#8d9a9c', '#a7aaa0', '#7f8c88', '#9aa39a'], towerWalls: ['#7a8584'], towerFacade: 'stone', roofs: ['slate', 'slate', 'verdigris'], plaza: 'fountain', lit: 0.4, roofPitch: 1.1 },
  // chantiers aéronavals : bois goudronné et brique
  haubans: { facade: 'planks', walls: ['#4a3a2c', '#5a4330', '#3e3226', '#54402e'], towerWalls: ['#6b4232', '#5e3a2c'], towerFacade: 'brick', roofs: ['copper', 'tin', 'slate'], plaza: 'anchor', lit: 0.4, roofPitch: 0.9 },
  // chimistes : pierre verdâtre, tôle
  vitriol: { facade: 'stone', walls: ['#6e7268', '#5f655c', '#73776a', '#666a5e'], towerWalls: ['#5a5e54'], towerFacade: 'stone', roofs: ['tin', 'verdigris', 'slate'], plaza: 'retort', lit: 0.35, roofPitch: 0.8 },
  // administrative : pierre de taille claire, combles à la Mansart
  chancellerie: { facade: 'stone', walls: ['#8a8170', '#80786a', '#776f60', '#8e8574'], towerWalls: ['#7c7464'], towerFacade: 'stone', roofs: ['slate', 'verdigris', 'slate'], plaza: 'statue', lit: 0.55, roofPitch: 1.25 },
  // motoristes : brique orangée, tôle
  helices: { facade: 'brick', walls: ['#7a4a2a', '#6a4028', '#82502e', '#704628'], towerWalls: ['#5a3628'], towerFacade: 'brick', roofs: ['tin', 'copper', 'tin'], plaza: 'propeller', lit: 0.4, roofPitch: 0.8 },
  // bas quartier : planches et tôles rapiécées
  rouille: { facade: 'planks', walls: ['#5a4636', '#4e4034', '#6a5040', '#47392e'], towerWalls: ['#4e3a30'], towerFacade: 'brick', roofs: ['tin', 'tin', 'tin'], plaza: 'market', lit: 0.3, roofPitch: 0.6 },
  // haute ville : enduit rosé et crème, cuivre
  ecluse: { facade: 'plaster', walls: ['#a88e80', '#ae9c84', '#98887a', '#a49280'], towerWalls: ['#9a8c78'], towerFacade: 'stone', roofs: ['verdigris', 'copper', 'slate'], plaza: 'garden', lit: 0.6, roofPitch: 1.15 },
};

export const styleOf = (id: string): CityStyle => CITY_STYLES[id] ?? DEFAULT;
