import fs from 'node:fs';
import sharp from 'sharp';
import { getCurrentJournalHolidayId } from '../calendar/countdown.js';
import type {
  JournalChannelTags,
  JournalSiteContactItem,
  JournalSiteProfile,
} from '../shared/journalProtocol.js';
import {
  journalSiteContactItemsSchema,
  journalSiteProfileAboutIntroSchema,
  journalSiteProfileBioSchema,
} from '../shared/journalProtocol.js';
import type { JournalRepository, JournalSiteProfileMetadata } from './data/repository.js';
import type { JournalResumeService } from './resume/resumeService.js';

export const maxSiteProfileAvatarBytes = 5 * 1024 * 1024;

const initialBio = '姚黄魏紫开次第，不觉成恨俱零凋';
const allowedAvatarMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const allowedAvatarFormats = new Set(['jpeg', 'png', 'webp']);

export interface JournalSiteProfileAvatarUpload {
  buffer: Buffer;
  mimeType: string;
}

export class JournalSiteProfileInputError extends Error {
  readonly statusCode = 400;
}

export class JournalSiteProfileService {
  private cachedMetadata: JournalSiteProfileMetadata | null = null;

  constructor(
    private readonly repository: JournalRepository,
    private readonly resumeService: JournalResumeService,
  ) {}

  async initialize(initialAvatarPath: string): Promise<void> {
    this.cachedMetadata = this.repository.getSiteProfileMetadataOrNull();
    if (this.cachedMetadata) return;
    const source = await fs.promises.readFile(initialAvatarPath);
    const avatarWebp = await this.processAvatar(source);
    this.repository.initializeSiteProfile(initialBio, avatarWebp, new Date().toISOString());
    this.cachedMetadata = this.getRequiredProfile();
  }

  getProfile(): JournalSiteProfile {
    return this.toPublicProfile(this.getRequiredProfile());
  }

  getAvatarWebp(): Buffer {
    const avatarWebp = this.repository.getSiteAvatarWebpOrNull();
    if (avatarWebp === null) throw new Error('Journal site profile was not initialized.');
    return avatarWebp;
  }

  async update(input: {
    bio: string;
    avatar: JournalSiteProfileAvatarUpload | null;
    weatherEnabled: boolean;
    channelTags: JournalChannelTags;
    aboutIntro: string;
    contactItems: JournalSiteContactItem[];
  }): Promise<JournalSiteProfile> {
    const bio = journalSiteProfileBioSchema.parse(input.bio);
    const aboutIntro = journalSiteProfileAboutIntroSchema.parse(input.aboutIntro);
    const contactItems = journalSiteContactItemsSchema.parse(input.contactItems);
    const avatarWebp = input.avatar === null
      ? null
      : await this.processAvatarUpload(input.avatar);
    this.repository.updateSiteProfile({
      bio,
      avatarWebp,
      weatherEnabled: input.weatherEnabled,
      channelTags: input.channelTags,
      aboutIntro,
      contactItems,
      updatedAt: new Date().toISOString(),
    });
    this.cachedMetadata = null;
    this.cachedMetadata = this.getRequiredProfile();
    return this.toPublicProfile(this.cachedMetadata);
  }

  private async processAvatarUpload(input: JournalSiteProfileAvatarUpload): Promise<Buffer> {
    if (!allowedAvatarMimeTypes.has(input.mimeType)) {
      throw new JournalSiteProfileInputError(
        'Avatar must use the JPEG, PNG, or WebP MIME type.',
      );
    }
    if (input.buffer.byteLength > maxSiteProfileAvatarBytes) {
      throw new JournalSiteProfileInputError('Avatar exceeds the 5 MB upload limit.');
    }
    return await this.processAvatar(input.buffer);
  }

  private async processAvatar(source: Buffer): Promise<Buffer> {
    try {
      const image = sharp(source, { animated: false });
      const metadata = await image.metadata();
      if (!metadata.format || !allowedAvatarFormats.has(metadata.format)) {
        throw new JournalSiteProfileInputError(
          'Avatar must be a readable JPEG, PNG, or WebP image.',
        );
      }
      return await image
        .autoOrient()
        .resize(512, 512, { fit: 'cover', position: 'center' })
        .webp()
        .toBuffer();
    } catch (error) {
      if (error instanceof JournalSiteProfileInputError) throw error;
      throw new JournalSiteProfileInputError(
        'Avatar must be a readable JPEG, PNG, or WebP image.',
        { cause: error },
      );
    }
  }

  private getRequiredProfile(): JournalSiteProfileMetadata {
    const profile = this.cachedMetadata ?? this.repository.getSiteProfileMetadataOrNull();
    if (!profile) throw new Error('Journal site profile was not initialized.');
    this.cachedMetadata = profile;
    return profile;
  }

  private toPublicProfile(profile: JournalSiteProfileMetadata): JournalSiteProfile {
    return {
      bio: profile.bio,
      avatarUrl: `/api/site-profile/avatar?v=${profile.avatarRevision}`,
      weatherEnabled: profile.weatherEnabled,
      holiday: getCurrentJournalHolidayId(),
      channelTags: profile.channelTags,
      aboutIntro: profile.aboutIntro,
      contactItems: profile.contactItems,
      resume: this.resumeService.publicSummary(),
      updatedAt: profile.updatedAt,
    };
  }
}
