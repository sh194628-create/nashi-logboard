// src/features/arcade/games/slope/SlopeCourseGenerator.ts
// 『タマコロ』無限コース自動生成＆オブジェクトプール管理
// ・ワールドX連続安全コリドー検証＋着地安全帯保証により「明らかにクリアできない詰み配置」を完全排除
// ・完全オリジナル新ギミック2種（🛡️梨シールドオーブ / ❄️アイスブレーキマット）を初見で一目で分かる表現で搭載
// ・ジオメトリ＆マテリアル＆CanvasTexture を事前生成・再利用し、unmount時に100%解放

import * as THREE from 'three';

export interface ActiveObstacle {
  active: boolean;
  segmentId: number;
  zCenter: number;
  baseLocalX: number; // セグメント中心からの基準X
  currentLocalX: number;
  width: number;
  height: number;
  depth: number;
  moveAmp: number;
  moveFreq: number;
  movePhase: number;
  mesh: THREE.Group;
}

export type SlopePadKind = 'jump' | 'boost' | 'ice_slow';

export interface ActivePad {
  active: boolean;
  segmentId: number;
  kind: SlopePadKind;
  zCenter: number;
  localX: number;
  width: number;
  depth: number;
  triggered: boolean;
  mesh: THREE.Group;
  planeMesh: THREE.Mesh;
}

export interface ActiveShieldOrb {
  active: boolean;
  collected: boolean;
  segmentId: number;
  zCenter: number;
  localX: number;
  baseWorldX: number;
  baseSurfaceY: number;
  baseWorldZ: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  phase: number;
  mesh: THREE.Group;
}

export interface CourseSegment {
  active: boolean;
  id: number;
  zStart: number; // 手前側 (大きいZ)
  zEnd: number;   // 奥側 (小さいZ: 前進方向は -Z)
  length: number;
  yStart: number;
  yEnd: number;
  centerX: number;
  width: number;
  thickness: number;
  slopePitch: number; // 下り坂ピッチ角 (rad, 負値)
  rollAngle: number; // 左右バンク角 (rad)
  quat: THREE.Quaternion; // 床・パッド・障害物で完全共有する厳密回転
  normalX: number;
  normalY: number;
  normalZ: number;
  safeLane: -1 | 0 | 1;
  mesh: THREE.Group;
}

interface SidePillarSlot {
  z: number;
  side: -1 | 1;
  mesh: THREE.Mesh;
}

const SEGMENT_POOL_SIZE = 24;
const OBSTACLE_POOL_SIZE = 56;
const PAD_POOL_SIZE = 18;
const SHIELD_ORB_POOL_SIZE = 8;
const PILLAR_POOL_SIZE = 20;

const SLOPE_DROP_RATIO = 0.21; // 1m進むごとに0.21m下降する爽快な下り勾配
const PLATFORM_THICKNESS = 0.7;

/**
 * 外部アセット不使用：Canvas2Dで初見でも役割が一瞬で分かるパッド模様を生成
 */
function createPadCanvasTexture(kind: SlopePadKind): THREE.CanvasTexture | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (kind === 'jump') {
      ctx.fillStyle = '#E5B230';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#FFF5C0';
      ctx.lineWidth = 14;
      ctx.strokeRect(10, 10, 236, 236);

      // 上向き（進行方向）二重シェブロン矢印
      ctx.strokeStyle = '#3B2500';
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const yOff of [95, 160]) {
        ctx.beginPath();
        ctx.moveTo(58, yOff + 34);
        ctx.lineTo(128, yOff - 24);
        ctx.lineTo(198, yOff + 34);
        ctx.stroke();
      }
      ctx.fillStyle = '#3B2500';
      ctx.font = '900 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('JUMP', 128, 224);
    } else if (kind === 'boost') {
      ctx.fillStyle = '#24C78F';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#D5FFF0';
      ctx.lineWidth = 14;
      ctx.strokeRect(10, 10, 236, 236);

      // 高速前進の3連細シェブロン
      ctx.strokeStyle = '#043825';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const yOff of [68, 118, 168]) {
        ctx.beginPath();
        ctx.moveTo(64, yOff + 24);
        ctx.lineTo(128, yOff - 18);
        ctx.lineTo(192, yOff + 24);
        ctx.stroke();
      }
      ctx.fillStyle = '#043825';
      ctx.font = '900 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPEED', 128, 228);
    } else {
      // ❄️ アイスブレーキマット：氷ブルー＋白雪結晶＋逆向きブレーキシェブロン
      const grad = ctx.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0, '#38BDF8');
      grad.addColorStop(0.5, '#7DD3FC');
      grad.addColorStop(1, '#0EA5E9');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);

      ctx.strokeStyle = '#F0F9FF';
      ctx.lineWidth = 16;
      ctx.strokeRect(10, 10, 236, 236);

      // 逆向き（下向き＝ブレーキ減速）の二重シェブロン
      ctx.strokeStyle = '#082F49';
      ctx.lineWidth = 16;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const yOff of [68, 126]) {
        ctx.beginPath();
        ctx.moveTo(62, yOff - 20);
        ctx.lineTo(128, yOff + 26);
        ctx.lineTo(194, yOff - 20);
        ctx.stroke();
      }
      // 雪の結晶ライン
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 5;
      const drawCrystal = (cx: number, cy: number, r: number) => {
        for (let k = 0; k < 3; k++) {
          const ang = (k * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(cx - Math.cos(ang) * r, cy - Math.sin(ang) * r);
          ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
          ctx.stroke();
        }
      };
      drawCrystal(44, 46, 14);
      drawCrystal(212, 46, 14);

      ctx.fillStyle = '#082F49';
      ctx.font = '900 38px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SLOW', 128, 218);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

