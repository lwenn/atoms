import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: '#18181b',
        surface: '#1f1f23',
        border: '#27272a',
        accent: '#3b82f6',
      },
    },
  },
  plugins: [],
};

export default config;
