/**
 * Plafond nuageux : au-dessus des tours, une couche de nuages trouée. On ne vole pas
 * impunément au-dessus de tout : l'air s'y raréfie (le ballon porte mal), le courant
 * d'altitude secoue et le givre charge l'enveloppe.
 */
export const CLOUD_BASE = 250;
export const CLOUD_TOP = 330;
/** Au-dessus, l'air se raréfie vite. */
export const THIN_AIR = 210;
