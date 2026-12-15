import * as THREE from 'three';
import { SWING_COOLDOWN } from '../physics/constants';
import type { HitJudgment, PlayerSide, RacketSide, Vec3Tuple } from '../types/game';
import { createRubberTexture, createWoodBladeTexture } from './ProceduralTextures';

/**
 * プレイヤー／相手ラケットの自動追従・フォア/バック切替・スイング演出
 */
export class RacketRig {
  public readonly group = new THREE.Group();
  private readonly pivot = new THREE.Group();
  private readonly side: PlayerSide;

  private readonly currentPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private racketSide: RacketSide = 'FOREHAND';

  private swingTimer = 0;
  private isSwinging = false;
  private swingJudgment: HitJudgment = 'GOOD';

  constructor(side: PlayerSide) {
    this.side = side;
    const restZ = side * 1.56;
    this.currentPos.set(0, 0.22, restZ);
    this.targetPos.copy(this.currentPos);
    this.group.position.copy(this.currentPos);

    this.buildRacketMesh();
    this.group.add(this.pivot);
  }

  private buildRacketMesh(): void {
    const woodTex = createWoodBladeTexture();
    const redTex = createRubberTexture('red');
    const blackTex = createRubberTexture('black');

    const bladeGroup = new THREE.Group();

    // 5枚合板ブレード本体
    const bladeGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.006, 28);
    bladeGeo.rotateX(Math.PI / 2);
    bladeGeo.scale(1.0, 1.08, 1.0);
    const bladeMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.6,
      metalness: 0.05,
    });
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.y = 0.085;
    blade.castShadow = true;
    bladeGroup.add(blade);

    // 表面ラバー（レッド）
    const rubberGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.002, 28);
    rubberGeo.rotateX(Math.PI / 2);
    rubberGeo.scale(1.0, 1.08, 1.0);
    const redMat = new THREE.MeshStandardMaterial({
      map: redTex,
      roughness: 0.42,
      metalness: 0.06,
    });
    const redFace = new THREE.Mesh(rubberGeo, redMat);
    redFace.position.set(0, 0.085, 0.004);
    redFace.castShadow = true;
    bladeGroup.add(redFace);

    // 裏面ラバー（ブラック）
    const blackMat = new THREE.MeshStandardMaterial({
      map: blackTex,
      roughness: 0.44,
      metalness: 0.08,
    });
    const blackFace = new THREE.Mesh(rubberGeo, blackMat);
    blackFace.position.set(0, 0.085, -0.004);
    blackFace.castShadow = true;
    bladeGroup.add(blackFace);

    // フレアグリップ
    const gripGeo = new THREE.CylinderGeometry(0.013, 0.017, 0.105, 12);
    gripGeo.scale(1.15, 1.0, 0.72);
    const gripColor = this.side === 1 ? 0x1e3a8a : 0x7f1d1d;
    const gripMat = new THREE.MeshStandardMaterial({
      color: gripColor,
      roughness: 0.65,
      metalness: 0.08,
    });
    const grip = new THREE.Mesh(gripGeo, gripMat);
    grip.position.y = -0.032;
    grip.castShadow = true;
    bladeGroup.add(grip);

    // ブレード中心が理想打点付近に来るように調整
    bladeGroup.position.y = -0.07;
    this.pivot.add(bladeGroup);
  }

  public setTarget(pos: Vec3Tuple, racketSide: RacketSide): void {
    this.targetPos.set(pos[0], Math.max(pos[1], 0.06), pos[2]);
    this.racketSide = racketSide;
  }

  public resetHome(): void {
    this.targetPos.set(0, 0.22, this.side * 1.56);
    this.racketSide = 'FOREHAND';
    this.isSwinging = false;
    this.swingTimer = 0;
  }

  public triggerSwing(racketSide: RacketSide, judgment: HitJudgment): void {
    this.racketSide = racketSide;
    this.swingJudgment = judgment;
    this.isSwinging = true;
    this.swingTimer = 0;
  }

  public update(dt: number, followSpeed = 12): void {
    const alpha = 1 - Math.exp(-followSpeed * dt);
    this.currentPos.lerp(this.targetPos, alpha);
    this.group.position.copy(this.currentPos);

    // 基本構え姿勢（Hostは -Z 向き、Guestは +Z 向き）
    const baseYaw = this.side === 1 ? 0 : Math.PI;
    const sideSign = this.racketSide === 'FOREHAND' ? 1 : -1;

    let swingYaw = sideSign * 0.28;
    let swingPitch = -0.22;
    let swingRoll = sideSign * -0.35;
    let lungeZ = 0;
    let lungeX = 0;

    if (this.isSwinging) {
      this.swingTimer += dt;
      const p = Math.min(this.swingTimer / SWING_COOLDOWN, 1);

      const power = this.swingJudgment === 'PERFECT' ? 1.35 : 1.0;

      if (p < 0.22) {
        // インパクトへの鋭い振り抜き
        const k = p / 0.22;
        swingYaw = sideSign * THREE.MathUtils.lerp(0.65, -0.55 * power, k);
        swingPitch = THREE.MathUtils.lerp(-0.15, -0.68 * power, k);
        lungeZ = -this.side * Math.sin(k * Math.PI * 0.5) * 0.14 * power;
        lungeX = -sideSign * this.side * 0.08 * k;
      } else if (p < 0.65) {
        // フォロースルー
        const k = (p - 0.22) / 0.43;
        swingYaw = sideSign * THREE.MathUtils.lerp(-0.55 * power, -0.75 * power, k);
        swingPitch = THREE.MathUtils.lerp(-0.68 * power, -0.35, k);
        lungeZ = -this.side * 0.14 * power * (1 - k * 0.6);
        lungeX = -sideSign * this.side * 0.08 * (1 - k);
      } else {
        // リカバリー
        const k = (p - 0.65) / 0.35;
        swingYaw = sideSign * THREE.MathUtils.lerp(-0.75 * power, 0.28, k);
        swingPitch = THREE.MathUtils.lerp(-0.35, -0.22, k);
        lungeZ = -this.side * 0.05 * (1 - k);
      }

      if (p >= 1) {
        this.isSwinging = false;
      }
    }

    this.pivot.position.set(lungeX, 0, lungeZ);
    this.pivot.rotation.set(swingPitch, baseYaw + swingYaw, swingRoll);
  }
}
