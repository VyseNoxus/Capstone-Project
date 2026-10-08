import React from 'react';
import ReactDOM from 'react-dom/client';
import { MsalProvider } from '@azure/msal-react';
import App from './App';
import './index.css';
import { initializeMicrosoftAuth, microsoftAuthInstance } from './services/microsoftAuth';

initializeMicrosoftAuth().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <MsalProvider instance={microsoftAuthInstance}>
        <App />
      </MsalProvider>
    </React.StrictMode>,
  );
});
