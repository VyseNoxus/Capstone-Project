import { AccountInfo, AuthenticationResult, InteractionRequiredAuthError, PublicClientApplication } from '@azure/msal-browser';
import { microsoftRedirectUri, microsoftScopes } from '../microsoftAuth';
import { DocumentProvider, RepositoryDrive, RepositoryItem, RepositoryUser } from './repositoryTypes';

const graphBaseUrl = 'https://graph.microsoft.com/v1.0';
const simpleUploadLimit = 4 * 1024 * 1024;
const maxUploadSize = 250 * 1024 * 1024;
const uploadChunkSize = 10 * 1024 * 1024;
const allowedExtensions = ['pdf', 'docx', 'doc', 'xlsx', 'xls', 'txt', 'md', 'csv', 'png', 'jpg', 'jpeg'];

type GraphItem = {
  id: string;
  name: string;
  size?: number;
  webUrl?: string;
  eTag?: string;
  cTag?: string;
  lastModifiedDateTime?: string;
  folder?: Record<string, unknown>;
  file?: { mimeType?: string };
  parentReference?: { path?: string };
};

type UploadSession = { uploadUrl: string };

export class RepositoryConflictError extends Error {
  constructor(message = 'A file with this name already exists in Document Tracker.') {
    super(message);
    this.name = 'RepositoryConflictError';
  }
}

function toRepositoryItem(item: GraphItem): RepositoryItem {
  return {
    id: item.id,
    name: item.name,
    size: item.size,
    mimeType: item.file?.mimeType,
    webUrl: item.webUrl,
    etag: item.eTag,
    contentEtag: item.cTag,
    lastModifiedDateTime: item.lastModifiedDateTime,
    isFolder: Boolean(item.folder),
    parentPath: item.parentReference?.path,
  };
}

export class MicrosoftGraphDocumentProvider implements DocumentProvider {
  constructor(private readonly msal: PublicClientApplication) {}

  async connect(): Promise<AuthenticationResult> {
    const result = await this.msal.loginPopup({
      scopes: microsoftScopes,
      prompt: 'select_account',
      redirectUri: microsoftRedirectUri,
    });
    this.msal.setActiveAccount(result.account);
    return result;
  }

  async disconnect(): Promise<void> {
    const account = this.getAccount();
    if (account) await this.msal.logoutPopup({ account, mainWindowRedirectUri: window.location.origin });
  }

  isConnected(): boolean {
    return Boolean(this.getAccount());
  }

  async getCurrentUser(): Promise<RepositoryUser> {
    const user = await this.getJson<{ id: string; displayName: string; mail?: string; userPrincipalName?: string }>('/me');
    return { id: user.id, displayName: user.displayName, email: user.mail || user.userPrincipalName };
  }

  async getDrive(): Promise<RepositoryDrive> {
    return this.getJson<RepositoryDrive>('/me/drive');
  }

  async listRoot(): Promise<RepositoryItem[]> {
    return this.list('/me/drive/root/children');
  }

  async listChildren(itemId: string): Promise<RepositoryItem[]> {
    return this.list(`/me/drive/items/${encodeURIComponent(itemId)}/children`);
  }

  async getItem(itemId: string): Promise<RepositoryItem> {
    return toRepositoryItem(await this.getJson<GraphItem>(`/me/drive/items/${encodeURIComponent(itemId)}`));
  }

  async getItemByPath(path: string): Promise<RepositoryItem> {
    const encodedPath = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    return toRepositoryItem(await this.getJson<GraphItem>(`/me/drive/root:/${encodedPath}`));
  }

  getDocumentTrackingRoot(): Promise<RepositoryItem> {
    return this.getItemByPath('GRC Repository/Document Tracker');
  }

  async listDescendants(parentItemId: string): Promise<RepositoryItem[]> {
    const children = await this.listChildren(parentItemId);
    const nested = await Promise.all(children.filter((item) => item.isFolder).map((folder) => this.listDescendants(folder.id)));
    return [...children.filter((item) => !item.isFolder), ...nested.flat()];
  }

  async uploadFile(parentItemId: string, file: File): Promise<RepositoryItem> {
    this.validateUpload(file);
    const existing = (await this.listChildren(parentItemId)).find((item) => item.name.toLocaleLowerCase() === file.name.toLocaleLowerCase());
    if (existing) throw new RepositoryConflictError();
    if (file.size <= simpleUploadLimit) return this.simpleUpload(parentItemId, file);
    return this.uploadWithSession(parentItemId, file);
  }

