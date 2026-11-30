/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: '#35457F',
        'primary-dark': '#2D3B70',
        'primary-soft': '#EEF1FA',
        'brand-navy': '#2B559A',
        ink: '#202124',
        body: '#4D5158',
        'body-mid': '#7B8088',
        mute: '#A3A7AE',
        canvas: '#F4F5F7',
        'canvas-soft': '#F8F9FA',
        'canvas-card': '#FFFFFF',
        'canvas-mid': '#EEF0F3',
        hairline: '#E5E7EB',
        sunset: '#FF7A17',
        'sunset-soft': '#FFF1E7',
        breeze: '#A0C3EC',
        success: '#2E9B67',
        'success-soft': '#EAF7F0',
        warning: '#B47B36',
        'warning-soft': '#FDF4E7',
        danger: '#D14D4D',
        'danger-soft': '#FDECEC',
      },
      fontFamily: {
        zh: ['"PingFang SC"', '-apple-system', 'BlinkMacSystemFont', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        en: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"SF Pro Display"', '"Helvetica Neue"', 'Arial', 'sans-serif'],
      },
      borderRadius: {
        xs: '6px',
        sm: '8px',
        md: '12px',
        pill: '9999px',
      },
      boxShadow: {
        overlay: '0 8px 24px rgba(32, 33, 36, 0.08)',
        popover: '0 8px 24px rgba(32, 33, 36, 0.10)',
      },
    },
  },
  plugins: [],
};
