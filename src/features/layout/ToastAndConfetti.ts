import { el } from '../../utils/dom';

let container: HTMLElement | null = null;

function ensureContainer(): HTMLElement {
  if (!container) {
    container = el('div', {
      className:
        'fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none',
      attrs: { 'aria-live': 'polite', 'aria-atomic': 'false' },
    });
    document.body.appendChild(container);
  }
  return container;
}

export function showToast(
  message: string,
  tone: 'info' | 'success' | 'error' = 'info',
  durationMs = 3600,
): void {
  const root = ensureContainer();
  const toneClass =
    tone === 'success'
      ? 'bg-nashi-700 text-white border-nashi-600'
      : tone === 'error'
        ? 'bg-red-700 text-white border-red-800'
        : 'bg-beige-900 text-beige-50 border-beige-800';

  const toast = el('div', {
    className: `pointer-events-auto rounded-xl border px-4 py-3 text-sm font-bold shadow-soft transition-opacity duration-200 ${toneClass}`,
    text: message,
    attrs: { role: tone === 'error' ? 'alert' : 'status' },
  });
  root.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('opacity-0');
    window.setTimeout(() => toast.remove(), 220);
  }, durationMs);
}

export function launchConfetti(): void {
  const colors = ['#1B4D2E', '#5DA63E', '#85C850', '#C8A24A', '#FCEAE4', '#EFEAF9'];
  for (let i = 0; i < 36; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.backgroundColor = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.45}s`;
    piece.style.animationDuration = `${1.8 + Math.random() * 1.1}s`;
    document.body.appendChild(piece);
    window.setTimeout(() => piece.remove(), 3200);
  }
}
