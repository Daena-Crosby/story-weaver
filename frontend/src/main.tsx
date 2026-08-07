import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { LibraryProvider } from './state/LibraryContext';
import { RouterProvider } from './state/RouterContext';
import './styles.css';

ReactDOM.createRoot(document.getElementById('app') as HTMLElement).render(
  <React.StrictMode>
    <RouterProvider>
      <LibraryProvider>
        <App />
      </LibraryProvider>
    </RouterProvider>
  </React.StrictMode>,
);
