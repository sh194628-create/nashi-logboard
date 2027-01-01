// src/features/arcade/spectate/SpectatorModal.ts
// 梨Arcade リアルタイム観戦画面（映像配信を行わず軽量JSONデータのみで『タマコロ』『ナシパク』『終われまテン』をリアルタイム再現）
// ＋ 観戦者からのスタンプ（拍手・驚き・応援など）＆短文コメント送信機能

import { ApiError } from '../../../api/edgeApi';
import {
  sendArcadeSpectatorReaction,
  subscribeSpectatorRoom,
  type ActiveArcadeLiveSession,
  type ArcadeGameSpectatorSnapshot,
  type ArcadeReactionEvent,
  type IcchiSpectatorSnapshot,
  type NashipakuSpectatorSnapshot,
  type SlopeSpectatorSnapshot,
} from '../../../api/arcadeSpectateApi';
import { renderStyledDisplayName, renderUserAvatar } from '../../../utils/avatar';
import { clearChildren, el } from '../../../utils/dom';
import { countChars } from '../../../utils/emoji';
import { createNativeDialog, nextUiId } from '../../../utils/modernUi';
import { showToast } from '../../layout/ToastAndConfetti';
import { notifyUnlockedAchievements } from '../ArcadeAchievementsModal';
import { ARCADE_STAMP_CATALOG } from './PlayerReactionBar';

// ナシパク観戦用マップテンプレート（NashipakuGame.ts と完全同一の19x21構造）
const SPECTATE_MAZES: readonly string[][] = [
  [
    '###################',
    '#o.......#.......o#',
    '#.##.###.#.###.##.#',
    '#.................#',
    '#.##.#.#####.#.##.#',
    '#....#...#...#....#',
    '####.### # ###.####',
    '   #.#       #.#   ',
    '####.# ##-## #.####',
    '    .  #HHH#  .    ',
    '####.# ##### #.####',
    '   #.#       #.#   ',
    '####.# ##### #.####',
    '#........#........#',
    '#.##.###.#.###.##.#',
    '#o.#.....P.....#.o#',
    '##.#.#.#####.#.#.##',
    '#....#...#...#....#',
    '#.######.#.######.#',
    '#.................#',
    '###################',
  ],
  [
    '###################',
    '#o...#.......#...o#',
    '#.##.#.#####.#.##.#',
    '#.#.............#.#',
    '#.#.###.###.###.#.#',
    '#.................#',
    '###.###.#.#.###.###',
    '  #.....#.#.....#  ',
    '###.## ##-## ##.###',
    '    .  #HHH#  .    ',
    '###.## ##### ##.###',
    '  #.............#  ',
    '###.###.###.###.###',
    '#...#....#....#...#',
    '#.##.###.#.###.##.#',
    '#o.......P.......o#',
    '#.##.#.#####.#.##.#',
    '#....#...#...#....#',
    '#.##.###.#.###.##.#',
    '#.................#',
    '###################',
  ],
  [
    '###################',
    '#o...............o#',
    '#.###.#######.###.#',
    '#.#.............#.#',
    '#.#.##.#####.##.#.#',
    '#......#...#......#',
    '####.#.# # #.#.####',
    '   #.#       #.#   ',
    '####.# ##-## #.####',
    '    .  #HHH#  .    ',
    '####.# ##### #.####',
    '   #.#       #.#   ',
    '####.#.#####.#.####',
    '#....#...#...#....#',
    '#.##.###.#.###.##.#',
    '#o.#.....P.....#.o#',
    '#.#..###.#.###..#.#',
    '#.##.....#.....##.#',
    '#....#########....#',
    '#.................#',
    '###################',
  ],
];

