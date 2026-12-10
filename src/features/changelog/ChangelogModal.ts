// src/features/changelog/ChangelogModal.ts
// 更新履歴モーダル（対象システムラベル system の後方互換描画対応・XSS完全防止）

import { fetchChangelogs } from '../../api/edgeApi';
import { markChangelogAsRead, setState } from '../../state/store';
import { clearChildren, el } from '../../utils/dom';
import { showToast } from '../layout/ToastAndConfetti';

function getBadgeStyle(category: string): string {
  switch (category) {
    case '新機能':
      return 'bg-nashi-100 text-nashi-800 border-nashi-300';
    case '改善':
      return 'bg-sky-100 text-sky-900 border-sky-300';
    case '軽量化':
      return 'bg-teal-100 text-teal-900 border-teal-300';
    case '修正':
      return 'bg-amber-100 text-amber-900 border-amber-300';
    case 'セキュリティ':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    default:
      return 'bg-beige-200 text-beige-800 border-beige-300';
  }
}

const SYSTEM_TAB_ORDER = ['梨Portal', '梨LogBoard', '梨Arcade', '梨Live', '共通'] as const;

function getSystemTabIcon(systemName: string): string {
  switch (systemName) {
    case '梨Portal':
      return '🍐';
    case '梨LogBoard':
      return '📌';
    case '梨Arcade':
      return '🕹️';
    case '梨Live':
      return '📺';
    case '共通':
      return '🌐';
    default:
      return '🏷️';
  }
}

function getSystemBadgeStyle(systemName: string): string {
  switch (systemName) {
    case '梨Portal':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case '梨LogBoard':
      return 'bg-beige-200 text-beige-900 border-beige-400';
    case '梨Arcade':
      return 'bg-purple-100 text-purple-900 border-purple-300';
    case '梨Live':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    case '共通':
      return 'bg-slate-200 text-slate-800 border-slate-300';
    default:
      return 'bg-beige-150 text-beige-800 border-beige-300';
  }
}

export interface OpenChangelogModalOptions {
  /** 'whats_new' のときはログイン直後のアップデート通知モード（最新バージョンを大きく表示＋過去履歴展開ボタン付き） */
  mode?: 'all' | 'whats_new';
}

