import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx,js}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Hiragino Sans"',
          '"Hiragino Kaku Gothic ProN"',
          '"Noto Sans JP Variable"',
          '"Noto Sans JP"',
          '"Yu Gothic"',
          '"Apple Color Emoji"',
          '"Segoe UI Emoji"',
          '"Noto Color Emoji"',
          'sans-serif',
        ],
      },
      colors: {
        beige: {
          50: 'rgb(var(--c-beige-50) / <alpha-value>)',
          100: 'rgb(var(--c-beige-100) / <alpha-value>)',
          150: 'rgb(var(--c-beige-150) / <alpha-value>)',
          200: 'rgb(var(--c-beige-200) / <alpha-value>)',
          300: 'rgb(var(--c-beige-300) / <alpha-value>)',
          400: 'rgb(var(--c-beige-400) / <alpha-value>)',
          600: 'rgb(var(--c-beige-700) / <alpha-value>)',
          700: 'rgb(var(--c-beige-700) / <alpha-value>)',
          800: 'rgb(var(--c-beige-800) / <alpha-value>)',
          900: 'rgb(var(--c-beige-900) / <alpha-value>)',
        },
        nashi: {
          50: 'rgb(var(--c-nashi-50) / <alpha-value>)',
          100: 'rgb(var(--c-nashi-100) / <alpha-value>)',
          200: 'rgb(var(--c-nashi-200) / <alpha-value>)',
          300: 'rgb(var(--c-nashi-300) / <alpha-value>)',
          400: '#85C850',
          500: '#5DA63E',
          600: '#2E723C',
          700: '#1B4D2E',
          800: 'rgb(var(--c-nashi-800) / <alpha-value>)',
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
