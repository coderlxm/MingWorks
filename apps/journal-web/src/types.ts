export type JournalVisibility = 'private' | 'protected' | 'public';
export type JournalPublicationStatus = 'draft' | 'published';
export type JournalChannel = 'life' | 'article' | 'interest';
export type JournalPlainChannel = Exclude<JournalChannel, 'article'>;
export type JournalHolidayId = 'new-year' | 'spring' | 'qingming' | 'labor' | 'dragon-boat' | 'mid-autumn' | 'national-day';
export type AssetView = 'waterfall' | 'table';

export type ChannelTags = Record<JournalChannel, string[]>;

export interface PublicChannelTag {
  tag: string;
  count: number;
  pinned: boolean;
}

export interface PublicChannelTagsResponse {
  channel: JournalChannel;
  tags: PublicChannelTag[];
}

export type JournalSourceKind = 'telegram' | 'web';
export type JournalBodyFormat = 'plain' | 'rich';
export type JournalAssetSourceKind = 'telegram' | 'web' | 'drive';
export type JournalAssetRole = 'attachment' | 'cover' | 'inline';

export interface JournalDriveVideoFolder {
  id: string;
  name: string;
}

export interface JournalDriveVideoItem {
  driveFileId: string;
  name: string;
  folderId: string;
  folderName: string | null;
  mimeType: 'video/mp4' | 'video/webm';
  byteSize: number;
  modifiedTime: string;
  width: number | null;
  height: number | null;
  durationMillis: number | null;
  md5Checksum: string;
  linkedEntryCount: number;
}

export interface JournalDriveVideoCatalog {
  folders: JournalDriveVideoFolder[];
  videos: JournalDriveVideoItem[];
  fetchedAt: string;
}

export interface JournalWebEntryUploadSessionAsset {
  sourceKind: 'web' | 'drive';
  kind: string;
  originalName: string | null;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  duration: number | null;
}

export type PendingPublisherMedia =
  | { id: string; kind: 'local'; file: File }
  | { id: string; kind: 'drive'; video: JournalDriveVideoItem };

export interface JournalRichNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JournalRichNode[];
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  text?: string;
}

export interface JournalRichDocument {
  type: 'doc';
  content: JournalRichNode[];
}

export interface JournalAsset {
  id: number;
  sourceKind: JournalAssetSourceKind;
  role: JournalAssetRole;
  kind: string;
  url: string;
  previewUrl: string | null;
  posterUrl: string | null;
  originalName: string | null;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  duration: number | null;
}

export interface JournalEntry {
  id: number;
  publicId: string;
  sourceKind: JournalSourceKind;
  contentType: string;
  title: string | null;
  bodyFormat: JournalBodyFormat;
  richBody: JournalRichDocument | null;
  contentText: string;
  channel: JournalChannel;
  visibility: JournalVisibility;
  publicationStatus: JournalPublicationStatus;
  tags: string[];
  pinned: boolean;
  aiGenerated: boolean;
  structuredContent: Record<string, unknown> | null;
  sourceCreatedAt: string;
  capturedAt: string;
  updatedAt: string;
  assets: JournalAsset[];
  interactions: JournalInteractionSummary;
}

export interface JournalInteractionSummary {
  reactionCount: number;
  commentCount: number;
  viewerReacted: boolean;
}

export type JournalAdminCommentStatus = 'published' | 'hidden';

export interface JournalPublicComment {
  id: number;
  parentId: number | null;
  authorName: string;
  authorRole: 'visitor' | 'owner';
  contentHtml: string;
  createdAt: string;
  updatedAt: string;
  replies: JournalPublicComment[];
}

export interface JournalAdminComment extends JournalPublicComment {
  status: JournalAdminCommentStatus;
}

export interface JournalPublicInteractionsResponse {
  summary: JournalInteractionSummary;
  comments: JournalPublicComment[];
}

export interface JournalAdminInteractionsResponse {
  summary: JournalInteractionSummary;
  comments: JournalAdminComment[];
}

export interface JournalReactionResponse {
  reactionCount: number;
  viewerReacted: boolean;
}

export interface JournalVisitorCommentResponse {
  comment: JournalPublicComment;
  summary: JournalInteractionSummary;
}

