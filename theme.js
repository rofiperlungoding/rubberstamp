// Loaded in <head> so the saved theme applies before the first paint.
{
  const root = document.documentElement;
  try { if (localStorage.theme) root.dataset.theme = localStorage.theme; } catch { /* storage blocked: follow the system */ }
  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  addEventListener('DOMContentLoaded', () => {
    const b = document.querySelector('#theme'), label = () => { b.ariaLabel = isDark() ? 'Switch to light mode' : 'Switch to dark mode'; };
    label();
    b.onclick = async () => {
      const flip = () => { root.dataset.theme = isDark() ? 'light' : 'dark'; try { localStorage.theme = root.dataset.theme; } catch { /* not saved */ } label(); };
      if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return flip();
      const { left, top, width } = b.getBoundingClientRect(), x = left + width / 2, y = top + width / 2;
      root.classList.add('flip');
      const t = document.startViewTransition(flip);
      t.finished.finally(() => root.classList.remove('flip'));
      await t.ready;
      root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`] }, { duration: 700, easing: 'cubic-bezier(.4,0,.1,1)', pseudoElement: '::view-transition-new(root)' });
    };
  });
}
