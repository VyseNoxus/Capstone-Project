export type StorageProvider = 'local' | 'onedrive' | 'sharepoint';

export interface RepositoryUser {
  id: string;
  displayName: string;
  email?: string;
}

export interface RepositoryDrive {
  id: string;
  name?: string;
  driveType?: string;
  webUrl?: string;
}

export interface RepositoryItem {
  id: string;
  name: string;
  size?: number;
  mimeType?: string;
  webUrl?: string;
  etag?: string;
  contentEtag?: string;
  lastModifiedDateTime?: string;
  isFolder: boolean;
  parentPath?: string;
}

export interface DocumentProvider {
  getCurrentUser(): Promise<RepositoryUser>;
  getDrive(): Promise<RepositoryDrive>;
  listRoot(): Promise<RepositoryItem[]>;
  listChildren(itemId: string): Promise<RepositoryItem[]>;
  getItem(itemId: string): Promise<RepositoryItem>;
  getItemByPath(path: string): Promise<RepositoryItem>;
  getDocumentTrackingRoot(): Promise<RepositoryItem>;
  listDescendants(parentItemId: string): Promise<RepositoryItem[]>;
  uploadFile(parentItemId: string, file: File): Promise<RepositoryItem>;
  downloadFile(itemId: string): Promise<Blob>;
  getFileContent(itemId: string): Promise<Blob>;
  createFolder(parentItemId: string, name: string): Promise<RepositoryItem>;
}