import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx,js}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Noto Sans JP"', '"Hiragino Kaku Gothic ProN"', '"Yu Gothic"', 'sans-serif'],
      },
      colors: {
        beige: {
          50: '#FBF7EE',
          100: '#F4EAD8',
          150: '#F6EFE2',
          200: '#ECE0C8',
          300: '#DCCAB0',
          400: '#C7B18E',
          700: '#655A49',
          800: '#494034',
          900: '#2D2820',
        },
        nashi: {
          50: '#F2FAEE',
          100: '#E2F3DA',
          200: '#C4E6B4',
          400: '#85C850',
          500: '#5DA63E',
          600: '#2E723C',
          700: '#1B4D2E',
          800: '#123820',
        },
      },
      boxShadow: {
        soft: '0 6px 24px -4px rgba(45, 40, 32, 0.10)',
        board: '0 14px 40px -8px rgba(45, 40, 32, 0.16), inset 0 0 0 1px rgba(255,255,255,0.75)',
        sticky: '0 6px 16px rgba(45, 40, 32, 0.15)',
        draft: '0 18px 36px rgba(27, 77, 46, 0.30)',
      },
    },
  },
  plugins: [],
} satisfies Config;
