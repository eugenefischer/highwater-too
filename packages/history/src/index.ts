/**
 * @highwater/history: Per-document git writing history (milestone M7).
 * Must not import "vscode" (see spec, Code layout).
 */
export const PACKAGE_NAME = "@highwater/history";
export { git, gitBytes, GitError } from "./git.ts";
export { commitMessage, computerName, FILE_TRAILER, FORM_TRAILER, RENAMED_FILE_TRAILER, TITLE_TRAILER, formOf, History, ID_TRAILER, isForm, textHash, readme, moveHistory, LABEL_MAX, REPO_NAME, wordCount, type CommitInfo, type DocumentFiles, type FileRename, type Form, type SaveMeta, type IndexEntry, type SaveKind, type CopyCandidate, type HistoryOptions, type Recognition, type WorkInfo } from "./history.ts";
export { addDeletion, addLabels, addSave, laterLabel, liveLabels, mergeMain, readCatalog, slugOf, withTitle, type CatalogEntry, type CatalogInfo, type DeletedEntry, type MainFiles, type SaveLabel, type SaveLabels } from "./catalog.ts";
export { defaultHistoryFolder, syncedFolder } from "./location.ts";
export { failureKind, Mirror, parseRemote, type FailureKind, type PullResult, type PushResult, type RemoteInfo, type Removed } from "./mirror.ts";
