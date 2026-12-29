// Loaded in <head> so the saved theme applies before the first paint.
{
  const root = document.documentElement;
  try { if (localStorage.theme) root.dataset.theme = localStorage.theme; } catch { /* storage blocked: follow the system */ }
  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  addEventListener('DOMContentLoaded', () => {
    const b = document.querySelector('#theme'), label = () => { b.ariaLabel = isDark() ? 'Switch to light mode' : 'Switch to dark mode'; };
    label();
    b.onclick = () => { root.dataset.theme = isDark() ? 'light' : 'dark'; try { localStorage.theme = root.dataset.theme; } catch { /* not saved */ } label(); };
  });
}