export interface JournalAdminCommentMutationResponse {
  entryId: number;
  comment: JournalAdminComment;
  summary: JournalInteractionSummary;
}

export interface JournalAdminCommentDeletionResponse {
  entryId: number;
  summary: JournalInteractionSummary;
}

export interface ProtectedJournalEntryPreview {
  kind: 'protected';
  publicId: string;
  channel: JournalChannel;
  entryType: 'record' | 'article';
  sourceCreatedAt: string;
}

export interface JournalDiscoveryEntrySummary {
  kind: 'entry';
  publicId: string;
  title: string | null;
  excerpt: string;
  channel: JournalChannel;
  entryType: 'record' | 'article';
  contentType: string;
  tags: string[];
  visibility: 'public' | 'protected';
  sourceCreatedAt: string;
}

export interface JournalDiscoverySearchResponse {
  entries: JournalDiscoveryEntrySummary[];
  nextCursor: string | null;
}

export interface JournalDiscoveryArchiveOverview {
  years: Array<{
    year: number;
    months: Array<{
      month: number;
      count: number;
    }>;
  }>;
}

export interface JournalDiscoveryArchiveMonthResponse {
  entries: Array<JournalDiscoveryEntrySummary | ProtectedJournalEntryPreview>;
  nextCursor: string | null;
}

export type JournalDiscoveryListItem = JournalDiscoveryArchiveMonthResponse['entries'][number];

export type PublicJournalFeedItem = JournalEntry | ProtectedJournalEntryPreview;
export type PublicJournalEntryResponse = JournalEntry | ProtectedJournalEntryPreview;

export function isProtectedJournalEntry(
  entry: PublicJournalFeedItem,
): entry is ProtectedJournalEntryPreview {
  return 'kind' in entry && entry.kind === 'protected';
}

export interface JournalFeed {
  entries: JournalEntry[];
  nextCursor: string | null;
}

export interface PublicJournalFeed {
  entries: PublicJournalFeedItem[];
  nextCursor: string | null;
}

export interface JournalPage {
  entries: JournalEntry[];
  page: number;
  pageSize: number;
  total: number;
}

export interface OnThisDayResponse {
  entries: JournalEntry[];
}

export interface JournalDeletionResult {
  deletedEntryCount: number;
  deletedAssetCount: number;
}

export interface JournalApiError {
  error: string;
}

export type SiteContactKind = 'telegram' | 'email' | 'wechat' | 'github' | 'website';

export interface SiteContactItem {
  kind: SiteContactKind;
  label: string;
  value: string;
  url: string | null;
  enabled: boolean;
}

export interface SiteProfile {
  holiday: JournalHolidayId | null;
  bio: string;
  avatarUrl: string;
  weatherEnabled: boolean;
  channelTags: ChannelTags;
  aboutIntro: string;
  contactItems: SiteContactItem[];
  resume: JournalResumeSummary | null;
  updatedAt: string;
}

export type JournalResumeFormat = 'markdown' | 'pdf';
export type JournalResumeAccessMode = 'private' | 'protected' | 'temporary' | 'public';

export interface JournalResumeSummary {
  format: JournalResumeFormat;
  originalName: string;
  updatedAt: string;
  viewUrl: '/resume';
  accessMode: 'protected' | 'public';
}

export interface JournalResumePreviewPage {
  pageNumber: number;
  width: number;
  height: number;
  lightUrl: string;
  darkUrl: string;
}

export type JournalPublicResume =
  | { kind: 'locked'; accessMode: 'protected' }
  | {
      kind: 'resume';
      format: 'markdown';
      accessMode: JournalResumeAccessMode;
      originalName: string;
      updatedAt: string;
      renderedHtml: string;
      downloadUrl: string;
    }
  | {
      kind: 'resume';
      format: 'pdf';
      accessMode: JournalResumeAccessMode;
      originalName: string;
      updatedAt: string;
      contentUrl: string;
      downloadUrl: string;
      previewPages: JournalResumePreviewPage[];
    };

export interface JournalAdminResumeSummary {
  format: JournalResumeFormat;
  originalName: string;
  updatedAt: string;
  accessMode: JournalResumeAccessMode;
  temporaryShare: { createdAt: string; expiresAt: string } | null;
}

