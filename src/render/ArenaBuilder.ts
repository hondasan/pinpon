import * as THREE from 'three';
import {
  BALL_RADIUS,
  FLOOR_Y,
  NET_HALF_WIDTH,
  NET_HEIGHT,
  TABLE_HALF_LENGTH,
  TABLE_HALF_WIDTH,
  TABLE_LENGTH,
  TABLE_WIDTH,
} from '../physics/constants';
import type { Vec3Tuple } from '../types/game';
import {
  createArenaFloorTexture,
  createBallTexture,
  createBlobShadowTexture,
  createNetTexture,
  createTableTopTextures,
} from './ProceduralTextures';

/**
 * 卓球台・ネット・アリーナ空間・ボール・丸影を構築・管理する
 */
export class ArenaBuilder {
  public readonly root = new THREE.Group();
  public readonly ballMesh: THREE.Mesh;
  private readonly blobShadow: THREE.Mesh;
  private readonly blobShadowMat: THREE.MeshBasicMaterial;

  private readonly netGeometry: THREE.PlaneGeometry;
  private readonly netBasePositions: Float32Array;
  private netRippleAmp = 0;
  private netRippleX = 0;
  private netRipplePhase = 0;

  private readonly ballQuat = new THREE.Quaternion();
  private readonly rotAxis = new THREE.Vector3();
  private readonly deltaQuat = new THREE.Quaternion();

  constructor() {
    this.buildTable();
    const { netGeom, basePos } = this.buildNet();
    this.netGeometry = netGeom;
    this.netBasePositions = basePos;

    this.buildArena();

    // ボール
    const ballTex = createBallTexture();
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 28, 20);
    const ballMat = new THREE.MeshStandardMaterial({
      map: ballTex,
      roughness: 0.34,
      metalness: 0.04,
    });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.ballMesh.castShadow = true;
    this.ballMesh.position.set(0, 0.3, 0);
    this.root.add(this.ballMesh);

