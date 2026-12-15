import * as THREE from 'three';
import type { ShotType, Vec3Tuple } from '../types/game';

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ExpandingRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

const TRAIL_POINTS = 26;

/**
 * ボールトレイル・ヒットスパーク・タイミング収束リング・ヒットストップ・カメラシェイク
 */
export class VfxManager {
  public readonly root = new THREE.Group();

  // トレイルリボン
  private readonly trailPoints: THREE.Vector3[] = [];
  private readonly trailGeometry: THREE.BufferGeometry;
  private readonly trailMesh: THREE.Mesh;
  private trailColor = new THREE.Color(1.0, 1.0, 1.0);
  private trailWidth = 0.016;

  // スパーク & 波紋リング
  private readonly sparks: SparkParticle[] = [];
  private readonly sparkPool: THREE.Mesh[] = [];
  private readonly rings: ExpandingRing[] = [];
  private readonly ringGeo: THREE.RingGeometry;

  // タイミング収束リング
  private readonly timingGroup = new THREE.Group();
  private readonly targetRingMat: THREE.MeshBasicMaterial;
  private readonly shrinkRing: THREE.Mesh;
  private readonly shrinkRingMat: THREE.MeshBasicMaterial;
  private showTimingRing = true;

  // ヒットストップ & カメラシェイク
  private hitStopRemaining = 0;
  private shakeAmplitude = 0;
  private shakeTime = 0;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpToCam = new THREE.Vector3();
  private readonly tmpSide = new THREE.Vector3();

  constructor() {
    // 1. トレイルリボンジオメトリ構築
    const vertexCount = TRAIL_POINTS * 2;
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);
    const indices: number[] = [];

