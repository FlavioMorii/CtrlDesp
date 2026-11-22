/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Cor principal do app (azul escuro). Para trocar a cor, altere só aqui
        // e o tema do PWA em index.html / vite.config.ts / scripts/gerar_icones.py.
        marca: {
          50: '#eff4ff',
          100: '#dbe6fe',
          200: '#bfd2fe',
          600: '#1d4ed8',
          700: '#1e3a8a',
          800: '#172e6e',
          900: '#0f1f4d',
        },
      },
    },
  },
  plugins: [],
}