    // 直下丸影（Blob Shadow）
    const shadowTex = createBlobShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(0.11, 0.11);
    this.blobShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.blobShadow = new THREE.Mesh(shadowGeo, this.blobShadowMat);
    this.blobShadow.rotation.x = -Math.PI / 2;
    this.blobShadow.position.set(0, 0.002, 0);
    this.root.add(this.blobShadow);
  }

  private buildTable(): void {
    const { map, roughnessMap } = createTableTopTextures();
    const topThickness = 0.042;
    const topGeo = new THREE.BoxGeometry(TABLE_WIDTH, topThickness, TABLE_LENGTH);
    const topMat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      roughness: 0.72,
      metalness: 0.08,
    });
    const tableTop = new THREE.Mesh(topGeo, topMat);
    tableTop.position.set(0, -topThickness / 2, 0);
    tableTop.receiveShadow = true;
    tableTop.castShadow = true;
    this.root.add(tableTop);

    // エプロン（天板外周の金属フレーム）
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.35,
      metalness: 0.75,
    });
    const apronGeo = new THREE.BoxGeometry(
      TABLE_WIDTH - 0.06,
      0.06,
      TABLE_LENGTH - 0.06,
    );
    const apron = new THREE.Mesh(apronGeo, frameMat);
    apron.position.set(0, -topThickness - 0.03, 0);
    apron.castShadow = true;
    this.root.add(apron);

    // 脚部フレーム
    const legHeight = Math.abs(FLOOR_Y) - topThickness;
    const legGeo = new THREE.BoxGeometry(0.055, legHeight, 0.055);
    const legPositions: [number, number][] = [
      [-TABLE_HALF_WIDTH + 0.16, -TABLE_HALF_LENGTH + 0.36],
      [TABLE_HALF_WIDTH - 0.16, -TABLE_HALF_LENGTH + 0.36],
      [-TABLE_HALF_WIDTH + 0.16, TABLE_HALF_LENGTH - 0.36],
      [TABLE_HALF_WIDTH - 0.16, TABLE_HALF_LENGTH - 0.36],
    ];
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.32,
      metalness: 0.85,
    });

    for (const [lx, lz] of legPositions) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(lx, FLOOR_Y + legHeight / 2, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.root.add(leg);
    }

    // 中央クロスバー
    const barGeo = new THREE.BoxGeometry(0.04, 0.04, TABLE_LENGTH - 0.72);
    for (const side of [-1, 1]) {
      const bar = new THREE.Mesh(barGeo, legMat);
      bar.position.set(side * (TABLE_HALF_WIDTH - 0.16), FLOOR_Y + 0.25, 0);
      this.root.add(bar);
    }
  }

  private buildNet(): {
    netGeom: THREE.PlaneGeometry;
    basePos: Float32Array;
  } {
    const netTex = createNetTexture();
    const netGeom = new THREE.PlaneGeometry(
      NET_HALF_WIDTH * 2,
      NET_HEIGHT,
      36,
      6,
    );
    const basePos = new Float32Array(netGeom.attributes.position.array);

    const netMat = new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
      roughness: 0.7,
      metalness: 0.05,
    });
    const netMesh = new THREE.Mesh(netGeom, netMat);
    netMesh.position.set(0, NET_HEIGHT / 2, 0);
    netMesh.castShadow = true;
    this.root.add(netMesh);

    // 金属ポスト & クランプ
    const postMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.25,
      metalness: 0.9,
    });
    const postGeo = new THREE.CylinderGeometry(0.012, 0.012, NET_HEIGHT + 0.03, 12);
    const clampGeo = new THREE.BoxGeometry(0.04, 0.05, 0.04);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(side * NET_HALF_WIDTH, NET_HEIGHT / 2, 0);
      post.castShadow = true;
      this.root.add(post);

      const clamp = new THREE.Mesh(clampGeo, postMat);
      clamp.position.set(side * (TABLE_HALF_WIDTH + 0.02), -0.01, 0);
      this.root.add(clamp);
    }

    return { netGeom, basePos };
  }

  private buildArena(): void {
    // 国際大会レッドマット床
    const floorTex = createArenaFloorTexture();
    const floorGeo = new THREE.PlaneGeometry(24, 30);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.78,
      metalness: 0.05,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;
    this.root.add(floor);

    // コート周囲のホワイトバリア（フェンス）
    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.5,
      metalness: 0.2,
    });
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const createBarrier = (w: number, x: number, z: number, rotY: number) => {
      const group = new THREE.Group();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w, 0.68, 0.05), barrierMat);
      panel.position.y = FLOOR_Y + 0.34;
      panel.receiveShadow = true;
      group.add(panel);

      const accent = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 0.03, 0.056), stripMat);
      accent.position.y = FLOOR_Y + 0.56;
      group.add(accent);

      group.position.set(x, 0, z);
      group.rotation.y = rotY;
      this.root.add(group);
    };

    // 左右と奥手前のコートバリア
    createBarrier(8.6, -3.5, 0, Math.PI / 2);
    createBarrier(8.6, 3.5, 0, Math.PI / 2);
    createBarrier(7.0, 0, -4.4, 0);
    createBarrier(7.0, 0, 4.4, 0);

    // 遠景の観客席段差シルエット
    const tierMat = new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      roughness: 0.9,
      metalness: 0.1,
    });
    for (let i = 0; i < 4; i++) {
      const dist = 6.5 + i * 1.4;
      const height = 0.65 + i * 0.55;
      const backStand = new THREE.Mesh(
        new THREE.BoxGeometry(16 + i * 2, height, 1.1),
        tierMat,
      );
      backStand.position.set(0, FLOOR_Y + height / 2, -dist);
      this.root.add(backStand);

      const frontStand = backStand.clone();
      frontStand.position.z = dist;
      this.root.add(frontStand);
    }

    // 遠景のボケたアリーナライト群（InstancedMesh）
    const lightCount = 48;
    const bulbGeo = new THREE.SphereGeometry(0.075, 8, 8);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lightCount);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < lightCount; i++) {
      const angle = (i / lightCount) * Math.PI * 2;
      const radius = 9.5 + (i % 3) * 1.6;
      const y = 2.8 + (i % 4) * 0.65;
      dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    bulbs.instanceMatrix.needsUpdate = true;
    this.root.add(bulbs);

    // 上空のアリーナ照明トラスバー
    const trussMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const tz of [-1.2, 1.2]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.04, 0.12), trussMat);
      bar.position.set(0, 3.2, tz);
      this.root.add(bar);
    }
  }

  public triggerNetRipple(hitX: number, strength: number): void {
    this.netRippleX = hitX;
    this.netRippleAmp = Math.min(Math.max(strength, 0.015), 0.055);
    this.netRipplePhase = 0;
  }

  public updateNet(dt: number): void {
    if (this.netRippleAmp <= 0.0004) return;

    this.netRipplePhase += dt * 38;
    this.netRippleAmp *= Math.exp(-dt * 6.5);

    const posAttr = this.netGeometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;

    for (let i = 0; i < arr.length; i += 3) {
      const bx = this.netBasePositions[i];
      const by = this.netBasePositions[i + 1];
      // 上端付近が強く、下端は固定
      const yWeight = Math.max(0, (by + NET_HEIGHT / 2) / NET_HEIGHT);
      const xDist = Math.abs(bx - this.netRippleX);
      const xWeight = Math.exp(-xDist * 2.2);
      arr[i + 2] =
        Math.sin(this.netRipplePhase - xDist * 5) *
        this.netRippleAmp *
        yWeight *
        xWeight;
    }

    posAttr.needsUpdate = true;
  }

  public updateBall(
    pos: Vec3Tuple,
    omega: Vec3Tuple,
    visible: boolean,
    dt: number,
  ): void {
    this.ballMesh.visible = visible;
    this.blobShadow.visible = visible;
    if (!visible) return;

    this.ballMesh.position.set(pos[0], pos[1], pos[2]);

    // 角速度によるビジュアル回転
    const omegaMag = Math.hypot(omega[0], omega[1], omega[2]);
    if (omegaMag > 0.05 && dt > 0) {
      this.rotAxis
        .set(omega[0] / omegaMag, omega[1] / omegaMag, omega[2] / omegaMag);
      this.deltaQuat.setFromAxisAngle(this.rotAxis, omegaMag * dt);
      this.ballQuat.premultiply(this.deltaQuat).normalize();
      this.ballMesh.quaternion.copy(this.ballQuat);
    }

    // 直下の丸影更新（台上か床かを自動判定）
    const overTable =
      Math.abs(pos[0]) <= TABLE_HALF_WIDTH &&
      Math.abs(pos[2]) <= TABLE_HALF_LENGTH &&
      pos[1] >= -0.02;
    const surfaceY = overTable ? 0.002 : FLOOR_Y + 0.003;
    const height = Math.max(0, pos[1] - surfaceY);

    this.blobShadow.position.set(pos[0], surfaceY, pos[2]);
    const scale = 0.65 + Math.min(height * 1.4, 1.4);
    this.blobShadow.scale.set(scale, scale, 1);
    this.blobShadowMat.opacity = Math.max(0.12, 0.72 * Math.exp(-height * 1.6));
  }
}
