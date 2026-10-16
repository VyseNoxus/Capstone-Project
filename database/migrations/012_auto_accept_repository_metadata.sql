UPDATE documents
SET metadata_status = 'auto_detected', updated_at = CURRENT_TIMESTAMP
WHERE storage_provider = 'onedrive'
  AND metadata_status = 'review_required';