export class SlopeCourseGenerator {
  private readonly rootGroup = new THREE.Group();

  // 共有ジオメトリ＆マテリアル（unmount時に一括 dispose）
  private readonly unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly unitEdgesGeo = new THREE.EdgesGeometry(this.unitBoxGeo);
  private readonly padPlaneGeo = new THREE.PlaneGeometry(1, 1);
  private readonly orbCoreGeo = new THREE.OctahedronGeometry(0.42, 1);
  private readonly orbRingGeo = new THREE.TorusGeometry(0.74, 0.065, 8, 28);
  private readonly orbAuraGeo = new THREE.SphereGeometry(0.86, 12, 12);

  private readonly jumpPadTex = createPadCanvasTexture('jump');
  private readonly boostPadTex = createPadCanvasTexture('boost');
  private readonly icePadTex = createPadCanvasTexture('ice_slow');

  private readonly roadMat = new THREE.MeshLambertMaterial({
    color: 0x0c2116,
    emissive: 0x05110a,
  });
  private readonly roadEdgeMat = new THREE.LineBasicMaterial({
    color: 0x85c850,
  });
  private readonly laneStripeMat = new THREE.MeshBasicMaterial({
    color: 0x3b7d48,
    transparent: true,
    opacity: 0.52,
  });
  private readonly obstacleMat = new THREE.MeshLambertMaterial({
    color: 0xd92638,
    emissive: 0x4c0811,
  });
  private readonly obstacleEdgeMat = new THREE.LineBasicMaterial({
    color: 0xff9aa4,
  });
  private readonly jumpPadMat = new THREE.MeshBasicMaterial({
    color: this.jumpPadTex ? 0xffffff : 0xf4c95d,
    map: this.jumpPadTex,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly boostPadMat = new THREE.MeshBasicMaterial({
    color: this.boostPadTex ? 0xffffff : 0x52f2b8,
    map: this.boostPadTex,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly icePadMat = new THREE.MeshBasicMaterial({
    color: this.icePadTex ? 0xffffff : 0x38bdf8,
    map: this.icePadTex,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly orbCoreMat = new THREE.MeshLambertMaterial({
    color: 0x34d399,
    emissive: 0x0f766e,
  });
  private readonly orbRingMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
  });
  private readonly orbAuraMat = new THREE.MeshBasicMaterial({
    color: 0x6ee7b7,
    transparent: true,
    opacity: 0.22,
    wireframe: true,
  });
  private readonly pillarMat = new THREE.MeshBasicMaterial({
    color: 0x1e5231,
    wireframe: true,
  });

  private readonly segments: CourseSegment[] = [];
  private readonly obstacles: ActiveObstacle[] = [];
  private readonly pads: ActivePad[] = [];
  private readonly shieldOrbs: ActiveShieldOrb[] = [];
  private readonly pillars: SidePillarSlot[] = [];

  private nextSegmentId = 1;
  private frontierZ = 4; // 次に生成するセグメントの開始Z
  private frontierY = 0;
  private prevCenterX = 0;
  private prevSafeWorldX = 0;
  private prevHadJumpPad = false;
  private assistMode = false;
  private segmentsSinceGap = 0;
  private segmentsSinceShield = 0;
  private segmentsSinceIce = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.rootGroup);
    this.initPools();
  }

  setAssistMode(enabled: boolean): void {
    this.assistMode = enabled;
  }

  private initPools(): void {
    // 1. スロープ床セグメントプール
    for (let i = 0; i < SEGMENT_POOL_SIZE; i++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(this.unitBoxGeo, this.roadMat);
      const edges = new THREE.LineSegments(this.unitEdgesGeo, this.roadEdgeMat);

      // 中央2本のレーンガイドライン
      const stripeL = new THREE.Mesh(this.padPlaneGeo, this.laneStripeMat);
      stripeL.rotation.x = -Math.PI / 2;
      stripeL.position.set(-0.17, 0.51, 0);
      stripeL.scale.set(0.018, 1, 1);

      const stripeR = new THREE.Mesh(this.padPlaneGeo, this.laneStripeMat);
      stripeR.rotation.x = -Math.PI / 2;
      stripeR.position.set(0.17, 0.51, 0);
      stripeR.scale.set(0.018, 1, 1);

      group.add(body, edges, stripeL, stripeR);
      group.visible = false;
      this.rootGroup.add(group);

      this.segments.push({
        active: false,
        id: 0,
        zStart: 0,
        zEnd: 0,
        length: 18,
        yStart: 0,
        yEnd: 0,
        centerX: 0,
        width: 8,
        thickness: PLATFORM_THICKNESS,
        slopePitch: -Math.atan(SLOPE_DROP_RATIO),
        rollAngle: 0,
        quat: new THREE.Quaternion(),
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        safeLane: 0,
        mesh: group,
      });
    }

    // 2. 赤い障害物ブロックプール
    for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
      const group = new THREE.Group();
      const box = new THREE.Mesh(this.unitBoxGeo, this.obstacleMat);
      const wire = new THREE.LineSegments(this.unitEdgesGeo, this.obstacleEdgeMat);
      group.add(box, wire);
      group.visible = false;
      this.rootGroup.add(group);

      this.obstacles.push({
        active: false,
        segmentId: 0,
        zCenter: 0,
        baseLocalX: 0,
        currentLocalX: 0,
        width: 1.5,
        height: 1.5,
        depth: 1.5,
        moveAmp: 0,
        moveFreq: 0,
        movePhase: 0,
        mesh: group,
      });
    }

    // 3. パッドプール（親Groupに床と完全同一の回転を掛け、内部Planeを水平配置することでズレ・ねじれを0mm化）
    for (let i = 0; i < PAD_POOL_SIZE; i++) {
      const group = new THREE.Group();
      const planeMesh = new THREE.Mesh(this.padPlaneGeo, this.jumpPadMat);
      planeMesh.rotation.x = -Math.PI / 2;
      planeMesh.renderOrder = 2;
      group.add(planeMesh);
      group.visible = false;
      this.rootGroup.add(group);

      this.pads.push({
        active: false,
        segmentId: 0,
        kind: 'jump',
        zCenter: 0,
        localX: 0,
        width: 2,
        depth: 3,
        triggered: false,
        mesh: group,
        planeMesh,
      });
    }

    // 4. 🛡️ 梨シールドオーブプール（回転する二重リング付きバリアオーブ）
    for (let i = 0; i < SHIELD_ORB_POOL_SIZE; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(this.orbCoreGeo, this.orbCoreMat);
      const ringA = new THREE.Mesh(this.orbRingGeo, this.orbRingMat);
      const ringB = new THREE.Mesh(this.orbRingGeo, this.orbRingMat);
      ringB.rotation.x = Math.PI / 2;
      const aura = new THREE.Mesh(this.orbAuraGeo, this.orbAuraMat);
      group.add(core, ringA, ringB, aura);
      group.visible = false;
      this.rootGroup.add(group);

      this.shieldOrbs.push({
        active: false,
        collected: false,
        segmentId: 0,
        zCenter: 0,
        localX: 0,
        baseWorldX: 0,
        baseSurfaceY: 0,
        baseWorldZ: 0,
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        worldX: 0,
        worldY: 0,
        worldZ: 0,
        phase: i * 1.1,
        mesh: group,
      });
    }

    // 5. 背景のサイバー装飾ピラー（スピード感演出）
    for (let i = 0; i < PILLAR_POOL_SIZE; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const mesh = new THREE.Mesh(this.unitBoxGeo, this.pillarMat);
      mesh.scale.set(1.6, 16 + (i % 4) * 5, 1.6);
      const z = -i * 14;
      mesh.position.set(side * 15, -6 - i * 2.8, z);
      this.rootGroup.add(mesh);
      this.pillars.push({ z, side, mesh });
    }
  }

  reset(): void {
    for (const seg of this.segments) {
      seg.active = false;
      seg.mesh.visible = false;
    }
    for (const obs of this.obstacles) {
      obs.active = false;
      obs.mesh.visible = false;
    }
    for (const pad of this.pads) {
      pad.active = false;
      pad.triggered = false;
      pad.mesh.visible = false;
    }
    for (const orb of this.shieldOrbs) {
      orb.active = false;
      orb.collected = false;
      orb.mesh.visible = false;
    }

    this.nextSegmentId = 1;
    this.frontierZ = 5;
    this.frontierY = 0;
    this.prevCenterX = 0;
    this.prevSafeWorldX = 0;
    this.prevHadJumpPad = false;
    this.segmentsSinceGap = 0;
    this.segmentsSinceShield = 0;
    this.segmentsSinceIce = 0;

    // 初期ピラー再配置
    for (let i = 0; i < this.pillars.length; i++) {
      const p = this.pillars[i];
      p.z = -i * 13;
      p.mesh.position.set(p.side * 15.5, -4 + p.z * SLOPE_DROP_RATIO, p.z);
    }

    // スタート直後は安全な導入レーンを生成してから前方を満たす
    this.ensureAhead(0, 18);
  }

  getActiveSegments(): readonly CourseSegment[] {
    return this.segments;
  }

  getActiveObstacles(): readonly ActiveObstacle[] {
    return this.obstacles;
  }

  getActivePads(): readonly ActivePad[] {
    return this.pads;
  }

  getActiveShieldOrbs(): readonly ActiveShieldOrb[] {
    return this.shieldOrbs;
  }

  /**
   * シールド防御発動時に該当の障害物を粉砕して消去する
   */
  shatterObstacle(obs: ActiveObstacle): void {
    obs.active = false;
    obs.mesh.visible = false;
  }

  /**
   * 指定したZ・ワールドX位置でのセグメント上面Y座標を、3Dメッシュの上面平面方程式と数学的に100%完全一致で返す
   */
  getSegmentSurfaceAtZ(
    seg: CourseSegment,
    z: number,
    worldX: number,
  ): { surfaceY: number; localX: number } {
    const midZ = (seg.zStart + seg.zEnd) * 0.5;
    const midSurfaceY = (seg.yStart + seg.yEnd) * 0.5;
    const localX = worldX - seg.centerX;
    // 上面平面の方程式: n·(p - p_mid) = 0 より厳密解を導出
    const ny = Math.abs(seg.normalY) > 1e-4 ? seg.normalY : 1;
    const surfaceY =
      midSurfaceY - (localX * seg.normalX + (z - midZ) * seg.normalZ) / ny;
    return {
      surfaceY,
      localX,
    };
  }

  /**
   * カメラ基準用の「指定Zにおけるコース中心X・路面基準Y」を返す（ギャップ上空でも前後セグメントから滑らかに補間）
   */
  getTrackAnchorAtZ(z: number): { centerX: number; surfaceY: number } | null {
    let bestAhead: CourseSegment | null = null;
    let bestBehind: CourseSegment | null = null;

    for (const seg of this.segments) {
      if (!seg.active) continue;
      if (z <= seg.zStart && z >= seg.zEnd) {
        const { surfaceY } = this.getSegmentSurfaceAtZ(seg, z, seg.centerX);
        return { centerX: seg.centerX, surfaceY };
      }
      if (seg.zEnd > z) {
        // segは手前側（zより後ろ）
        if (!bestBehind || seg.zEnd < bestBehind.zEnd) bestBehind = seg;
      } else if (seg.zStart < z) {
        // segは奥側（zより前方）
        if (!bestAhead || seg.zStart > bestAhead.zStart) bestAhead = seg;
      }
    }

    if (bestBehind && bestAhead) {
      const span = Math.max(0.01, bestBehind.zEnd - bestAhead.zStart);
      const t = Math.min(1, Math.max(0, (bestBehind.zEnd - z) / span));
      return {
        centerX: bestBehind.centerX + (bestAhead.centerX - bestBehind.centerX) * t,
        surfaceY: bestBehind.yEnd + (bestAhead.yStart - bestBehind.yEnd) * t,
      };
    }
    const fallback = bestAhead ?? bestBehind;
    if (!fallback) return null;
    const { surfaceY } = this.getSegmentSurfaceAtZ(fallback, z, fallback.centerX);
    return { centerX: fallback.centerX, surfaceY };
  }

  private syncObstacleTransform(obs: ActiveObstacle, parentSeg: CourseSegment): void {
    const surfaceWorldX = parentSeg.centerX + obs.currentLocalX;
    const { surfaceY } = this.getSegmentSurfaceAtZ(parentSeg, obs.zCenter, surfaceWorldX);
    const halfH = obs.height * 0.5;
    obs.mesh.position.set(
      surfaceWorldX + parentSeg.normalX * halfH,
      surfaceY + parentSeg.normalY * halfH,
      obs.zCenter + parentSeg.normalZ * halfH,
    );
    obs.mesh.quaternion.copy(parentSeg.quat);
  }

  /**
   * 毎物理ステップで通過済みオブジェクトを回収し、前方のコース・移動障害物・シールドオーブを更新する
   */
  update(ballZ: number, ballY: number, currentSpeed: number, simTimeSec: number): void {
    const recycleBehindZ = ballZ + 22;

    for (const seg of this.segments) {
      if (seg.active && seg.zStart > recycleBehindZ && seg.zEnd > ballZ + 14) {
        this.deactivateSegment(seg.id);
        seg.active = false;
        seg.mesh.visible = false;
      }
    }

    this.ensureAhead(ballZ, currentSpeed);

    // 動く障害物の横スライド更新＆ワールド座標同期（床と同一クォータニオン＆法線オフセットでズレ0mm）
    for (const obs of this.obstacles) {
      if (!obs.active) continue;
      const parentSeg = this.segments.find((s) => s.active && s.id === obs.segmentId);
      if (!parentSeg) continue;

      if (obs.moveAmp > 0) {
        obs.currentLocalX =
          obs.baseLocalX + Math.sin(simTimeSec * obs.moveFreq + obs.movePhase) * obs.moveAmp;
      } else {
        obs.currentLocalX = obs.baseLocalX;
      }

      this.syncObstacleTransform(obs, parentSeg);
    }

    // 🛡️ 梨シールドオーブの浮遊＆回転アニメーション（路面法線方向へ浮遊）
    for (const orb of this.shieldOrbs) {
      if (!orb.active || orb.collected) continue;
      const lift = 1.05 + Math.sin(simTimeSec * 3.8 + orb.phase) * 0.2;
      orb.worldX = orb.baseWorldX + orb.normalX * lift;
      orb.worldY = orb.baseSurfaceY + orb.normalY * lift;
      orb.worldZ = orb.baseWorldZ + orb.normalZ * lift;
      orb.mesh.position.set(orb.worldX, orb.worldY, orb.worldZ);
      orb.mesh.rotation.y = simTimeSec * 2.2 + orb.phase;
      orb.mesh.rotation.z = Math.sin(simTimeSec * 1.7 + orb.phase) * 0.28;
    }

    // 装飾ピラーの無限リサイクル
    for (const p of this.pillars) {
      if (p.z > ballZ + 18) {
        p.z -= PILLAR_POOL_SIZE * 13;
        p.mesh.position.set(p.side * (14.5 + Math.abs(this.prevCenterX)), ballY - 24, p.z);
      }
    }
  }

  private deactivateSegment(segmentId: number): void {
    for (const obs of this.obstacles) {
      if (obs.active && obs.segmentId === segmentId) {
        obs.active = false;
        obs.mesh.visible = false;
      }
    }
    for (const pad of this.pads) {
      if (pad.active && pad.segmentId === segmentId) {
        pad.active = false;
        pad.triggered = false;
        pad.mesh.visible = false;
      }
    }
    for (const orb of this.shieldOrbs) {
      if (orb.active && orb.segmentId === segmentId) {
        orb.active = false;
        orb.collected = false;
        orb.mesh.visible = false;
      }
    }
  }

  private ensureAhead(ballZ: number, currentSpeed: number): void {
    const targetAheadZ = ballZ - 195;
    while (this.frontierZ > targetAheadZ) {
      const freeSeg = this.segments.find((s) => !s.active);
      if (!freeSeg) break;
      this.spawnNextSegment(freeSeg, currentSpeed);
    }
  }

  private spawnNextSegment(slot: CourseSegment, currentSpeed: number): void {
    const id = this.nextSegmentId++;
    const distanceMeters = Math.max(0, -this.frontierZ);
    // 難易度係数 0.0 -> 1.0（950mかけて段階的に上昇）
    const diff = Math.min(1, distanceMeters / 950);

    const isIntro = id <= 2;
    const landingFromJump = this.prevHadJumpPad;

    // 1. ギャップ（ジャンプ区間）判定：
    //    直前セグメント終端にジャンプ台があれば必ず対応する快適ギャップを生成し、
    //    ジャンプ台無しギャップは現在速度（減速中でも届く安全速度）の55%以内に厳格制限
    let gapZ = 0;
    let extraDropY = 0;
    this.segmentsSinceGap++;
    this.segmentsSinceShield++;
    this.segmentsSinceIce++;

    if (!isIntro && landingFromJump) {
      this.segmentsSinceGap = 0;
      const safeSpeed = Math.max(17, currentSpeed * 0.8);
      gapZ = Math.min(11.0, Math.max(6.2, safeSpeed * 0.34));
      extraDropY = gapZ * SLOPE_DROP_RATIO + 1.8;
    } else if (
      !isIntro &&
      distanceMeters > 105 &&
      this.segmentsSinceGap >= 5 &&
      Math.random() < 0.25 + diff * 0.12
    ) {
      this.segmentsSinceGap = 0;
      // 減速状態でもノーアイテムで絶対に届く安全な落差＋距離に制限
      const safeSpeed = Math.max(15.5, currentSpeed * 0.72);
      gapZ = Math.min(7.8, Math.max(4.4, safeSpeed * 0.24));
      extraDropY = gapZ * SLOPE_DROP_RATIO + 2.6;
    }

    const hasGap = gapZ > 0;
    const zStart = this.frontierZ - gapZ;
    const length = isIntro ? 24 : hasGap ? 20 + Math.floor(Math.random() * 5) : 18 + Math.floor(Math.random() * 7);
    const zEnd = zStart - length;

    const yStart = this.frontierY - extraDropY;
    const yEnd = yStart - length * SLOPE_DROP_RATIO;

    // 2. コース幅（着地セグメントは必ず広幅を確保、細道でも5.8m以上で詰み回避）
    const isNarrow =
      !isIntro &&
      !hasGap &&
      !landingFromJump &&
      distanceMeters > 170 &&
      Math.random() < 0.20 + diff * 0.14;
    const width = isIntro
      ? 9.0
      : hasGap || landingFromJump
        ? Math.max(7.8, 8.6 - diff * 0.5)
        : isNarrow
          ? Math.max(5.8, 6.2 - diff * 0.35)
          : Math.max(7.4, 8.4 - diff * 0.7);

    // 3. ワールドX連続安全ライン保証（centerXシフト＋safeLane変化によるワープ詰みを完全禁止）
    let centerX = this.prevCenterX;
    if (!isIntro && distanceMeters > 70) {
      const maxShift = hasGap || landingFromJump ? 0.75 : isNarrow ? 0.85 : 1.35;
      const desiredShift = (Math.random() - 0.5) * 2 * maxShift;
      centerX = Math.max(-7.0, Math.min(7.0, this.prevCenterX + desiredShift));
    }

    // 前の安全ワールドXが新セグメントの内側（端から1.55m以上内側）に必ず収まるよう centerX を補正
    const safeEdgeMargin = 1.55;
    const maxSafeLocal = Math.max(0.8, width * 0.5 - safeEdgeMargin);
    if (this.prevSafeWorldX - centerX > maxSafeLocal) {
      centerX = this.prevSafeWorldX - maxSafeLocal;
    } else if (this.prevSafeWorldX - centerX < -maxSafeLocal) {
      centerX = this.prevSafeWorldX + maxSafeLocal;
    }

    const laneStepX = Math.min(width * 0.29, maxSafeLocal);
    const lanes: Array<-1 | 0 | 1> = [-1, 0, 1];
    // 物理的に無理なく横移動できる安全レーンのみ候補に残す
    const maxLateralDelta = hasGap || landingFromJump ? 1.55 : isNarrow ? 1.85 : 2.55;
    const reachableLanes = lanes.filter((l) => {
      const worldX = centerX + l * laneStepX;
      return Math.abs(worldX - this.prevSafeWorldX) <= maxLateralDelta;
    });
    const safeLane: -1 | 0 | 1 =
      reachableLanes.length > 0
        ? reachableLanes[Math.floor(Math.random() * reachableLanes.length)]!
        : lanes.reduce((best, l) =>
            Math.abs(centerX + l * laneStepX - this.prevSafeWorldX) <
            Math.abs(centerX + best * laneStepX - this.prevSafeWorldX)
              ? l
              : best,
          );
    const safeLocalX = safeLane * laneStepX;
    const safeWorldX = centerX + safeLocalX;

    // 4. バンク（左右傾斜）：着地・細道では傾けず、中盤以降の広幅直線のみ緩やかに付与
    let rollAngle = 0;
    if (!isIntro && !isNarrow && !hasGap && !landingFromJump && distanceMeters > 240 && Math.random() < 0.26) {
      const sign = Math.random() < 0.5 ? -1 : 1;
      rollAngle = sign * (0.055 + diff * 0.06);
    }

    // 3Dメッシュ配置（厳密クォータニオン＆法線オフセットにより上面中心を誤差0mmで一致）
    const slopePitch = Math.atan2(yEnd - yStart, length);
    const hypoLength = Math.hypot(length, yEnd - yStart);
    const midZ = (zStart + zEnd) * 0.5;
    const midSurfaceY = (yStart + yEnd) * 0.5;

    const segQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(slopePitch, 0, rollAngle, 'XYZ'),
    );
    const upNormal = new THREE.Vector3(0, 1, 0).applyQuaternion(segQuat);

    slot.active = true;
    slot.id = id;
    slot.zStart = zStart;
    slot.zEnd = zEnd;
    slot.length = length;
    slot.yStart = yStart;
    slot.yEnd = yEnd;
    slot.centerX = centerX;
    slot.width = width;
    slot.thickness = PLATFORM_THICKNESS;
    slot.slopePitch = slopePitch;
    slot.rollAngle = rollAngle;
    slot.quat.copy(segQuat);
    slot.normalX = upNormal.x;
    slot.normalY = upNormal.y;
    slot.normalZ = upNormal.z;
    slot.safeLane = safeLane;

    const halfThick = PLATFORM_THICKNESS * 0.5;
    slot.mesh.visible = true;
    slot.mesh.position.set(
      centerX - upNormal.x * halfThick,
      midSurfaceY - upNormal.y * halfThick,
      midZ - upNormal.z * halfThick,
    );
    slot.mesh.quaternion.copy(segQuat);
    slot.mesh.scale.set(width, PLATFORM_THICKNESS, hypoLength);

    // 5. パッド配置（ジャンプ台 / 加速パッド / ❄️新ギミック：アイスブレーキマット）
    let spawnedJumpPadOnEnd = false;
    let padOccupiedZ: number | null = null;

    if (!isIntro && distanceMeters > 60) {
      if (this.segmentsSinceGap >= 4 && Math.abs(rollAngle) < 0.04 && Math.random() < 0.52) {
        // 次のギャップ用の大ジャンプ台を安全レーン終端へ確実に設置（次セグメントで必ず着地安全帯を生成）
        spawnedJumpPadOnEnd = true;
        padOccupiedZ = zEnd + 3.2;
        this.spawnPad({
          segment: slot,
          kind: 'jump',
          zCenter: padOccupiedZ,
          localX: safeLocalX,
          width: Math.min(2.5, width * 0.34),
          depth: 3.2,
        });
      } else if (
        this.assistMode &&
        distanceMeters > 95 &&
        this.segmentsSinceIce >= 5 &&
        !hasGap &&
        Math.random() < 0.42 + diff * 0.22
      ) {
        // ❄️ 新ギミック① アイスブレーキマット（補助輪モード限定）：踏むと3秒間減速して安全走行できる氷プレート
        this.segmentsSinceIce = 0;
        padOccupiedZ = zStart - length * 0.36;
        // 障害物がない安全レーンへ配置し、高速走行中に迷わず踏めるようにする
        this.spawnPad({
          segment: slot,
          kind: 'ice_slow',
          zCenter: padOccupiedZ,
          localX: safeLocalX,
          width: Math.min(2.5, width * 0.34),
          depth: 3.8,
        });
      } else if (!hasGap && Math.random() < 0.22) {
        padOccupiedZ = zStart - length * 0.42;
        this.spawnPad({
          segment: slot,
          kind: 'boost',
          zCenter: padOccupiedZ,
          localX: safeLocalX,
          width: Math.min(2.2, width * 0.3),
          depth: 3.4,
        });
      }
    }

    // 6. 🛡️ 新ギミック② 梨シールドオーブ（補助輪モード限定：1回ぶつかっても壊れないバリアを付与）
    if (
      this.assistMode &&
      !isIntro &&
      distanceMeters > 45 &&
      this.segmentsSinceShield >= 5 &&
      Math.random() < 0.45
    ) {
      this.segmentsSinceShield = 0;
      const orbZ = hasGap || landingFromJump ? zStart - length * 0.32 : zStart - length * 0.28;
      this.spawnShieldOrb({
        segment: slot,
        zCenter: orbZ,
        localX: safeLocalX,
      });
    }

    // 7. 赤い障害物配置（数学的クリア幅検証つき：絶対に「詰み」を起こさない）
    if (!isIntro && distanceMeters > 26) {
      // ギャップ着地・ジャンプ着地の直後は前半分を必ず障害物フリーにして安全な着地帯を確保
      const landingSafeEndZ =
        landingFromJump ? zStart - Math.min(length * 0.56, 10.5) : hasGap ? zStart - Math.min(length * 0.45, 7.5) : zStart - 3.0;
      // ジャンプ台の手前も安全アプローチを確保
      const jumpApproachStartZ = spawnedJumpPadOnEnd ? zEnd + 7.2 : zEnd + 2.5;

      const usableSpan = landingSafeEndZ - jumpApproachStartZ;
      if (usableSpan >= 3.2) {
        const allowTwoRows =
          usableSpan >= 10.5 &&
          !isNarrow &&
          !hasGap &&
          !landingFromJump &&
          Math.abs(rollAngle) < 0.04 &&
          diff > 0.38;
        const rowZs: number[] = allowTwoRows
          ? [landingSafeEndZ - usableSpan * 0.2, landingSafeEndZ - usableSpan * 0.8]
          : [(landingSafeEndZ + jumpApproachStartZ) * 0.5];

        const blockedLanes = lanes.filter((l) => l !== safeLane);
        const canUseMoving =
          rowZs.length === 1 &&
          !isNarrow &&
          !hasGap &&
          !landingFromJump &&
          Math.abs(rollAngle) < 0.03 &&
          distanceMeters > 190 &&
          Math.random() < 0.24 + diff * 0.18;

        if (canUseMoving) {
          // 移動ブロックは1行・1個のみ、スリム幅かつ左右端に十分な回避余地が残る振幅に制限
          const obsW = 1.32;
          const maxSafeAmp = Math.max(0.75, Math.min(width * 0.22, width * 0.5 - obsW * 0.5 - 1.55));
          this.spawnObstacle({
            segment: slot,
            zCenter: rowZs[0]!,
            baseLocalX: 0,
            width: obsW,
            height: 1.5,
            depth: 1.4,
            moveAmp: maxSafeAmp,
            moveFreq: 1.9 + diff * 0.9,
            movePhase: id * 1.3,
          });
        } else {
          for (const rowZ of rowZs) {
            // パッド真上と被らないように微調整（被る場合はスキップ）
            if (padOccupiedZ !== null && Math.abs(rowZ - padOccupiedZ) < 2.2) continue;

            // 静止ブロック：細道・バンク・着地帯では最大1個、通常広幅のみ最大2個
            const allowTwoBlocks =
              !isNarrow &&
              !hasGap &&
              !landingFromJump &&
              Math.abs(rollAngle) < 0.05 &&
              Math.random() < 0.28 + diff * 0.34;
            const chosen = allowTwoBlocks
              ? blockedLanes
              : [blockedLanes[Math.floor(Math.random() * blockedLanes.length)]!];

            const obsW = Math.min(1.7, width * 0.24);
            // 安全通路の必須片側クリアランス（ボール半径0.55 + 余裕0.80 = 1.35m → 通路幅2.7m以上保証）
            const minClearFromSafeCenter = obsW * 0.5 + 1.35;

            for (const lane of chosen) {
              const candLocalX = lane * laneStepX;
              if (Math.abs(candLocalX - safeLocalX) < minClearFromSafeCenter) {
                continue;
              }
              const tall = Math.random() < 0.32;
              this.spawnObstacle({
                segment: slot,
                zCenter: rowZ,
                baseLocalX: candLocalX,
                width: obsW,
                height: tall ? 2.25 : 1.48,
                depth: 1.5,
                moveAmp: 0,
                moveFreq: 0,
                movePhase: 0,
              });
            }
          }
        }
      }
    }

    this.frontierZ = zEnd;
    this.frontierY = yEnd;
    this.prevCenterX = centerX;
    this.prevSafeWorldX = safeWorldX;
    this.prevHadJumpPad = spawnedJumpPadOnEnd;
  }

