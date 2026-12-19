/**
 * Objets portés par le personnage : vivres, outils, pièces de rechange, gadgets.
 * Données simples, partagées entre simulation (achats, réparations) et rendu.
 */
export type ItemId =
  | 'pain' | 'saucisson' | 'pomme' | 'conserve' | 'eau' | 'biere' | 'thermos'
  | 'cle' | 'marteau' | 'aiguille' | 'burette'
  | 'joint' | 'rustine' | 'tole' | 'fusible'
  | 'lanterne' | 'longuevue' | 'montre' | 'boussole'
  | 'disque_valse' | 'disque_java' | 'disque_marche';

export type ItemCat = 'vivres' | 'outil' | 'piece' | 'gadget' | 'disque';

export interface ItemDef {
  id: ItemId;
  name: string;
  /** Petite ligne descriptive (étiquette de prix, sac). */
  desc: string;
  cat: ItemCat;
  price: number;
  /** Pile maximale par case. */
  stack: number;
  /** Rassasie (0..1) et désaltère (0..1) à chaque prise. */
  food?: number;
  drink?: number;
  /** Nombre de prises/usages d'un exemplaire (thermos, burette). */
  uses?: number;
  /** Couleur dominante (icône, maquette). */
  color: number;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  pain: { id: 'pain', name: 'Miche de pain', desc: 'Rassasie bien', cat: 'vivres', price: 3, stack: 4, food: 0.35, color: 0xc08a48 },
  saucisson: { id: 'saucisson', name: 'Saucisson', desc: 'Rassasie, donne soif', cat: 'vivres', price: 5, stack: 3, food: 0.5, drink: -0.08, color: 0x7a2a22 },
  pomme: { id: 'pomme', name: 'Pomme', desc: 'Un peu de faim, un peu de soif', cat: 'vivres', price: 1, stack: 6, food: 0.12, drink: 0.08, color: 0xb83a2a },
  conserve: { id: 'conserve', name: 'Ration en conserve', desc: 'Pour les longues traversées', cat: 'vivres', price: 7, stack: 3, food: 0.7, color: 0x8a8a7a },
  eau: { id: 'eau', name: 'Bouteille d\'eau', desc: 'Désaltère', cat: 'vivres', price: 2, stack: 4, drink: 0.4, color: 0x7aa6b8 },
  biere: { id: 'biere', name: 'Bière de la Tour', desc: 'Désaltère, réchauffe le cœur', cat: 'vivres', price: 3, stack: 4, drink: 0.3, food: 0.05, color: 0xb88a2a },
  thermos: { id: 'thermos', name: 'Thermos de café', desc: '4 tasses · se remplit au poêle de bord', cat: 'vivres', price: 9, stack: 1, drink: 0.25, uses: 4, color: 0x4a5a48 },
  cle: { id: 'cle', name: 'Clé à molette', desc: 'Outil : joints, raccords', cat: 'outil', price: 14, stack: 1, color: 0x8a8a90 },
  marteau: { id: 'marteau', name: 'Marteau à riveter', desc: 'Outil : tôles de coque', cat: 'outil', price: 12, stack: 1, color: 0x5a4030 },
  aiguille: { id: 'aiguille', name: 'Nécessaire de voilier', desc: 'Outil : coutures de l\'enveloppe', cat: 'outil', price: 10, stack: 1, color: 0xd8c8a0 },
  burette: { id: 'burette', name: 'Burette d\'huile', desc: '5 graissages · paliers de la machine', cat: 'outil', price: 8, stack: 1, uses: 5, color: 0xb08a30 },
  joint: { id: 'joint', name: 'Joint de vapeur', desc: 'Pièce : fuite de vapeur (+ clé)', cat: 'piece', price: 6, stack: 5, color: 0x2a2a2a },
  rustine: { id: 'rustine', name: 'Rustine d\'enveloppe', desc: 'Pièce : accroc (+ nécessaire)', cat: 'piece', price: 8, stack: 5, color: 0xe0d4b0 },
  tole: { id: 'tole', name: 'Tôle et rivets', desc: 'Pièce : bordé enfoncé (+ marteau)', cat: 'piece', price: 10, stack: 4, color: 0x7a6a5a },
  fusible: { id: 'fusible', name: 'Fusible en porcelaine', desc: 'Pièce : alternateur grillé', cat: 'piece', price: 4, stack: 5, color: 0xf0ece0 },
  lanterne: { id: 'lanterne', name: 'Lanterne-tempête', desc: 'Éclaire en main la nuit', cat: 'gadget', price: 16, stack: 1, color: 0xc89040 },
  longuevue: { id: 'longuevue', name: 'Longue-vue de marine', desc: 'En main : grossit bien plus (clic droit)', cat: 'gadget', price: 24, stack: 1, color: 0xb58a3c },
  montre: { id: 'montre', name: 'Montre de gousset', desc: 'En main : l\'heure exacte', cat: 'gadget', price: 18, stack: 1, color: 0xd8b060 },
  boussole: { id: 'boussole', name: 'Boussole de poche', desc: 'En main : le nord', cat: 'gadget', price: 11, stack: 1, color: 0x9a7a40 },
  disque_valse: { id: 'disque_valse', name: 'Disque « Valse des brumes »', desc: 'Pour le gramophone', cat: 'disque', price: 6, stack: 1, color: 0x1a1a1a },
  disque_java: { id: 'disque_java', name: 'Disque « Java du quai »', desc: 'Pour le gramophone', cat: 'disque', price: 6, stack: 1, color: 0x1a1a1a },
  disque_marche: { id: 'disque_marche', name: 'Disque « Marche des aéronautes »', desc: 'Pour le gramophone', cat: 'disque', price: 6, stack: 1, color: 0x1a1a1a },
};

