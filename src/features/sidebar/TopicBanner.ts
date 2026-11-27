import { el } from '../../utils/dom';

export function renderTopicBanner(topic: { date_jst: string; text: string } | null): HTMLElement {
  return el('div', {
    className:
      'w-full max-w-2xl mx-auto px-2 pt-1.5 flex items-center justify-center',
    children: [
      el('div', {
        className:
          'w-full rounded-2xl bg-beige-50/90 border border-beige-300 px-3.5 py-2 flex items-center gap-2.5 shadow-sm',
        children: [
          el('span', {
            className:
              'shrink-0 rounded-full bg-gradient-to-r from-nashi-700 to-nashi-500 text-white text-[11px] font-black px-2.5 py-0.5',
            text: '今日のお題',
          }),
          el('p', {
            className: 'text-xs sm:text-sm font-bold text-beige-900 truncate',
            text: topic ? topic.text : '読み込み中...',
          }),
          el('span', {
            className: 'ml-auto shrink-0 hidden sm:inline text-[11px] text-beige-700 font-medium',
            text: '※無視して自由に貼ってもOK',
          }),
        ],
      }),
    ],
  });
}
