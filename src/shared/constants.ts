/** Fréquence de la simulation autoritaire (identique serveur / client). */
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const GRAVITY = 9.81;

/** Altitude (m) du sommet de la mer de brume toxique. */
export const FOG_TOP = 0;
/** Durée d'une journée de jeu en secondes réelles (1 h de jeu = 1 min). */
export const DAY_LENGTH_S = 24 * 120; // une heure de jeu = 2 minutes réelles
export const START_HOUR = 6.5;

export const PLAYER_RADIUS = 0.3;
export const PLAYER_HALF_HEIGHT = 0.6;
export const PLAYER_EYE = 1.65;
export const REACH = 2.6;

export const WORLD_SEED = 1337;
