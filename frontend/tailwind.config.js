/** @type {import('tailwindcss').Config} */

// Colours resolve to CSS variables defined in src/theme-palette.css, so the same utility class
// (e.g. bg-grc-900, text-brand-400) renders correctly in both the dark and the light theme.
const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
const themed = (name) =>
  Object.fromEntries(SHADES.map(shade => [shade, `rgb(var(--${name}-${shade}) / <alpha-value>)`]));

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        white: 'rgb(var(--white) / <alpha-value>)',
        grc: themed('grc'),
        brand: themed('brand'),
        blue: themed('blue'),
        sky: themed('sky'),
        indigo: themed('indigo'),
        purple: themed('purple'),
        emerald: themed('emerald'),
        amber: themed('amber'),
        yellow: themed('yellow'),
        orange: themed('orange'),
        rose: themed('rose'),
        red: themed('red'),
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'Courier New', 'monospace'],
      }
    },
  },
  plugins: [],
}
