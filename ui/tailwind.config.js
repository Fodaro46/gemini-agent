/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)'],
        mono: ['var(--font-mono)'],
      },
      borderRadius: {
        os: 'var(--radius-md)',
        'os-lg': 'var(--radius-lg)',
      },
    },
  },
  plugins: [],
};
