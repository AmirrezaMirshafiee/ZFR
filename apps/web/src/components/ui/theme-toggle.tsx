'use client';
import { Sun, Moon } from 'lucide-react';
import { useAppDispatch, useAppSelector, setTheme } from '@/store';
export function ThemeToggle() {
  const dark = useAppSelector((s) => s.preferences.theme === 'dark');
  const dispatch = useAppDispatch();
  const label = dark ? 'فعال کردن تم روشن' : 'فعال کردن تم تیره';
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={label}
      title={label}
      onClick={() => dispatch(setTheme(dark ? 'light' : 'dark'))}
    >
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
}