  downloadFile(itemId: string): Promise<Blob> {
    return this.request<Blob>(`/me/drive/items/${encodeURIComponent(itemId)}/content`, {}, 'blob');
  }

  getFileContent(itemId: string): Promise<Blob> {
    return this.downloadFile(itemId);
  }

  async createFolder(parentItemId: string, name: string): Promise<RepositoryItem> {
    const safeName = name.trim().replace(/[\\/:*?"<>|]/g, '_');
    if (!safeName) throw new Error('Folder name is required.');
    const folder = await this.request<GraphItem>(`/me/drive/items/${encodeURIComponent(parentItemId)}/children`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: safeName, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' }),
    });
    return toRepositoryItem(folder);
  }

  private getAccount(): AccountInfo | null {
    return this.msal.getActiveAccount() || this.msal.getAllAccounts()[0] || null;
  }

  private async getAccessToken(): Promise<string> {
    const account = this.getAccount();
    if (!account) throw new Error('Microsoft account is not connected.');
    try {
      const result = await this.msal.acquireTokenSilent({ account, scopes: microsoftScopes });
      return result.accessToken;
    } catch (error) {
      if (!(error instanceof InteractionRequiredAuthError)) {
        throw error;
      }
      const result = await this.msal.acquireTokenPopup({
        account,
        scopes: microsoftScopes,
        redirectUri: microsoftRedirectUri,
      });
      return result.accessToken;
    }
  }

  private async list(endpoint: string): Promise<RepositoryItem[]> {
    const response = await this.getJson<{ value: GraphItem[] }>(endpoint);
    return response.value.map(toRepositoryItem).sort((left, right) => Number(right.isFolder) - Number(left.isFolder) || left.name.localeCompare(right.name));
  }

  private async getJson<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint);
  }

  private async request<T>(endpoint: string, init: RequestInit = {}, responseType: 'json' | 'blob' = 'json'): Promise<T> {
    const accessToken = await this.getAccessToken();
    const response = await fetch(`${graphBaseUrl}${endpoint}`, {
      ...init,
      headers: { Authorization: `Bearer ${accessToken}`, ...init.headers },
    });
    if (response.status === 409) throw new RepositoryConflictError();
    if (!response.ok) {
      throw new Error(response.status === 401
        ? 'Microsoft session has expired. Reconnect OneDrive and try again.'
        : `Microsoft Graph request failed (${response.status}).`);
    }
    return (responseType === 'blob' ? response.blob() : response.json()) as Promise<T>;
  }

  private validateUpload(file: File): void {
    const safeName = file.name.trim();
    const extension = safeName.split('.').pop()?.toLowerCase();
    if (!safeName || safeName !== file.name || /[\\/:*?"<>|]/.test(safeName) || safeName === '.' || safeName === '..') {
      throw new Error('The file name contains unsupported characters.');
    }
    if (!extension || !allowedExtensions.includes(extension)) throw new Error('This file type is not allowed.');
    if (file.size === 0) throw new Error('Empty files cannot be uploaded.');
    if (file.size > maxUploadSize) throw new Error('Files must be 250 MB or smaller.');
  }

  private async simpleUpload(parentItemId: string, file: File): Promise<RepositoryItem> {
    const endpoint = `/me/drive/items/${encodeURIComponent(parentItemId)}:/${encodeURIComponent(file.name)}:/content?%40microsoft.graph.conflictBehavior=fail`;
    const uploaded = await this.request<GraphItem>(endpoint, { method: 'PUT', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } });
    return toRepositoryItem(uploaded);
  }

  private async uploadWithSession(parentItemId: string, file: File): Promise<RepositoryItem> {
    const endpoint = `/me/drive/items/${encodeURIComponent(parentItemId)}:/${encodeURIComponent(file.name)}:/createUploadSession`;
    const session = await this.request<UploadSession>(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: { name: file.name, '@microsoft.graph.conflictBehavior': 'fail' } }),
    });
    for (let start = 0; start < file.size; start += uploadChunkSize) {
      const end = Math.min(start + uploadChunkSize, file.size);
      const response = await fetch(session.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Length': String(end - start),
          'Content-Range': `bytes ${start}-${end - 1}/${file.size}`,
        },
        body: file.slice(start, end),
      });
      if (response.status === 409) throw new RepositoryConflictError();
      if (!response.ok && response.status !== 202) throw new Error(`Microsoft Graph upload failed (${response.status}).`);
      if (response.status !== 202) return toRepositoryItem(await response.json() as GraphItem);
    }
    throw new Error('Microsoft Graph did not return the uploaded file metadata.');
  }
}