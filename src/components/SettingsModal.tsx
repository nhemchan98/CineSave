import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { downloadDir, join } from '@tauri-apps/api/path';
import {
  Bookmark,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  History,
  Info,
  Keyboard,
  MessageSquare,
  Palette,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type AccentTheme,
  type CardSize,
  type DiscordPrefs,
  type UiPrefs,
} from '../types';
import { getShortcutRows, TRANSLATIONS } from '../i18n';

type SettingsTab = 'general' | 'appearance' | 'history' | 'discord' | 'about';

interface SettingsModalProps {
  currentPath: string;
  offlineCount: number;
  offlineBytes: number;
  historyCount: number;
  watchlistCount: number;
  apiStatus: 'checking' | 'online' | 'offline';
  maxConcurrent: number;
  playbackRate: number;
  appVersion: string;
  checkingUpdate: boolean;
  updateNote: string;
  uiPrefs: UiPrefs;
  discordPrefs: DiscordPrefs;
  langOptions: ReadonlyArray<{ label: string; code: string }>;
  onChangeUiPrefs: (patch: Partial<UiPrefs>) => void;
  onChangeDiscordPrefs: (patch: Partial<DiscordPrefs>) => void;
  onChangeMaxConcurrent: (n: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onClearHistory: () => void;
  onClearWatchlist: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<{ ok: boolean; text: string }>;
  onCheckUpdate: () => void;
  onClose: () => void;
  onSaved: (newPath: string) => void;
  onOpenFolder: () => void;
}

const ACCENT_OPTIONS: ReadonlyArray<{ id: AccentTheme; label: string; hex: string }> = [
  { id: 'crimson', label: 'Crimson', hex: '#e50914' },
  { id: 'ocean', label: 'Ocean', hex: '#38bdf8' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
];

const CARD_SIZES: ReadonlyArray<{ id: CardSize; label: string }> = [
  { id: 'compact', label: 'Compact' },
  { id: 'standard', label: 'Standard' },
  { id: 'large', label: 'Large' },
];

function formatSize(bytes: number): string {
  if (!bytes) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export function SettingsModal({
  currentPath,
  offlineCount,
  offlineBytes,
  historyCount,
  watchlistCount,
  apiStatus,
  maxConcurrent,
  playbackRate,
  appVersion,
  checkingUpdate,
  updateNote,
  uiPrefs,
  discordPrefs,
  langOptions,
  onChangeUiPrefs,
  onChangeDiscordPrefs,
  onChangeMaxConcurrent,
  onChangePlaybackRate,
  onClearHistory,
  onClearWatchlist,
  onExportBackup,
  onImportBackup,
  onCheckUpdate,
  onClose,
  onSaved,
  onOpenFolder,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [draftPath, setDraftPath] = useState(currentPath);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [confirmClearWatchlist, setConfirmClearWatchlist] = useState(false);
  const [backupMsg, setBackupMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [discordMsg, setDiscordMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [testingDiscord, setTestingDiscord] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const t = TRANSLATIONS[uiPrefs.uiLang];
  const shortcuts = getShortcutRows(t);

  useEffect(() => {
    setDraftPath(currentPath);
  }, [currentPath]);

  useEffect(() => {
    if (!confirmClearHistory) return;
    const t = window.setTimeout(() => setConfirmClearHistory(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmClearHistory]);

  useEffect(() => {
    if (!confirmClearWatchlist) return;
    const t = window.setTimeout(() => setConfirmClearWatchlist(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmClearWatchlist]);

  async function handleBrowse() {
    setMessage(null);
    try {
      const picked = await invoke<string | null>('pick_download_location', { save: true });
      if (picked) {
        setDraftPath(picked);
        onSaved(picked);
        setMessage({ kind: 'ok', text: 'Download folder saved.' });
      }
    } catch (err) {
      setMessage({ kind: 'err', text: String(err) });
    }
  }

  async function handleResetDefault() {
    setMessage(null);
    try {
      const base = await downloadDir();
      const def = await join(base, 'Film Download');
      setDraftPath(def);
    } catch (err) {
      setMessage({ kind: 'err', text: String(err) });
    }
  }

  async function handleSave() {
    const trimmed = draftPath.trim();
    if (!trimmed) {
      setMessage({ kind: 'err', text: 'Please enter or browse a folder path.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const saved = await invoke<string>('set_download_location', { path: trimmed });
      setDraftPath(saved);
      onSaved(saved);
      setMessage({ kind: 'ok', text: 'Download folder saved.' });
    } catch (err) {
      setMessage({ kind: 'err', text: String(err) });
    } finally {
      setSaving(false);
    }
  }

  const navItems: ReadonlyArray<{
    id: SettingsTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'general', label: t.tabGeneral, icon: <SlidersHorizontal size={16} /> },
    { id: 'appearance', label: t.tabAppearance, icon: <Palette size={16} /> },
    { id: 'history', label: t.tabHistory, icon: <History size={16} /> },
    { id: 'discord', label: t.tabDiscord, icon: <MessageSquare size={16} /> },
    { id: 'about', label: t.tabAbout, icon: <Info size={16} /> },
  ];

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="settings-shell" onClick={(e) => e.stopPropagation()}>
        <aside className="settings-sidebar">
          <div className="settings-profile">
            <img src="/logo.png" alt="Film Download" className="settings-app-logo" />
            <div className="settings-profile-text">
              <strong>Film Download</strong>
              <span>Desktop · v{appVersion}</span>
            </div>
          </div>

          <nav className="settings-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`settings-nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <span className="settings-nav-icon">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="settings-sidebar-foot">
            <div className="settings-lang-block">
              <div className="settings-lang-label">
                <Globe size={13} />
                <span>{t.defaultRegion}</span>
              </div>
              <select
                className="settings-lang-select"
                value={uiPrefs.defaultLang}
                onChange={(e) => onChangeUiPrefs({ defaultLang: e.target.value })}
              >
                {langOptions.map((lf) => (
                  <option key={lf.code || 'all'} value={lf.code}>
                    {lf.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </aside>

        <section className="settings-panel">
          <div className="settings-close-anchor">
            <button
              type="button"
              className="settings-close-btn"
              onClick={onClose}
              aria-label="Close settings"
            >
              <X size={16} />
            </button>
          </div>

          {activeTab === 'general' && (
            <div className="settings-tab-body">
              <div className="settings-tab-head">
                <h2>{t.tabGeneral}</h2>
                <p>{t.generalSub}</p>
              </div>

              <div className="settings-group-card">
                <div className="settings-stat-row">
                  <div className="settings-stat-pill">
                    <HardDrive size={14} className="accent-icon" />
                    <span>
                      {offlineCount} {t.filesSavedOffline} ·{' '}
                      <strong>{formatSize(offlineBytes)}</strong>
                    </span>
                  </div>
                  <div className={`settings-status-pill ${apiStatus}`}>
                    <span className="status-dot" />
                    <span>
                      {apiStatus === 'online'
                        ? t.catalogOnline
                        : apiStatus === 'offline'
                        ? t.catalogOffline
                        : t.checking}
                    </span>
                  </div>
                </div>
              </div>

              <div className="settings-group-card">
                <div className="settings-label-row">
                  <label className="settings-label" htmlFor="download-path-input">
                    {t.downloadFolder}
                  </label>
                  <button
                    type="button"
                    className="settings-link-btn"
                    onClick={handleResetDefault}
                  >
                    <RotateCcw size={12} />
                    <span>{t.resetDefault}</span>
                  </button>
                </div>
                <p className="settings-desc">{t.downloadFolderDesc}</p>

                <div className="settings-input-wrap">
                  <FolderOpen size={16} className="accent-icon" />
                  <input
                    id="download-path-input"
                    type="text"
                    value={draftPath}
                    onChange={(e) => {
                      setDraftPath(e.target.value);
                      setMessage(null);
                    }}
                    placeholder="C:\Users\...\Downloads\Film Download"
                  />
                  <button
                    type="button"
                    className="settings-inline-browse"
                    onClick={handleBrowse}
                  >
                    {t.browse}
                  </button>
                </div>

                <div className="settings-btn-row">
                  <button
                    type="button"
                    className="settings-save-btn"
                    onClick={handleSave}
                    disabled={saving || draftPath.trim() === currentPath.trim()}
                  >
                    <CheckCircle2 size={16} />
                    <span>{saving ? t.saving : t.savePath}</span>
                  </button>
                  <button
                    type="button"
                    className="settings-explorer-btn"
                    onClick={onOpenFolder}
                  >
                    <ExternalLink size={16} />
                    <span>{t.openFolder}</span>
                  </button>
                </div>

                {message && (
                  <div className={`settings-msg ${message.kind === 'ok' ? 'ok' : 'err'}`}>
                    {message.text}
                  </div>
                )}
              </div>

              <div className="settings-group-card">
                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.maxConcurrent}</strong>
                    <span>{t.maxConcurrentDesc}</span>
                  </div>
                  <div className="dl-seg">
                    {[1, 2, 3].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`dl-seg-btn ${maxConcurrent === n ? 'active' : ''}`}
                        onClick={() => onChangeMaxConcurrent(n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-row-sep" />

                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.defaultSpeed}</strong>
                    <span>{t.defaultSpeedDesc}</span>
                  </div>
                  <div className="dl-seg">
                    {[1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        className={`dl-seg-btn ${playbackRate === rate ? 'active' : ''}`}
                        onClick={() => onChangePlaybackRate(rate)}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-row-sep" />

                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.appUpdates}</strong>
                    <span>{t.installedVersion} v{appVersion}</span>
                  </div>
                  <button
                    type="button"
                    className="settings-update-btn"
                    disabled={checkingUpdate}
                    onClick={onCheckUpdate}
                  >
                    <RefreshCw size={13} className={checkingUpdate ? 'spin' : ''} />
                    <span>{updateNote || (checkingUpdate ? t.checkingBtn : t.checkUpdates)}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'appearance' && (
            <div className="settings-tab-body">
              <div className="settings-tab-head">
                <h2>{t.tabAppearance}</h2>
                <p>{t.appearanceSub}</p>
              </div>

              <div className="settings-group-card">
                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.uiLanguage}</strong>
                    <span>{t.uiLanguageDesc}</span>
                  </div>
                  <div className="dl-seg">
                    <button
                      type="button"
                      className={`dl-seg-btn ${uiPrefs.uiLang === 'en' ? 'active' : ''}`}
                      onClick={() => onChangeUiPrefs({ uiLang: 'en' })}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      className={`dl-seg-btn ${uiPrefs.uiLang === 'km' ? 'active' : ''}`}
                      onClick={() => onChangeUiPrefs({ uiLang: 'km' })}
                    >
                      ខ្មែរ
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-group-card">
                <div className="settings-pref-text">
                  <strong>{t.accentColor}</strong>
                  <span>{t.accentColorDesc}</span>
                </div>
                <div className="accent-swatch-row">
                  {ACCENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`accent-swatch ${uiPrefs.accent === opt.id ? 'active' : ''}`}
                      onClick={() => onChangeUiPrefs({ accent: opt.id })}
                    >
                      <span
                        className="accent-swatch-dot"
                        style={{ background: opt.hex }}
                      />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-group-card">
                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.posterCardSize}</strong>
                    <span>{t.posterCardSizeDesc}</span>
                  </div>
                  <div className="dl-seg">
                    {CARD_SIZES.map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        className={`dl-seg-btn ${uiPrefs.cardSize === sz.id ? 'active' : ''}`}
                        onClick={() => onChangeUiPrefs({ cardSize: sz.id })}
                      >
                        {sz.id === 'compact' ? t.compact : sz.id === 'large' ? t.large : t.standard}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-row-sep" />

                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.dockStyle}</strong>
                    <span>{t.dockStyleDesc}</span>
                  </div>
                  <div className="dl-seg">
                    <button
                      type="button"
                      className={`dl-seg-btn ${!uiPrefs.dockLabels ? 'active' : ''}`}
                      onClick={() => onChangeUiPrefs({ dockLabels: false })}
                    >
                      {t.iconsOnly}
                    </button>
                    <button
                      type="button"
                      className={`dl-seg-btn ${uiPrefs.dockLabels ? 'active' : ''}`}
                      onClick={() => onChangeUiPrefs({ dockLabels: true })}
                    >
                      {t.withLabels}
                    </button>
                  </div>
                </div>

                <div className="settings-row-sep" />

                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.heroAutoPlay}</strong>
                    <span>{t.heroAutoPlayDesc}</span>
                  </div>
                  <div className="dl-seg">
                    <button
                      type="button"
                      className={`dl-seg-btn ${uiPrefs.heroAutoPlay ? 'active' : ''}`}
                      onClick={() => onChangeUiPrefs({ heroAutoPlay: true })}
                    >
                      {t.on}
                    </button>
                    <button
                      type="button"
                      className={`dl-seg-btn ${!uiPrefs.heroAutoPlay ? 'active' : ''}`}
                      onClick={() => onChangeUiPrefs({ heroAutoPlay: false })}
                    >
                      {t.off}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div className="settings-tab-body">
              <div className="settings-tab-head">
                <h2>{t.tabHistory}</h2>
                <p>{t.historySub}</p>
              </div>

              <div className="settings-group-card">
                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong className="settings-inline-title">
                      <History size={15} className="accent-icon" />
                      {t.watchHistory}
                    </strong>
                    <span>{historyCount} {t.available}</span>
                  </div>
                  <button
                    type="button"
                    className={`settings-danger-btn ${confirmClearHistory ? 'confirming' : ''}`}
                    disabled={historyCount === 0}
                    onClick={() => {
                      if (!confirmClearHistory) {
                        setConfirmClearHistory(true);
                        return;
                      }
                      onClearHistory();
                      setConfirmClearHistory(false);
                    }}
                  >
                    <Trash2 size={14} />
                    <span>{confirmClearHistory ? t.clickConfirm : t.clearHistoryBtn}</span>
                  </button>
                </div>

                <div className="settings-row-sep" />

                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong className="settings-inline-title">
                      <Bookmark size={15} className="accent-icon" />
                      {t.savedWatchlist}
                    </strong>
                    <span>{watchlistCount} {t.available}</span>
                  </div>
                  <button
                    type="button"
                    className={`settings-danger-btn ${confirmClearWatchlist ? 'confirming' : ''}`}
                    disabled={watchlistCount === 0}
                    onClick={() => {
                      if (!confirmClearWatchlist) {
                        setConfirmClearWatchlist(true);
                        return;
                      }
                      onClearWatchlist();
                      setConfirmClearWatchlist(false);
                    }}
                  >
                    <Trash2 size={14} />
                    <span>{confirmClearWatchlist ? t.clickConfirm : t.clearWatchlistBtn}</span>
                  </button>
                </div>
              </div>

              <div className="settings-group-card">
                <div className="settings-pref-text">
                  <strong>{t.backupRestore}</strong>
                  <span>{t.backupRestoreDesc}</span>
                </div>
                <div className="settings-backup-btns">
                  <button
                    type="button"
                    className="settings-sec-btn"
                    onClick={() => {
                      onExportBackup();
                      setBackupMsg({ kind: 'ok', text: 'Backup file downloaded.' });
                    }}
                  >
                    <Download size={15} />
                    <span>{t.exportBackup}</span>
                  </button>
                  <button
                    type="button"
                    className="settings-sec-btn"
                    onClick={() => importInputRef.current?.click()}
                  >
                    <Upload size={15} />
                    <span>{t.importBackup}</span>
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const res = await onImportBackup(file);
                      setBackupMsg({ kind: res.ok ? 'ok' : 'err', text: res.text });
                    }}
                  />
                </div>
                {backupMsg && (
                  <div className={`settings-msg ${backupMsg.kind === 'ok' ? 'ok' : 'err'}`}>
                    {backupMsg.text}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'discord' && (
            <div className="settings-tab-body">
              <div className="settings-tab-head">
                <h2>{t.tabDiscord}</h2>
                <p>{t.discordSub}</p>
              </div>

              <div className="settings-group-card">
                <div className="settings-pref-row">
                  <div className="settings-pref-text">
                    <strong>{t.enableRpc}</strong>
                    <span>{t.enableRpcDesc}</span>
                  </div>
                  <div className="dl-seg">
                    <button
                      type="button"
                      className={`dl-seg-btn ${discordPrefs.enabled ? 'active' : ''}`}
                      onClick={() => onChangeDiscordPrefs({ enabled: true })}
                    >
                      {t.on}
                    </button>
                    <button
                      type="button"
                      className={`dl-seg-btn ${!discordPrefs.enabled ? 'active' : ''}`}
                      onClick={() => {
                        onChangeDiscordPrefs({ enabled: false });
                        setDiscordMsg(null);
                      }}
                    >
                      {t.off}
                    </button>
                  </div>
                </div>

                <div className="settings-row-sep" />

                <div className="settings-pref-text">
                  <label className="settings-label" htmlFor="discord-client-id">
                    {t.discordClientId}
                  </label>
                  <span>{t.discordClientIdHint}</span>
                </div>

                <div className="settings-input-wrap">
                  <MessageSquare size={15} className="accent-icon" />
                  <input
                    id="discord-client-id"
                    type="text"
                    value={discordPrefs.clientId}
                    onChange={(e) => {
                      onChangeDiscordPrefs({ clientId: e.target.value });
                      setDiscordMsg(null);
                    }}
                    placeholder="e.g. 1234567890123456789"
                  />
                </div>

                <div className="settings-backup-btns">
                  <button
                    type="button"
                    className="settings-sec-btn"
                    disabled={testingDiscord || !discordPrefs.clientId.trim()}
                    onClick={async () => {
                      setTestingDiscord(true);
                      setDiscordMsg(null);
                      try {
                        const msg = await invoke<string>('set_discord_rpc', {
                          clientId: discordPrefs.clientId.trim(),
                          details: 'Film Download',
                          statusText: 'Browsing catalog',
                        });
                        setDiscordMsg({ kind: 'ok', text: msg });
                      } catch (err) {
                        setDiscordMsg({ kind: 'err', text: String(err) });
                      } finally {
                        setTestingDiscord(false);
                      }
                    }}
                  >
                    <span>{testingDiscord ? t.connecting : t.testConnection}</span>
                  </button>
                  <button
                    type="button"
                    className="settings-sec-btn"
                    onClick={() => {
                      invoke('clear_discord_rpc').catch(() => {});
                      setDiscordMsg({ kind: 'ok', text: 'Presence cleared.' });
                    }}
                  >
                    <span>{t.clearPresence}</span>
                  </button>
                </div>

                {discordMsg && (
                  <div className={`settings-msg ${discordMsg.kind === 'ok' ? 'ok' : 'err'}`}>
                    {discordMsg.text}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'about' && (
            <div className="settings-tab-body settings-about">
              <div className="settings-tab-head">
                <h2>{t.tabAbout}</h2>
              </div>

              <div className="settings-about-hero">
                <h3>Film Download</h3>
                <p>{t.aboutSub}</p>
                <span className="settings-version-tag">Version {appVersion}</span>
              </div>

              <div className="settings-group-card">
                <h4 className="settings-subhead">{t.whyTitle}</h4>
                <p className="settings-about-copy">
                  Browse, watch, and save movies, TV series, documentaries, and anime into one
                  clean desktop interface — with local watch history, downloaded playback, and zero
                  account sign-up required.
                </p>
              </div>

              <div className="settings-group-card">
                <h4 className="settings-subhead">{t.features}</h4>
                <ul className="settings-feature-list">
                  <li>Catalog of movies, TV shows, documentaries & anime powered by TMDB</li>
                  <li>Web Player & Direct/Downloaded video player with custom controls</li>
                  <li>Background download queue with live speed, ETA & series subfolders</li>
                  <li>Continue Watching, Watchlist & personalized Recommendations</li>
                  <li>Browse by 18 genres and multi-region languages (EN, KO, JA, ZH, TH, KM)</li>
                  <li>Paste external 1tube.org, vidy.st, meowtv.ru, or TMDB watch links directly in Search</li>
                  <li>Auto-update checks via GitHub Releases</li>
                  <li>Customizable language, accent theme, poster grid density & floating dock</li>
                </ul>
              </div>

              <div className="settings-group-card">
                <h4 className="settings-subhead settings-inline-title">
                  <Keyboard size={15} className="accent-icon" />
                  <span>{t.keyboardShortcuts}</span>
                </h4>
                <div className="shortcuts-grid">
                  {shortcuts.map((sc) => (
                    <div key={sc.label} className="shortcut-row">
                      <span>{sc.label}</span>
                      <div className="shortcut-keys">
                        {sc.keys.map((k) => (
                          <kbd key={k} className="kbd-chip">
                            {k}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="settings-about-foot">
                <button
                  type="button"
                  className="settings-update-btn"
                  disabled={checkingUpdate}
                  onClick={onCheckUpdate}
                >
                  <RefreshCw size={13} className={checkingUpdate ? 'spin' : ''} />
                  <span>{updateNote || (checkingUpdate ? t.checkingBtn : t.checkForUpdates)}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