    for (let i = 0; i < TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.trailGeometry = new THREE.BufferGeometry();
    this.trailGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3),
    );
    this.trailGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.trailGeometry.setIndex(indices);

    const trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.trailMesh = new THREE.Mesh(this.trailGeometry, trailMat);
    this.trailMesh.frustumCulled = false;
    this.root.add(this.trailMesh);

    // 2. スパークプール
    const sparkGeo = new THREE.SphereGeometry(0.008, 6, 6);
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.6, 1.2, 0.3),
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.sparkPool.push(mesh);
    }

    this.ringGeo = new THREE.RingGeometry(0.036, 0.048, 32);

    // 3. 3D タイミング収束リング
    const targetGeo = new THREE.RingGeometry(0.050, 0.058, 36);
    this.targetRingMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const targetRing = new THREE.Mesh(targetGeo, this.targetRingMat);

    const shrinkGeo = new THREE.RingGeometry(0.049, 0.058, 36);
    this.shrinkRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.shrinkRing = new THREE.Mesh(shrinkGeo, this.shrinkRingMat);

    this.timingGroup.add(targetRing);
    this.timingGroup.add(this.shrinkRing);
    this.timingGroup.visible = false;
    this.root.add(this.timingGroup);
  }

  public setShowTimingRing(show: boolean): void {
    this.showTimingRing = show;
    if (!show) {
      this.timingGroup.visible = false;
    }
  }

  public clearTrail(): void {
    this.trailPoints.length = 0;
    const posAttr = this.trailGeometry.attributes.position as THREE.BufferAttribute;
    (posAttr.array as Float32Array).fill(0);
    posAttr.needsUpdate = true;
    this.trailMesh.visible = false;
  }

  public setShotStyle(shotType: ShotType): void {
    if (shotType === 'DRIVE') {
      // HDR ゴールド（Bloom が美しく反応）
      this.trailColor.setRGB(1.85, 1.25, 0.22);
      this.trailWidth = 0.025;
    } else if (shotType === 'CROSS_TOP') {
      // シアン（クロストップスピン）
      this.trailColor.setRGB(0.22, 1.35, 1.75);
      this.trailWidth = 0.021;
    } else if (shotType === 'SLICE') {
      // エメラルド（鋭いスライス）
      this.trailColor.setRGB(0.18, 1.45, 0.82);
      this.trailWidth = 0.019;
    } else {
      this.trailColor.setRGB(0.85, 0.9, 1.0);
      this.trailWidth = 0.014;
    }
  }

  public pushTrailPoint(pos: Vec3Tuple): void {
    this.trailPoints.unshift(new THREE.Vector3(pos[0], pos[1], pos[2]));
    if (this.trailPoints.length > TRAIL_POINTS) {
      this.trailPoints.pop();
    }
  }

  public spawnHitEffect(pos: Vec3Tuple, shotType: ShotType): void {
    const isDrive = shotType === 'DRIVE';
    const sparkCount = isDrive ? 18 : shotType === 'GOOD' ? 5 : 12;
    const color =
      isDrive
        ? new THREE.Color(1.9, 1.3, 0.25)
        : shotType === 'CROSS_TOP'
          ? new THREE.Color(0.25, 1.45, 1.8)
          : shotType === 'SLICE'
            ? new THREE.Color(0.2, 1.5, 0.85)
            : new THREE.Color(0.95, 0.95, 1.0);

    for (let i = 0; i < sparkCount; i++) {
      const mesh = this.sparkPool.find((m) => !m.visible);
      if (!mesh) break;

      mesh.visible = true;
      mesh.position.set(pos[0], pos[1], pos[2]);
      (mesh.material as THREE.MeshBasicMaterial).color.copy(color);
      (mesh.material as THREE.MeshBasicMaterial).opacity = 1;

      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI * 0.8;
      const speed = (isDrive ? 2.8 : 1.8) * (0.5 + Math.random() * 0.8);
      const vel = new THREE.Vector3(
        Math.cos(theta) * Math.cos(phi) * speed,
        Math.sin(phi) * speed + 0.5,
        Math.sin(theta) * Math.cos(phi) * speed,
      );

      this.sparks.push({
        mesh,
        vel,
        life: 0,
        maxLife: isDrive ? 0.30 : 0.22,
      });
    }

    // 衝撃波リング
    this.spawnRing(
      pos,
      color,
      isDrive ? 0.26 : 0.20,
      0.5,
      isDrive ? 3.8 : 2.3,
      true,
    );

    if (isDrive) {
      this.hitStopRemaining = 0.035; // 35ms ヒットストップ
      this.shakeAmplitude = 0.030;
      this.shakeTime = 0;
    } else if (shotType === 'CROSS_TOP' || shotType === 'SLICE') {
      this.shakeAmplitude = Math.max(this.shakeAmplitude, 0.010);
      this.shakeTime = 0;
    }
  }

  public spawnBounceRipple(pos: Vec3Tuple, isEdge: boolean): void {
    const color = isEdge
      ? new THREE.Color(1.8, 0.65, 0.2)
      : new THREE.Color(0.85, 0.95, 1.15);
    this.spawnRing(
      [pos[0], 0.003, pos[2]],
      color,
      0.26,
      0.4,
      isEdge ? 2.6 : 1.7,
      false,
    );
  }

  private spawnRing(
    pos: Vec3Tuple,
    color: THREE.Color,
    maxLife: number,
    startScale: number,
    endScale: number,
    vertical: boolean,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    if (!vertical) {
      mesh.rotation.x = -Math.PI / 2;
    }
    mesh.scale.setScalar(startScale);
    this.root.add(mesh);

    this.rings.push({
      mesh,
      mat,
      life: 0,
      maxLife,
      startScale,
      endScale,
    });
  }

  /**
   * タイミング収束リングの更新（自ターンかつバウンド前後のみ表示）
   */
  public updateTimingRing(
    active: boolean,
    idealPos: Vec3Tuple,
    timeUntilIdeal: number,
    camera: THREE.Camera,
  ): void {
    if (!this.showTimingRing || !active || timeUntilIdeal > 0.65 || timeUntilIdeal < -0.20) {
      this.timingGroup.visible = false;
      return;
    }

    this.timingGroup.visible = true;
    this.timingGroup.position.set(idealPos[0], idealPos[1], idealPos[2]);
    this.timingGroup.quaternion.copy(camera.quaternion);

    // 残り時間に応じて外から 1.0 へ収束
    const normalized = Math.max(0, timeUntilIdeal / 0.55);
    const scale =
      timeUntilIdeal >= 0 ? 1.0 + normalized * 2.1 : Math.max(0.55, 1.0 + timeUntilIdeal * 2.2);
    this.shrinkRing.scale.setScalar(scale);

    const absDt = Math.abs(timeUntilIdeal);
    if (absDt <= 0.045) {
      // PERFECT 圏内：黄金発光
      this.targetRingMat.color.setRGB(1.8, 1.35, 0.25);
      this.shrinkRingMat.color.setRGB(1.9, 1.45, 0.3);
      this.shrinkRingMat.opacity = 1.0;
    } else if (absDt <= 0.11) {
      this.targetRingMat.color.setHex(0x38bdf8);
      this.shrinkRingMat.color.setHex(0x38bdf8);
      this.shrinkRingMat.opacity = 0.9;
    } else {
      this.targetRingMat.color.setHex(0xe2e8f0);
      this.shrinkRingMat.color.setHex(0x94a3b8);
      this.shrinkRingMat.opacity = 0.7;
    }
  }

  /**
   * ヒットストップ中なら true を返し、残り時間を消費する
   */
  public consumeHitStop(dt: number): boolean {
    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - dt);
      return true;
    }
    return false;
  }

  public update(dt: number, camera: THREE.Camera): THREE.Vector3 {
    // 1. トレイルリボン更新
    const count = this.trailPoints.length;
    if (count >= 2) {
      this.trailMesh.visible = true;
      const posArr = (
        this.trailGeometry.attributes.position as THREE.BufferAttribute
      ).array as Float32Array;
      const colArr = (
        this.trailGeometry.attributes.color as THREE.BufferAttribute
      ).array as Float32Array;

      for (let i = 0; i < TRAIL_POINTS; i++) {
        const pt =
          i < count ? this.trailPoints[i] : this.trailPoints[count - 1];
        const nextPt =
          i + 1 < count ? this.trailPoints[i + 1] : this.trailPoints[count - 1];
        const prevPt =
          i > 0 ? this.trailPoints[Math.min(i - 1, count - 1)] : pt;

        this.tmpDir.subVectors(prevPt, nextPt);
        if (this.tmpDir.lengthSq() < 1e-8) {
          this.tmpDir.set(0, 0, 1);
        } else {
          this.tmpDir.normalize();
        }
        this.tmpToCam.subVectors(camera.position, pt).normalize();
        this.tmpSide.crossVectors(this.tmpDir, this.tmpToCam).normalize();

        const fade = i < count ? 1 - i / (count - 1) : 0;
        const halfW = this.trailWidth * fade;

        const vIdx = i * 6;
        posArr[vIdx] = pt.x + this.tmpSide.x * halfW;
        posArr[vIdx + 1] = pt.y + this.tmpSide.y * halfW;
        posArr[vIdx + 2] = pt.z + this.tmpSide.z * halfW;

        posArr[vIdx + 3] = pt.x - this.tmpSide.x * halfW;
        posArr[vIdx + 4] = pt.y - this.tmpSide.y * halfW;
        posArr[vIdx + 5] = pt.z - this.tmpSide.z * halfW;

        const r = this.trailColor.r * fade;
        const g = this.trailColor.g * fade;
        const b = this.trailColor.b * fade;
        colArr[vIdx] = r;
        colArr[vIdx + 1] = g;
        colArr[vIdx + 2] = b;
        colArr[vIdx + 3] = r;
        colArr[vIdx + 4] = g;
        colArr[vIdx + 5] = b;
      }

      (this.trailGeometry.attributes.position as THREE.BufferAttribute).needsUpdate =
        true;
      (this.trailGeometry.attributes.color as THREE.BufferAttribute).needsUpdate =
        true;
    } else {
      this.trailMesh.visible = false;
    }

    // 2. スパーク更新
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.mesh.visible = false;
        this.sparks.splice(i, 1);
        continue;
      }
      s.vel.y -= 6.0 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      const t = 1 - s.life / s.maxLife;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = t;
      s.mesh.scale.setScalar(0.5 + t * 0.8);
    }

    // 3. 波紋・衝撃波リング更新
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.root.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const p = r.life / r.maxLife;
      const scale = THREE.MathUtils.lerp(r.startScale, r.endScale, p);
      r.mesh.scale.setScalar(scale);
      r.mat.opacity = (1 - p) * 0.85;
    }

    // 4. カメラシェイクオフセット算出
    const shakeOffset = new THREE.Vector3();
    if (this.shakeAmplitude > 0.0005) {
      this.shakeTime += dt * 70;
      shakeOffset.set(
        Math.sin(this.shakeTime * 1.3) * this.shakeAmplitude,
        Math.cos(this.shakeTime * 1.9) * this.shakeAmplitude * 0.8,
        0,
      );
      this.shakeAmplitude *= Math.exp(-dt * 18);
    }
    return shakeOffset;
  }
}
