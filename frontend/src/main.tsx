import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import { demoModeConfig } from './config';
import { PhoneApprovalPage } from './components/PhoneApproval';
import './styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root was not found.');
}

const phoneApproval =
  !demoModeConfig.enabled &&
  new URLSearchParams(window.location.search).get('phone-approval') === '1';

createRoot(rootElement).render(
  <StrictMode>{phoneApproval ? <PhoneApprovalPage /> : <App />}</StrictMode>,
);
