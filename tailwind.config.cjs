/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`
module.exports = {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{ts,tsx}',
    './src/modules/**/*.{ts,tsx}'
  ],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: v('surface'),
        raised: v('raised'),
        line: v('line'),
        ink: v('ink'),
        fg: v('ink'),
        muted: v('muted'),
        faint: v('faint'),
        accent: v('accent'),
        'accent-2': v('accent-2'),
        'accent-strong': v('accent-2'),
        'accent-fg': v('accent'),
        'accent-soft': 'var(--accent-soft)',
        ok: v('ok'),
        warn: v('warn'),
        danger: v('danger'),
        bad: v('danger'),
        info: v('info')
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
        display: ['"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
        love: ['"Segoe Script"', 'cursive'],
        mono: ['"Cascadia Mono"', 'Consolas', 'ui-monospace', 'monospace']
      },
      boxShadow: {
        glow: '0 0 0 1px rgb(var(--accent) / 0.35), 0 8px 30px -8px rgb(var(--accent) / 0.45)',
        card: '0 1px 0 0 rgb(255 255 255 / 0.04) inset, 0 12px 32px -16px rgb(0 0 0 / 0.8)',
        neon: '0 0 0 1px rgb(var(--accent) / 0.45), 0 0 18px -2px rgb(var(--accent) / 0.55), 0 14px 40px -18px rgb(var(--accent) / 0.6)'
      },
      backgroundImage: {
        grid: 'linear-gradient(rgb(var(--line) / 0.045) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--line) / 0.045) 1px, transparent 1px)',
        sheen: 'linear-gradient(110deg, transparent 35%, rgb(255 255 255 / 0.18) 50%, transparent 65%)'
      },
      keyframes: {
        rise: { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } },
        pulseDot: { '0%,100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
        heartbeat: {
          '0%,100%': { transform: 'scale(1)' },
          '14%': { transform: 'scale(1.18)' },
          '28%': { transform: 'scale(1)' },
          '42%': { transform: 'scale(1.12)' },
          '56%': { transform: 'scale(1)' }
        },
        sheen: { '0%': { transform: 'translateX(-120%)' }, '100%': { transform: 'translateX(120%)' } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-5px)' } },
        glowPulse: {
          '0%,100%': { opacity: '0.55', filter: 'blur(14px)' },
          '50%': { opacity: '0.9', filter: 'blur(20px)' }
        },
        scan: { '0%': { transform: 'translateY(-100%)' }, '100%': { transform: 'translateY(100%)' } },
        flicker: {
          '0%,100%': { opacity: '1' },
          '42%': { opacity: '1' },
          '45%': { opacity: '0.55' },
          '48%': { opacity: '1' },
          '92%': { opacity: '1' },
          '94%': { opacity: '0.7' },
          '96%': { opacity: '1' }
        }
      },
      animation: {
        rise: 'rise 260ms cubic-bezier(.2,.7,.2,1) both',
        pulseDot: 'pulseDot 1.8s ease-in-out infinite',
        heartbeat: 'heartbeat 2.4s ease-in-out infinite',
        sheen: 'sheen 1.1s ease-in-out',
        float: 'float 5s ease-in-out infinite',
        glowPulse: 'glowPulse 4s ease-in-out infinite',
        scan: 'scan 7s linear infinite',
        flicker: 'flicker 5s linear infinite'
      }
    }
  },
  plugins: []
}
