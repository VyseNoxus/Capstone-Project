export function extractDocumentVersion(fileName: string, extractedText?: string): string | null {
  const source = `${fileName}\n${extractedText || ''}`;
  const revision = source.match(/\b(?:rev(?:ision)?)[\s._-]*0*(\d+(?:\.\d+)?)\b/i);
  if (revision) {
    const [major, minor] = revision[1].split('.');
    return minor ? `${Number(major)}.${Number(minor)}` : `${Number(major)}.0`;
  }

  const version = source.match(/\bv\s*(\d+)(?:\.(\d+))?\b/i);
  if (version) return `${Number(version[1])}.${Number(version[2] || 0)}`;

  return null;
}
