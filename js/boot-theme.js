// Applies saved appearance before first paint to avoid a theme flash.
// Only small, non-personal UI preferences live in localStorage.
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('pv.ui') || '{}');
    var theme = p.theme || 'system';
    if (theme === 'system') theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (p.accent) root.setAttribute('data-accent', p.accent);
    if (p.density) root.setAttribute('data-density', p.density);
    if (p.motion) root.setAttribute('data-motion', p.motion);
    if (p.readingScale) root.style.setProperty('--reading-scale', p.readingScale);
  } catch (e) { /* ignore */ }
})();
