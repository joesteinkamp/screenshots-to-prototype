/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{html,tsx,ts}'],
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        // Primary: blue for hotspots and interactive elements
        hotspot: {
          DEFAULT: '#3B82F6', // blue-500
          light: '#60A5FA',   // blue-400
          bright: '#2563EB',  // blue-600
          fill: 'rgba(59, 130, 246, 0.15)',
          'fill-hover': 'rgba(59, 130, 246, 0.25)',
          glow: 'rgba(59, 130, 246, 0.4)',
        },
        // Chrome: grays for UI surfaces
        chrome: {
          50: '#F9FAFB',
          100: '#F3F4F6',
          200: '#E5E7EB',
          300: '#D1D5DB',
          400: '#9CA3AF',
          500: '#6B7280',
          600: '#4B5563',
          700: '#374151',
          800: '#1F2937',
          850: '#18212F',
          900: '#111827',
          950: '#0B0F19',
        },
        // Semantic
        success: {
          DEFAULT: '#22C55E',
          light: '#4ADE80',
          dark: '#16A34A',
        },
        warning: {
          DEFAULT: '#F59E0B',
          light: '#FBBF24',
          dark: '#D97706',
        },
        danger: {
          DEFAULT: '#EF4444',
          light: '#F87171',
          dark: '#DC2626',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"Helvetica Neue"',
          'Arial',
          'sans-serif',
        ],
        mono: [
          '"SF Mono"',
          'Monaco',
          '"Cascadia Code"',
          '"Roboto Mono"',
          'Menlo',
          'monospace',
        ],
      },
      fontSize: {
        '2xs': ['0.625rem', { lineHeight: '0.875rem' }], // 10px
      },
      spacing: {
        sidebar: '16rem',   // 256px — left sidebar width
        panel: '18rem',     // 288px — right properties panel width
        toolbar: '3rem',    // 48px  — toolbar height
      },
      borderRadius: {
        DEFAULT: '0.375rem', // 6px
      },
      boxShadow: {
        'hotspot-glow': '0 0 12px 2px rgba(59, 130, 246, 0.4)',
        'panel': '0 0 24px rgba(0, 0, 0, 0.3)',
        'card': '0 2px 8px rgba(0, 0, 0, 0.2)',
        'card-hover': '0 4px 16px rgba(0, 0, 0, 0.3)',
        'drop-active': '0 0 0 3px rgba(59, 130, 246, 0.5)',
      },
      animation: {
        'fade-in': 'fadeIn 200ms ease-out',
        'slide-in-right': 'slideInRight 200ms ease-out',
        'slide-in-up': 'slideInUp 200ms ease-out',
        'pulse-soft': 'pulseSoft 2s ease-in-out infinite',
        'checkmark': 'checkmark 400ms ease-out',
        'hotspot-hint': 'hotspotHint 600ms ease-out',
        'progress-stripe': 'progressStripe 1s linear infinite',
        'toast-in': 'toastIn 300ms ease-out',
        'toast-out': 'toastOut 200ms ease-in',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideInRight: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideInUp: {
          '0%': { transform: 'translateY(8px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.6' },
        },
        checkmark: {
          '0%': { transform: 'scale(0)', opacity: '0' },
          '50%': { transform: 'scale(1.2)' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        hotspotHint: {
          '0%': { opacity: '0', transform: 'scale(0.95)' },
          '50%': { opacity: '0.6' },
          '100%': { opacity: '0', transform: 'scale(1.05)' },
        },
        progressStripe: {
          '0%': { backgroundPosition: '1rem 0' },
          '100%': { backgroundPosition: '0 0' },
        },
        toastIn: {
          '0%': { transform: 'translateY(-100%) scale(0.95)', opacity: '0' },
          '100%': { transform: 'translateY(0) scale(1)', opacity: '1' },
        },
        toastOut: {
          '0%': { transform: 'translateY(0) scale(1)', opacity: '1' },
          '100%': { transform: 'translateY(-100%) scale(0.95)', opacity: '0' },
        },
      },
      transitionDuration: {
        DEFAULT: '150ms',
      },
    },
  },
  plugins: [],
};