  private spawnObstacle(params: {
    segment: CourseSegment;
    zCenter: number;
    baseLocalX: number;
    width: number;
    height: number;
    depth: number;
    moveAmp: number;
    moveFreq: number;
    movePhase: number;
  }): void {
    const slot = this.obstacles.find((o) => !o.active);
    if (!slot) return;

    slot.active = true;
    slot.segmentId = params.segment.id;
    slot.zCenter = params.zCenter;
    slot.baseLocalX = params.baseLocalX;
    slot.currentLocalX = params.baseLocalX;
    slot.width = params.width;
    slot.height = params.height;
    slot.depth = params.depth;
    slot.moveAmp = params.moveAmp;
    slot.moveFreq = params.moveFreq;
    slot.movePhase = params.movePhase;

    slot.mesh.visible = true;
    slot.mesh.scale.set(params.width, params.height, params.depth);
    this.syncObstacleTransform(slot, params.segment);
  }

  private spawnPad(params: {
    segment: CourseSegment;
    kind: SlopePadKind;
    zCenter: number;
    localX: number;
    width: number;
    depth: number;
  }): void {
    const slot = this.pads.find((p) => !p.active);
    if (!slot) return;

    slot.active = true;
    slot.segmentId = params.segment.id;
    slot.kind = params.kind;
    slot.zCenter = params.zCenter;
    slot.localX = params.localX;
    slot.width = params.width;
    slot.depth = params.depth;
    slot.triggered = false;

    const worldX = params.segment.centerX + params.localX;
    const { surfaceY } = this.getSegmentSurfaceAtZ(params.segment, params.zCenter, worldX);

    slot.planeMesh.material =
      params.kind === 'jump'
        ? this.jumpPadMat
        : params.kind === 'ice_slow'
          ? this.icePadMat
          : this.boostPadMat;

    // 斜面長に合わせて奥行きを補正し、親Groupへ床と完全同一のクォータニオンを適用（浮き・ねじれ・めり込みゼロ）
    const slopeDepth = params.depth / Math.max(0.5, Math.cos(params.segment.slopePitch));
    slot.planeMesh.scale.set(params.width, slopeDepth, 1);

    const padLift = 0.04;
    slot.mesh.visible = true;
    slot.mesh.position.set(
      worldX + params.segment.normalX * padLift,
      surfaceY + params.segment.normalY * padLift,
      params.zCenter + params.segment.normalZ * padLift,
    );
    slot.mesh.quaternion.copy(params.segment.quat);
  }

