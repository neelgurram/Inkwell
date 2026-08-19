import { jsx as _jsx } from "react/jsx-runtime";
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
// iPadOS fires a page-level gesture zoom that fights the canvas; the app has
// its own zoom control, so suppress the browser's.
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => {
    if (e.target?.closest('.hit'))
        e.preventDefault();
});
createRoot(document.getElementById('root')).render(_jsx(StrictMode, { children: _jsx(App, {}) }));
