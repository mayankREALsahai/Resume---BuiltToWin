export const APP_NAME = 'resumesBuiltToWin';
export const APP_TAGLINE = 'Why Build when you can chill pill';
export const SCHEMA_VERSION = 1;

export const STORAGE_KEY = 'resumesBuiltToWin_state_v1';
export const TAB_SYNC_KEY = 'resumesBuiltToWin_tab_ping';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_UNPACKED_ZIP_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_PDF_PAGES = 10;
export const MAX_UNDO_STEPS = 100;

export const LINK_PRESETS = [
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'github', label: 'GitHub' },
  { id: 'leetcode', label: 'LeetCode' },
  { id: 'custom', label: 'Custom' }
];

export const PAPER_SIZES = {
  A4: { widthPt: 595.28, heightPt: 841.89, widthTwips: 11906, heightTwips: 16838, label: 'A4' },
  LETTER: { widthPt: 612, heightPt: 792, widthTwips: 12240, heightTwips: 15840, label: 'Letter' }
};

export const EMBED_MARKER_START = 'RESUMESBUILTTOWIN_JSON_START:';
export const EMBED_MARKER_END = ':RESUMESBUILTTOWIN_JSON_END';

export const WEAK_OPENERS = [
  'responsible for',
  'worked on',
  'helped with',
  'assisted with',
  'duties included',
  'tasked with',
  'involved in',
  'participated in'
];

export const SUMMARY_CLICHES = [
  'team player',
  'hardworking',
  'hard-working',
  'results-driven',
  'results driven',
  'detail-oriented',
  'detail oriented',
  'go-getter',
  'self-starter',
  'synergy',
  'think outside the box',
  'passionate professional'
];
