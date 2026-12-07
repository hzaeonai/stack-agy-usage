import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import { RootApp } from './App';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootApp />
  </React.StrictMode>
);
