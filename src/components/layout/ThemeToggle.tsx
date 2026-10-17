import { useEffect, useState } from 'react';
import { SunIcon, MoonIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const isDark = document.documentElement.classList.contains('dark') ||
      (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches) ||
      localStorage.getItem('theme') === 'dark';

    document.documentElement.classList.toggle('dark', isDark);
    setTheme(isDark ? 'dark' : 'light');
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    localStorage.setItem('theme', next);
    setTheme(next);
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-8.5 rounded-lg border border-border/60 bg-muted/30 text-muted-foreground transition-all hover:bg-muted hover:text-foreground hover:border-border"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối'}
      title={theme === 'dark' ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối'}
    >
      {theme === 'dark' ? (
        <SunIcon className="size-4 transition-transform duration-300 hover:rotate-45" />
      ) : (
        <MoonIcon className="size-4 transition-transform duration-300 hover:-rotate-12" />
      )}
    </Button>
  );
}
