/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'var(--font-jakarta)',
          '"Plus Jakarta Sans"',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
      },
      colors: {
        ink: '#0E0E12',
        body: '#2B2D38',
        muted: '#84889C',
        blush: '#FCECF4',
        lavender: '#ECECFD',
        ice: '#EBF4FF',
        mist: '#F4F5FA',
        pitch: '#0B0B0F',
      },
      boxShadow: {
        soft: '0 8px 30px -6px rgba(14, 14, 18, 0.045), 0 2px 10px -2px rgba(14, 14, 18, 0.025)',
        pill: '0 4px 16px -4px rgba(14, 14, 18, 0.06)',
        floating: '0 14px 36px -8px rgba(14, 14, 18, 0.08)',
      },
    },
  },
  plugins: [],
};