function formatClockJst(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function drawSlopeSpectatorCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  snap: SlopeSpectatorSnapshot,
): void {
  // ネオン空間背景（アイス減速中はわずかに氷ブルーの雰囲気）
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  if ((snap.slowRemaining ?? 0) > 0) {
    bg.addColorStop(0, '#040F17');
    bg.addColorStop(1, '#0A2535');
  } else {
    bg.addColorStop(0, '#040B07');
    bg.addColorStop(1, '#0A1C12');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const horizonY = h * 0.24;
  const nearY = h * 0.88;
  const viewDepth = 85; // 前方85mを遠近投影

  const project = (worldX: number, relZ: number) => {
    // relZ: 0(手前ボール位置) 〜 85(奥)
    const clampedZ = Math.max(-4, Math.min(viewDepth, relZ));
    const depthRatio = (clampedZ + 4) / (viewDepth + 4);
    const persp = 1 / (1 + depthRatio * 3.4);
    const sx = w * 0.5 + (worldX - snap.ballX * 0.45) * (w * 0.075) * persp;
    const sy = nearY - (nearY - horizonY) * (1 - persp) * 1.32;
    return { sx, sy, scale: persp };
  };

  // 奥から手前へセグメント描画
  const sortedSegs = [...snap.segments].sort((a, b) => a.zEnd - b.zEnd);
  for (const seg of sortedSegs) {
    const relNear = snap.ballZ - seg.zStart;
    const relFar = snap.ballZ - seg.zEnd;
    if (relFar < -4 || relNear > viewDepth) continue;

    const nL = project(seg.cx - seg.w / 2, Math.max(-4, relNear));
    const nR = project(seg.cx + seg.w / 2, Math.max(-4, relNear));
    const fL = project(seg.cx - seg.w / 2, Math.min(viewDepth, relFar));
    const fR = project(seg.cx + seg.w / 2, Math.min(viewDepth, relFar));

    ctx.beginPath();
    ctx.moveTo(fL.sx, fL.sy);
    ctx.lineTo(fR.sx, fR.sy);
    ctx.lineTo(nR.sx, nR.sy);
    ctx.lineTo(nL.sx, nL.sy);
    ctx.closePath();
    ctx.fillStyle = '#0D2618';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = (snap.slowRemaining ?? 0) > 0 ? '#7DD3FC' : '#85C850';
    ctx.stroke();
  }

  // ジャンプ台（黄）・加速パッド（ミント）・アイス減速マット（氷ブルー）
  for (const pad of snap.pads) {
    const relZ = snap.ballZ - pad.z;
    if (relZ < -2 || relZ > viewDepth) continue;
    const p = project(pad.x, relZ);
    const pw = Math.max(8, pad.w * (w * 0.075) * p.scale);
    const ph = Math.max(4, (pad.t === 'i' ? 16 : 10) * p.scale);
    if (pad.t === 'j') {
      ctx.fillStyle = '#F4C95D';
    } else if (pad.t === 'i') {
      ctx.fillStyle = '#38BDF8';
    } else {
      ctx.fillStyle = '#52F2B8';
    }
    ctx.fillRect(p.sx - pw / 2, p.sy - ph / 2, pw, ph);
    if (pad.t === 'i') {
      ctx.strokeStyle = '#E0F2FE';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(p.sx - pw / 2, p.sy - ph / 2, pw, ph);
    }
  }

  // 🛡️ 梨シールドオーブ（コース上に浮遊する緑＆金のリング付きオーブ）
  if (Array.isArray(snap.orbs)) {
    const sortedOrbs = [...snap.orbs].sort((a, b) => a.z - b.z);
    for (const orb of sortedOrbs) {
      const relZ = snap.ballZ - orb.z;
      if (relZ < -2 || relZ > viewDepth) continue;
      const p = project(orb.x, relZ);
      const or = Math.max(5, 13 * p.scale);
      const floatY = p.sy - Math.max(10, 24 * p.scale);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.sx, floatY, or * 1.45, 0, Math.PI * 2);
      ctx.strokeStyle = '#6EE7B7';
      ctx.lineWidth = Math.max(1.2, 2.2 * p.scale);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.sx, floatY, or * 0.78, 0, Math.PI * 2);
      ctx.fillStyle = '#34D399';
      ctx.fill();
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 赤い障害物ブロック（奥から手前へ）
  const sortedObs = [...snap.obstacles].sort((a, b) => a.z - b.z);
  for (const ob of sortedObs) {
    const relZ = snap.ballZ - ob.z;
    if (relZ < -2 || relZ > viewDepth) continue;
    const p = project(ob.x, relZ);
    const ow = Math.max(8, ob.w * (w * 0.075) * p.scale);
    const oh = Math.max(10, 34 * p.scale);
    ctx.fillStyle = '#D92638';
    ctx.fillRect(p.sx - ow / 2, p.sy - oh, ow, oh);
    ctx.strokeStyle = '#FF9AA4';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(p.sx - ow / 2, p.sy - oh, ow, oh);
  }

  // プレイヤーの梨ボール（airY に応じたジャンプ高さ＋地面の影＋ジャンプ光輪＋シールドバリア）
  const bp = project(snap.ballX, 0);
  const airY = Math.max(0, Number(snap.airY ?? 0));
  const isJumping = airY > 0.16;
  const jumpLiftPx = Math.min(135, airY * 24 * bp.scale);
  const jumpScale = 1 + Math.min(0.24, airY * 0.045);
  const baseR = Math.max(12, 20 * bp.scale);
  const r = baseR * jumpScale;
  const ballCenterY = bp.sy - baseR * 0.85 - jumpLiftPx;

  // 地面の影（高く跳ぶほど小さく薄くなるため浮遊感が一目で分かる）
  const shadowRatio = Math.max(0.32, 1 - airY * 0.12);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(bp.sx, bp.sy + 2, baseR * 0.95 * shadowRatio, baseR * 0.32 * shadowRatio, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(0, 0, 0, ${(0.52 * shadowRatio).toFixed(2)})`;
  ctx.fill();
  ctx.restore();

  // ジャンプ中の上昇エフェクト（地面とのガイドライン＆黄色の跳躍リング）
  if (isJumping) {
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 201, 93, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(bp.sx, bp.sy);
    ctx.lineTo(bp.sx, ballCenterY + r);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.ellipse(bp.sx, bp.sy, baseR * 1.15, baseR * 0.36, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(244, 201, 93, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // ボール本体
  ctx.beginPath();
  ctx.arc(bp.sx, ballCenterY, r, 0, Math.PI * 2);
  ctx.fillStyle = snap.ballColor || '#8FD14F';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = isJumping ? '#FDE68A' : '#E6FFAD';
  ctx.stroke();

  // シールド装備中オーラ
  if (snap.hasShield) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(bp.sx, ballCenterY, r * 1.34, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#6EE7B7';
    ctx.stroke();
    ctx.restore();
  }

  // 左上にステータスバッジ描画（JUMP / SHIELD / ICE SLOW）
  let badgeY = 16;
  const drawHudChip = (text: string, bgColor: string, borderColor: string, textColor: string) => {
    ctx.save();
    ctx.font = 'bold 12px sans-serif';
    const tw = ctx.measureText(text).width;
    const padX = 10;
    const chipW = tw + padX * 2;
    const chipH = 22;
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(12, badgeY, chipW, chipH, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.fillText(text, 12 + padX, badgeY + 15);
    ctx.restore();
    badgeY += 28;
  };
  if (isJumping) {
    drawHudChip('⬆ JUMP!', 'rgba(56, 40, 8, 0.85)', '#F4C95D', '#FDE68A');
  }
  if (snap.hasShield) {
    drawHudChip('🛡️ シールド装備中', 'rgba(8, 47, 34, 0.85)', '#6EE7B7', '#A7F3D0');
  }
  if ((snap.slowRemaining ?? 0) > 0) {
    drawHudChip('❄️ アイス減速中', 'rgba(8, 36, 56, 0.85)', '#38BDF8', '#BAE6FD');
  }
}

function drawNashipakuSpectatorCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  snap: NashipakuSpectatorSnapshot,
): void {
  const cols = 19;
  const rows = 21;
  const tile = Math.floor(Math.min(w / cols, h / rows));
  const offX = Math.floor((w - cols * tile) / 2);
  const offY = Math.floor((h - rows * tile) / 2);

  ctx.fillStyle = '#050C08';
  ctx.fillRect(0, 0, w, h);

  const tpl = SPECTATE_MAZES[Math.abs(snap.mapIndex) % SPECTATE_MAZES.length];

  for (let r = 0; r < rows; r++) {
    const line = tpl[r] || '';
    for (let c = 0; c < cols; c++) {
      const ch = line[c] || ' ';
      const tx = offX + c * tile;
      const ty = offY + r * tile;

      if (ch === '#') {
        ctx.fillStyle = '#0F2A1B';
        ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
        ctx.strokeStyle = '#4B9E5C';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(tx + 1.5, ty + 1.5, tile - 3, tile - 3);
      } else if (ch === '-') {
        ctx.fillStyle = '#F4C95D';
        ctx.fillRect(tx + 2, ty + tile * 0.42, tile - 4, 3);
      }

      const dotCode = snap.dotsCompact[r * cols + c];
      if (dotCode === '1') {
        ctx.fillStyle = '#E8FFAE';
        ctx.beginPath();
        ctx.arc(tx + tile / 2, ty + tile / 2, Math.max(2, tile * 0.13), 0, Math.PI * 2);
        ctx.fill();
      } else if (dotCode === '2') {
        ctx.fillStyle = '#F4C95D';
        ctx.beginPath();
        ctx.arc(tx + tile / 2, ty + tile / 2, Math.max(4, tile * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  if (snap.bonusActive) {
    const bx = offX + (snap.bx + 0.5) * tile;
    const by = offY + (snap.by + 0.5) * tile;
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(bx, by, tile * 0.36, 0, Math.PI * 2);
    ctx.fill();
  }

  // プレイヤー（進行方向 pdir に合わせて向き回転＋口パク開閉＋目＆梨の葉っぱ描画）
  const px = offX + (snap.px + 0.5) * tile;
  const py = offY + (snap.py + 0.5) * tile;
  const pr = tile * 0.43;
  let facingAngle = 0;
  if (snap.pdir === 'left') facingAngle = Math.PI;
  else if (snap.pdir === 'up') facingAngle = -Math.PI / 2;
  else if (snap.pdir === 'down') facingAngle = Math.PI / 2;

  const isMoving = snap.playState === 'playing' && snap.pdir !== 'none';
  const mouthAngle = isMoving
    ? (0.08 + Math.abs(Math.sin(performance.now() * 0.015)) * 0.22) * Math.PI
    : 0.16 * Math.PI;

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(facingAngle);
  ctx.fillStyle = snap.bodyColor || '#B8E968';
  ctx.beginPath();
  ctx.arc(0, 0, pr, mouthAngle, Math.PI * 2 - mouthAngle);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();

  // 目（左向きのときは上下反転しないようY座標を補正）
  const eyeY = snap.pdir === 'left' ? pr * 0.36 : -pr * 0.36;
  ctx.fillStyle = '#123820';
  ctx.beginPath();
  ctx.arc(pr * 0.16, eyeY, Math.max(1.8, pr * 0.16), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 上部の小さな梨の葉っぱ
  ctx.fillStyle = '#4ADE80';
  ctx.beginPath();
  ctx.ellipse(px + pr * 0.18, py - pr * 0.92, pr * 0.28, pr * 0.14, -0.4, 0, Math.PI * 2);
  ctx.fill();

  // 4体のライバル敵キャラ
  for (const en of snap.enemies) {
    const ex = offX + (en.x + 0.5) * tile;
    const ey = offY + (en.y + 0.5) * tile;
    const er = tile * 0.4;
    if (!en.e) {
      ctx.fillStyle = en.f ? '#38BDF8' : en.c || '#EF4444';
      ctx.beginPath();
      ctx.arc(ex, ey - er * 0.15, er, Math.PI, 0);
      ctx.lineTo(ex + er, ey + er * 0.8);
      ctx.lineTo(ex - er, ey + er * 0.8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex - er * 0.32, ey - er * 0.15, er * 0.24, 0, Math.PI * 2);
    ctx.arc(ex + er * 0.32, ey - er * 0.15, er * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function openArcadeSpectatorModal(params: {
  target: ActiveArcadeLiveSession;
  myUserId: string;
}): void {
  const titleId = nextUiId('spectator-modal-title');
  let closed = false;
  let sub: { stop: () => void } = { stop: () => {} };
  const dlg = createNativeDialog({
    className: 'max-w-xl',
    closedby: 'any',
    labelledBy: titleId,
    onClose: () => {
      if (closed) return;
      closed = true;
      sub.stop();
    },
  });
  const close = () => dlg.close('dismiss');

  let endedMessage: string | null = null;
  let latestSnapshot: ArcadeGameSpectatorSnapshot | null = null;
  let recentReactions: ArcadeReactionEvent[] = [];

  const statusTextEl = el('span', {
    className: 'text-xs font-black text-[#C7F99B] tabular-nums',
    text: params.target.score_label
      ? `${params.target.game_title} ｜ ${params.target.score_label}`
      : `${params.target.game_title} を観戦接続中...`,
  });

  const spectatorCountEl = el('span', {
    className:
      'rounded-full bg-[#133020] border border-[#85C850]/70 px-2.5 py-0.5 text-[11px] font-black text-[#E8FFAE] tabular-nums shrink-0',
    text: '👀 観戦中 1人',
  });

  const canvasEl = el('canvas', {
    className: 'w-full max-w-[460px] aspect-[19/21] rounded-2xl bg-[#040A06] border-2 border-[#3E7B4E] mx-auto block',
    attrs: { width: '456', height: '504' },
  });
  const c2d = canvasEl.getContext('2d')!;

  const icchiStageHost = el('div', {
    className: 'hidden w-full rounded-2xl bg-[#07150D] border-2 border-[#3E7B4E] p-5 text-center flex flex-col gap-3',
  });

  const waitingOverlayEl = el('div', {
    className: 'py-6 text-center text-xs font-bold text-[#9CC5A6]',
    text: 'プレイヤーからリアルタイム盤面データを受信しています...',
  });

  const reactionListEl = el('div', {
    className:
      'max-h-32 overflow-y-auto flex flex-col gap-1.5 pr-1',
  });

  const reactionFeedCountEl = el('span', {
    className: 'text-[10px] font-bold text-[#9CC5A6] tabular-nums',
    text: '0件',
  });

  const reactionFeedEl = el('div', {
    className:
      'rounded-2xl bg-[#06110B] border border-[#285438] p-2.5 flex flex-col gap-1.5',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          el('span', {
            className: 'text-[11px] font-black text-[#C7F99B]',
            text: '💬 みんなの観戦コメント＆リアクション',
          }),
          reactionFeedCountEl,
        ],
      }),
      reactionListEl,
    ],
  });

  const appendReactionUnique = (ev: ArcadeReactionEvent): boolean => {
    if (!ev || !ev.id) return false;
    if (recentReactions.some((x) => x.id === ev.id)) return false;
    recentReactions.push(ev);
    if (recentReactions.length > 40) {
      recentReactions.splice(0, recentReactions.length - 40);
    }
    return true;
  };

  const renderReactions = () => {
    clearChildren(reactionListEl);
    reactionFeedCountEl.textContent = `${recentReactions.length}件`;
    if (recentReactions.length === 0) {
      reactionListEl.appendChild(
        el('p', {
          className: 'text-[11px] text-[#7DA88A] py-2 text-center',
          text: 'スタンプや応援コメントを送ると、プレイヤーと他の観戦者みんなに表示されます！',
        }),
      );
      return;
    }

    for (const r of recentReactions) {
      const st = r.stamp_id ? ARCADE_STAMP_CATALOG.find((s) => s.id === r.stamp_id) : null;
      const isMine = r.actor_user_id === params.myUserId;
      const contentText =
        r.kind === 'stamp'
          ? `${st?.symbol ?? '👏'} ${st?.label ?? ''}`
          : r.comment_text;
      const timeStr = formatClockJst(r.created_at);

      reactionListEl.appendChild(
        el('div', {
          className: isMine
            ? 'rounded-xl bg-[#143322] border border-[#85C850]/55 px-2.5 py-1.5 flex items-start gap-2'
            : 'rounded-xl bg-[#0D2116] border border-[#234730] px-2.5 py-1.5 flex items-start gap-2',
          children: [
            renderUserAvatar(r.actor_name, r.actor_avatar_url, 'w-5 h-5 text-[10px] mt-0.5'),
            el('div', {
              className: 'min-w-0 flex-1 flex flex-col gap-0.5',
              children: [
                el('div', {
                  className: 'flex items-center justify-between gap-1.5',
                  children: [
                    el('span', {
                      className: 'text-[11px] font-black text-[#C7F99B] truncate',
                      text: isMine ? `${r.actor_name}（自分）` : r.actor_name,
                    }),
                    timeStr
                      ? el('span', {
                          className: 'text-[10px] font-bold text-[#7DA88A] shrink-0 tabular-nums',
                          text: timeStr,
                        })
                      : null,
                  ],
                }),
                el('p', {
                  className:
                    r.kind === 'stamp'
                      ? 'text-xs font-black text-[#FDE68A] break-words'
                      : 'text-xs font-bold text-[#F0FFF4] break-words',
                  text: contentText,
                }),
              ],
            }),
          ],
        }),
      );
    }
    reactionListEl.scrollTop = reactionListEl.scrollHeight;
  };
  renderReactions();

  const renderIcchiBoard = (snap: IcchiSpectatorSnapshot) => {
    clearChildren(icchiStageHost);
    icchiStageHost.appendChild(
      el('div', {
        className: 'flex items-center justify-center gap-2 flex-wrap',
        children: [
          el('span', {
            className: 'rounded-full bg-[#173A25] border border-[#85C850] px-3 py-0.5 text-xs font-black text-[#C7F99B]',
            text: `部屋: ${snap.roomTitle}`,
          }),
          el('span', {
            className: 'rounded-full bg-[#241D0B] border border-[#F4C95D] px-3 py-0.5 text-xs font-black text-[#F4C95D]',
            text: `第${snap.roundNumber}問 ｜ 一致クリア ${snap.clearCount}回（連続 ${snap.streakCount}）`,
          }),
        ],
      }),
    );
    icchiStageHost.appendChild(
      el('p', {
        className: 'text-base sm:text-lg font-black text-[#FAFFE8] py-2',
        text: snap.promptText ? `お題：${snap.promptText}` : 'ホストが次のお題を準備しています...',
      }),
    );
    icchiStageHost.appendChild(
      el('p', {
        className: 'text-xs font-bold text-[#9CC5A6]',
        text:
          snap.status === 'answering'
            ? `✍️ 回答中（${snap.answeredCount} / ${snap.playerCount} 人回答完了 ※カンニング防止のためオープンまで回答内容は伏せられます）`
            : snap.status === 'revealing'
              ? '🃏 カードオープン＆一致判定中！'
              : snap.status === 'finished'
                ? '🎉 ゲームクリア達成！'
                : 'ロビー待機中',
      }),
    );
  };

  const renderSnapshot = () => {
    if (closed) return;
    if (endedMessage) {
      waitingOverlayEl.classList.remove('hidden');
      waitingOverlayEl.textContent = `🏁 ${endedMessage}`;
      return;
    }
    if (!latestSnapshot) return;
    waitingOverlayEl.classList.add('hidden');

    if (latestSnapshot.kind === 'slope') {
      icchiStageHost.classList.add('hidden');
      canvasEl.classList.remove('hidden');
      statusTextEl.textContent = `タマコロ ｜ ${latestSnapshot.distanceMeters}m ｜ SPD ${latestSnapshot.speed} (${latestSnapshot.playState.toUpperCase()})`;
      drawSlopeSpectatorCanvas(c2d, canvasEl.width, canvasEl.height, latestSnapshot);
    } else if (latestSnapshot.kind === 'nashipaku') {
      icchiStageHost.classList.add('hidden');
      canvasEl.classList.remove('hidden');
      statusTextEl.textContent = `ナシパク ｜ ${latestSnapshot.scoreLabel} ｜ STAGE ${latestSnapshot.stageNum} ｜ 残機 ${'♥'.repeat(Math.max(0, latestSnapshot.lives))}`;
      drawNashipakuSpectatorCanvas(c2d, canvasEl.width, canvasEl.height, latestSnapshot);
    } else {
      canvasEl.classList.add('hidden');
      icchiStageHost.classList.remove('hidden');
      statusTextEl.textContent = `一致するまで終われまテン ｜ 第${latestSnapshot.roundNumber}問 ｜ クリア ${latestSnapshot.clearCount}`;
      renderIcchiBoard(latestSnapshot);
    }
  };

  sub = subscribeSpectatorRoom(
    params.target.user_id,
    params.myUserId,
    params.target.session_token,
    {
      onState: (snap) => {
        latestSnapshot = snap;
        renderSnapshot();
      },
      onReaction: (ev) => {
        if (appendReactionUnique(ev)) {
          renderReactions();
        }
      },
      onReactionHistory: (list) => {
        let changed = false;
        for (const ev of list) {
          if (appendReactionUnique(ev)) changed = true;
        }
        if (changed) renderReactions();
      },
      onSpectatorCountChange: (count) => {
        spectatorCountEl.textContent = `👀 観戦中 ${count}人`;
      },
      onSessionEnded: (reason) => {
        endedMessage = reason;
        renderSnapshot();
      },
    },
  );

  // スタンプ送信ボタン群
  const stampsRow = el('div', {
    className: 'grid grid-cols-3 sm:grid-cols-6 gap-1.5',
    attrs: { role: 'group', 'aria-label': '応援スタンプ送信' },
  });
  for (const st of ARCADE_STAMP_CATALOG) {
    const b = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-xl bg-[#0F2418] hover:bg-[#1B422C] border border-[#3E7B4E] hover:border-[#85C850] py-1.5 px-2 text-xs font-black text-[#EAF7EC] flex flex-col items-center justify-center gap-0.5 disabled:opacity-40',
      attrs: { type: 'button' },
      children: [
        el('span', { className: 'text-base leading-none', text: st.symbol, attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'text-[10px]', text: st.label }),
      ],
    });
    b.addEventListener('click', async () => {
      if (endedMessage) return;
      b.disabled = true;
      try {
        const res = await sendArcadeSpectatorReaction({
          targetUserId: params.target.user_id,
          kind: 'stamp',
          stampId: st.id,
        });
        if (appendReactionUnique(res.reaction)) {
          renderReactions();
        }
        notifyUnlockedAchievements(res.newly_unlocked_achievements, { variant: 'banner' });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'REACTION_RATE_LIMITED') {
          showToast('スタンプ連打制限中です。少し待ってからお試しください。', 'info');
        } else if (err instanceof ApiError && err.code === 'TARGET_SESSION_ENDED') {
          endedMessage = 'プレイが終了しました。';
          renderSnapshot();
        }
      } finally {
        window.setTimeout(() => {
          b.disabled = false;
        }, 1200);
      }
    });
    stampsRow.appendChild(b);
  }

  // 短文応援コメント送信
  const commentInput = el('input', {
    className:
      'min-w-0 min-h-[44px] flex-1 rounded-xl border border-[#3E7B4E] bg-[#07120C] px-3 py-1.5 text-xs font-bold text-[#EAF7EC]',
    attrs: {
      type: 'text',
      'aria-label': '応援コメントを入力',
      maxlength: '120',
      placeholder: '短い応援コメントを送る（最大40文字）',
    },
  });
  const commentBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-[#2E723C] hover:bg-[#3A8E4B] border border-[#85C850] text-white px-4 py-1.5 text-xs font-black shrink-0 disabled:opacity-40',
    text: '応援送信',
    attrs: { type: 'button' },
  });

  const handleSendComment = async () => {
    if (endedMessage) return;
    const text = commentInput.value.trim();
    const len = countChars(text);
    if (len === 0 || len > 40) {
      showToast('応援コメントは1〜40文字で入力してください。', 'error');
      return;
    }
    commentBtn.disabled = true;
    try {
      const res = await sendArcadeSpectatorReaction({
        targetUserId: params.target.user_id,
        kind: 'comment',
        commentText: text,
      });
      commentInput.value = '';
      if (!recentReactions.some((x) => x.id === res.reaction.id)) {
        recentReactions.push(res.reaction);
        renderReactions();
      }
      notifyUnlockedAchievements(res.newly_unlocked_achievements, { variant: 'banner' });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REACTION_RATE_LIMITED') {
        showToast('コメント送信間隔を少し空けてください。', 'info');
      } else {
        showToast('コメントの送信に失敗しました。', 'error');
      }
    } finally {
      commentBtn.disabled = false;
    }
  };
  commentBtn.addEventListener('click', () => void handleSendComment());
  commentInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      void handleSendComment();
    }
  });

  const closeBtn = el('button', {
    className: 'arcade-nav-btn nashi-touch-target shrink-0',
    text: '✕ 観戦を閉じる',
    attrs: { type: 'button', 'aria-label': '観戦モーダルを閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const panel = el('div', {
    className:
      'dark-surface-ctx w-full max-h-[92dvh] overflow-y-auto rounded-3xl bg-[#09130D] border-2 border-[#3E7B4E] shadow-2xl p-4 sm:p-5 flex flex-col gap-3 text-[#EAF7EC]',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 flex-wrap',
        children: [
          el('div', {
            className: 'flex items-center gap-2.5 min-w-0',
            children: [
              el('span', {
                className:
                  'rounded-full bg-red-600 text-white px-2.5 py-0.5 text-[10px] font-black shrink-0',
                text: '👀 LIVE 観戦',
              }),
              renderUserAvatar(
                params.target.display_name,
                params.target.avatar_url,
                'w-7 h-7 text-xs',
                params.target.equipped_cosmetics,
              ),
              el('div', {
                className: 'min-w-0',
                children: [
                  el('h2', {
                    className: 'text-sm font-black text-white truncate',
                    attrs: { id: titleId },
                    children: [
                      renderStyledDisplayName(
                        params.target.display_name,
                        params.target.equipped_cosmetics,
                        'text-sm font-black text-white truncate block',
                      ),
                    ],
                  }),
                  statusTextEl,
                ],
              }),
            ],
          }),
          el('div', {
            className: 'flex items-center gap-2 shrink-0',
            children: [spectatorCountEl, closeBtn],
          }),
        ],
      }),
      waitingOverlayEl,
      canvasEl,
      icchiStageHost,
      reactionFeedEl,
      stampsRow,
      el('div', {
        className: 'flex items-center gap-2',
        children: [commentInput, commentBtn],
      }),
    ],
  });

  dlg.dialog.appendChild(panel);
  dlg.show();
}
