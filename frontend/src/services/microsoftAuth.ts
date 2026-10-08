/// <reference types="vite/client" />

import { Configuration, PublicClientApplication } from '@azure/msal-browser';

const clientId = import.meta.env.VITE_MS_CLIENT_ID?.trim() || '';
export const microsoftRedirectUri = import.meta.env.VITE_MS_REDIRECT_URI || `${window.location.origin}/auth-redirect.html`;

export const microsoftScopes = ['User.Read', 'Files.ReadWrite'];
export const isMicrosoftAuthConfigured = Boolean(clientId);

export const microsoftAuthConfig: Configuration = {
  auth: {
    clientId,
    authority: 'https://login.microsoftonline.com/consumers',
    redirectUri: microsoftRedirectUri,
    postLogoutRedirectUri: window.location.origin,
  },
  cache: {
    cacheLocation: 'sessionStorage',
  },
};

export const microsoftAuthInstance = new PublicClientApplication(microsoftAuthConfig);

let initialization: Promise<void> | undefined;

export const initializeMicrosoftAuth = (): Promise<void> => {
  initialization ??= microsoftAuthInstance.initialize();
  return initialization;
};