import * as THREE from 'three';
import { brickTexture, roofTexture, envelopeTexture, cobbleTexture, boardsTexture, grainTexture, patinaTexture, renderTexture, goreTexture, reflectionTexture } from './textures';
import { PORTHOLES, PORTHOLE_R } from '../../shared/sim/shipLayout';

/** Palette de matériaux partagés (créés une fois). */
let cache: ReturnType<typeof build> | null = null;
export function mats() { return (cache ??= build()); }

/** Ciel sommaire reflété par tous les métaux (une seule carte partagée). */
let skyTex: THREE.CanvasTexture | null = null;
const sky = () => (skyTex ??= reflectionTexture());
/** Métaux du monde dont les reflets suivent l'heure, avec leur intensité de plein jour. */
const worldMetals: { m: THREE.MeshStandardMaterial; k: number }[] = [];
/** Matériau métallique du décor : reflète le ciel, s'éteint la nuit. */
export function worldMetal(p: THREE.MeshStandardMaterialParameters, k = 0.8): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ envMap: sky(), envMapIntensity: k, ...p });
  worldMetals.push({ m, k });
  return m;
}

function build() {
  const deck = boardsTexture('#86674a', 31, 12, 10), dark = boardsTexture('#6a4a35', 41, 12, 9);
  return {
    deck: new THREE.MeshStandardMaterial({ map: deck, roughness: 0.85 }),
    darkWood: new THREE.MeshStandardMaterial({ map: dark, roughness: 0.8 }),
    brass: worldMetal({ color: 0xb58a3c, metalness: 0.85, roughness: 0.36 }),
    copper: worldMetal({ map: patinaTexture('#9c6039', '70,120,100', 64, 0.055), metalness: 0.7, roughness: 0.45 }),
    iron: worldMetal({ map: patinaTexture('#57524d', '110,60,30', 62, 0.06), metalness: 0.55, roughness: 0.58 }),
    blackIron: worldMetal({ color: 0x35322f, metalness: 0.5, roughness: 0.6 }),
    envelope: new THREE.MeshStandardMaterial({ map: envelopeTexture(), roughness: 0.95, side: THREE.DoubleSide }),
    rope: new THREE.LineBasicMaterial({ color: 0x3b3024 }),
    brick: new THREE.MeshStandardMaterial({ map: brickTexture('#7c4634'), roughness: 0.9 }),
    stone: new THREE.MeshStandardMaterial({ map: renderTexture('#8f8676', 71), roughness: 0.95 }),
    cobble: new THREE.MeshStandardMaterial({ map: cobbleTexture(), roughness: 0.9 }),
    rustIron: worldMetal({ map: patinaTexture('#6b5143', '130,62,28', 65, 0.055), metalness: 0.45, roughness: 0.68 }),
    verdigris: worldMetal({ map: patinaTexture('#5d917d', '40,60,50', 66, 0.055), metalness: 0.4, roughness: 0.58 }),
    roofSlate: new THREE.MeshStandardMaterial({ map: roofTexture('slate'), roughness: 0.75, metalness: 0.05 }),
    roofCopper: worldMetal({ map: roofTexture('verdigris'), roughness: 0.55, metalness: 0.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fb8b0, transparent: true, opacity: 0.28, roughness: 0.1, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide, envMap: sky(), envMapIntensity: 0.5 }),
    coal: new THREE.MeshStandardMaterial({ color: 0x2a2928, roughness: 0.55, metalness: 0.2 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3d5a63, transparent: true, opacity: 0.85, roughness: 0.1 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0x7a5442, roughness: 1, side: THREE.DoubleSide }),
    bulbOff: new THREE.MeshStandardMaterial({ color: 0x6b5f4a, emissive: 0xffb060, emissiveIntensity: 0 }),
    fire: new THREE.MeshBasicMaterial({ color: 0xff7a20 }),
  };
}

/* ---------------- matériaux du dirigeable ---------------- */

let shipCache: ReturnType<typeof buildShip> | null = null;
/** Palette du bord : bois en longues lames, métaux qui reflètent le ciel. */
export function shipMats() { return (shipCache ??= buildShip()); }

/** Reflets des métaux, bord et décor : pleins au grand jour, presque nuls la nuit ou sous le pont. */
export function setShipReflections(k: number) {
  const M = shipMats();
  for (const m of [M.brass, M.copper, M.iron, M.blackIron]) m.envMapIntensity = k;
  for (const w of worldMetals) w.m.envMapIntensity = k * w.k;
}

/** Perce le matériau aux hublots (géométrie déjà dans le repère du navire). */
function pierce(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const list = PORTHOLES.map((h) => `vec3(${[h.side, h.y, h.z].map((v) => v.toFixed(3)).join(',')})`);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vShip;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvShip = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vShip;')
      .replace('#include <map_fragment>', `#include <map_fragment>\n${list.map((v) => `{ vec3 h = ${v}; if (vShip.x * h.x > 2.6 && length(vShip.yz - h.yz) < ${PORTHOLE_R.toFixed(3)}) discard; }`).join('\n')}`);
  };
  m.customProgramCacheKey = () => 'hublots';
  return m;
}

function buildShip() {
  const base = mats();
  const metal = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ envMap: sky(), envMapIntensity: 0.6, ...p });
  const dark = boardsTexture('#745039', 41, 12, 8);
  return {
    ...base,
    deck: new THREE.MeshStandardMaterial({ map: boardsTexture('#8d6d49', 31, 14, 9), roughness: 0.82 }),
    darkWood: new THREE.MeshStandardMaterial({ map: dark, roughness: 0.75 }),
    /** Petites pièces de bois, sans joints. */
    wood: new THREE.MeshStandardMaterial({ map: grainTexture('#6e482b'), roughness: 0.65 }),
    cabin: pierce(new THREE.MeshStandardMaterial({ map: dark, roughness: 0.8 })),
    hull: pierce(new THREE.MeshStandardMaterial({ map: boardsTexture('#805535', 51, 10, 7), roughness: 0.7 })),
    brass: metal({ color: 0xb58a3c, metalness: 0.85, roughness: 0.34 }),
    copper: metal({ map: patinaTexture('#a2653c', '70,120,100', 61), metalness: 0.75, roughness: 0.42 }),
    iron: metal({ map: patinaTexture('#57524d', '110,60,30', 62), metalness: 0.6, roughness: 0.52 }),
    blackIron: metal({ color: 0x35322f, metalness: 0.55, roughness: 0.55 }),
    canvas: new THREE.MeshStandardMaterial({ map: goreTexture(), roughness: 0.95, side: THREE.DoubleSide }),
    redCanvas: new THREE.MeshStandardMaterial({ map: goreTexture(), color: 0xa8483a, roughness: 0.95, side: THREE.DoubleSide }),
    webbing: new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95, side: THREE.DoubleSide }),
    hemp: new THREE.MeshStandardMaterial({ color: 0x8a7350, roughness: 1 }),
    leather: new THREE.MeshStandardMaterial({ color: 0x5a3520, roughness: 0.8 }),
    sack: new THREE.MeshStandardMaterial({ color: 0x9a8560, roughness: 1 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8e2a1e, roughness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: 0xd8d0bc, roughness: 0.8 }),
  };
}
