import * as THREE from 'three';
import { planksTexture, metalTexture, brickTexture, envelopeTexture, cobbleTexture } from './textures';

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
