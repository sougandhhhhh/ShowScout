(() => {
  try {
    const stored = localStorage.getItem('showscout-theme');
    const prefersDark = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = ['light', 'dark'].includes(stored) ? stored : (prefersDark ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const color = theme === 'dark' ? '#0B2326' : '#F4F8F6';
    document.querySelectorAll('[data-theme-color], meta[name="theme-color"]').forEach((el) => el.setAttribute('content', color));
  } catch {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  }
})();
