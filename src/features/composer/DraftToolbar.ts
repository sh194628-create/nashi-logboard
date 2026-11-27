import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { el } from '../../utils/dom';

export function renderFooterBar(params: {
  draft: DraftPost | null;
  userLevel: number;
  cooldownRemaining: number;
  submitting: boolean;
  onOpenText: () => void;
  onOpenImage: () => void;
  onOpenDraw: () => void;
  onUpdateDraft: (patch: Partial<DraftPost>) => void;
  onConfirmDraft: () => void;
  onCancelDraft: () => void;
}): HTMLElement {
  const footer = el('footer', {
    className:
      'shrink-0 sticky bottom-0 z-30 bg-beige-50/95 backdrop-blur border-t-2 border-beige-300 px-3 py-2.5 shadow-soft',
  });

  if (!params.draft) {
    const disabled = params.cooldownRemaining > 0;
    const hintText = disabled
      ? `クールタイム中：あと ${params.cooldownRemaining} 秒`
      : '投稿は決定後に移動・削除できません（ずっと重ね貼りされます）';

    const makeBtn = (label: string, xp: string, onClick: () => void) => {
      const btn = el('button', {
        className:
          'flex-1 rounded-2xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black py-2.5 px-3 text-sm shadow-soft hover:brightness-105 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition flex flex-col items-center leading-tight',
        attrs: { type: 'button' },
        children: [
          el('span', { text: label }),
          el('span', { className: 'text-[10px] font-bold text-nashi-100 mt-0.5', text: xp }),
        ],
      });
      btn.disabled = disabled;
      btn.addEventListener('click', onClick);
      return btn;
    };

    footer.appendChild(
      el('div', {
        className: 'max-w-4xl mx-auto flex flex-col gap-1.5',
        children: [
          el('div', {
            className: 'flex items-center gap-2',
            children: [
              makeBtn('付箋', '+10pt', params.onOpenText),
              makeBtn('画像＋ひとこと', '+20pt', params.onOpenImage),
              makeBtn('手書き', '+25pt', params.onOpenDraw),
            ],
          }),
          el('p', {
            className: `text-center text-[11px] font-bold ${disabled ? 'text-amber-700' : 'text-beige-700'}`,
            text: hintText,
          }),
        ],
      }),
    );
    return footer;
  }

  // 仮配置モードバー
  const draft = params.draft;

  // サイズ切替
  const sizeGroup = el('div', { className: 'flex items-center gap-1' });
  (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
    const active = draft.size_tier === tier;
    const btn = el('button', {
      className: active
        ? 'rounded-lg px-2.5 py-1 text-xs font-black bg-nashi-700 text-white'
        : 'rounded-lg px-2.5 py-1 text-xs font-bold bg-beige-200 text-beige-800',
      text: GAME_CONFIG.sizeSpecs.media[tier].label,
      attrs: { type: 'button' },
    });
    btn.addEventListener('click', () => params.onUpdateDraft({ size_tier: tier }));
    sizeGroup.appendChild(btn);
  });

  // 傾きスライダー (-15°〜+15°)
  const rotLabel = el('span', {
    className: 'text-xs font-black text-beige-800 w-10 text-right',
    text: `${draft.rotation}°`,
  });
  const rotInput = el('input', {
    className: 'w-28 accent-nashi-700',
    attrs: {
      type: 'range',
      min: String(GAME_CONFIG.limits.minRotation),
      max: String(GAME_CONFIG.limits.maxRotation),
      step: '1',
      value: String(draft.rotation),
    },
  });
  rotInput.addEventListener('input', () => {
    const val = Number(rotInput.value);
    rotLabel.textContent = `${val}°`;
    params.onUpdateDraft({ rotation: val });
  });

  const resetRotBtn = el('button', {
    className: 'rounded-lg px-2 py-1 text-[11px] font-bold bg-beige-200 text-beige-800',
    text: '0°',
    attrs: { type: 'button' },
  });
  resetRotBtn.addEventListener('click', () => params.onUpdateDraft({ rotation: 0 }));

  // デコ切替セレクト（テキスト／画像）
  const decoControls = el('div', { className: 'flex items-center gap-1.5 flex-wrap' });
  if (draft.post_type === 'text') {
    const select = el('select', {
      className: 'rounded-lg border border-beige-300 bg-white px-2 py-1 text-xs font-bold text-beige-900',
    });
    for (const d of GAME_CONFIG.decorations.sticky) {
      if (params.userLevel < d.requiredLevel) continue;
      const opt = el('option', { text: d.label, attrs: { value: d.id } });
      if (d.id === draft.deco_id) opt.selected = true;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => params.onUpdateDraft({ deco_id: select.value }));
    decoControls.appendChild(select);
  } else if (draft.post_type === 'image') {
    const select = el('select', {
      className: 'rounded-lg border border-beige-300 bg-white px-2 py-1 text-xs font-bold text-beige-900',
    });
    for (const f of GAME_CONFIG.decorations.frame) {
      if (params.userLevel < f.requiredLevel) continue;
      const opt = el('option', { text: f.label, attrs: { value: f.id } });
      if (f.id === draft.deco_id) opt.selected = true;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => params.onUpdateDraft({ deco_id: select.value }));
    decoControls.appendChild(select);

    const captionInput = el('input', {
      className:
        'rounded-lg border border-beige-300 bg-white px-2.5 py-1 text-xs text-beige-900 w-44 sm:w-56',
      attrs: {
        type: 'text',
        maxlength: String(GAME_CONFIG.limits.captionMaxChars),
        placeholder: 'ひとこと編集（任意）',
        value: draft.body_text,
      },
    });
    captionInput.addEventListener('change', () =>
      params.onUpdateDraft({ body_text: captionInput.value.trim() }),
    );
    decoControls.appendChild(captionInput);
  }

  const cancelBtn = el('button', {
    className:
      'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 font-bold px-3.5 py-2 text-xs transition',
    text: 'やめる',
    attrs: { type: 'button' },
  });
  cancelBtn.disabled = params.submitting;
  cancelBtn.addEventListener('click', params.onCancelDraft);

  const confirmBtn = el('button', {
    className:
      'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-5 py-2 text-sm shadow-soft hover:brightness-105 disabled:opacity-50 transition',
    text: params.submitting ? '貼り付け中...' : 'ここに決定！（やり直し不可）',
    attrs: { type: 'button' },
  });
  confirmBtn.disabled = params.submitting || params.cooldownRemaining > 0;
  confirmBtn.addEventListener('click', params.onConfirmDraft);

  footer.appendChild(
    el('div', {
      className: 'max-w-5xl mx-auto flex flex-col gap-2',
      children: [
        el('div', {
          className: 'flex items-center justify-between gap-2 flex-wrap',
          children: [
            el('span', {
              className: 'text-xs font-black text-nashi-700',
              text: '仮配置中：ボード上でドラッグ移動できます',
            }),
            el('div', {
              className: 'flex items-center gap-2 flex-wrap',
              children: [sizeGroup, rotInput, rotLabel, resetRotBtn, decoControls],
            }),
          ],
        }),
        el('div', {
          className: 'flex items-center justify-end gap-2',
          children: [cancelBtn, confirmBtn],
        }),
      ],
    }),
  );

  return footer;
}
