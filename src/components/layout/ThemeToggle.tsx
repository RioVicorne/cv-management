import { useEffect, useState } from 'react';
import { SunIcon, MoonIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const isDark = document.documentElement.classList.contains('dark') ||
      (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches) ||
      localStorage.getItem('theme') === 'dark';

    if (isDark) {
      document.documentElement.classList.add('dark');
      setTheme('dark');
    } else {
      document.documentElement.classList.remove('dark');
      setTheme('light');
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (next === 'dark') {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  };

  // Tránh hydrations mismatch trên button icon
  if (!mounted) {
    return (
      <Button
        variant="ghost"
        size="icon"
        className="size-8.5 rounded-lg border border-border/60 bg-muted/30 text-muted-foreground"
        aria-label="Đổi giao diện"
      >
        <SunIcon className="size-4" />
      </Button>
    );
  }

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
