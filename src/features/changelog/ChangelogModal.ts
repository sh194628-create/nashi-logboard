import { fetchChangelogs } from '../../api/edgeApi';
import { markChangelogAsRead } from '../../state/store';
import { clearChildren, el } from '../../utils/dom';
import { showToast } from '../layout/ToastAndConfetti';

function getBadgeStyle(category: string): string {
  switch (category) {
    case '新機能':
      return 'bg-nashi-100 text-nashi-800 border-nashi-300';
    case '改善':
      return 'bg-sky-100 text-sky-900 border-sky-300';
    case '修正':
      return 'bg-amber-100 text-amber-900 border-amber-300';
    case 'セキュリティ':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    default:
      return 'bg-beige-200 text-beige-800 border-beige-300';
  }
}

export async function openChangelogModal(onRead: () => void): Promise<void> {
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-beige-900/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto',
  });

  const close = () => overlay.remove();

  const closeBtn = el('button', {
    className: 'rounded-xl bg-beige-200 hover:bg-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900',
    text: '閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const listArea = el('div', {
    className: 'py-8 text-center text-sm font-bold text-beige-700',
    text: '更新履歴を読み込んでいます...',
  });

  const modal = el('div', {
    className:
      'w-full max-w-2xl max-h-[85dvh] rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-5 sm:p-6 flex flex-col gap-4 my-auto',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 shrink-0',
        children: [
          el('h2', { className: 'text-lg font-black text-beige-900', text: '更新履歴（アップデート）' }),
          closeBtn,
        ],
      }),
      listArea,
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  try {
    const res = await fetchChangelogs();
    markChangelogAsRead();
    onRead();

    clearChildren(listArea);
    listArea.className = 'flex-1 min-h-0 overflow-y-auto flex flex-col gap-4 pr-1';

    if (res.changelogs.length === 0) {
      listArea.appendChild(
        el('p', {
          className: 'text-sm text-beige-700 text-center py-8',
          text: '公開されている更新履歴はありません。',
        }),
      );
      return;
    }

    for (const entry of res.changelogs) {
      const ul = el('ul', { className: 'mt-2.5 flex flex-col gap-2' });
      const items = Array.isArray(entry.items) ? entry.items : [];
      for (const item of items) {
        const category = String(item?.category ?? '更新');
        const text = String(item?.text ?? '');
        ul.appendChild(
          el('li', {
            className: 'flex items-start gap-2 text-xs sm:text-sm text-beige-900 leading-relaxed',
            children: [
              el('span', {
                className: `shrink-0 mt-0.5 rounded-full border px-2 py-0.5 text-[10px] font-black ${getBadgeStyle(category)}`,
                text: category,
              }),
              el('span', { text }),
            ],
          }),
        );
      }

      const card = el('article', {
        className: 'rounded-2xl bg-white border border-beige-300 p-4 shadow-sm',
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-2 flex-wrap',
            children: [
              el('div', {
                className: 'flex items-center gap-2',
                children: [
                  el('span', {
                    className: 'rounded-lg bg-nashi-700 text-white px-2.5 py-0.5 text-xs font-black',
                    text: entry.version,
                  }),
                  el('h3', {
                    className: 'text-sm sm:text-base font-black text-beige-900',
                    text: entry.title,
                  }),
                ],
              }),
              el('time', {
                className: 'text-xs font-bold text-beige-700',
                text: entry.release_date_jst,
              }),
            ],
          }),
          ul,
        ],
      });

      listArea.appendChild(card);
    }
  } catch {
    showToast('更新履歴の取得に失敗しました。', 'error');
    close();
  }
}
