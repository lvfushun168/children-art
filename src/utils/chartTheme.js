/**
 * 读取当前页面主题 CSS 变量，生成与界面视觉一致的 ECharts 配色与基础坐标样式。
 */
export const readChartPalette = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      isNight: false,
      primary: '#0018a8',
      primarySoft: '#e8ebff',
      primaryMist: '#dbe1ff',
      working: '#4c72ff',
      accent: '#c85a2e',
      accentSoft: '#f7e6dc',
      danger: '#b33a2f',
      dangerSoft: '#f8e4df',
      neutral: '#9ca3af',
      text: '#171a22',
      heading: '#0b1020',
      muted: '#696b75',
      surface: '#fffdf8',
      borderSoft: 'rgba(0, 24, 168, 0.12)'
    }
  }

  const root = document.documentElement
  const style = window.getComputedStyle(root)
  const readVar = (name, fallback) => style.getPropertyValue(name).trim() || fallback
  const isNight = root.getAttribute('data-theme') === 'night'

  return {
    isNight,
    primary: readVar('--color-primary', '#0018a8'),
    primarySoft: readVar('--color-primary-soft', '#e8ebff'),
    primaryMist: readVar('--color-primary-mist', '#dbe1ff'),
    working: isNight ? '#5ea2d7' : '#4b7bec',
    accent: readVar('--color-accent', '#c85a2e'),
    accentSoft: readVar('--color-accent-soft', '#f7e6dc'),
    danger: readVar('--color-danger', '#b33a2f'),
    dangerSoft: readVar('--color-danger-soft', '#f8e4df'),
    neutral: isNight ? '#6e8078' : '#a1a7b3',
    text: readVar('--color-text', '#171a22'),
    heading: readVar('--color-heading', '#0b1020'),
    muted: readVar('--color-muted', '#696b75'),
    surface: readVar('--color-surface', '#fffdf8'),
    borderSoft: readVar('--color-border-soft', 'rgba(0, 24, 168, 0.1)')
  }
}

/** 生成统一的 ECharts Tooltip 外观配置 */
export const baseChartTooltip = (palette, extra = {}) => ({
  backgroundColor: palette.surface,
  borderColor: palette.borderSoft,
  borderWidth: 1,
  padding: [10, 12],
  textStyle: {
    color: palette.text,
    fontSize: 12
  },
  extraCssText: 'border-radius: 8px; box-shadow: 0 12px 30px rgba(16, 23, 57, 0.14);',
  ...extra
})

/** 生成统一的十六进制/RGB 半透明渐变色，用于折线面积图 */
export const withAlpha = (color, alpha) => {
  const value = String(color || '').trim()
  if (value.startsWith('#')) {
    const hex = value.slice(1)
    const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex
    if (full.length === 6) {
      const r = Number.parseInt(full.slice(0, 2), 16)
      const g = Number.parseInt(full.slice(2, 4), 16)
      const b = Number.parseInt(full.slice(4, 6), 16)
      if ([r, g, b].every(Number.isFinite)) return `rgba(${r}, ${g}, ${b}, ${alpha})`
    }
  }
  const rgb = value.match(/^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i)
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`
  return value
}
