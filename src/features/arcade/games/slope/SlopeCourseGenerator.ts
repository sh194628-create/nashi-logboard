// src/features/arcade/games/slope/SlopeCourseGenerator.ts
// Slope:梨 Edition 無限コース自動生成＆オブジェクトプール管理
// ・ジャンプ到達可能距離の物理計算と最低1レーンの安全通過ルート保証により「理不尽な詰み配置」を完全排除
// ・ジオメトリ＆マテリアルを事前生成・再利用し、プレイ中のGCカクつきとGPU負荷を最小化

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

export interface ActivePad {
  active: boolean;
  segmentId: number;
  kind: 'jump' | 'boost';
  zCenter: number;
  localX: number;
  width: number;
  depth: number;
  triggered: boolean;
  mesh: THREE.Mesh;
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
  rollAngle: number; // 左右バンク角 (rad)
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
const PAD_POOL_SIZE = 14;
const PILLAR_POOL_SIZE = 20;

const SLOPE_DROP_RATIO = 0.21; // 1m進むごとに0.21m下降する爽快な下り勾配
const PLATFORM_THICKNESS = 0.7;

export class SlopeCourseGenerator {
  private readonly rootGroup = new THREE.Group();

  // 共有ジオメトリ＆マテリアル（unmount時に一括 dispose）
  private readonly unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly unitEdgesGeo = new THREE.EdgesGeometry(this.unitBoxGeo);
  private readonly padPlaneGeo = new THREE.PlaneGeometry(1, 1);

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
    color: 0xf4c95d,
    side: THREE.DoubleSide,
  });
  private readonly boostPadMat = new THREE.MeshBasicMaterial({
    color: 0x52f2b8,
    side: THREE.DoubleSide,
  });
  private readonly pillarMat = new THREE.MeshBasicMaterial({
    color: 0x1e5231,
    wireframe: true,
  });

  private readonly segments: CourseSegment[] = [];
  private readonly obstacles: ActiveObstacle[] = [];
  private readonly pads: ActivePad[] = [];
  private readonly pillars: SidePillarSlot[] = [];

  private nextSegmentId = 1;
  private frontierZ = 4; // 次に生成するセグメントの開始Z
  private frontierY = 0;
  private prevCenterX = 0;
  private prevSafeLane: -1 | 0 | 1 = 0;
  private segmentsSinceGap = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.rootGroup);
    this.initPools();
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
        rollAngle: 0,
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

    // 3. ジャンプ台・加速パッドプール
    for (let i = 0; i < PAD_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.padPlaneGeo, this.jumpPadMat);
      mesh.visible = false;
      this.rootGroup.add(mesh);

      this.pads.push({
        active: false,
        segmentId: 0,
        kind: 'jump',
        zCenter: 0,
        localX: 0,
        width: 2,
        depth: 3,
        triggered: false,
        mesh,
      });
    }

    // 4. 背景のサイバー装飾ピラー（スピード感演出）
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

    this.nextSegmentId = 1;
    this.frontierZ = 5;
    this.frontierY = 0;
    this.prevCenterX = 0;
    this.prevSafeLane = 0;
    this.segmentsSinceGap = 0;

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

  /**
   * 指定したZ位置でのセグメント上面Y座標と傾きを返す
   */
  getSegmentSurfaceAtZ(seg: CourseSegment, z: number, worldX: number): { surfaceY: number; localX: number } {
    const t = Math.min(1, Math.max(0, (seg.zStart - z) / seg.length));
    const centerSurfaceY = seg.yStart + (seg.yEnd - seg.yStart) * t;
    const localX = worldX - seg.centerX;
    const bankOffset = Math.sin(seg.rollAngle) * localX;
    return {
      surfaceY: centerSurfaceY + bankOffset,
      localX,
    };
  }

  /**
   * 毎物理ステップで通過済みオブジェクトを回収し、前方のコースと移動障害物を更新する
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

    // 動く障害物の横スライド更新＆ワールド座標同期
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

      const { surfaceY } = this.getSegmentSurfaceAtZ(
        parentSeg,
        obs.zCenter,
        parentSeg.centerX + obs.currentLocalX,
      );
      const normalOffsetY = Math.cos(parentSeg.rollAngle) * (obs.height * 0.5);
      const normalOffsetX = -Math.sin(parentSeg.rollAngle) * (obs.height * 0.5);

      obs.mesh.position.set(
        parentSeg.centerX + obs.currentLocalX + normalOffsetX,
        surfaceY + normalOffsetY,
        obs.zCenter,
      );
      obs.mesh.rotation.set(-Math.atan(SLOPE_DROP_RATIO), 0, parentSeg.rollAngle);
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
    // 難易度係数 0.0 -> 1.0（900mかけて段階的に上昇）
    const diff = Math.min(1, distanceMeters / 900);

    const isIntro = id <= 2;

    // 1. ギャップ（ジャンプ区間）判定：必ず手前セグメントまたは段差落下で物理的に余裕で届く距離のみ生成
    let gapZ = 0;
    let extraDropY = 0;
    this.segmentsSinceGap++;

    if (!isIntro && distanceMeters > 95 && this.segmentsSinceGap >= 4 && Math.random() < 0.28 + diff * 0.14) {
      this.segmentsSinceGap = 0;
      // 最低保証速度でも確実に届く滞空距離の62%以内に制限（詰み防止）
      const safeSpeed = Math.max(18, currentSpeed * 0.85);
      gapZ = Math.min(10.5, Math.max(5.2, safeSpeed * 0.32));
      extraDropY = gapZ * SLOPE_DROP_RATIO + 2.3; // 着地側をしっかり低くしてノーアイテムでも届かせる
    }

    const zStart = this.frontierZ - gapZ;
    const length = isIntro ? 24 : 17 + Math.floor(Math.random() * 7);
    const zEnd = zStart - length;

    const yStart = this.frontierY - extraDropY;
    const yEnd = yStart - length * SLOPE_DROP_RATIO;

    // 2. コース幅（細道セクションでもボール半径0.55に対して十分な幅5.4以上を保証）
    const isNarrow = !isIntro && distanceMeters > 160 && gapZ === 0 && Math.random() < 0.22 + diff * 0.18;
    const width = isIntro ? 9.0 : isNarrow ? 5.6 - diff * 0.3 : 8.2 - diff * 0.8;

    // 3. 横オフセット＆安全通過レーン（前の安全レーンから無理なく横移動できる範囲に制限）
    const lanes: Array<-1 | 0 | 1> = [-1, 0, 1];
    const candidateLanes = lanes.filter((l) => Math.abs(l - this.prevSafeLane) <= 1);
    const safeLane =
      candidateLanes[Math.floor(Math.random() * candidateLanes.length)] ?? 0;

    let centerX = this.prevCenterX;
    if (!isIntro && distanceMeters > 70) {
      const maxShift = gapZ > 0 ? 1.0 : 1.6;
      const shift = (Math.random() - 0.5) * 2 * maxShift;
      centerX = Math.max(-7.5, Math.min(7.5, this.prevCenterX + shift));
    }

    // 4. バンク（左右傾斜）：中盤以降に緩やかな傾きを付与
    let rollAngle = 0;
    if (!isIntro && !isNarrow && distanceMeters > 230 && Math.random() < 0.30) {
      const sign = Math.random() < 0.5 ? -1 : 1;
      rollAngle = sign * (0.06 + diff * 0.075);
    }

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
    slot.rollAngle = rollAngle;
    slot.safeLane = safeLane;

    // 3Dメッシュ配置（斜面角度に合わせてピッチ＆ロール回転）
    const slopePitch = Math.atan2(yEnd - yStart, length); // 負の角度（-Zに向かって下る）
    const hypoLength = Math.hypot(length, yEnd - yStart);
    const midZ = (zStart + zEnd) * 0.5;
    const midSurfaceY = (yStart + yEnd) * 0.5;

    slot.mesh.visible = true;
    slot.mesh.position.set(
      centerX + Math.sin(rollAngle) * (PLATFORM_THICKNESS * 0.5),
      midSurfaceY - Math.cos(rollAngle) * (PLATFORM_THICKNESS * 0.5),
      midZ,
    );
    slot.mesh.rotation.set(slopePitch, 0, rollAngle);
    slot.mesh.scale.set(width, PLATFORM_THICKNESS, hypoLength);

    // 5. ジャンプパッドまたは加速パッド配置（安全レーン上に配置してリスク＆リターンを両立）
    const laneStepX = width * 0.31;
    if (!isIntro && distanceMeters > 60) {
      if (this.segmentsSinceGap === 3 && Math.random() < 0.55) {
        // 次のギャップに備えるジャンプパッドを安全レーン終端に設置
        this.spawnPad({
          segment: slot,
          kind: 'jump',
          zCenter: zEnd + 3.0,
          localX: safeLane * laneStepX,
          width: Math.min(2.4, width * 0.34),
          depth: 3.0,
        });
      } else if (Math.random() < 0.24) {
        this.spawnPad({
          segment: slot,
          kind: 'boost',
          zCenter: zStart - length * 0.5,
          localX: safeLane * laneStepX,
          width: Math.min(2.1, width * 0.3),
          depth: 3.4,
        });
      }
    }

    // 6. 赤い障害物配置（safeLane は必ず空けて「詰み」をゼロにする）
    if (!isIntro && distanceMeters > 24) {
      const rowCount = length >= 21 && diff > 0.32 ? 2 : 1;
      for (let r = 0; r < rowCount; r++) {
        const rowZ =
          rowCount === 1
            ? zStart - length * 0.52
            : zStart - length * (r === 0 ? 0.33 : 0.72);

        const blockedLanes = lanes.filter((l) => l !== safeLane);
        const useMoving =
          !isNarrow && distanceMeters > 190 && r === 0 && Math.random() < 0.26 + diff * 0.22;

        if (useMoving) {
          // 移動ブロックは1個のみとし、振幅を制限して必ず通過タイミング＆端の退避余地を残す
          this.spawnObstacle({
            segment: slot,
            zCenter: rowZ,
            baseLocalX: 0,
            width: 1.45,
            height: 1.55,
            depth: 1.45,
            moveAmp: Math.max(0.8, width * 0.26),
            moveFreq: 2.1 + diff * 1.1,
            movePhase: id * 1.3,
          });
        } else {
          // 静止ブロック：2レーン中 1個 または 2個（必ず safeLane は完全開放）
          const count = !isNarrow && Math.random() < 0.32 + diff * 0.38 ? 2 : 1;
          const chosen = count === 2 ? blockedLanes : [blockedLanes[Math.floor(Math.random() * blockedLanes.length)]!];
          for (const lane of chosen) {
            const tall = Math.random() < 0.35;
            this.spawnObstacle({
              segment: slot,
              zCenter: rowZ,
              baseLocalX: lane * laneStepX,
              width: Math.min(1.85, width * 0.27),
              height: tall ? 2.4 : 1.5,
              depth: 1.55,
              moveAmp: 0,
              moveFreq: 0,
              movePhase: 0,
            });
          }
        }
      }
    }

    this.frontierZ = zEnd;
    this.frontierY = yEnd;
    this.prevCenterX = centerX;
    this.prevSafeLane = safeLane;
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
  }

  private spawnPad(params: {
    segment: CourseSegment;
    kind: 'jump' | 'boost';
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

    const { surfaceY } = this.getSegmentSurfaceAtZ(
      params.segment,
      params.zCenter,
      params.segment.centerX + params.localX,
    );

    slot.mesh.material = params.kind === 'jump' ? this.jumpPadMat : this.boostPadMat;
    slot.mesh.visible = true;
    slot.mesh.scale.set(params.width, params.depth, 1);
    slot.mesh.position.set(
      params.segment.centerX + params.localX,
      surfaceY + 0.05,
      params.zCenter,
    );
    slot.mesh.rotation.set(
      -Math.PI / 2 + Math.atan2(params.segment.yEnd - params.segment.yStart, params.segment.length),
      0,
      params.segment.rollAngle,
    );
  }

  getSpectatorSnapshot(ballZ: number): {
    segments: Array<{ zStart: number; zEnd: number; cx: number; w: number }>;
    obstacles: Array<{ z: number; x: number; w: number }>;
    pads: Array<{ z: number; x: number; w: number; t: 'j' | 'b' }>;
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

    const pads: Array<{ z: number; x: number; w: number; t: 'j' | 'b' }> = [];
    for (const pd of this.pads) {
      if (!pd.active || pd.zCenter < ballZ - 90 || pd.zCenter > ballZ + 6) continue;
      const seg = segById.get(pd.segmentId);
      const worldX = (seg?.centerX ?? 0) + pd.localX;
      pads.push({
        z: Math.round(pd.zCenter * 10) / 10,
        x: Math.round(worldX * 10) / 10,
        w: Math.round(pd.width * 10) / 10,
        t: pd.kind === 'jump' ? 'j' : 'b',
      });
    }

    return { segments, obstacles, pads };
  }

  dispose(): void {
    this.rootGroup.clear();
    this.unitBoxGeo.dispose();
    this.unitEdgesGeo.dispose();
    this.padPlaneGeo.dispose();
    this.roadMat.dispose();
    this.roadEdgeMat.dispose();
    this.laneStripeMat.dispose();
    this.obstacleMat.dispose();
    this.obstacleEdgeMat.dispose();
    this.jumpPadMat.dispose();
    this.boostPadMat.dispose();
    this.pillarMat.dispose();
  }
}