export async function openChangelogModal(
  onRead: () => void,
  options?: OpenChangelogModalOptions,
): Promise<void> {
  const isWhatsNew = options?.mode === 'whats_new';
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4 overflow-y-auto',
  });

  const close = () => overlay.remove();

  const closeBtn = el('button', {
    className:
      'shrink-0 whitespace-nowrap rounded-xl bg-beige-200 hover:bg-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900',
    text: '閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const headingEl = el('h2', {
    className: 'text-base sm:text-lg font-black text-beige-900 leading-snug',
    text: isWhatsNew ? '🎉 アップデートのお知らせ' : '更新履歴（梨システム共通）',
  });

  const listArea = el('div', {
    className: 'py-8 text-center text-sm font-bold text-beige-700',
    text: '更新履歴を読み込んでいます...',
  });

  const footerSlot = el('div', { className: 'hidden shrink-0' });

  const modal = el('div', {
    className:
      'w-full max-w-2xl max-h-[86dvh] rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-4 sm:p-6 flex flex-col gap-3.5 my-auto',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 shrink-0',
        children: [headingEl, closeBtn],
      }),
      listArea,
      footerSlot,
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  try {
    const res = await fetchChangelogs();
    if (res.changelogs.length === 0) {
      if (isWhatsNew) {
        close();
        return;
      }
      markChangelogAsRead();
      onRead();
      clearChildren(listArea);
      listArea.className = 'flex-1 min-h-0 overflow-y-auto flex flex-col gap-4 pr-1';
      listArea.appendChild(
        el('p', {
          className: 'text-sm text-beige-700 text-center py-8',
          text: '公開されている更新履歴はありません。',
        }),
      );
      return;
    }

    if (res.changelogs[0]?.version) {
      setState({ latestVersion: res.changelogs[0].version });
    }
    markChangelogAsRead();
    window.dispatchEvent(new CustomEvent('nashi-changelog-read'));
    onRead();

    if (isWhatsNew && res.changelogs[0]?.version) {
      headingEl.textContent = `🎉 新しいアップデート（${res.changelogs[0].version}）`;
    }

    const renderEntryCard = (entry: (typeof res.changelogs)[number]): HTMLElement => {
      const items = Array.isArray(entry.items) ? entry.items : [];

      // バージョン内に存在するシステム種別を集計（梨Portal / 梨LogBoard / 梨Arcade / 梨Live / 共通 の順に整列）
      const systemCounts = new Map<string, number>();
      let hasAnySystemTag = false;
      for (const item of items) {
        const rawSys = typeof item?.system === 'string' ? item.system.trim() : '';
        if (rawSys) hasAnySystemTag = true;
        const key = rawSys || '共通';
        systemCounts.set(key, (systemCounts.get(key) ?? 0) + 1);
      }

      const orderedSystems: string[] = [];
      for (const known of SYSTEM_TAB_ORDER) {
        if (systemCounts.has(known)) orderedSystems.push(known);
      }
      for (const k of systemCounts.keys()) {
        if (!orderedSystems.includes(k)) orderedSystems.push(k);
      }

      const showTabs = hasAnySystemTag && orderedSystems.length >= 2;
      let activeSystem: string = 'all';

      const tabsWrap = el('div', {
        className: 'mt-2.5 flex items-center gap-1.5 flex-wrap',
      });
      const ul = el('ul', { className: 'mt-2.5 flex flex-col gap-2' });

      const renderCardContent = () => {
        if (showTabs) {
          clearChildren(tabsWrap);
          const tabDefs: Array<{ id: string; label: string; count: number }> = [
            { id: 'all', label: 'すべて', count: items.length },
            ...orderedSystems.map((sys) => ({
              id: sys,
              label: `${getSystemTabIcon(sys)} ${sys}`,
              count: systemCounts.get(sys) ?? 0,
            })),
          ];

          for (const td of tabDefs) {
            const isActive = activeSystem === td.id;
            const tabBtn = el('button', {
              className: isActive
                ? 'inline-flex items-center gap-1 rounded-xl bg-nashi-700 text-white border border-nashi-700 px-2.5 py-1 text-[11px] font-black shadow-xs transition'
                : 'inline-flex items-center gap-1 rounded-xl bg-beige-150 hover:bg-beige-200 text-beige-800 border border-beige-300 px-2.5 py-1 text-[11px] font-bold transition',
              attrs: { type: 'button', 'aria-pressed': isActive ? 'true' : 'false' },
              children: [
                el('span', { text: td.label }),
                el('span', {
                  className: isActive
                    ? 'rounded-full bg-white/25 px-1.5 py-0.2 text-[10px] font-black tabular-nums'
                    : 'rounded-full bg-beige-200 text-beige-700 px-1.5 py-0.2 text-[10px] font-bold tabular-nums',
                  text: String(td.count),
                }),
              ],
            });
            tabBtn.addEventListener('click', () => {
              if (activeSystem === td.id) return;
              activeSystem = td.id;
              renderCardContent();
            });
            tabsWrap.appendChild(tabBtn);
          }
        }

        clearChildren(ul);
        const visibleItems =
          activeSystem === 'all'
            ? items
            : items.filter((item) => {
                const rawSys = typeof item?.system === 'string' ? item.system.trim() : '';
                return (rawSys || '共通') === activeSystem;
              });

        for (const item of visibleItems) {
          const category = String(item?.category ?? '更新');
          const systemLabel =
            typeof item?.system === 'string' ? item.system.trim() : '';
          const text = String(item?.text ?? '');

          ul.appendChild(
            el('li', {
              className:
                'flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-2 text-xs sm:text-sm text-beige-900 leading-relaxed',
              children: [
                el('span', {
                  className: 'shrink-0 sm:mt-0.5 inline-flex items-center gap-1 flex-wrap',
                  children: [
                    activeSystem === 'all' && systemLabel
                      ? el('span', {
                          className: `rounded-md border px-1.5 py-0.5 text-[10px] font-black whitespace-nowrap ${getSystemBadgeStyle(systemLabel)}`,
                          text: systemLabel,
                        })
                      : null,
                    el('span', {
                      className: `rounded-full border px-2 py-0.5 text-[10px] font-black whitespace-nowrap ${getBadgeStyle(category)}`,
                      text: category,
                    }),
                  ],
                }),
                el('span', { className: 'break-words min-w-0', text }),
              ],
            }),
          );
        }
      };

      renderCardContent();

      return el('article', {
        className: 'rounded-2xl bg-white border border-beige-300 p-3.5 sm:p-4 shadow-sm',
        children: [
          el('div', {
            className: 'flex items-start justify-between gap-2 flex-wrap',
            children: [
              el('div', {
                className: 'flex items-center gap-2 flex-wrap min-w-0',
                children: [
                  el('span', {
                    className:
                      'shrink-0 rounded-lg bg-nashi-700 text-white px-2.5 py-0.5 text-xs font-black',
                    text: entry.version,
                  }),
                  el('h3', {
                    className: 'text-sm sm:text-base font-black text-beige-900 leading-snug',
                    text: entry.title,
                  }),
                ],
              }),
              el('time', {
                className: 'shrink-0 text-xs font-bold text-beige-700 tabular-nums',
                text: entry.release_date_jst,
              }),
            ],
          }),
          showTabs ? tabsWrap : null,
          ul,
        ],
      });
    };

    let showAllEntries = !isWhatsNew;
    const renderList = () => {
      clearChildren(listArea);
      listArea.className = 'flex-1 min-h-0 overflow-y-auto flex flex-col gap-3.5 pr-1';
      const targets = showAllEntries ? res.changelogs : [res.changelogs[0]];
      for (const entry of targets) {
        listArea.appendChild(renderEntryCard(entry));
      }

      if (!showAllEntries && res.changelogs.length > 1) {
        const showMoreBtn = el('button', {
          className:
            'self-center rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3.5 py-1.5 text-xs font-bold text-beige-800 transition',
          text: `過去の更新履歴もすべて見る（全${res.changelogs.length}件）`,
          attrs: { type: 'button' },
        });
        showMoreBtn.addEventListener('click', () => {
          showAllEntries = true;
          renderList();
        });
        listArea.appendChild(showMoreBtn);
      }
    };

    renderList();

    if (isWhatsNew) {
      footerSlot.className = 'shrink-0 flex items-center justify-end gap-2 pt-1';
      const okBtn = el('button', {
        className:
          'w-full sm:w-auto rounded-2xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-6 py-2.5 text-sm shadow-soft hover:brightness-105 transition',
        text: '確認してはじめる',
        attrs: { type: 'button' },
      });
      okBtn.addEventListener('click', close);
      clearChildren(footerSlot);
      footerSlot.appendChild(okBtn);
    }
  } catch {
    if (!isWhatsNew) {
      showToast('更新履歴の取得に失敗しました。', 'error');
    }
    close();
  }
}
