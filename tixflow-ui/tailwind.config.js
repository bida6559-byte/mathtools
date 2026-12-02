/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './admin/index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: 'var(--color-forest)',
        ink: 'var(--color-ink)',
        moss: 'var(--color-moss)',
        neon: 'var(--color-neon)',
        'neon-hover': 'var(--color-neon-hover)',
        'active-green': 'var(--color-active-green)',
        mint: 'var(--color-mint)',
        'award-pill': 'var(--color-award-pill)',
        'award-wash': 'var(--color-award-wash)',
        paper: 'var(--color-paper)',
        body: 'var(--color-body)',
        muted: 'var(--color-muted)',
        sage: 'var(--color-sage)',
        rule: 'var(--color-rule)',
        'cool-rule': 'var(--color-cool-rule)',
        'input-edge': 'var(--color-input-edge)',
        white: 'var(--color-white)',
        black: 'var(--color-black)',
      },
      fontFamily: {
        display: ['"Ozik"', '"Lilita One"', 'Arial', 'sans-serif'],
        sans: ['"Aeonik"', '"Inter"', 'Arial', 'sans-serif'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
        details: ['"Agrave Pro"', '"Aeonik"', '"Inter"', 'sans-serif'],
      },
      borderRadius: {
        action: '28px',
        'plain-card': '8px',
        'inner-panel': '16px',
        'outer-shell': '24px',
        'lead-form': '32px',
        nav: '40px',
        capsule: '64px',
      },
      boxShadow: {
        'cinematic-glow': '0px 4px 40px 0px rgba(104, 239, 63, 0.4)',
        'form-lift': '0px 4px 40px 0px rgba(0, 0, 0, 0.2)',
        'culture-card': '0px 1px 3px 0px rgba(0, 0, 0, 0.04)',
      },
    },
  },
  plugins: [],
};

