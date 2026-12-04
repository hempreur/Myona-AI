import * as THREE from 'three';
import { vertexShader, fragmentShader } from './shader';
import type { AvatarSettings } from '../../shared/types';
import { AvatarController } from './AvatarController';

/** Rendu WebGL (Three.js) de Myona : un plan plein écran et un shader de déformation. */
export class AvatarRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;
  private texture: THREE.Texture | null = null;
  private raf = 0;
  private last = performance.now();
  private settings: AvatarSettings;
  private imgAspect = 1;
  readonly controller: AvatarController;
  private ro: ResizeObserver;
  private visible = true;

  constructor(private canvas: HTMLCanvasElement, settings: AvatarSettings) {
    this.settings = settings;
    this.controller = new AvatarController(settings);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const u = (v: unknown) => ({ value: v });
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTex: u(null), uImgAspect: u(1), uVisible: u(new THREE.Vector2(1, 1)), uCenter: u(new THREE.Vector2(0.5, 0.5)), uSway: u(new THREE.Vector2()),
        uHeadC: u(new THREE.Vector2()), uHeadR: u(new THREE.Vector2(0.2, 0.2)), uHeadPivot: u(new THREE.Vector2()), uHeadOffset: u(new THREE.Vector2()), uHeadRot: u(0),
        uChestC: u(new THREE.Vector2()), uChestR: u(new THREE.Vector2(0.3, 0.3)), uBreath: u(0),
        uEyeL: u(new THREE.Vector2()), uEyeR: u(new THREE.Vector2()), uEyeSize: u(new THREE.Vector2(0.03, 0.015)), uEyeAngle: u(0),
        uBlinkL: u(0), uBlinkR: u(0), uGaze: u(new THREE.Vector2()),
        uMouthC: u(new THREE.Vector2()), uMouthSize: u(new THREE.Vector2(0.05, 0.03)), uMouthAngle: u(0), uOpen: u(0), uSmile: u(0), uMouthCurve: u(0.25),
        uVignette: u(0.6),
      },
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    this.applySettings(settings);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resize();
  }

  private onVisibility = () => {
    this.visible = document.visibilityState === 'visible';
    if (this.visible) { this.last = performance.now(); this.loop(); }
  };

  async setImage(url: string): Promise<void> {
    const tex = await new THREE.TextureLoader().loadAsync(url);
    tex.flipY = false;
    tex.colorSpace = THREE.NoColorSpace; // couleurs brutes : pas de conversion linéaire
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    this.texture?.dispose();
    this.texture = tex;
    const img = tex.image as HTMLImageElement;
    this.imgAspect = img.width / img.height;
    this.material.uniforms.uTex.value = tex;
    this.material.uniforms.uImgAspect.value = this.imgAspect;
    this.applySettings(this.settings);
    this.resize();
    if (!this.raf) this.loop();
  }

  applySettings(s: AvatarSettings) {
    this.settings = s;
    this.controller.setSettings(s);
    const U = this.material.uniforms;
    const L = s.landmarks;
    const ia = this.imgAspect;
    // centres : y converti dans l'espace isotrope (hauteur = 1/aspect)
    const p = (v: [number, number]) => new THREE.Vector2(v[0], v[1] / ia);
    U.uEyeL.value = p(L.eyeL);
    U.uEyeR.value = p(L.eyeR);
    U.uEyeSize.value = new THREE.Vector2(...L.eyeSize);
    U.uEyeAngle.value = (L.eyeAngle * Math.PI) / 180;
    U.uMouthC.value = p(L.mouth);
    U.uMouthSize.value = new THREE.Vector2(...L.mouthSize);
    U.uMouthAngle.value = (L.mouthAngle * Math.PI) / 180;
    U.uMouthCurve.value = L.mouthCurve;
    U.uHeadC.value = p(L.head);
    U.uHeadR.value = new THREE.Vector2(...L.headSize);
    U.uHeadPivot.value = new THREE.Vector2(L.head[0], L.head[1] / ia + L.headSize[1] * 0.75);
    U.uChestC.value = p(L.chest);
    U.uChestR.value = new THREE.Vector2(...L.chestSize);
    this.resize();
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    const va = w / h;
    const ia = this.imgAspect;
    // « cover » : l'image remplit l'écran, recadrée autour du point focal
    let vw = 1, vh = 1;
    if (va > ia) vh = ia / va; else vw = va / ia;
    const z = this.settings.zoom;
    vw /= z; vh /= z;
    const f = this.settings.focus;
    const cx = Math.min(1 - vw / 2, Math.max(vw / 2, f[0]));
    const cy = Math.min(1 - vh / 2, Math.max(vh / 2, f[1]));
    this.material.uniforms.uVisible.value.set(vw, vh);
    this.material.uniforms.uCenter.value.set(cx, cy);
    // une marge pour que le balancement ne montre jamais le bord
    this.margin = Math.min(cx - vw / 2, 1 - vw / 2 - cx, cy - vh / 2, 1 - vh / 2 - cy, 0.01);
    if (!this.raf && this.texture) this.render(0);
  }
  private margin = 0;

  private loop = () => {
    if (!this.visible) { this.raf = 0; return; }
    const t = performance.now();
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    this.render(dt);
    this.raf = requestAnimationFrame(this.loop);
  };

  private render(dt: number) {
    const st = this.controller.update(dt);
    const U = this.material.uniforms;
    U.uBreath.value = st.breath;
    U.uHeadRot.value = st.headRot;
    U.uHeadOffset.value.set(st.headOffset[0], st.headOffset[1]);
    U.uBlinkL.value = st.blinkL;
    U.uBlinkR.value = st.blinkR;
    U.uGaze.value.set(st.gaze[0], st.gaze[1]);
    U.uOpen.value = st.mouthOpen;
    U.uSmile.value = st.smile;
    const m = Math.max(0, this.margin);
    U.uSway.value.set(Math.max(-m, Math.min(m, st.sway[0])), Math.max(-m, Math.min(m, st.sway[1])));
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.texture?.dispose();
    this.material.dispose();
    this.renderer.dispose();
  }
}
