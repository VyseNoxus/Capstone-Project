import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ExternalLink, File, Folder, HardDrive, Link2, Loader, RefreshCw } from 'lucide-react';
import { FilePreviewModal } from './FilePreviewModal';
import { isMicrosoftAuthConfigured, microsoftAuthInstance } from '../../services/microsoftAuth';
import { MicrosoftGraphDocumentProvider } from '../../services/repository/MicrosoftGraphDocumentProvider';
import { RepositoryDrive, RepositoryItem, RepositoryUser } from '../../services/repository/repositoryTypes';

interface DocumentTrackerRepositoryProps {
  onRegisterFile: (file: RepositoryItem, drive: RepositoryDrive, relativePath: string, content?: Blob) => void | Promise<void>;
}

interface RepositoryLocation {
  id: string;
  name: string;
}

function supportsLifecycleAnalysis(fileName: string): boolean {
  return /\.(pdf|docx)$/i.test(fileName);
}

function connectionError(error: unknown): string {
  const code = typeof error === 'object' && error && 'errorCode' in error ? String(error.errorCode) : '';
  if (code === 'user_cancelled') return 'Microsoft sign-in was cancelled.';
  if (code === 'popup_window_error' || code === 'empty_window_error') return 'Allow popups for localhost:3000, then connect OneDrive again.';
  if (code === 'interaction_required' || code === 'login_required') return 'Your Microsoft session expired. Reconnect OneDrive.';
  if (code === 'consent_required') return 'Microsoft permission consent is required to access OneDrive.';
  return 'OneDrive could not be connected.';
}

