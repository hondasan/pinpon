import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { PlayerSide, QualityLevel } from '../types/game';
import { ArenaBuilder } from './ArenaBuilder';
import { RacketRig } from './RacketRig';
import { VfxManager } from './VfxManager';

/**
 * Three.js レンダラー・ライティング・IBL・Bloom・カメラワークを統括する
 */
export class SceneManager {
  private readonly container: HTMLElement;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;

  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly envRT: THREE.WebGLRenderTarget;

  public readonly arena: ArenaBuilder;
  public readonly hostRacket: RacketRig;
  public readonly guestRacket: RacketRig;
  public readonly vfx: VfxManager;

  private readonly spotLights: THREE.SpotLight[] = [];

  private perspectiveSide: PlayerSide = 1;
  private quality: QualityLevel = 'HIGH';
  private cameraX = 0;
  private currentFov = 46;
  private width = 1;
  private height = 1;

  private readonly resizeObserver: ResizeObserver;

  constructor(container: HTMLElement) {
    this.container = container;
    this.width = Math.max(container.clientWidth, 1);
    this.height = Math.max(container.clientHeight, 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b14);
    this.scene.fog = new THREE.FogExp2(0x070b14, 0.046);

    this.camera = new THREE.PerspectiveCamera(
      46,
      this.width / this.height,
      0.08,
      60,
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height);
    container.appendChild(this.renderer.domElement);

    // PMREM + RoomEnvironment による自然な IBL
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmrem.dispose();

    this.setupLighting();

    // シーンオブジェクト構築
    this.arena = new ArenaBuilder();
    this.scene.add(this.arena.root);

    this.hostRacket = new RacketRig(1);
    this.guestRacket = new RacketRig(-1);
    this.scene.add(this.hostRacket.group);
    this.scene.add(this.guestRacket.group);

    this.vfx = new VfxManager();
    this.scene.add(this.vfx.root);

    // ポストプロセス（EffectComposer + UnrealBloomPass）
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.45, // strength
      0.42, // radius
      0.85, // threshold
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.handleResize();
    this.updateCamera(1 / 60, 0, 0, new THREE.Vector3());
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e1b4b, 0.35);
    this.scene.add(hemi);

    // 卓球台を劇的に照らす上空の2灯スポットライト
    const createSpot = (zPos: number, intensity: number, castShadow: boolean) => {
      const spot = new THREE.SpotLight(
        0xf8fafc,
        intensity,
        14,
        Math.PI * 0.28,
        0.55,
        1.2,
      );
      spot.position.set(0, 3.6, zPos);
      spot.target.position.set(0, 0, zPos * 0.25);
      spot.castShadow = castShadow;
      if (castShadow) {
        spot.shadow.mapSize.set(1024, 1024);
        spot.shadow.camera.near = 1.2;
        spot.shadow.camera.far = 7.5;
        spot.shadow.bias = -0.0005;
      }
      this.scene.add(spot);
      this.scene.add(spot.target);
      this.spotLights.push(spot);
    };

    createSpot(1.1, 28, true);
    createSpot(-1.1, 28, true);

    // アリーナサイドのクールなリムライト
    const leftRim = new THREE.DirectionalLight(0x38bdf8, 0.55);
    leftRim.position.set(-4, 2.2, 0);
    this.scene.add(leftRim);

    const rightRim = new THREE.DirectionalLight(0xf97316, 0.38);
    rightRim.position.set(4, 2.0, 0);
    this.scene.add(rightRim);
  }

  public setPerspective(side: PlayerSide): void {
    this.perspectiveSide = side;
  }

  public setQuality(quality: QualityLevel): void {
    this.quality = quality;
    const isHigh = quality === 'HIGH';
    const dpr = Math.min(window.devicePixelRatio || 1, isHigh ? 2 : 1.25);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = isHigh;
    for (const spot of this.spotLights) {
      spot.castShadow = isHigh;
    }
    this.handleResize();
  }

  public handleResize(): void {
    this.width = Math.max(this.container.clientWidth, 1);
    this.height = Math.max(this.container.clientHeight, 1);

    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(this.width, this.height);
    this.composer.setSize(this.width, this.height);
    this.bloomPass.setSize(this.width, this.height);
  }

  public getRacket(side: PlayerSide): RacketRig {
    return side === 1 ? this.hostRacket : this.guestRacket;
  }

  public updateCamera(
    dt: number,
    ballX: number,
    ballSpeed: number,
    shakeOffset: THREE.Vector3,
    isDemo = false,
  ): void {
    const aspect = this.width / this.height;
    const isPortrait = aspect < 0.85;

    // 縦長モバイル画面では台全幅が収まるように距離と視野角を自動調整
    const baseDist = isPortrait ? 3.15 : 2.52;
    const baseHeight = isPortrait ? 1.48 : 1.22;
    const baseFov = isPortrait ? 55 : 46;

    const targetCamX = THREE.MathUtils.clamp(ballX * 0.28, -0.32, 0.32);
    this.cameraX = THREE.MathUtils.lerp(
      this.cameraX,
      targetCamX,
      1 - Math.exp(-5.5 * dt),
    );

    const speedBoost = THREE.MathUtils.clamp((ballSpeed - 8) * 0.32, 0, 4.5);
    const targetFov = baseFov + speedBoost;
    this.currentFov = THREE.MathUtils.lerp(
      this.currentFov,
      targetFov,
      1 - Math.exp(-4 * dt),
    );
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    if (isDemo) {
      // デモ画面では少し斜めからアリーナを映すシネマティック構図
      const t = performance.now() * 0.00018;
      const sideSign = this.perspectiveSide;
      this.camera.position.set(
        Math.sin(t) * 1.15,
        1.32,
        sideSign * (baseDist + 0.2),
      );
      this.camera.lookAt(0, 0.08, 0);
      return;
    }

    const zPos = this.perspectiveSide * baseDist;
    this.camera.position.set(
      this.cameraX + shakeOffset.x,
      baseHeight + shakeOffset.y,
      zPos + shakeOffset.z,
    );
    this.camera.lookAt(
      this.cameraX * 0.35,
      0.06,
      -this.perspectiveSide * 0.32,
    );
  }

  public render(): void {
    if (this.quality === 'HIGH') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.composer.dispose();
    this.envRT.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
