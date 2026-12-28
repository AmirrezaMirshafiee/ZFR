export type Theme = 'light' | 'dark';
export const themeCookie = 'zfr_theme';
export const themeAge = 365 * 24 * 60 * 60;
export const readTheme = (value?: string): Theme => (value === 'dark' ? 'dark' : 'light');
