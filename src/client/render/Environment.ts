import * as THREE from 'three';
import { FOG_TOP } from '../../shared/constants';
import { fogNoiseTexture } from './textures';
import { smoothstep } from '../../shared/math';
import { CLOUD_BASE, CLOUD_TOP } from '../../shared/sim/altitude';

/** Ciel, soleil/lune, éclairage global et mer de brume, pilotés par l'heure. */
export class Environment {
  readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  readonly hemi = new THREE.HemisphereLight(0xbfd0e0, 0x3a3428, 0.6);
  readonly ambient = new THREE.AmbientLight(0xfff0dd, 0.3);
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private fogLayers: THREE.Mesh[] = [];
  private fogMat: THREE.ShaderMaterial;
  /** Plafond nuageux : dessous (gris, à la base) et dessus (blanc, au sommet). */
  private clouds: THREE.Mesh[] = [];
  private cloudDrift = new THREE.Vector2();
  /** Dérive accumulée de la brume : elle avance avec le vent sans à-coups (vent lissé, intégré). */
  private fogDrift = new THREE.Vector2();
  private fogWind = new THREE.Vector2();
  private lastT = -1;
  readonly fog = new THREE.FogExp2(0x8a9aa4, 0.0005);
  /** 0 = plein jour, 1 = nuit noire. */
  night = 0;
  sunDir = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target, this.hemi, this.ambient);

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, glow: { value: new THREE.Color() },
        night: { value: 0 }, time: { value: 0 }, overcast: { value: 0 }, haze: { value: new THREE.Color() },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 sunDir, zenith, horizon, glow, haze; uniform float night, time, overcast; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -1.0, 1.0);
          vec3 col = mix(horizon, zenith, pow(smoothstep(-0.05, 0.6, h), 0.7));
          // au ras de l'horizon, le ciel prend la teinte de la brume lointaine : pas de ligne de raccord
          col = mix(haze, col, smoothstep(-0.01, 0.16, h));
          float s = max(dot(d, sunDir), 0.0);
          col += glow * (pow(s, 6.0) * 0.6 + pow(s, 64.0) * 1.2);
          col += vec3(1.0, 0.95, 0.85) * smoothstep(0.9993, 0.9997, s) * (1.0 - night) * 4.0 * max(0.0, 1.0 - overcast * 1.3);
          vec3 moonDir = -sunDir;
          float m = max(dot(d, moonDir), 0.0);
          col += vec3(0.8, 0.85, 1.0) * smoothstep(0.9990, 0.9994, m) * night * 1.5 * (1.0 - overcast);
          col += vec3(0.25, 0.3, 0.4) * pow(m, 40.0) * night * 0.4;
          vec3 sp = floor(d * 400.0);
          float st = step(0.9975, hash(sp)) * smoothstep(0.0, 0.3, h);
          col += vec3(st) * night * (1.0 - overcast) * (0.6 + 0.4 * sin(time * 2.0 + hash(sp) * 30.0));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    const noise = fogNoiseTexture();
    this.fogMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { noise: { value: noise }, time: { value: 0 }, color: { value: new THREE.Color(0xa6b2a2) }, shade: { value: new THREE.Color(0x46564c) }, camPos: { value: new THREE.Vector3() }, layer: { value: 0 }, drift: { value: new THREE.Vector2() }, light: { value: 1 }, hazeCol: { value: new THREE.Color() }, hazeDensity: { value: 0.001 } },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform sampler2D noise; uniform float time, layer, light, hazeDensity; uniform vec3 color, shade, camPos, hazeCol; uniform vec2 drift; varying vec3 vW;
        void main(){
          vec2 uv = vW.xz / 900.0 + drift * (1.0 + layer * 0.15) + layer * 0.37;
          float n = texture2D(noise, uv).r * 0.6 + texture2D(noise, uv * 3.7 + drift * 2.2 + vec2(time * 0.00035, time * 0.0002)).r * 0.4;
          float a = smoothstep(0.25 + layer * 0.08, 0.75, n);
          float dist = length(vW.xz - camPos.xz);
          a *= 0.55 + 0.45 * smoothstep(5000.0, 200.0, dist);
          vec3 c = mix(shade, color, n) * light;
          // même voile atmosphérique que le reste du décor : ruines et mer de brume se fondent ensemble
          float fd = hazeDensity * length(vW - camPos);
          float f = 1.0 - exp(-fd * fd);
          c = mix(c, hazeCol, f);
          float alpha = mix(clamp(a * 0.85 + 0.15, 0.0, 1.0), 1.0, f);
          float edge = smoothstep(8900.0, 8000.0, dist);
          gl_FragColor = vec4(c, alpha * edge);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    for (let i = 0; i < 4; i++) {
      const m = this.fogMat.clone();
      m.uniforms.noise.value = noise;
      m.uniforms.layer.value = i;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(18000, 18000), m);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = FOG_TOP - i * 2.5;
      plane.renderOrder = 5 - i;
      this.fogLayers.push(plane);
      scene.add(plane);
    }
    // fond opaque sous la brume
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12400, 12400), new THREE.MeshBasicMaterial({ color: 0x26302c, fog: true }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = FOG_TOP - 14;
    this.fogLayers.push(floor);
    scene.add(floor);

    // plafond nuageux : une couche trouée, dessous plombé, dessus éclatant
    const cloudMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      uniforms: { noise: { value: noise }, drift: { value: new THREE.Vector2() }, camPos: { value: new THREE.Vector3() }, cover: { value: 0.5 }, top: { value: 0 },
        lit: { value: new THREE.Color() }, dark: { value: new THREE.Color() }, hazeCol: { value: new THREE.Color() }, hazeDensity: { value: 0.0005 }, time: { value: 0 } },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform sampler2D noise; uniform vec2 drift; uniform vec3 camPos, lit, dark, hazeCol; uniform float cover, top, hazeDensity, time; varying vec3 vW;
        void main(){
          vec2 uv = vW.xz / 2600.0 + drift;
          float n = texture2D(noise, uv).r * 0.55 + texture2D(noise, uv * 2.9 + 0.31 + drift * 0.6).r * 0.3 + texture2D(noise, uv * 9.0 + drift * 1.4 + time * 0.0001).r * 0.15;
          float th = 1.0 - cover;
          float a = smoothstep(th - 0.06, th + 0.12, n);
          // vu du dessous, les masses épaisses sont sombres, les bords translucides et clairs
          float thick = smoothstep(th, th + 0.35, n);
          vec3 c = top > 0.5 ? mix(dark, lit, 0.65 + 0.35 * thick) : mix(lit, dark, thick);
          float d = length(vW - camPos);
          float fd = hazeDensity * d;
          float f = 1.0 - exp(-fd * fd);
          c = mix(c, hazeCol, f * 0.85);
          float edge = smoothstep(8800.0, 7600.0, length(vW.xz - camPos.xz));
          gl_FragColor = vec4(c, a * 0.96 * edge);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    for (const [y, top] of [[CLOUD_BASE, 0], [CLOUD_TOP, 1]] as const) {
      const m = cloudMat.clone();
      m.uniforms.noise.value = noise;
      m.uniforms.top.value = top;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(18000, 18000), m);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = y;
      plane.renderOrder = 6;
      plane.frustumCulled = false;
      this.clouds.push(plane);
      scene.add(plane);
    }
  }

  /** Nombre de couches de brume animées affichées (1, 2 ou 4). */
  setFogLayers(n: number) {
    const step = 4 / n;
    for (let i = 0; i < 4; i++) {
      const l = this.fogLayers[i];
      l.visible = i % step === 0;
      const m = l.material as THREE.ShaderMaterial;
      m.uniforms.layer.value = i;
    }
  }

  /** cloud : couverture nuageuse locale 0..1, rain : pluie locale 0..1, flash : éclair 0..1. */
  update(hours: number, camPos: THREE.Vector3, wind: { x: number; z: number }, t: number, wx: { cloud: number; rain: number; flash: number } = { cloud: 0, rain: 0, flash: 0 }) {
    const h = hours % 24;
    const ang = ((h - 6) / 24) * Math.PI * 2; // 6h : lever, 12h : zénith
    const elev = Math.sin(ang);
    this.sunDir.set(Math.cos(ang) * 0.8, elev * 0.75, 0.55).normalize();
    const day = smoothstep(-0.12, 0.25, elev);
    const dusk = smoothstep(0.35, 0.0, Math.abs(elev)) * smoothstep(-0.25, 0.0, elev);
    this.night = 1 - day;

    const zenith = new THREE.Color(0x0a0e1a).lerp(new THREE.Color(0x5f8fc4), day);
    const horizon = new THREE.Color(0x141a24).lerp(new THREE.Color(0xb8c6cc), day).lerp(new THREE.Color(0xd9824a), dusk * 0.7);
    // ciel bouché : gris plombé, soleil voilé
    const overcast = Math.min(1, wx.cloud * 0.95);
    const grey = new THREE.Color(0x8a8e92).lerp(new THREE.Color(0x1c1e22), Math.min(1, Math.max(0, wx.cloud - 0.35) / 0.5)).multiplyScalar(0.15 + 0.85 * day);
    zenith.lerp(grey.clone().multiplyScalar(0.8), overcast);
    horizon.lerp(grey, overcast * 0.9);
    const flashC = new THREE.Color(0xc8d0ff).multiplyScalar(wx.flash * 0.9);
    zenith.multiplyScalar(1 - overcast * 0.45); horizon.multiplyScalar(1 - overcast * 0.4);
    zenith.add(flashC); horizon.add(flashC);
    const glow = new THREE.Color(0xffb070).multiplyScalar(0.3 + dusk * 0.9).multiplyScalar(day * 0.8 + 0.1).multiplyScalar(1 - overcast);
    const u = this.skyMat.uniforms;
    u.sunDir.value.copy(this.sunDir); u.zenith.value.copy(zenith); u.horizon.value.copy(horizon); u.glow.value.copy(glow);
    u.night.value = this.night; u.time.value = t; u.overcast.value = overcast;
    this.sky.position.copy(camPos);

    // lumières : soleil le jour, lune la nuit
    const moon = this.night > 0.5;
    const lightDir = moon ? this.sunDir.clone().negate() : this.sunDir;
    this.sun.position.copy(camPos).addScaledVector(lightDir, 200);
    this.sun.target.position.copy(camPos);
    this.sun.intensity = (moon ? 0.3 * smoothstep(0.5, 1, this.night) : 3.2 * day) * (1 - overcast * 0.85);
    this.sun.color.set(moon ? 0x9fb0d0 : 0xfff0dd).lerp(new THREE.Color(0xff9a55), moon ? 0 : dusk * 0.8);
    this.hemi.intensity = (0.25 + 1.4 * day) * (1 - overcast * 0.35);
    this.ambient.intensity = (0.08 + 0.45 * day) * (1 - overcast * 0.2) + wx.flash * 2.5;
    this.ambient.color.set(0xfff0dd).lerp(new THREE.Color(0xffa060), dusk * 0.5 * (1 - overcast)).lerp(new THREE.Color(0xd0d8ff), Math.min(1, wx.flash));
    this.hemi.color.copy(zenith).lerp(new THREE.Color(0xffffff), 0.3);
    this.hemi.groundColor.set(0x3a3a2c).multiplyScalar(0.3 + 0.7 * day);

    // brouillard atmosphérique (plus dense dans la brume)
    const under = camPos.y < FOG_TOP;
    // voile lointain : teinte du ciel à l'horizon mêlée à celle de la mer de brume, un peu assourdie
    const mistLight = (0.12 + 0.88 * day + dusk * 0.1) * (1 - overcast * 0.45);
    const mistTone = new THREE.Color(0x8c9c9c).multiplyScalar(mistLight);
    const fogCol = horizon.clone().lerp(mistTone, 0.45).multiplyScalar(0.8 + 0.12 * day);
    if (under) {
      this.fog.color.set(0x4a5638).multiplyScalar(0.3 + 0.7 * day);
      this.fog.density = 0.06;
    } else {
      this.fog.color.copy(fogCol);
      this.fog.color.lerp(grey, overcast * 0.6);
      this.fog.density = 0.00042 + 0.0004 * this.night + Math.max(0, 25 - (camPos.y - FOG_TOP)) * 0.00003 + overcast * 0.0004 + wx.rain * 0.004;
      // dans le plafond nuageux : on n'y voit plus rien
      const inCloud = smoothstep(CLOUD_BASE - 25, CLOUD_BASE + 15, camPos.y) * smoothstep(CLOUD_TOP + 20, CLOUD_TOP - 15, camPos.y);
      if (inCloud > 0) {
        this.fog.color.lerp(new THREE.Color(0xb4bcc0).multiplyScalar(0.25 + 0.75 * day), inCloud);
        this.fog.density += inCloud * 0.012;
      }
    }
    u.haze.value.copy(this.fog.color);
    {
      const dt = this.lastT < 0 ? 0 : Math.min(0.25, Math.max(0, t - this.lastT));
      this.lastT = t;
      // vent de surface lissé sur ~20 s : les rafales locales ne secouent pas toute la mer de brume
      const k = 1 - Math.exp(-dt / 20);
      this.fogWind.x += (wind.x - this.fogWind.x) * k; this.fogWind.y += (wind.z - this.fogWind.y) * k;
      this.fogDrift.x += this.fogWind.x * dt * 0.0003; this.fogDrift.y += this.fogWind.y * dt * 0.0003;
      this.cloudDrift.x += (this.fogWind.x * 1.0 * dt) / 2600; this.cloudDrift.y += (this.fogWind.y * 1.0 * dt) / 2600;
    }
    {
      // le plafond file avec le courant d'altitude, plus vite que la brume
      const lightK = (0.1 + 0.9 * day) * (1 - overcast * 0.35) + wx.flash * 0.6;
      const lit = new THREE.Color(0xe8ecf0).lerp(new THREE.Color(0xffc49a), dusk * 0.6).multiplyScalar(lightK);
      const dark = new THREE.Color(0x5d6670).lerp(new THREE.Color(0x30343a), overcast).multiplyScalar(lightK);
      for (const c of this.clouds) {
        c.position.x = camPos.x; c.position.z = camPos.z;
        const u2 = (c.material as THREE.ShaderMaterial).uniforms;
        u2.camPos.value.copy(camPos); u2.drift.value.copy(this.cloudDrift); u2.time.value = t;
        u2.cover.value = Math.min(0.95, 0.3 + wx.cloud * 0.55);
        u2.lit.value.copy(lit); u2.dark.value.copy(dark);
        u2.hazeCol.value.copy(this.fog.color); u2.hazeDensity.value = this.fog.density * 0.6;
      }
    }
    for (const l of this.fogLayers) {
      l.position.x = camPos.x; l.position.z = camPos.z;
      const m = l.material as THREE.ShaderMaterial;
      if (m.uniforms) {
        m.uniforms.time.value = t;
        m.uniforms.camPos.value.copy(camPos);
        m.uniforms.drift.value.copy(this.fogDrift);
        m.uniforms.hazeCol.value.copy(this.fog.color);
        m.uniforms.hazeDensity.value = under ? 0 : this.fog.density;
        m.uniforms.light.value = (0.12 + 0.88 * day + dusk * 0.1) * (1 - overcast * 0.45) + wx.flash * 0.5;
        m.side = under ? THREE.BackSide : THREE.FrontSide;
      } else {
        (m as unknown as THREE.MeshBasicMaterial).color.set(0x2a3022).multiplyScalar(0.15 + 0.85 * day);
      }
    }
  }
}
