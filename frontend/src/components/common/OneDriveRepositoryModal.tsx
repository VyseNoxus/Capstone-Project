import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, File, Folder, HardDrive, Link2, Loader, RefreshCw, Unplug } from 'lucide-react';
import { FilePreviewModal } from './FilePreviewModal';
import { isMicrosoftAuthConfigured, microsoftAuthInstance } from '../../services/microsoftAuth';
import { MicrosoftGraphDocumentProvider } from '../../services/repository/MicrosoftGraphDocumentProvider';
import { RepositoryDrive, RepositoryItem, RepositoryUser } from '../../services/repository/repositoryTypes';
import { Modal } from './Modal';

interface OneDriveRepositoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectFile: (file: RepositoryItem, drive: RepositoryDrive) => void;
}

interface FolderLocation {
  id?: string;
  name: string;
}

type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

function getMicrosoftConnectionError(error: unknown): string {
  const errorCode = typeof error === 'object' && error && 'errorCode' in error ? String(error.errorCode) : '';
  if (errorCode === 'user_cancelled') return 'Microsoft sign-in was cancelled.';
  if (errorCode === 'popup_window_error' || errorCode === 'empty_window_error') return 'The sign-in popup was blocked. Allow popups for localhost:3000 and try again.';
  if (errorCode === 'interaction_required' || errorCode === 'login_required') return 'Microsoft sign-in is required. Try connecting again.';
  if (errorCode === 'consent_required') return 'Microsoft permission consent is required to access OneDrive.';
  return `Microsoft sign-in could not be completed${errorCode ? ` (${errorCode})` : ''}.`;
}

