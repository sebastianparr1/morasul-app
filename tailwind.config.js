/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: '#4A388E', bg: '#E8ECF2', lila: '#CDC6E4', 'brand-soft': '#E8E4F6',
        ink: '#2B2152', ink2: '#5B5280', line: '#ECE9F5',
        ok: '#2E7D1E', 'ok-bg': '#DDF0C2', warn: '#7A4A00', 'warn-bg': '#FFF1D6',
        err: '#B23A1E', 'err-dark': '#8C1D18', 'err-bg': '#FDE0DD',
      },
      fontFamily: { display: ['Fredoka', 'sans-serif'], sans: ['Nunito', 'sans-serif'] },
      borderRadius: { card: '24px', btn: '20px' },
    },
  },
  plugins: [],
}
