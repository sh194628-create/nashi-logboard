import { ENV, isEnvConfigured } from '../../config/env';
import { signInWithDiscord, signOut } from '../../api/supabaseClient';
import type { AuthScreenState } from '../../state/store';
import { el } from '../../utils/dom';
import { getTheme, toggleTheme } from '../../utils/theme';
import { showToast } from '../layout/ToastAndConfetti';

export function renderLoginGate(auth: AuthScreenState, onThemeChange?: () => void): HTMLElement {
  const themeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target fixed top-4 right-4 inline-flex items-center justify-center rounded-xl bg-beige-50 border border-beige-300 px-3 text-xs font-bold text-beige-900 shadow-sm hover:bg-beige-200',
    text: getTheme() === 'dark' ? '☀️ ライト' : '🌙 ダーク',
    attrs: { type: 'button', title: 'テーマ切り替え' },
  });
  themeBtn.addEventListener('click', () => {
    const next = toggleTheme();
    themeBtn.textContent = next === 'dark' ? '☀️ ライト' : '🌙 ダーク';
    onThemeChange?.();
  });

  const logoImg = el('img', {
    className: 'brand-logo-img w-40 h-40 mx-auto rounded-2xl',
    attrs: {
      src: ENV.logoUrl,
      alt: '梨LogBoard ロゴ',
      decoding: 'async',
    },
  });

  const card = el('div', {
    className:
      'w-full max-w-md rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-7 sm:p-8 text-center',
  });

  card.appendChild(logoImg);
  card.appendChild(
    el('p', {
      className: 'mt-3 text-xs font-bold tracking-widest text-nashi-700',
      text: '梨Inc. メンバー限定共有ボード',
    }),
  );
  card.appendChild(
    el('h1', {
      className: 'mt-1 text-2xl font-black text-beige-900',
      text: '梨LogBoard',
    }),
  );

  if (!isEnvConfigured()) {
    card.appendChild(
      el('div', {
        className:
          'mt-6 rounded-2xl bg-amber-50 border border-amber-300 p-4 text-left text-xs text-amber-900 leading-relaxed',
        text: 'Supabase の公開設定（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）が未設定です。SETUP.md の手順に従って .env または GitHub Actions Secrets を設定してください。',
      }),
    );
  } else if (auth.status === 'loading') {
    card.appendChild(
      el('div', {
        className: 'mt-6 flex flex-col items-center gap-3 py-4',
        children: [
          el('div', {
            className:
              'w-8 h-8 rounded-full border-4 border-nashi-200 border-t-nashi-700 animate-spin',
          }),
          el('p', {
            className: 'text-sm font-bold text-beige-700',
            text: auth.message,
          }),
        ],
      }),
    );
  } else if (auth.status === 'forbidden') {
    card.appendChild(
      el('div', {
        className:
          'mt-6 rounded-2xl bg-red-50 border-2 border-red-200 p-4 text-left text-sm text-red-900',
        children: [
          el('p', {
            className: 'font-black text-red-800',
            text: '403 アクセスできません',
          }),
          el('p', {
            className: 'mt-1.5 text-xs leading-relaxed',
            text: auth.reason,
          }),
        ],
      }),
    );

    const actions = el('div', { className: 'mt-5 flex flex-col gap-2.5' });
    if (auth.allowReauth) {
      const reauthBtn = el('button', {
        className:
          'nashi-btn-transition min-h-[44px] w-full rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-bold py-3 px-4 shadow-soft active:scale-[0.99]',
        text: 'Discord で再ログインする',
        attrs: { type: 'button' },
      });
      reauthBtn.addEventListener('click', async () => {
        try {
          await signInWithDiscord();
        } catch {
          showToast('ログイン画面の起動に失敗しました。', 'error');
        }
      });
      actions.appendChild(reauthBtn);
    }

    const logoutBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] w-full rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 font-bold py-2.5 px-4 text-sm',
      text: 'ログアウトして最初に戻る',
      attrs: { type: 'button' },
    });
    logoutBtn.addEventListener('click', async () => {
      await signOut();
      window.location.reload();
    });
    actions.appendChild(logoutBtn);
    card.appendChild(actions);
  } else {
    if (auth.status === 'unauthenticated' && auth.notice) {
      card.appendChild(
        el('div', {
          className:
            'mt-4 rounded-xl bg-beige-200/80 border border-beige-300 px-3.5 py-2.5 text-xs font-bold text-beige-800',
          text: auth.notice,
        }),
      );
    }

    card.appendChild(
      el('p', {
        className: 'mt-4 text-sm text-beige-700 leading-relaxed',
        text: '日常のひとこと・写真・手書きメモを気軽に重ね貼りできる、特定Discordサーバー参加者専用の共有ボードです。',
      }),
    );

    const loginBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[48px] mt-6 w-full rounded-2xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black py-3.5 px-5 text-base shadow-soft active:scale-[0.99]',
      text: 'Discord でログイン',
      attrs: { type: 'button' },
    });
    loginBtn.addEventListener('click', async () => {
      loginBtn.disabled = true;
      loginBtn.textContent = 'Discord へ移動しています...';
      try {
        await signInWithDiscord();
      } catch {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Discord でログイン';
        showToast('Discord ログインの開始に失敗しました。', 'error');
      }
    });
    card.appendChild(loginBtn);

    // 必須明記: guilds 権限の用途説明
    card.appendChild(
      el('div', {
        className:
          'mt-5 rounded-xl bg-beige-150 border border-beige-300 p-3.5 text-left text-xs text-beige-700 leading-relaxed',
        children: [
          el('p', {
            className: 'font-bold text-beige-900',
            text: '権限について',
          }),
          el('p', {
            className: 'mt-1',
            text: 'サーバーのメンバー確認のためだけに参加サーバー一覧の読み取り権限（guilds）を使用します。対象サーバー未参加の方はボードを閲覧できません。',
          }),
          el('p', {
            className: 'mt-2 pt-2 border-t border-beige-300 text-[11px] text-beige-700',
            text: '【免責事項】投稿された内容に関する一切の責任は投稿者本人に帰属し、運営（梨Inc.）は一切の責任を負いません。ルールやマナーを守ってご利用ください。',
          }),
        ],
      }),
    );
  }

  return el('main', {
    className: 'min-h-screen min-h-dvh w-full flex items-center justify-center p-4 bg-beige-100',
    children: [themeBtn, card],
  });
}