export const OneDriveRepositoryModal: React.FC<OneDriveRepositoryModalProps> = ({ isOpen, onClose, onSelectFile }) => {
  const [provider] = useState(() => new MicrosoftGraphDocumentProvider(microsoftAuthInstance));
  const [user, setUser] = useState<RepositoryUser | null>(null);
  const [drive, setDrive] = useState<RepositoryDrive | null>(null);
  const [items, setItems] = useState<RepositoryItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<RepositoryItem | null>(null);
  const [currentFolder, setCurrentFolder] = useState<FolderLocation>({ name: 'Root' });
  const [backStack, setBackStack] = useState<FolderLocation[]>([]);
  const [forwardStack, setForwardStack] = useState<FolderLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ item: RepositoryItem; content?: string; pdfUrl?: string } | null>(null);

  const loadFolder = useCallback(async (folder: FolderLocation) => {
    setLoading(true);
    setError(null);
    try {
      setItems(folder.id ? await provider.listChildren(folder.id) : await provider.listRoot());
      setCurrentFolder(folder);
      setSelectedItem(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load the OneDrive repository.');
    } finally {
      setLoading(false);
    }
  }, [provider]);

  const loadConnection = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [connectedUser, connectedDrive] = await Promise.all([provider.getCurrentUser(), provider.getDrive()]);
      setUser(connectedUser);
      setDrive(connectedDrive);
      await loadFolder({ name: 'Root' });
      setConnectionStatus('connected');
    } catch (connectionError) {
      setError(connectionError instanceof Error ? connectionError.message : 'Unable to connect to OneDrive.');
      setConnectionStatus('error');
    } finally {
      setLoading(false);
    }
  }, [loadFolder, provider]);

  useEffect(() => {
    if (!isOpen || !isMicrosoftAuthConfigured) return;
    if (provider.isConnected()) loadConnection();
  }, [isOpen, loadConnection, provider]);

  const connect = async () => {
    setConnectionStatus('connecting');
    setError(null);
    try {
      await provider.connect();
      await loadConnection();
    } catch (signInError) {
      console.error('Microsoft OneDrive sign-in failed:', signInError);
      setError(getMicrosoftConnectionError(signInError));
      setConnectionStatus('error');
    } finally {
      setConnectionStatus((current) => current === 'connecting' ? 'idle' : current);
    }
  };

  const disconnect = async () => {
    setError(null);
    try {
      await provider.disconnect();
      setUser(null);
      setDrive(null);
      setItems([]);
      setSelectedItem(null);
      setCurrentFolder({ name: 'Root' });
      setBackStack([]);
      setForwardStack([]);
      setConnectionStatus('idle');
    } catch {
      setError('Microsoft sign-out could not be completed.');
      setConnectionStatus('error');
    }
  };

  const openFolder = (folder: RepositoryItem) => {
    const next = { id: folder.id, name: folder.name };
    setBackStack((stack) => [...stack, currentFolder]);
    setForwardStack([]);
    loadFolder(next);
  };

  const goBack = () => {
    const previous = backStack[backStack.length - 1];
    if (!previous) return;
    setBackStack((stack) => stack.slice(0, -1));
    setForwardStack((stack) => [currentFolder, ...stack]);
    loadFolder(previous);
  };

  const goForward = () => {
    const next = forwardStack[0];
    if (!next) return;
    setForwardStack((stack) => stack.slice(1));
    setBackStack((stack) => [...stack, currentFolder]);
    loadFolder(next);
  };

  const previewItem = async () => {
    if (!selectedItem || selectedItem.isFolder) return;
    setLoading(true);
    setError(null);
    try {
      const content = await provider.getFileContent(selectedItem.id);
      const extension = selectedItem.name.split('.').pop()?.toLowerCase();
      const text = ['txt', 'md', 'csv'].includes(extension || '') ? await content.text() : undefined;
      const pdfUrl = extension === 'pdf' ? URL.createObjectURL(content) : undefined;
      setPreview({ item: selectedItem, content: text, pdfUrl });
    } catch {
      setError('This file could not be loaded for preview.');
    } finally {
      setLoading(false);
    }
  };

  const downloadItem = async () => {
    if (!selectedItem) return;
    const content = await provider.downloadFile(selectedItem.id);
    const url = URL.createObjectURL(content);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = selectedItem.name;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const selectFile = () => {
    if (!selectedItem || selectedItem.isFolder || !drive) return;
    onSelectFile(selectedItem, drive);
    onClose();
  };

  const connected = connectionStatus === 'connected' && Boolean(user && drive);
  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title="OneDrive Repository" subtitle={connected ? `Connected as ${user?.email || user?.displayName}` : 'Connect a personal Microsoft account to browse and link files'} maxWidth="4xl">
        {!isMicrosoftAuthConfigured ? (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-300">OneDrive is not configured. Set `VITE_MS_CLIENT_ID` before starting the frontend.</div>
        ) : !connected ? (
          <div className="py-12 text-center space-y-4">
            <HardDrive className="w-12 h-12 text-brand-400 mx-auto" />
            <p className="text-sm theme-text-secondary">OneDrive is not connected.</p>
            <button type="button" onClick={connect} disabled={connectionStatus === 'connecting'} className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2">
              {connectionStatus === 'connecting' ? <Loader className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} {connectionStatus === 'connecting' ? 'Connecting...' : 'Connect OneDrive'}
            </button>
            {error && <p className="text-xs text-rose-300">{error}</p>}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-emerald-400">Connected as {user?.email || user?.displayName}</div>
              <button type="button" onClick={disconnect} className="p-2 rounded-lg border border-grc-700 text-grc-300 hover:text-rose-300" title="Disconnect OneDrive"><Unplug className="w-4 h-4" /></button>
            </div>
            <div className="flex items-center gap-1 border-y border-grc-700 py-2">
              <button type="button" onClick={goBack} disabled={!backStack.length || loading} className="p-1.5 text-grc-300 disabled:opacity-40" title="Back"><ChevronLeft className="w-4 h-4" /></button>
              <button type="button" onClick={goForward} disabled={!forwardStack.length || loading} className="p-1.5 text-grc-300 disabled:opacity-40" title="Forward"><ChevronRight className="w-4 h-4" /></button>
              <span className="flex-1 truncate px-2 text-xs font-mono text-grc-300">GRC Repository / {currentFolder.name}</span>
              <button type="button" onClick={() => loadFolder(currentFolder)} disabled={loading} className="p-1.5 text-grc-300 disabled:opacity-40" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
            </div>
            {error && <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">{error}</div>}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-3 min-h-[280px]">
              <div className="border border-grc-700 rounded-xl overflow-y-auto max-h-[420px]">
                {loading ? <div className="py-14 text-center"><Loader className="w-6 h-6 animate-spin text-brand-400 mx-auto" /></div> : items.length === 0 ? <div className="py-14 text-center text-xs text-grc-400">This folder is empty.</div> : items.map((item) => (
                  <button key={item.id} type="button" onDoubleClick={() => item.isFolder && openFolder(item)} onClick={() => setSelectedItem(item)} className={`w-full px-3 py-2.5 flex items-center gap-2 text-left text-xs border-b border-grc-800 last:border-b-0 ${selectedItem?.id === item.id ? 'bg-brand-600/20 text-white' : 'hover:bg-grc-800 text-grc-300'}`}>
                    {item.isFolder ? <Folder className="w-4 h-4 text-amber-400 shrink-0" /> : <File className="w-4 h-4 text-brand-400 shrink-0" />}<span className="truncate">{item.name}</span>
                  </button>
                ))}
              </div>
              <div className="border border-grc-700 rounded-xl p-3 text-xs space-y-3">
                {selectedItem ? <><div className="font-semibold text-white break-words">{selectedItem.name}</div><div className="text-grc-400">{selectedItem.isFolder ? 'Folder' : `${Math.ceil((selectedItem.size || 0) / 1024)} KB`}</div>{selectedItem.lastModifiedDateTime && <div className="text-grc-400">Modified {new Date(selectedItem.lastModifiedDateTime).toLocaleDateString()}</div>}<div className="flex flex-col gap-2">{selectedItem.isFolder ? <button type="button" onClick={() => openFolder(selectedItem)} className="px-3 py-2 rounded-lg bg-grc-800 text-grc-200">Open folder</button> : <><button type="button" onClick={previewItem} className="px-3 py-2 rounded-lg bg-grc-800 text-grc-200">Preview</button><button type="button" onClick={selectFile} className="px-3 py-2 rounded-lg bg-brand-600 text-white">Link to document</button>{selectedItem.webUrl && <a href={selectedItem.webUrl} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-lg bg-grc-800 text-grc-200 text-center inline-flex justify-center gap-1"><ExternalLink className="w-3.5 h-3.5" /> Open in OneDrive</a>}</>}</div></> : <div className="text-grc-400">Select a file or folder.</div>}
              </div>
            </div>
          </div>
        )}
      </Modal>
      {preview && <FilePreviewModal isOpen={true} onClose={() => { if (preview.pdfUrl) URL.revokeObjectURL(preview.pdfUrl); setPreview(null); }} title={preview.item.name} fileName={preview.item.name} contentText={preview.content} isPdf={preview.item.name.toLowerCase().endsWith('.pdf')} pdfInlineUrl={preview.pdfUrl} onDownload={downloadItem} />}
    </>
  );
};