(() => {
  try {
    const stored = localStorage.getItem('showscout-theme');
    const theme = ['light', 'dark'].includes(stored) ? stored : 'dark';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  } catch {
    document.documentElement.dataset.theme = 'dark';
  }
})();
