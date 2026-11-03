import React, { useRef, useState, useEffect } from 'react';
import { 
  FileText, 
  Plus, 
  Upload, 
  Clock, 
  AlertCircle, 
  CheckCircle2, 
  Download, 
  Eye, 
  ChevronRight, 
  Edit, 
  Trash2,
  ExternalLink,
  ShieldCheck,
  ClipboardCheck,
  Filter,
  RefreshCw
} from 'lucide-react';
import { MetricCard } from '../components/common/MetricCard';
import { DataTable, Column } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';
import { FilePreviewModal } from '../components/common/FilePreviewModal';
import { api } from '../services/api';
import { GrcDocument, DocumentType, DocumentStatus } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { isMicrosoftAuthConfigured, microsoftAuthInstance } from '../services/microsoftAuth';
import { MicrosoftGraphDocumentProvider, RepositoryConflictError } from '../services/repository/MicrosoftGraphDocumentProvider';
import { extractDocumentVersion } from '../utils/documentVersion';

type ReviewCycleUnit = 'month' | 'year';

function calculateNextReviewDate(effectiveDate: string, value: number | null, unit: ReviewCycleUnit): string {
  if (!effectiveDate || !value || value < 1) return '';
  const [year, month, day] = effectiveDate.split('-').map(Number);
  const offset = unit === 'year' ? value * 12 : value;
  const targetMonthIndex = month - 1 + offset;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

function classifyDocumentType(fileName: string): DocumentType {
  const prefix = fileName.trim().toUpperCase().match(/(?:^|[_\-])(POL|SOP|PROC|STD|PB|PLAYBOOK|GUI|GUIDELINE)(?:[_\-]|$)/)?.[1];
  if (prefix === 'POL') return 'policy';
  if (prefix === 'SOP' || prefix === 'PROC') return 'procedure';
  if (prefix === 'STD') return 'standard';
  if (prefix === 'PB' || prefix === 'PLAYBOOK') return 'playbook';
  if (prefix === 'GUI' || prefix === 'GUIDELINE') return 'guideline';
  return 'unclassified';
}

function supportsLifecycleAnalysis(fileName: string): boolean {
  return /\.(pdf|docx)$/i.test(fileName);
}

export const DocumentTrackingPage: React.FC = () => {
  const { user } = useAuth();
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const repositorySyncInFlight = useRef(false);
  const [documents, setDocuments] = useState<GrcDocument[]>([]);
  const [stats, setStats] = useState({ total: 0, active: 0, due_soon: 0, overdue: 0 });
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  
  const [selectedDoc, setSelectedDoc] = useState<any>(null);
  const [previewDoc, setPreviewDoc] = useState<GrcDocument | null>(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [isRepositoryUploading, setIsRepositoryUploading] = useState(false);
  const [isRepositorySyncing, setIsRepositorySyncing] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<GrcDocument | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lifecycleNotice, setLifecycleNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: '',
    document_number: '',  // auto-generated server-side; shown as preview
    document_type: 'policy' as DocumentType,
    department: 'Cybersecurity Governance',
    owner_name: user?.full_name || 'Policy Owner',
    version: '1.0',
    renewal_duration_months: 12,
    review_cycle_value: 1 as number | null,
    review_cycle_unit: 'year' as ReviewCycleUnit,
    review_cycle_text: '',
    start_date: new Date().toISOString().split('T')[0],
    end_date: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().split('T')[0],
    content_summary: '',
    file_content_text: '',
    file: null as File | null
  });

  const [nextDocNumber, setNextDocNumber] = useState<string>('');
  const [nextDocLoading, setNextDocLoading] = useState(false);

  const [editForm, setEditForm] = useState({
    title: '',
    document_number: '',
    document_type: 'policy' as DocumentType,
    department: '',
    owner_name: '',
    version: '1.0',
    renewal_duration_months: 12,
    review_cycle_value: 1 as number | null,
    review_cycle_unit: 'year' as ReviewCycleUnit,
    review_cycle_text: '',
    start_date: '',
    end_date: '',
    content_summary: '',
    file_content_text: '',
    file: null as File | null
  });

  const updateFormLifecycle = (updates: Partial<Pick<typeof form, 'start_date' | 'review_cycle_value' | 'review_cycle_unit'>>) => {
    setForm((current) => {
      const next = { ...current, ...updates };
      const months = next.review_cycle_value ? next.review_cycle_value * (next.review_cycle_unit === 'year' ? 12 : 1) : 0;
      return { ...next, renewal_duration_months: months, end_date: calculateNextReviewDate(next.start_date, next.review_cycle_value, next.review_cycle_unit) };
    });
  };

  const updateEditFormLifecycle = (updates: Partial<Pick<typeof editForm, 'start_date' | 'review_cycle_value' | 'review_cycle_unit'>>) => {
    setEditForm((current) => {
      const next = { ...current, ...updates };
      const months = next.review_cycle_value ? next.review_cycle_value * (next.review_cycle_unit === 'year' ? 12 : 1) : 0;
      return { ...next, renewal_duration_months: months, end_date: calculateNextReviewDate(next.start_date, next.review_cycle_value, next.review_cycle_unit) };
    });
  };

  const loadDocuments = async () => {
    try {
      const res = await api.getDocuments({
        status: statusFilter !== 'all' ? statusFilter : undefined,
        type: typeFilter !== 'all' ? typeFilter : undefined
      });
      setDocuments(res.documents || []);
      setStats(res.stats || { total: 0, active: 0, due_soon: 0, overdue: 0 });
    } catch (err) {
      console.error('Failed to load documents:', err);
    }
  };

  useEffect(() => {
    loadDocuments();
  }, [statusFilter, typeFilter]);

  // Fetch auto-generated document number preview whenever type or department changes
  useEffect(() => {
    if (!isUploadModalOpen) return;
    let cancelled = false;
    setNextDocLoading(true);
    api.getNextDocumentNumber(form.document_type, form.department || undefined)
      .then((data) => {
        if (!cancelled) setNextDocNumber(data.document_number || '');
      })
      .catch(() => { if (!cancelled) setNextDocNumber(''); })
      .finally(() => { if (!cancelled) setNextDocLoading(false); });
    return () => { cancelled = true; };
  }, [form.document_type, form.department, isUploadModalOpen]);

  const handleOpenDocDetail = async (doc: GrcDocument) => {
    try {
      const full = await api.getDocument(doc.id);
      setSelectedDoc(full);
    } catch (err) {
      console.error('Failed to load full document detail:', err);
    }
  };

  const handleOpenEditDoc = (doc: GrcDocument) => {
    setEditingDoc(doc);
    setEditFormError(null);
    setEditForm({
      title: doc.title || '',
      document_number: doc.document_number || '',
      document_type: doc.document_type === 'unclassified'
        ? classifyDocumentType(doc.file_name || doc.title) === 'unclassified'
          ? 'policy'
          : classifyDocumentType(doc.file_name || doc.title)
        : doc.document_type || 'policy',
      department: doc.department || '',
      owner_name: doc.owner_name || '',
      version: doc.version || '1.0',
      renewal_duration_months: doc.renewal_duration_months || 12,
      review_cycle_value: doc.review_cycle_value || (doc.renewal_duration_months % 12 === 0 ? doc.renewal_duration_months / 12 : doc.renewal_duration_months),
      review_cycle_unit: doc.review_cycle_unit || (doc.renewal_duration_months % 12 === 0 ? 'year' : 'month'),
      review_cycle_text: doc.review_cycle_text || '',
      start_date: doc.start_date ? new Date(doc.start_date).toISOString().split('T')[0] : '',
      end_date: doc.end_date ? new Date(doc.end_date).toISOString().split('T')[0] : '',
      content_summary: doc.content_summary || '',
      file_content_text: doc.file_content_text || '',
      file: null
    });
    setIsEditModalOpen(true);
  };

  const handleUpdateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;
    setEditFormError(null);
    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('title', editForm.title);
      formData.append('document_number', editForm.document_number);
      formData.append('document_type', editForm.document_type);
      formData.append('department', editForm.department);
      formData.append('owner_name', editForm.owner_name);
      formData.append('version', editForm.version);
      formData.append('metadata_status', 'manual');
      formData.append('renewal_duration_months', String(editForm.renewal_duration_months));
      if (editForm.review_cycle_value) formData.append('review_cycle_value', String(editForm.review_cycle_value));
      formData.append('review_cycle_unit', editForm.review_cycle_unit);
      if (editForm.review_cycle_text) formData.append('review_cycle_text', editForm.review_cycle_text);
      formData.append('start_date', editForm.start_date);
      formData.append('end_date', editForm.end_date);
      if (editForm.content_summary) formData.append('content_summary', editForm.content_summary);
      if (editForm.file_content_text) formData.append('file_content_text', editForm.file_content_text);
      if (editForm.file) formData.append('file', editForm.file);

      await api.updateDocument(editingDoc.id, formData);
      setIsEditModalOpen(false);
      setEditingDoc(null);
      loadDocuments();
      if (selectedDoc && selectedDoc.id === editingDoc.id) {
        const full = await api.getDocument(editingDoc.id);
        setSelectedDoc(full);
      }
    } catch (err: any) {
      console.error('Failed to update document:', err);
      setEditFormError(err.message || 'Failed to update document');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteDocument = async (doc: GrcDocument) => {
    if (!window.confirm(`Are you sure you want to permanently delete document "${doc.document_number} - ${doc.title}"?`)) {
      return;
    }
    try {
      await api.deleteDocument(doc.id);
      if (selectedDoc && selectedDoc.id === doc.id) {
        setSelectedDoc(null);
      }
      loadDocuments();
    } catch (err) {
      console.error('Failed to delete document:', err);
      alert('Failed to delete document');
    }
  };

  const handleRepositoryUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!isMicrosoftAuthConfigured) {
      setUploadStatus('OneDrive is not configured for this environment.');
      return;
    }
    setIsRepositoryUploading(true);
    setUploadStatus('Connecting to OneDrive...');
    try {
      const provider = new MicrosoftGraphDocumentProvider(microsoftAuthInstance);
      if (!provider.isConnected()) await provider.connect();
      const [drive, root] = await Promise.all([provider.getDrive(), provider.getDocumentTrackingRoot()]);
      setUploadStatus('Uploading file to OneDrive...');
      const item = await provider.uploadFile(root.id, file);
      const documentType = classifyDocumentType(item.name);
      let analysis: Awaited<ReturnType<typeof api.analyzePolicyPdf>> | null = null;
      if (supportsLifecycleAnalysis(item.name)) {
        try {
          const content = await provider.getFileContent(item.id);
          const analysisData = new FormData();
          analysisData.append('file', content, item.name);
          analysis = await api.analyzePolicyPdf(analysisData);
        } catch {
          // The file is registered even when deterministic extraction cannot read it.
        }
      }
      const metadataDetected = Boolean(analysis?.effectiveDate && analysis?.reviewCycleValue && analysis?.reviewCycleUnit && analysis?.nextReviewDate && documentType !== 'unclassified');
      const formData = new FormData();
      formData.append('title', item.name.replace(/\.[^.]+$/, ''));
      formData.append('document_type', documentType);
      formData.append('department', user?.department || 'Cybersecurity Governance');
      formData.append('owner_name', user?.full_name || 'Policy Owner');
      formData.append('version', extractDocumentVersion(item.name) || '1.0');
      formData.append('storage_provider', 'onedrive');
      formData.append('repository_drive_id', drive.id);
      formData.append('repository_item_id', item.id);
      formData.append('repository_web_url', item.webUrl || '');
      formData.append('repository_path', `GRC Repository/Document Tracker/${item.name}`);
      formData.append('repository_etag', item.etag || '');
      formData.append('repository_content_etag', item.contentEtag || '');
      formData.append('file_name', item.name);
      formData.append('file_size', String(item.size || file.size));
      formData.append('file_mime_type', item.mimeType || file.type || 'application/octet-stream');
      formData.append('metadata_status', 'auto_detected');
      if (analysis?.effectiveDate) formData.append('start_date', analysis.effectiveDate);
      if (analysis?.nextReviewDate) formData.append('end_date', analysis.nextReviewDate);
      if (analysis?.reviewCycleValue && analysis.reviewCycleUnit) {
        formData.append('review_cycle_value', String(analysis.reviewCycleValue));
        formData.append('review_cycle_unit', analysis.reviewCycleUnit);
        formData.append('renewal_duration_months', String(analysis.reviewCycleValue * (analysis.reviewCycleUnit === 'year' ? 12 : 1)));
      }
      if (analysis?.reviewCycleText) formData.append('review_cycle_text', analysis.reviewCycleText);
      setUploadStatus('Creating the document lifecycle record...');
      await api.createDocument(formData);
      await loadDocuments();
      setUploadStatus('Uploaded to OneDrive and registered automatically.');
    } catch (error) {
      if (error instanceof RepositoryConflictError) {
        setUploadStatus('A file with this name already exists in Document Tracker. Rename the file or start a controlled revision.');
      } else {
        setUploadStatus(error instanceof Error ? error.message : 'The file could not be uploaded to OneDrive.');
      }
    } finally {
      setIsRepositoryUploading(false);
    }
  };

  const syncOneDriveFiles = async () => {
    if (repositorySyncInFlight.current) return;
    if (!isMicrosoftAuthConfigured) {
      setUploadStatus('OneDrive is not configured for this environment.');
      return;
    }
    repositorySyncInFlight.current = true;
    setIsRepositorySyncing(true);
    setUploadStatus('Reading files from OneDrive Document Tracker...');
    try {
      const provider = new MicrosoftGraphDocumentProvider(microsoftAuthInstance);
      if (!provider.isConnected()) await provider.connect();
      const [drive, root] = await Promise.all([provider.getDrive(), provider.getDocumentTrackingRoot()]);
      const repositoryFiles = await provider.listDescendants(root.id);
      const [baseline, documentResult] = await Promise.all([
        api.getRepositoryBaseline(drive.id, root.id),
        api.getDocuments()
      ]);
      const existingDocuments = new Map(
        documentResult.documents
          .filter((document: GrcDocument) => document.storage_provider === 'onedrive' && document.repository_drive_id === drive.id && document.repository_item_id)
          .map((document: GrcDocument) => [document.repository_item_id!, document])
      );
      const pathFor = (item: { name: string; parentPath?: string }) => item.parentPath
        ? `${item.parentPath.replace(/^.*root:/, '').replace(/^\//, '')}/${item.name}`
        : `GRC Repository/Document Tracker/${item.name}`;
      const createRepositoryRecord = async (item: typeof repositoryFiles[number], isBaseline: boolean, analyze: boolean) => {
        const documentType = classifyDocumentType(item.name);
        let analysis: Awaited<ReturnType<typeof api.analyzePolicyPdf>> | null = null;
        if (analyze && supportsLifecycleAnalysis(item.name)) {
          try {
            const content = await provider.getFileContent(item.id);
            const analysisData = new FormData();
            analysisData.append('file', content, item.name);
            analysis = await api.analyzePolicyPdf(analysisData);
          } catch {
            // The record remains visible when deterministic extraction fails.
          }
        }
        const formData = new FormData();
        formData.append('title', item.name.replace(/\.[^.]+$/, ''));
        formData.append('document_type', documentType);
        formData.append('department', user?.department || 'Cybersecurity Governance');
        formData.append('owner_name', user?.full_name || 'Policy Owner');
        formData.append('version', extractDocumentVersion(item.name) || '1.0');
        formData.append('storage_provider', 'onedrive');
        formData.append('repository_drive_id', drive.id);
        formData.append('repository_item_id', item.id);
        formData.append('repository_web_url', item.webUrl || '');
        formData.append('repository_path', pathFor(item));
        formData.append('repository_etag', item.etag || '');
        formData.append('repository_content_etag', item.contentEtag || '');
        formData.append('is_repository_baseline', String(isBaseline));
        formData.append('file_name', item.name);
        formData.append('file_size', String(item.size || ''));
        formData.append('file_mime_type', item.mimeType || 'application/octet-stream');
        formData.append('metadata_status', isBaseline ? 'baseline' : 'auto_detected');
        if (analysis?.effectiveDate) formData.append('start_date', analysis.effectiveDate);
        if (analysis?.nextReviewDate) formData.append('end_date', analysis.nextReviewDate);
        if (analysis?.reviewCycleValue && analysis.reviewCycleUnit) {
          formData.append('review_cycle_value', String(analysis.reviewCycleValue));
          formData.append('review_cycle_unit', analysis.reviewCycleUnit);
          formData.append('renewal_duration_months', String(analysis.reviewCycleValue * (analysis.reviewCycleUnit === 'year' ? 12 : 1)));
        }
        if (analysis?.reviewCycleText) formData.append('review_cycle_text', analysis.reviewCycleText);
        await api.createDocument(formData);
      };
      const newFiles = repositoryFiles.filter((item) => !existingDocuments.has(item.id));
      let imported = 0;
      let changed = 0;
      let failed = 0;
      if (!baseline.established) {
        setUploadStatus(`Establishing baseline for ${newFiles.length} existing OneDrive file${newFiles.length === 1 ? '' : 's'}...`);
        for (const item of repositoryFiles.filter((candidate) => existingDocuments.has(candidate.id))) {
          await api.reconcileRepositoryItem({ driveId: drive.id, itemId: item.id, title: item.name.replace(/\.[^.]+$/, ''), fileName: item.name, fileSize: item.size, fileMimeType: item.mimeType, webUrl: item.webUrl, path: pathFor(item), etag: item.etag, contentEtag: item.contentEtag, baseline: true });
        }
        for (const item of newFiles) await createRepositoryRecord(item, true, false);
        await api.establishRepositoryBaseline(drive.id, root.id);
        const { missingCount } = await api.markMissingRepositoryItems(drive.id, repositoryFiles.map((item) => item.id));
        await loadDocuments();
        setUploadStatus(`Baseline established: ${newFiles.length} existing OneDrive file${newFiles.length === 1 ? '' : 's'} accepted without revalidation.${missingCount ? ` ${missingCount} removed file${missingCount === 1 ? '' : 's'} hidden from the register.` : ''}`);
        return;
      }
      for (const item of repositoryFiles.filter((candidate) => existingDocuments.has(candidate.id))) {
        const result = await api.reconcileRepositoryItem({ driveId: drive.id, itemId: item.id, title: item.name.replace(/\.[^.]+$/, ''), fileName: item.name, fileSize: item.size, fileMimeType: item.mimeType, webUrl: item.webUrl, path: pathFor(item), etag: item.etag, contentEtag: item.contentEtag, baseline: false });
        if (result.changed) {
          changed++;
          if (result.documentId && supportsLifecycleAnalysis(item.name)) {
            try {
              const content = await provider.getFileContent(item.id);
              const analysisData = new FormData();
              analysisData.append('file', content, item.name);
              const analysis = await api.analyzePolicyPdf(analysisData);
              const updates = new FormData();
              updates.append('metadata_status', 'auto_detected');
              if (analysis.effectiveDate) updates.append('start_date', analysis.effectiveDate);
              if (analysis.nextReviewDate) updates.append('end_date', analysis.nextReviewDate);
              if (analysis.reviewCycleValue && analysis.reviewCycleUnit) {
                updates.append('review_cycle_value', String(analysis.reviewCycleValue));
                updates.append('review_cycle_unit', analysis.reviewCycleUnit);
                updates.append('renewal_duration_months', String(analysis.reviewCycleValue * (analysis.reviewCycleUnit === 'year' ? 12 : 1)));
              }
              if (analysis.reviewCycleText) updates.append('review_cycle_text', analysis.reviewCycleText);
              await api.updateDocument(result.documentId, updates);
            } catch {
              // The changed document remains registered when its PDF cannot be analyzed.
            }
          }
        }
      }
      const batchSize = 2;
      for (let start = 0; start < newFiles.length; start += batchSize) {
        const batch = newFiles.slice(start, start + batchSize);
        setUploadStatus(`Validating ${Math.min(start + 1, newFiles.length)}-${Math.min(start + batch.length, newFiles.length)} of ${newFiles.length} new OneDrive file${newFiles.length === 1 ? '' : 's'}...`);
        const results = await Promise.allSettled(batch.map(async (item) => { await createRepositoryRecord(item, false, true); imported++; }));
        failed += results.filter((result) => result.status === 'rejected').length;
      }
      const documentsWithoutReviewDate = repositoryFiles.filter((item) => {
        const document = existingDocuments.get(item.id);
        return document && !document.end_date && supportsLifecycleAnalysis(item.name);
      });
      for (const item of documentsWithoutReviewDate) {
        const document = existingDocuments.get(item.id)!;
        try {
          const content = await provider.getFileContent(item.id);
          const analysisData = new FormData();
          analysisData.append('file', content, item.name);
          const analysis = await api.analyzePolicyPdf(analysisData);
          const updates = new FormData();
          updates.append('metadata_status', 'auto_detected');
          if (analysis.effectiveDate) updates.append('start_date', analysis.effectiveDate);
          if (analysis.nextReviewDate) updates.append('end_date', analysis.nextReviewDate);
          if (analysis.reviewCycleValue && analysis.reviewCycleUnit) {
            updates.append('review_cycle_value', String(analysis.reviewCycleValue));
            updates.append('review_cycle_unit', analysis.reviewCycleUnit);
            updates.append('renewal_duration_months', String(analysis.reviewCycleValue * (analysis.reviewCycleUnit === 'year' ? 12 : 1)));
          }
          if (analysis.reviewCycleText) updates.append('review_cycle_text', analysis.reviewCycleText);
          await api.updateDocument(document.id, updates);
        } catch {
          // Retain the document when its existing binary cannot be analyzed.
        }
      }
      const { missingCount } = await api.markMissingRepositoryItems(drive.id, repositoryFiles.map((item) => item.id));
      await loadDocuments();
      if (!newFiles.length && !changed) {
        setUploadStatus(`OneDrive is synchronized; unchanged files were not downloaded or reprocessed.${missingCount ? ` ${missingCount} removed file${missingCount === 1 ? '' : 's'} hidden from the register.` : ''}`);
      } else if (failed) {
        setUploadStatus(`Validated ${imported} new file${imported === 1 ? '' : 's'} and detected ${changed} content change${changed === 1 ? '' : 's'}; ${failed} require another sync attempt.${missingCount ? ` ${missingCount} removed file${missingCount === 1 ? '' : 's'} hidden from the register.` : ''}`);
      } else {
        setUploadStatus(`Registered ${imported} new file${imported === 1 ? '' : 's'} and synchronized ${changed} content change${changed === 1 ? '' : 's'} automatically.${missingCount ? ` ${missingCount} removed file${missingCount === 1 ? '' : 's'} hidden from the register.` : ''}`);
      }
    } catch (error) {
      setUploadStatus(error instanceof Error ? error.message : 'OneDrive files could not be synchronized.');
    } finally {
      repositorySyncInFlight.current = false;
      setIsRepositorySyncing(false);
    }
  };

  useEffect(() => {
    if (isMicrosoftAuthConfigured) void syncOneDriveFiles();
  }, []);

  const viewDocument = (document: GrcDocument) => {
    if ((document.storage_provider === 'onedrive' || document.storage_provider === 'sharepoint') && document.repository_web_url) {
      window.open(document.repository_web_url, '_blank', 'noopener,noreferrer');
      return;
    }
    setPreviewDoc(document);
  };

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('title', form.title);
      formData.append('document_number', form.document_number);
      formData.append('document_type', form.document_type);
      formData.append('department', form.department);
      formData.append('owner_name', form.owner_name);
      formData.append('version', form.version);
      formData.append('renewal_duration_months', String(form.renewal_duration_months));
      if (form.review_cycle_value) formData.append('review_cycle_value', String(form.review_cycle_value));
      formData.append('review_cycle_unit', form.review_cycle_unit);
      if (form.review_cycle_text) formData.append('review_cycle_text', form.review_cycle_text);
      formData.append('start_date', form.start_date);
      formData.append('end_date', form.end_date);
      if (form.content_summary) formData.append('content_summary', form.content_summary);
      if (form.file_content_text) formData.append('file_content_text', form.file_content_text);
      if (form.file) formData.append('file', form.file);
      await api.createDocument(formData);
      setIsUploadModalOpen(false);
      setForm(prev => ({
        ...prev,
        title: '',
        document_number: '',
        content_summary: '',
        file_content_text: '',
        file: null
      }));
      loadDocuments();
    } catch (err: any) {
      console.error('Failed to create document:', err);
      setFormError(err.message || 'Failed to register document');
    } finally {
      setIsSubmitting(false);
    }
  };

  const docColumns: Column<GrcDocument>[] = [
    {
      header: 'Doc #',
      accessor: (r) => <span className="font-mono font-bold text-brand-400">{r.document_number}</span>,
      sortable: true
    },
    { header: 'Document Title', accessor: 'title', sortable: true },
    { header: 'Type', accessor: (r) => <StatusBadge status={r.document_type} size="sm" />, sortable: true },
    { header: 'Department', accessor: 'department', sortable: true },
    { header: 'Owner', accessor: 'owner_name', sortable: true },
    { header: 'Version', accessor: (r) => <span className="font-mono text-xs text-grc-400">v{r.version}</span> },
    { header: 'Review Cycle', accessor: (r) => <span className="font-mono text-xs text-grc-300">{r.review_cycle_value ? `${r.review_cycle_value} ${r.review_cycle_unit}${r.review_cycle_value === 1 ? '' : 's'}` : `${r.renewal_duration_months} months`}</span> },
    {
      header: 'Review Due Date (End Date)',
      accessor: (r) => (
        <span className="font-mono text-xs text-white">
          {r.end_date ? new Date(r.end_date).toLocaleDateString() : 'Not set'}
        </span>
      ),
      sortable: true
    },
    {
      header: '3-Month Forecast Status',
      accessor: (r) => <StatusBadge status={r.status} size="sm" />,
      sortable: true
    },
    {
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              viewDocument(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-brand-600/30 text-brand-300 text-xs flex items-center gap-1 border border-grc-700"
            title={r.repository_web_url ? 'Open repository document' : 'Preview document'}
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenEditDoc(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-amber-600/30 text-amber-300 text-xs flex items-center gap-1 border border-grc-700"
            title="Edit Document"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteDocument(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-rose-600/30 text-rose-300 text-xs flex items-center gap-1 border border-grc-700"
            title="Delete Document"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleOpenDocDetail(r);
            }}
            className="p-1.5 rounded bg-grc-800 hover:bg-grc-700 text-grc-300 text-xs border border-grc-700"
            title="View Details & Relationships"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      {/* Top Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Total Documents"
          value={stats.total}
          subtitle="Policies, procedures & standards"
          icon={FileText}
          variant="brand"
          onClick={() => setStatusFilter('all')}
        />
        <MetricCard
          title="Active & Up-To-Date"
          value={stats.active}
          subtitle="Review cycle in good standing"
          icon={CheckCircle2}
          variant="success"
          onClick={() => setStatusFilter('active')}
        />
        <MetricCard
          title="Due for Review Soon"
          value={stats.due_soon}
          subtitle="Forecasted within 3 months (90d)"
          icon={Clock}
          variant="warning"
          onClick={() => setStatusFilter('due_soon')}
        />
        <MetricCard
          title="Review Overdue"
          value={stats.overdue}
          subtitle="Past annual renewal deadline"
          icon={AlertCircle}
          variant="danger"
          onClick={() => setStatusFilter('overdue')}
        />
      </div>

      {/* Header Actions & Quick Filter Buttons */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-grc-400 uppercase tracking-wider flex items-center gap-1 mr-1">
            <Filter className="w-3.5 h-3.5" /> Forecast:
          </span>
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              statusFilter === 'all'
                ? 'bg-brand-600 text-white shadow-sm'
                : 'bg-grc-800 text-grc-400 hover:text-white'
            }`}
          >
            All Lifecycle ({stats.total})
          </button>
          <button
            onClick={() => setStatusFilter('due_soon')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              statusFilter === 'due_soon'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-grc-800 text-amber-400 hover:text-white'
            }`}
          >
            Due Soon ({stats.due_soon})
          </button>
          <button
            onClick={() => setStatusFilter('overdue')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              statusFilter === 'overdue'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-grc-800 text-rose-400 hover:text-white'
            }`}
          >
            Overdue ({stats.overdue})
          </button>
          <button
            onClick={() => setStatusFilter('active')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              statusFilter === 'active'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-grc-800 text-emerald-400 hover:text-white'
            }`}
          >
            Active ({stats.active})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button onClick={syncOneDriveFiles} disabled={isRepositorySyncing || isRepositoryUploading} className="onedrive-sync-button px-3 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 disabled:opacity-50 text-grc-100 text-xs font-semibold flex items-center gap-1.5 border border-grc-700">
            <RefreshCw className={`w-4 h-4 ${isRepositorySyncing ? 'animate-spin' : ''}`} /> {isRepositorySyncing ? 'Syncing...' : 'Sync OneDrive'}
          </button>
          <button
            onClick={() => uploadInputRef.current?.click()}
            disabled={isRepositoryUploading || isRepositorySyncing}
            className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-brand-600/25 transition-all"
          >
            <Upload className="w-4 h-4" /> {isRepositoryUploading ? 'Uploading...' : 'Upload Document'}
          </button>
        </div>
      </div>

      <input ref={uploadInputRef} type="file" className="hidden" onChange={handleRepositoryUpload} />
      {uploadStatus && <div className={`document-repository-status p-3 border text-xs ${uploadStatus.includes('requires review') || uploadStatus.includes('exists') || uploadStatus.includes('could not') || uploadStatus.includes('not configured') ? 'bg-amber-500/10 border-amber-500/30 text-amber-200' : 'bg-brand-600/10 border-brand-500/30 text-brand-100'}`}>{uploadStatus}</div>}

      {/* Main Document Register Table */}
      <DataTable
        columns={docColumns}
        data={documents}
        searchPlaceholder="Search documents by number, title, department, owner..."
        searchKeys={['document_number', 'title', 'department', 'owner_name', 'content_summary']}
        filterComponent={
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            aria-label="Filter documents by type"
            className="min-w-36 px-3 py-2 bg-grc-800/80 border border-grc-700 rounded-xl text-sm text-white focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
          >
            <option value="all">All types</option>
            <option value="policy">Policy</option>
            <option value="procedure">Procedure</option>
            <option value="standard">Standard</option>
            <option value="playbook">Playbook</option>
            <option value="guideline">Guideline</option>
            <option value="unclassified">Unclassified</option>
          </select>
        }
        onRowClick={handleOpenDocDetail}
      />

      {/* Document Detail & Relationship Modal */}
      {selectedDoc && (
        <Modal
          isOpen={!!selectedDoc}
          onClose={() => setSelectedDoc(null)}
          title={`Document: ${selectedDoc.document_number} - ${selectedDoc.title}`}
          subtitle={`Department: ${selectedDoc.department} • Owner: ${selectedDoc.owner_name} • Version: v${selectedDoc.version}`}
          maxWidth="4xl"
          footer={
            <div className="flex items-center justify-between w-full">
              <span className="text-xs text-grc-400 font-mono">
                Review Due Date: {selectedDoc.end_date ? new Date(selectedDoc.end_date).toLocaleDateString() : 'Not set'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const doc = selectedDoc;
                    handleOpenEditDoc(doc);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Edit className="w-3.5 h-3.5" /> Edit Document
                </button>
                <button
                  onClick={() => {
                    const doc = selectedDoc;
                    handleDeleteDocument(doc);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
                <button
                  onClick={() => {
                    const doc = selectedDoc;
                    setSelectedDoc(null);
                    setPreviewDoc(doc);
                  }}
                  className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" /> Read / Preview Document
                </button>
                <button
                  onClick={() => setSelectedDoc(null)}
                  className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-6 text-sm">
            {/* Metadata Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Document Type</span>
                <StatusBadge status={selectedDoc.document_type} size="sm" />
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Lifecycle Status</span>
                <StatusBadge status={selectedDoc.status} size="sm" />
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Renewal Frequency</span>
                <span className="font-semibold text-white font-mono">{selectedDoc.review_cycle_value ? `${selectedDoc.review_cycle_value} ${selectedDoc.review_cycle_unit}${selectedDoc.review_cycle_value === 1 ? '' : 's'}` : `${selectedDoc.renewal_duration_months} Months`}</span>
              </div>
              <div className="p-3 rounded-xl bg-grc-800/60 border border-grc-700/60">
                <span className="text-grc-400 block mb-1">Attached Binary</span>
                <span className="font-mono text-grc-300 truncate block">{selectedDoc.file_name || 'In-line Text Only'}</span>
              </div>
            </div>

            {selectedDoc.storage_provider === 'onedrive' && selectedDoc.repository_web_url && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-brand-600/10 border border-brand-500/30 text-xs">
                <div><span className="font-semibold text-brand-200">OneDrive-backed document</span><div className="text-grc-300 mt-0.5">Repository metadata is linked to this document record.</div></div>
                <a href={selectedDoc.repository_web_url} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-semibold inline-flex items-center gap-1"><ExternalLink className="w-3.5 h-3.5" /> Open in OneDrive</a>
              </div>
            )}

            {/* Content Summary */}
            {selectedDoc.content_summary && (
              <div className="p-4 rounded-xl bg-grc-950 border border-grc-800 space-y-1">
                <span className="text-xs font-bold text-grc-300 uppercase tracking-wider block">Content Summary & Scope</span>
                <p className="text-xs text-grc-200 leading-relaxed">{selectedDoc.content_summary}</p>
              </div>
            )}

            {/* Relational Mapping 1: Linked Compliance Requirements */}
            <div className="space-y-3 pt-2 border-t border-grc-700/80">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-emerald-400" />
                Linked Compliance Framework Requirements ({selectedDoc.linked_requirements?.length || 0})
              </h4>

              {(!selectedDoc.linked_requirements || selectedDoc.linked_requirements.length === 0) ? (
                <div className="p-4 rounded-xl bg-grc-800/40 border border-grc-700/50 text-xs text-grc-400 text-center">
                  This document is not currently mapped to any framework requirements.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDoc.linked_requirements.map((req: any) => (
                    <div key={req.id} className="p-3 rounded-xl bg-grc-800/60 border border-grc-700 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-mono font-bold text-brand-400">{req.framework_code} {req.clause_number}:</span>{' '}
                        <span className="font-semibold text-white">{req.clause_title}</span>
                        {req.relevant_section && <div className="text-grc-400 text-[11px] mt-0.5">{req.relevant_section}</div>}
                      </div>
                      <StatusBadge status={req.compliance_status || 'not_assessed'} size="sm" />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Relational Mapping 2: Originating Governance Policy Drafts */}
            {selectedDoc.governance_drafts && selectedDoc.governance_drafts.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-grc-700/80">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-400" />
                  Originating Governance Policy Drafts
                </h4>
                <div className="space-y-2">
                  {selectedDoc.governance_drafts.map((draft: any) => (
                    <div key={draft.id} className="p-3 rounded-xl bg-grc-800/60 border border-grc-700 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-white">{draft.title}</span>
                        <div className="text-grc-400 text-[11px]">Author: {draft.author_name} (v{draft.version})</div>
                      </div>
                      <StatusBadge status={draft.status} size="sm" />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* File & Text Preview Modal */}
      {previewDoc && (() => {
        const ext = (previewDoc.file_name || '').split('.').pop()?.toLowerCase() || '';
        const isPdf = ext === 'pdf';
        const apiBase = '/api/documents';
        const hasFile = !!previewDoc.file_path;
        return (
          <FilePreviewModal
            isOpen={!!previewDoc}
            onClose={() => setPreviewDoc(null)}
            title={previewDoc.title}
            documentNumber={previewDoc.document_number}
            fileName={previewDoc.file_name || undefined}
            previewHtml={(previewDoc as any).preview_html || undefined}
            contentText={previewDoc.file_content_text || undefined}
            isPdf={isPdf}
            previewApiUrl={hasFile ? `${apiBase}/${previewDoc.id}/preview` : undefined}
            downloadUrl={hasFile ? `${apiBase}/${previewDoc.id}/download` : undefined}
          />
        );
      })()}

      {/* Upload New Document Modal */}
      <Modal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        title="Upload & Register Organizational Document"
        subtitle="Track policies, procedures, and standards with 3-month forecast alerts"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateDocument} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{formError}</span>
            </div>
          )}
          {lifecycleNotice && (
            <div className="p-3 rounded-xl bg-brand-600/10 border border-brand-500/30 text-brand-100 text-xs">
              {lifecycleNotice}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1 text-xs">Document Number (Auto-Generated)</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly={!form.document_number}
                  value={form.document_number || (nextDocLoading ? 'Generating…' : nextDocNumber)}
                  onChange={(e) => setForm({ ...form, document_number: e.target.value })}
                  placeholder={nextDocLoading ? 'Generating…' : nextDocNumber || 'Auto'}
                  className="flex-1 p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-brand-300 font-mono text-sm"
                />
                {form.document_number && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, document_number: '' })}
                    className="text-xs text-grc-400 hover:text-white px-2 py-1 rounded bg-grc-700"
                    title="Reset to auto-generated"
                  >Auto</button>
                )}
              </div>
              <p className="text-xs text-grc-500 mt-0.5">Leave blank to use auto-generated number</p>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1 text-xs">Document Type</label>
              <select
                value={form.document_type}
                onChange={(e) => setForm({ ...form, document_type: e.target.value as any })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-semibold"
              >
                <option value="policy">Policy</option>
                <option value="standard">Standard</option>
                <option value="procedure">Procedure</option>
                <option value="playbook">Playbook</option>
                <option value="guideline">Guideline</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Document Title</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Enterprise Cryptographic & Key Management Standard"
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Department</label>
              <input
                type="text"
                required
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Owner Name</label>
              <input
                type="text"
                required
                value={form.owner_name}
                onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Effective Start Date</label>
              <input
                type="date"
                required
                value={form.start_date}
                onChange={(e) => updateFormLifecycle({ start_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Review Cycle</label>
              <input
                type="number"
                min={1}
                required
                value={form.review_cycle_value ?? ''}
                onChange={(e) => updateFormLifecycle({ review_cycle_value: e.target.value ? parseInt(e.target.value, 10) : null })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white text-center font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Unit</label>
              <select value={form.review_cycle_unit} onChange={(e) => updateFormLifecycle({ review_cycle_unit: e.target.value as ReviewCycleUnit })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white">
                <option value="year">Years</option>
                <option value="month">Months</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Next Review Date</label>
              <input type="date" required value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
            </div>
          </div>

          {form.review_cycle_text && <p className="text-xs text-grc-400">Detected review wording: {form.review_cycle_text}</p>}

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Content Summary</label>
            <textarea
              rows={2}
              value={form.content_summary}
              onChange={(e) => setForm({ ...form, content_summary: e.target.value })}
              placeholder="High-level description of objectives, CIA requirements, and enforcement..."
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Document Body (Markdown / Text Preview)</label>
            <textarea
              rows={4}
              value={form.file_content_text}
              onChange={(e) => setForm({ ...form, file_content_text: e.target.value })}
              placeholder="# Policy Title\n\n1. Purpose\n2. Scope\n3. Mandatory Controls..."
              className="w-full p-2.5 bg-grc-950 border border-grc-700 rounded-xl text-xs font-mono text-grc-200"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Attach PDF / Word File (Optional)</label>
            <input
              type="file"
              onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })}
              className="w-full p-2 bg-grc-800 border border-grc-700 rounded-xl text-grc-300 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsUploadModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
            >
              {isSubmitting ? 'Registering...' : 'Register Document'}
            </button>
          </div>
        </form>
      </Modal>


      {/* Edit Document Modal */}
      <Modal
        isOpen={isEditModalOpen && !!editingDoc}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingDoc(null);
        }}
        title={`Edit Document: ${editingDoc?.document_number || ''}`}
        subtitle="Update metadata, renewal cycles, review dates, or attach an updated binary"
        maxWidth="2xl"
      >
        <form onSubmit={handleUpdateDocument} className="space-y-4 text-xs">
          {editFormError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{editFormError}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Document Number</label>
              <input
                type="text"
                required
                value={editForm.document_number}
                onChange={(e) => setEditForm({ ...editForm, document_number: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Document Type</label>
              <select
                value={editForm.document_type}
                onChange={(e) => setEditForm({ ...editForm, document_type: e.target.value as any })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-semibold"
              >
                <option value="policy">Policy</option>
                <option value="standard">Standard</option>
                <option value="procedure">Procedure</option>
                <option value="playbook">Playbook</option>
                <option value="guideline">Guideline</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block font-semibold text-grc-300 uppercase mb-1">Document Title</label>
              <input
                type="text"
                required
                value={editForm.title}
                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Version</label>
              <input
                type="text"
                required
                value={editForm.version}
                onChange={(e) => setEditForm({ ...editForm, version: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Department</label>
              <input
                type="text"
                required
                value={editForm.department}
                onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Owner Name</label>
              <input
                type="text"
                required
                value={editForm.owner_name}
                onChange={(e) => setEditForm({ ...editForm, owner_name: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Effective Start Date</label>
              <input
                type="date"
                required
                value={editForm.start_date}
                onChange={(e) => updateEditFormLifecycle({ start_date: e.target.value })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Review Cycle</label>
              <input
                type="number"
                min={1}
                required
                value={editForm.review_cycle_value ?? ''}
                onChange={(e) => updateEditFormLifecycle({ review_cycle_value: e.target.value ? parseInt(e.target.value, 10) : null })}
                className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white text-center font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Unit</label>
              <select value={editForm.review_cycle_unit} onChange={(e) => updateEditFormLifecycle({ review_cycle_unit: e.target.value as ReviewCycleUnit })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white">
                <option value="year">Years</option>
                <option value="month">Months</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-grc-300 uppercase mb-1">Next Review Date</label>
              <input type="date" required value={editForm.end_date} onChange={(e) => setEditForm({ ...editForm, end_date: e.target.value })} className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white" />
            </div>
          </div>

          {editForm.review_cycle_text && <p className="text-xs text-grc-400">Detected review wording: {editForm.review_cycle_text}</p>}

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Content Summary</label>
            <textarea
              rows={2}
              value={editForm.content_summary}
              onChange={(e) => setEditForm({ ...editForm, content_summary: e.target.value })}
              className="w-full p-2.5 bg-grc-800 border border-grc-700 rounded-xl text-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">Document Body (Markdown / Text Preview)</label>
            <textarea
              rows={4}
              value={editForm.file_content_text}
              onChange={(e) => setEditForm({ ...editForm, file_content_text: e.target.value })}
              className="w-full p-2.5 bg-grc-950 border border-grc-700 rounded-xl text-xs font-mono text-grc-200"
            />
          </div>

          <div>
            <label className="block font-semibold text-grc-300 uppercase mb-1">
              Replace Attached File (Optional {editingDoc?.file_name ? `• Current: ${editingDoc.file_name}` : ''})
            </label>
            <input
              type="file"
              onChange={(e) => setEditForm({ ...editForm, file: e.target.files?.[0] || null })}
              className="w-full p-2 bg-grc-800 border border-grc-700 rounded-xl text-grc-300 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsEditModalOpen(false);
                setEditingDoc(null);
              }}
              className="px-4 py-2 rounded-xl bg-grc-800 text-grc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
            >
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