export type JournalResumeAccessInput =
  | { accessMode: 'private' }
  | { accessMode: 'protected'; password: string }
  | { accessMode: 'temporary'; expiresAt: string }
  | { accessMode: 'public' };

export interface JournalResumeAccessUpdateResponse {
  summary: JournalAdminResumeSummary;
  shareUrl: string | null;
}

export interface AdminContributionLink {
  url?: string;
  expiresAt: string | null;
  createdAt: string;
}

export type ContributionLinkLifetime = 'temporary' | 'permanent';

export interface AdminContributionAsset {
  id: number;
  kind: 'photo' | 'video';
  url: string;
  previewUrl: string;
  sourceName: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  duration: number | null;
  sortOrder: number;
}

export interface AdminContributionSummary {
  publicId: string;
  senderName: string;
  contentText: string;
  submittedAt: string;
  photoCount: number;
  videoCount: number;
  assets: AdminContributionAsset[];
}

export interface AdminContributionDetail {
  publicId: string;
  senderName: string;
  contentText: string;
  submittedAt: string;
  assets: AdminContributionAsset[];
}

export interface AdminContributionListResponse {
  contributions: AdminContributionSummary[];
  pendingCount: number;
}

export interface FeedFilters {
  visibility: 'all' | JournalVisibility;
  query: string;
  tag: string;
  contentType: string;
  from: string;
  to: string;
}

export interface JournalArticleAssetResponse {
  id: number;
  role: JournalAssetRole;
  kind: string;
  url: string;
  originalName: string | null;
  mimeType: string | null;
  byteSize: number | null;
}

export const emptyFeedFilters = (): FeedFilters => ({
  visibility: 'all',
  query: '',
  tag: '',
  contentType: '',
  from: '',
  to: '',
});

export function tagsInputToString(tags: string[]): string {
  return tags.join(', ');
}

export function parseTagsInput(value: string): string[] {
  return [...new Set(
    value
      .split(/[,\n]/)
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0 && tag.length <= 32),
  )].slice(0, 20);
}

export type AiMessageRole = 'user' | 'assistant';
export type AiMessageStatus = 'pending' | 'completed' | 'failed';

export interface AiSource {
  entryId: number;
  publicId: string;
  title: string | null;
  sourceCreatedAt: string;
  updatedAt: string;
  excerpt: string;
  readComplete: boolean;
  deleted: boolean;
}

export interface AiMessage {
  id: number;
  sessionId: number;
  position: number;
  role: AiMessageRole;
  content: string;
  sources: AiSource[];
  status: AiMessageStatus;
  error: string | null;
  articleId: number | null;
  articleTitle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiSessionSummary {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiSessionDetail {
  session: AiSessionSummary;
  messages: AiMessage[];
}

export interface AiSendMessageResponse {
  userMessage: AiMessage;
  assistantMessage: AiMessage;
}

export interface AiSaveArticleResponse {
  article: JournalEntry;
}

export type AiStreamPhase = 'searching' | 'reading' | 'organizing';
export type AiStreamRoundKind = 'tool' | 'answer';

export type AiStreamEvent =
  | {
      type: 'started';
      sessionId: number;
      userMessage: AiMessage;
      assistantMessage: AiMessage;
    }
  | {
      type: 'round-start';
      messageId: number;
      round: number;
    }
  | {
      type: 'text-delta';
      messageId: number;
      round: number;
      delta: string;
    }
  | {
      type: 'round-end';
      messageId: number;
      round: number;
      kind: AiStreamRoundKind;
    }
  | {
      type: 'phase';
      messageId: number;
      phase: AiStreamPhase;
      count: number | null;
    }
  | {
      type: 'completed';
      message: AiMessage;
      finalRound: number;
    }
  | {
      type: 'interrupted';
      messageId: number;
      reason: string;
      content: string;
    };

export interface AiStreamRound {
  round: number;
  kind: 'pending' | AiStreamRoundKind;
  text: string;
}

export interface AiStreamPhaseState {
  phase: AiStreamPhase;
  count: number | null;
}
