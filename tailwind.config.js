/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        panel: 'var(--bg2)',
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        rule: 'var(--rule)',
        accent: 'var(--accent)',
        warn: 'var(--accent2)'
      },
      fontFamily: {
        sans: ['Microsoft YaHei', 'PingFang SC', 'Source Han Sans SC', 'Noto Sans SC', 'sans-serif'],
        mono: ['Cascadia Code', 'JetBrains Mono', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
}