  private spawnShieldOrb(params: {
    segment: CourseSegment;
    zCenter: number;
    localX: number;
  }): void {
    const slot = this.shieldOrbs.find((o) => !o.active);
    if (!slot) return;

    const worldX = params.segment.centerX + params.localX;
    const { surfaceY } = this.getSegmentSurfaceAtZ(params.segment, params.zCenter, worldX);
    const lift = 1.05;

    slot.active = true;
    slot.collected = false;
    slot.segmentId = params.segment.id;
    slot.zCenter = params.zCenter;
    slot.localX = params.localX;
    slot.baseWorldX = worldX;
    slot.baseSurfaceY = surfaceY;
    slot.baseWorldZ = params.zCenter;
    slot.normalX = params.segment.normalX;
    slot.normalY = params.segment.normalY;
    slot.normalZ = params.segment.normalZ;
    slot.worldX = worldX + slot.normalX * lift;
    slot.worldY = surfaceY + slot.normalY * lift;
    slot.worldZ = params.zCenter + slot.normalZ * lift;

    slot.mesh.visible = true;
    slot.mesh.position.set(slot.worldX, slot.worldY, slot.worldZ);
  }

  getSpectatorSnapshot(ballZ: number): {
    segments: Array<{ zStart: number; zEnd: number; cx: number; w: number }>;
    obstacles: Array<{ z: number; x: number; w: number }>;
    pads: Array<{ z: number; x: number; w: number; t: 'j' | 'b' | 'i' }>;
    orbs: Array<{ z: number; x: number }>;
  } {
    const segById = new Map<number, CourseSegment>();
    const segments: Array<{ zStart: number; zEnd: number; cx: number; w: number }> = [];
    for (const s of this.segments) {
      if (!s.active) continue;
      segById.set(s.id, s);
      if (s.zStart >= ballZ - 95 && s.zEnd <= ballZ + 12) {
        segments.push({
          zStart: Math.round(s.zStart * 10) / 10,
          zEnd: Math.round(s.zEnd * 10) / 10,
          cx: Math.round(s.centerX * 10) / 10,
          w: Math.round(s.width * 10) / 10,
        });
      }
    }

    const obstacles: Array<{ z: number; x: number; w: number }> = [];
    for (const ob of this.obstacles) {
      if (!ob.active || ob.zCenter < ballZ - 90 || ob.zCenter > ballZ + 6) continue;
      const seg = segById.get(ob.segmentId);
      const worldX = (seg?.centerX ?? 0) + ob.currentLocalX;
      obstacles.push({
        z: Math.round(ob.zCenter * 10) / 10,
        x: Math.round(worldX * 10) / 10,
        w: Math.round(ob.width * 10) / 10,
      });
    }

    const pads: Array<{ z: number; x: number; w: number; t: 'j' | 'b' | 'i' }> = [];
    for (const pd of this.pads) {
      if (!pd.active || pd.zCenter < ballZ - 90 || pd.zCenter > ballZ + 6) continue;
      const seg = segById.get(pd.segmentId);
      const worldX = (seg?.centerX ?? 0) + pd.localX;
      pads.push({
        z: Math.round(pd.zCenter * 10) / 10,
        x: Math.round(worldX * 10) / 10,
        w: Math.round(pd.width * 10) / 10,
        t: pd.kind === 'jump' ? 'j' : pd.kind === 'ice_slow' ? 'i' : 'b',
      });
    }

    const orbs: Array<{ z: number; x: number }> = [];
    for (const orb of this.shieldOrbs) {
      if (!orb.active || orb.collected || orb.zCenter < ballZ - 90 || orb.zCenter > ballZ + 6) {
        continue;
      }
      orbs.push({
        z: Math.round(orb.zCenter * 10) / 10,
        x: Math.round(orb.worldX * 10) / 10,
      });
    }

    return { segments, obstacles, pads, orbs };
  }

  dispose(): void {
    this.rootGroup.clear();
    this.unitBoxGeo.dispose();
    this.unitEdgesGeo.dispose();
    this.padPlaneGeo.dispose();
    this.orbCoreGeo.dispose();
    this.orbRingGeo.dispose();
    this.orbAuraGeo.dispose();
    this.jumpPadTex?.dispose();
    this.boostPadTex?.dispose();
    this.icePadTex?.dispose();
    this.roadMat.dispose();
    this.roadEdgeMat.dispose();
    this.laneStripeMat.dispose();
    this.obstacleMat.dispose();
    this.obstacleEdgeMat.dispose();
    this.jumpPadMat.dispose();
    this.boostPadMat.dispose();
    this.icePadMat.dispose();
    this.orbCoreMat.dispose();
    this.orbRingMat.dispose();
    this.orbAuraMat.dispose();
    this.pillarMat.dispose();
  }
}
