const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let setting = 'full';

export const getEffectSetting = () => setting;
export const getEffectMode = () => reducedMotion.matches ? 'reduced' : setting;

export function setEffectSetting(value) {
  setting = value === 'simple' ? 'simple' : 'full';
}
