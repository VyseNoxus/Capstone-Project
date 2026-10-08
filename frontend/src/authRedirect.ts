import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';

broadcastResponseToMainFrame()
  .then(() => window.close())
  .catch(() => {
    document.body.textContent = 'Microsoft sign-in could not be completed. You can close this window and try again.';
  });