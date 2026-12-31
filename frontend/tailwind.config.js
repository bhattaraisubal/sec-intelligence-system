/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Surfaces and rules
        'bb-black': '#0b0c0e',
        'bb-panel': '#121417',
        'bb-surface': '#191c20',
        'bb-border': '#2b2f35',
        'bb-hover': '#20242a',
        // Amber is the brand colour, and marks text that is cited to a filing
        'accent': '#f2a93b',
        'accent-dim': '#c98a2b',
        'accent-bright': '#ffc266',
        'accent-bg': 'rgba(242, 169, 59, 0.10)',
        'amber': '#f2a93b',
        // Green and red are reserved for changes in value and errors
        'up': '#4cc38a',
        'down': '#f2726f',
        'bb_red': '#f2726f',
        'bb_red-bg': 'rgba(242, 114, 111, 0.08)',
        'bb_blue': '#7fb0ea',
        'bb_blue-bright': '#93bff0',
        'bb_blue-bg': 'rgba(127, 176, 234, 0.10)',
        'bb-gray': {
          100: '#f3f1ec',
          200: '#d5d4cf',
          300: '#a9abad',
          400: '#868a90',
          500: '#686d74',
        },
      },
      fontFamily: {
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
        sans: ['IBM Plex Sans', 'system-ui', 'sans-serif'],
      },
      borderRadius: { DEFAULT: '2px', lg: '2px', md: '2px' },
      fontSize: {
        'xxs': ['10px', { lineHeight: '14px' }],
      },
      keyframes: {
        'pulse-dot': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.3' },
        },
      },
      animation: {
        'pulse-dot': 'pulse-dot 1.5s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
