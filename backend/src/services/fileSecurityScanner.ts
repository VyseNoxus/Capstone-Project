export interface FileSecurityScanner {
  scan(filePath: string): Promise<void>;
}

class NoOpScanner implements FileSecurityScanner {
  async scan(_filePath: string): Promise<void> {
    // No malware scanner is configured for this development prototype.
  }
}

export const fileSecurityScanner: FileSecurityScanner = new NoOpScanner();
