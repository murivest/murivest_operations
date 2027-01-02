export const ACCOUNTING_FOLDER_ROOT = "08_FINANCE_AND_ACCOUNTING";

export function accountingFolderPath(folder: string): string {
  return `${ACCOUNTING_FOLDER_ROOT}/${folder}`;
}