export interface ItemStack { id: ItemId; n: number; /** usages restants (thermos, burette) */ uses?: number }

/** Cases 0..4 : barre d'objets (touches 1 à 5) ; 5..12 : sac. */
export const HOTBAR = 5;
export const INV_SIZE = 13;

/** Magasins des villes : ce que chacun vend. */
export type ShopKind = 'epicerie' | 'chandlerie' | 'quincaillerie';
export const SHOPS: Record<ShopKind, { name: string; sign: string; items: ItemId[] }> = {
  epicerie: { name: 'Épicerie du quai', sign: 'ÉPICERIE · VIVRES', items: ['pain', 'saucisson', 'pomme', 'conserve', 'eau', 'biere', 'thermos'] },
  chandlerie: { name: 'Chandlerie aéronavale', sign: 'CHANDLERIE · PIÈCES', items: ['joint', 'rustine', 'tole', 'fusible', 'burette', 'aiguille'] },
  quincaillerie: { name: 'Quincaillerie & curiosités', sign: 'OUTILS · GADGETS', items: ['cle', 'marteau', 'lanterne', 'longuevue', 'montre', 'boussole', 'disque_valse', 'disque_java', 'disque_marche'] },
};

export function emptyInventory(): (ItemStack | null)[] {
  return Array.from({ length: INV_SIZE }, () => null);
}

/** Ajoute un exemplaire ; renvoie false si le sac est plein. */
export function invAdd(inv: (ItemStack | null)[], id: ItemId, n = 1): boolean {
  const d = ITEMS[id];
  for (let k = 0; k < n; k++) {
    const same = inv.find((s) => s && s.id === id && s.n < d.stack && d.uses === undefined);
    if (same) { same.n++; continue; }
    const free = inv.findIndex((s) => !s);
    if (free < 0) return false;
    inv[free] = { id, n: 1, uses: d.uses };
  }
  return true;
}

export function invHas(inv: (ItemStack | null)[], id: ItemId): boolean {
  return inv.some((s) => s && s.id === id && (s.uses === undefined || s.uses > 0));
}

/** Retire un exemplaire (ou un usage, pour les objets à usages). */
export function invTake(inv: (ItemStack | null)[], id: ItemId, useOnly = false): boolean {
  const i = inv.findIndex((s) => s && s.id === id && (s.uses === undefined || s.uses > 0));
  if (i < 0) return false;
  const s = inv[i]!;
  if (s.uses !== undefined) { s.uses--; if (!useOnly && s.uses <= 0 && ITEMS[id].cat !== 'vivres') inv[i] = null; return true; }
  s.n--;
  if (s.n <= 0) inv[i] = null;
  return true;
}
