import { render } from 'preact';
import './theme.css';
import './app.css';
import './styles/index.css';
import { App } from './App.tsx';
import { connect, navigate } from './store.ts';
import { loadArt } from './ui/art.ts';
import { loadStyles } from './ui/style.ts';

// In-app links: <a data-link href="/..."> navigates without a reload.
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest?.('a[data-link]') as HTMLAnchorElement | null;
  if (!a || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  navigate(a.getAttribute('href') ?? '/');
});

loadArt();
loadStyles();
connect();
render(<App />, document.getElementById('app')!);
