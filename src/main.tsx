import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {GeminiLiveProvider} from './contexts/GeminiLiveContext.tsx';
import {ScreenRecorderProvider} from './contexts/ScreenRecorderContext.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ScreenRecorderProvider>
    <GeminiLiveProvider>
      <App />
    </GeminiLiveProvider>
  </ScreenRecorderProvider>,
);
