// Client-safe status mapping: confirmed uploads are not pending uploads.
export function sslStorageState(row: Record<string, unknown>, slot: string): string {
  const file = row["file_" + slot] as { status?: string; objectKey?: string } | undefined;
  if (file?.status === "Uploaded to S3" && file.objectKey) return "Stored";
  if (file?.status === "Upload failed") return "Upload failed";
  if (file) return "Unverified";
  const manual = String(row[slot] || "Unverified");
  return manual === "Stored" ? "Stored (manual)" : manual;
}
