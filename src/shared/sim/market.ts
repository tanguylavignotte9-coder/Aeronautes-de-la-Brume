/**
 * Marché basique d'offre et de demande entre les villes.
 *
 * - Chaque marchandise appartient à une catégorie ; chaque ville a des besoins par catégorie
 *   (sa spécialisation : la houillère veut des vivres, le chantier du métal…).
 * - Pour chaque ville et chaque marchandise qu'elle ne produit pas, un indice de demande
 *   (0,15 .. 2,2) : il baisse quand on lui livre cette marchandise, remonte vers son niveau
 *   de base avec le temps, et bondit lors d'une pénurie.
 * - Les sociétés expédient de préférence là où la demande est forte, et la prime suit la
 *   demande (et la valeur de la marchandise) au moment où l'offre est publiée.
 */

export type GoodCat =
  | 'metal' | 'mecanique' | 'instruments' | 'vivres' | 'boissons' | 'textile' | 'verre' | 'eau'
  | 'chimie' | 'sante' | 'papier' | 'valeurs' | 'navale' | 'energie' | 'cuir' | 'luxe'
  | 'combustible' | 'construction' | 'recup' | 'menage';

/** Valeur relative d'une catégorie (multiplie la prime). */
export const CAT_VALUE: Record<GoodCat, number> = {
  metal: 0.9, mecanique: 1.1, instruments: 1.3, vivres: 0.8, boissons: 1.0, textile: 1.0, verre: 1.05, eau: 0.7,
  chimie: 1.1, sante: 1.3, papier: 0.95, valeurs: 1.5, navale: 1.0, energie: 1.15, cuir: 0.95, luxe: 1.4,
  combustible: 0.7, construction: 0.75, recup: 0.6, menage: 0.9,
};

export const CAT_LABEL: Record<GoodCat, string> = {
  metal: 'Métaux', mecanique: 'Mécanique', instruments: 'Instruments', vivres: 'Vivres', boissons: 'Boissons',
  textile: 'Textiles', verre: 'Verrerie', eau: 'Eau', chimie: 'Chimie', sante: 'Santé', papier: 'Papier',
  valeurs: 'Valeurs', navale: 'Aéronavale', energie: 'Électricité', cuir: 'Cuirs', luxe: 'Luxe',
  combustible: 'Combustibles', construction: 'Construction', recup: 'Récupération', menage: 'Ménage',
};

/** Catalogue : marchandise -> catégorie. */
export const GOODS: Record<string, GoodCat> = {
  // Haute-Cuivre
  'Pièces mécaniques': 'mecanique', 'Rivets': 'metal', 'Engrenages': 'mecanique', 'Tuyauterie': 'metal',
  'Vannes en laiton': 'mecanique', 'Mouvements d\'horlogerie': 'instruments', 'Manomètres': 'instruments',
  'Fil de laiton': 'metal', 'Plaques de cuivre': 'metal', 'Bière': 'boissons', 'Malt': 'vivres',
  // La Vigie
  'Vivres': 'vivres', 'Conserves': 'vivres', 'Semences': 'vivres', 'Tissus': 'textile', 'Laine cardée': 'textile',
  'Lampes': 'menage', 'Mèches et huile': 'combustible', 'Farine': 'vivres', 'Son': 'vivres', 'Miel': 'vivres', 'Cire': 'menage',
  // Port-des-Cendres
  'Charbon fin': 'combustible', 'Coke': 'combustible', 'Ferraille': 'recup', 'Tôles': 'metal', 'Verre': 'verre',
  'Bonbonnes': 'verre', 'Briques réfractaires': 'construction', 'Tuiles': 'construction', 'Chaux': 'construction', 'Ciment': 'construction',
  // Sainte-Ondine
  'Eau potable': 'eau', 'Eau distillée': 'eau', 'Pompes': 'mecanique', 'Robinets': 'mecanique', 'Linge': 'textile',
  'Savon': 'menage', 'Glace': 'vivres', 'Vivres frais': 'vivres', 'Tonneaux': 'menage', 'Citernes': 'metal',
  // Les Haubans
  'Membrures': 'navale', 'Nacelles': 'navale', 'Cordages': 'navale', 'Haubans': 'navale', 'Toile d\'enveloppe': 'navale',
  'Bâches': 'textile', 'Goudron': 'navale', 'Brai': 'navale', 'Poulies': 'navale', 'Ferrures de gréement': 'navale',
  // Saint-Vitriol
  'Acides': 'chimie', 'Sels': 'chimie', 'Remèdes': 'sante', 'Masques filtrants': 'sante', 'Teintures': 'chimie',
  'Pigments': 'chimie', 'Poudre de mine': 'chimie', 'Mèches lentes': 'chimie', 'Soude': 'chimie', 'Glycérine': 'chimie',
  // La Chancellerie
  'Cartes de navigation': 'papier', 'Journaux': 'papier', 'Papier': 'papier', 'Encre': 'papier',
  'Valeurs scellées': 'valeurs', 'Monnaie': 'valeurs', 'Registres': 'papier', 'Livres': 'papier', 'Actes notariés': 'valeurs',
  // Gué-des-Hélices
  'Machines à vapeur': 'mecanique', 'Pistons': 'mecanique', 'Hélices': 'navale', 'Moyeux': 'navale',
  'Accumulateurs': 'energie', 'Fil de cuivre': 'energie', 'Roulements': 'mecanique', 'Ressorts': 'mecanique',
  'Boussoles': 'instruments', 'Altimètres': 'instruments',
  // Basse-Rouille
  'Champignons': 'vivres', 'Vivres séchés': 'vivres', 'Chiffons': 'recup', 'Ferraille triée': 'recup', 'Cuir': 'cuir',
  'Courroies': 'cuir', 'Vêtements usagés': 'textile', 'Couvertures': 'textile', 'Eau-de-vie': 'boissons', 'Alcool à brûler': 'combustible',
  // Belle-Écluse
  'Soieries': 'luxe', 'Dentelles': 'luxe', 'Parfums': 'luxe', 'Savons fins': 'luxe', 'Confiseries': 'luxe', 'Thé': 'luxe',
  'Argenterie': 'luxe', 'Bijoux': 'luxe', 'Vins fins': 'boissons', 'Liqueurs': 'boissons',
};

export const catOf = (good: string): GoodCat => GOODS[good] ?? 'menage';

/** Demande de base d'une ville pour une marchandise (d'après ses besoins). */
export function baseDemand(needs: Partial<Record<GoodCat, number>>, good: string): number {
  return 0.4 + (needs[catOf(good)] ?? 0.1);
}

export const DEMAND_MIN = 0.15;
export const DEMAND_MAX = 2.2;

/** Facteur appliqué à la prime selon l'indice de demande (≈ 0,4 .. 1,4). */
export const demandFactor = (d: number) => 0.3 + 0.5 * d;

/** État du marché d'une ville (synchronisé avec les clients). */
export interface CityMarket {
  /** Indice de demande par marchandise (uniquement celles que la ville ne produit pas). */
  demand: Record<string, number>;
  /** Valeur relevée il y a quelques minutes (tendance affichée à la Bourse). */
  ref: Record<string, number>;
  /** Pénuries en cours : marchandise -> heure de jeu de fin. */
  shortage: Record<string, number>;
}
