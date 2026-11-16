import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installNativeApiBridge } from './utils/nativeBridge';

installNativeApiBridge();

createRoot(document.getElementById('root')!).render(<App />);

