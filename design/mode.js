/** Sets light or dark on <html> and keeps it right. A page loads it in its <head> without `type="module"`, so that it runs before the first paint. */
{
  const root = document.documentElement
  const system = matchMedia('(prefers-color-scheme: dark)')
  const paint = () => {
    const isDark = root.dataset.mode === 'dark' || (root.dataset.mode !== 'light' && system.matches)
    root.classList.toggle('dark', isDark)
    // Also here, so that the empty page has the right colour before the stylesheet arrives.
    root.style.colorScheme = isDark ? 'dark' : 'light'
  }
  const read = () => {
    // Reading storage throws where a browser blocks it. Then a choice lasts until the page is closed.
    try {
      const chosen = localStorage.getItem('aplat-mode')
      root.dataset.mode = ['light', 'dark'].includes(chosen) ? chosen : 'system'
    } catch { root.dataset.mode ??= 'system' }
    paint()
  }
  read()
  system.addEventListener('change', paint)
  // Another tab made a choice.
  addEventListener('storage', read)
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-mode'] })
}
