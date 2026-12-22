import * as THREE from 'three';
import { planksTexture, metalTexture, brickTexture, envelopeTexture, cobbleTexture, boardsTexture, grainTexture, patinaTexture, goreTexture, reflectionTexture } from './textures';
import { PORTHOLES, PORTHOLE_R } from '../../shared/sim/shipLayout';

/** Palette de matériaux partagés (créés une fois). */
let cache: ReturnType<typeof build> | null = null;
export function mats() { return (cache ??= build()); }

function build() {
  const planks = planksTexture();
  const darkPlanks = planksTexture('#3e2a1c');
  const iron = metalTexture('#3a3633', 3, 0.5);
  const copper = metalTexture('#8f5a34', 4, 0.2);
  const brick = brickTexture();
  return {
    deck: new THREE.MeshStandardMaterial({ map: planks, roughness: 0.85 }),
    darkWood: new THREE.MeshStandardMaterial({ map: darkPlanks, roughness: 0.8 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb58a3c, metalness: 0.85, roughness: 0.35 }),
    copper: new THREE.MeshStandardMaterial({ map: copper, metalness: 0.7, roughness: 0.45 }),
    iron: new THREE.MeshStandardMaterial({ map: iron, metalness: 0.6, roughness: 0.6 }),
    blackIron: new THREE.MeshStandardMaterial({ color: 0x1f1d1b, metalness: 0.5, roughness: 0.7 }),
    envelope: new THREE.MeshStandardMaterial({ map: envelopeTexture(), roughness: 0.95, side: THREE.DoubleSide }),
    rope: new THREE.LineBasicMaterial({ color: 0x3b3024 }),
    brick: new THREE.MeshStandardMaterial({ map: brick, roughness: 0.9 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x6f675c, roughness: 0.95 }),
    cobble: new THREE.MeshStandardMaterial({ map: cobbleTexture(), roughness: 0.9 }),
    rustIron: new THREE.MeshStandardMaterial({ map: metalTexture('#4a3a2e', 9, 0.8), metalness: 0.5, roughness: 0.75 }),
    verdigris: new THREE.MeshStandardMaterial({ map: metalTexture('#4d7a68', 11, 0.1), metalness: 0.45, roughness: 0.6 }),
    roofSlate: new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.8, metalness: 0.1 }),
    roofCopper: new THREE.MeshStandardMaterial({ color: 0x4f7a6a, roughness: 0.6, metalness: 0.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fb8b0, transparent: true, opacity: 0.25, roughness: 0.1, metalness: 0.2, depthWrite: false }),
    coal: new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.6, metalness: 0.2 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3d5a63, transparent: true, opacity: 0.8, roughness: 0.1 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0x6b4a3a, roughness: 1 }),
    bulbOff: new THREE.MeshStandardMaterial({ color: 0x6b5f4a, emissive: 0xffb060, emissiveIntensity: 0 }),
    fire: new THREE.MeshBasicMaterial({ color: 0xff7a20 }),
  };
}

/* ---------------- matériaux du dirigeable ---------------- */

let shipCache: ReturnType<typeof buildShip> | null = null;
/** Palette du bord : bois en longues lames, métaux qui reflètent le ciel. */
export function shipMats() { return (shipCache ??= buildShip()); }

/** Reflets des métaux : pleins au grand jour, presque nuls la nuit ou sous le pont. */
export function setShipReflections(k: number) {
  const M = shipMats();
  for (const m of [M.brass, M.copper, M.iron, M.blackIron]) m.envMapIntensity = k;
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
  const sky = reflectionTexture();
  const metal = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ envMap: sky, envMapIntensity: 0.6, ...p });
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