export const DocumentTrackerRepository: React.FC<DocumentTrackerRepositoryProps> = ({ onRegisterFile }) => {
  const [provider] = useState(() => new MicrosoftGraphDocumentProvider(microsoftAuthInstance));
  const [user, setUser] = useState<RepositoryUser | null>(null);
  const [drive, setDrive] = useState<RepositoryDrive | null>(null);
  const [root, setRoot] = useState<RepositoryLocation | null>(null);
  const [locations, setLocations] = useState<RepositoryLocation[]>([]);
  const [items, setItems] = useState<RepositoryItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<RepositoryItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ item: RepositoryItem; content?: string; pdfUrl?: string } | null>(null);

  const relativePath = locations.map((location) => location.name).join(' / ');

  const loadLocation = useCallback(async (location: RepositoryLocation, nextLocations: RepositoryLocation[]) => {
    setLoading(true);
    setError(null);
    try {
      setItems(await provider.listChildren(location.id));
      setLocations(nextLocations);
      setSelectedItem(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load the Document Tracker folder.');
    } finally {
      setLoading(false);
    }
  }, [provider]);

  const loadRepository = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [connectedUser, connectedDrive, trackingRoot] = await Promise.all([
        provider.getCurrentUser(),
        provider.getDrive(),
        provider.getDocumentTrackingRoot(),
      ]);
      const rootLocation = { id: trackingRoot.id, name: 'Document Tracker' };
      setUser(connectedUser);
      setDrive(connectedDrive);
      setRoot(rootLocation);
      setItems(await provider.listChildren(rootLocation.id));
      setLocations([rootLocation]);
      setSelectedItem(null);
    } catch (loadError) {
      const status = typeof loadError === 'object' && loadError && 'message' in loadError ? String(loadError.message) : '';
      setError(status.includes('(404)') ? 'Document Tracker folder was not found in OneDrive.' : status || 'Unable to load OneDrive.');
      setRoot(null);
    } finally {
      setLoading(false);
    }
  }, [provider]);

  useEffect(() => {
    if (isMicrosoftAuthConfigured && provider.isConnected()) loadRepository();
  }, [loadRepository, provider]);

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await provider.connect();
      await loadRepository();
    } catch (connectError) {
      console.error('Microsoft OneDrive connection failed:', connectError);
      setError(connectionError(connectError));
    } finally {
      setConnecting(false);
    }
  };

  const openFolder = (folder: RepositoryItem) => {
    if (!folder.isFolder) return;
    const next = { id: folder.id, name: folder.name };
    loadLocation(next, [...locations, next]);
  };

  const navigateTo = (index: number) => {
    const location = locations[index];
    if (location) loadLocation(location, locations.slice(0, index + 1));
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
      setError('This file is unavailable for preview. Reconnect OneDrive and try again.');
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

  const registerSelectedItem = async () => {
    if (!selectedItem || !drive) return;
    setLoading(true);
    setError(null);
    try {
      const content = supportsLifecycleAnalysis(selectedItem.name)
        ? await provider.getFileContent(selectedItem.id)
        : undefined;
      await onRegisterFile(selectedItem, drive, relativePath, content);
    } catch (registerError) {
      setError(registerError instanceof Error ? registerError.message : 'The file could not be prepared for registration.');
    } finally {
      setLoading(false);
    }
  };

  const connected = Boolean(root && user && drive);
  return (
    <section className="border border-grc-700 rounded-xl overflow-hidden bg-grc-900/40">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-grc-700">
        <div><h3 className="text-sm font-semibold text-white">GRC Document Repository</h3><p className="text-xs text-grc-400">{connected ? `Connected as ${user?.email || user?.displayName}` : 'Connect OneDrive to access Document Tracker'}</p></div>
        {connected ? <button type="button" onClick={() => root && loadLocation(locations[locations.length - 1] || root, locations)} disabled={loading} className="p-2 rounded-lg border border-grc-700 text-grc-300 hover:text-white disabled:opacity-50" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button> : <button type="button" onClick={connect} disabled={!isMicrosoftAuthConfigured || connecting} className="px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5">{connecting ? <Loader className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}{connecting ? 'Connecting...' : 'Connect OneDrive'}</button>}
      </div>
      {!isMicrosoftAuthConfigured ? <div className="p-5 text-xs text-amber-300">OneDrive is not configured for this environment.</div> : !connected ? <div className="p-5 text-xs text-grc-400">{error || 'OneDrive is not connected.'}</div> : <>
        <div className="flex items-center gap-1 px-4 py-2 border-b border-grc-800 text-xs font-mono overflow-x-auto">
          {locations.map((location, index) => <React.Fragment key={location.id}><button type="button" onClick={() => navigateTo(index)} className="text-brand-300 hover:text-white whitespace-nowrap">{location.name}</button>{index < locations.length - 1 && <span className="text-grc-500">/</span>}</React.Fragment>)}
        </div>
        {error && <div className="mx-4 mt-3 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">{error}</div>}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] min-h-[300px]">
          <div className="border-b lg:border-b-0 lg:border-r border-grc-700 max-h-[410px] overflow-y-auto">
            {locations.length > 1 && <button type="button" onClick={() => navigateTo(locations.length - 2)} className="w-full px-4 py-3 flex items-center gap-2 text-left text-xs text-grc-300 hover:bg-grc-800 border-b border-grc-800"><ChevronLeft className="w-4 h-4" /> Back</button>}
            {loading ? <div className="py-14 text-center"><Loader className="w-6 h-6 animate-spin text-brand-400 mx-auto" /></div> : items.length === 0 ? <div className="py-14 text-center text-xs text-grc-400">This folder is empty.</div> : items.map((item) => <button key={item.id} type="button" onClick={() => setSelectedItem(item)} onDoubleClick={() => openFolder(item)} className={`w-full px-4 py-3 flex items-center gap-3 text-left text-xs border-b border-grc-800 last:border-b-0 ${selectedItem?.id === item.id ? 'bg-brand-600/20 text-white' : 'hover:bg-grc-800 text-grc-300'}`}><span>{item.isFolder ? <Folder className="w-4 h-4 text-amber-400" /> : <File className="w-4 h-4 text-brand-400" />}</span><span className="min-w-0 flex-1 truncate">{item.name}</span><span className="hidden sm:block text-grc-500">{item.isFolder ? 'Folder' : `${Math.ceil((item.size || 0) / 1024)} KB`}</span>{item.lastModifiedDateTime && <span className="hidden md:block text-grc-500">{new Date(item.lastModifiedDateTime).toLocaleDateString()}</span>}</button>)}
          </div>
          <aside className="p-4 text-xs space-y-3">
            {selectedItem ? <><div><div className="font-semibold text-white break-words">{selectedItem.name}</div><div className="text-grc-400 mt-1">{selectedItem.isFolder ? 'Folder' : selectedItem.mimeType || 'File'}</div></div><dl className="space-y-1 text-grc-400"><div><dt className="inline">Size: </dt><dd className="inline text-grc-200">{selectedItem.isFolder ? '-' : `${Math.ceil((selectedItem.size || 0) / 1024)} KB`}</dd></div><div><dt className="inline">Modified: </dt><dd className="inline text-grc-200">{selectedItem.lastModifiedDateTime ? new Date(selectedItem.lastModifiedDateTime).toLocaleString() : '-'}</dd></div><div><dt className="inline">Path: </dt><dd className="inline text-grc-200">{relativePath}</dd></div></dl>{selectedItem.isFolder ? <button type="button" onClick={() => openFolder(selectedItem)} className="w-full px-3 py-2 rounded-lg bg-grc-800 hover:bg-grc-700 text-grc-100">Open folder</button> : <div className="space-y-2"><button type="button" onClick={previewItem} className="w-full px-3 py-2 rounded-lg bg-grc-800 hover:bg-grc-700 text-grc-100">Preview</button>{selectedItem.webUrl && <a href={selectedItem.webUrl} target="_blank" rel="noreferrer" className="w-full px-3 py-2 rounded-lg bg-grc-800 hover:bg-grc-700 text-grc-100 inline-flex justify-center gap-1"><ExternalLink className="w-3.5 h-3.5" /> Open in OneDrive</a>}<button type="button" onClick={registerSelectedItem} disabled={loading} className="w-full px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white">{loading ? 'Preparing...' : 'Register Document'}</button></div>}</> : <div className="py-8 text-grc-400 text-center">Select a file or folder.</div>}
          </aside>
        </div>
      </>}
      {preview && <FilePreviewModal isOpen={true} onClose={() => { if (preview.pdfUrl) URL.revokeObjectURL(preview.pdfUrl); setPreview(null); }} title={preview.item.name} fileName={preview.item.name} contentText={preview.content} isPdf={preview.item.name.toLowerCase().endsWith('.pdf')} pdfInlineUrl={preview.pdfUrl} onDownload={downloadItem} />}
    </section>
  );
};