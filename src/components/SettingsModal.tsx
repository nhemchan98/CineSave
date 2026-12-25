import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { downloadDir, join } from '@tauri-apps/api/path';
import {
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  HardDrive,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';

interface SettingsModalProps {
  currentPath: string;
  offlineCount: number;
  offlineBytes: number;
  apiStatus: 'checking' | 'online' | 'offline';
  maxConcurrent: number;
  playbackRate: number;
  appVersion: string;
  checkingUpdate: boolean;
  updateNote: string;
  onChangeMaxConcurrent: (n: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onCheckUpdate: () => void;
  onClose: () => void;
  onSaved: (newPath: string) => void;
  onOpenFolder: () => void;
}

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
  apiStatus,
  maxConcurrent,
  playbackRate,
  appVersion,
  checkingUpdate,
  updateNote,
  onChangeMaxConcurrent,
  onChangePlaybackRate,
  onCheckUpdate,
  onClose,
  onSaved,
  onOpenFolder,
}: SettingsModalProps) {
  const [draftPath, setDraftPath] = useState(currentPath);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDraftPath(currentPath);
  }, [currentPath]);

  async function handleBrowse() {
    setMessage(null);
    try {
      const picked = await invoke<string | null>('pick_download_location', { save: false });
      if (picked) {
        setDraftPath(picked);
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

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="settings-card" onClick={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <div className="settings-title-wrap">
            <SlidersHorizontal size={18} className="accent-icon" />
            <h2>Settings</h2>
          </div>
          <button className="dialog-close-btn" onClick={onClose} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <div className="settings-stat-row">
          <div className="settings-stat-pill">
            <HardDrive size={14} className="accent-icon" />
            <span>
              {offlineCount} {offlineCount === 1 ? 'file' : 'files'} saved offline ·{' '}
              <strong>{formatSize(offlineBytes)}</strong>
            </span>
          </div>
          <div className={`settings-status-pill ${apiStatus}`}>
            <span className="status-dot" />
            <span>
              {apiStatus === 'online'
                ? 'Catalog Online'
                : apiStatus === 'offline'
                ? 'Catalog Offline'
                : 'Checking...'}
            </span>
          </div>
        </div>

        <div className="settings-label-row">
          <label className="settings-label" htmlFor="download-path-input">
            Download Folder
          </label>
          <button className="settings-link-btn" onClick={handleResetDefault}>
            <RotateCcw size={12} />
            <span>Reset Default</span>
          </button>
        </div>
        <p className="settings-desc">
          Series automatically create subfolders by title inside this folder.
        </p>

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
          <button className="settings-inline-browse" onClick={handleBrowse}>
            Browse...
          </button>
        </div>

        <div className="settings-btn-row">
          <button
            className="settings-save-btn"
            onClick={handleSave}
            disabled={saving}
          >
            <CheckCircle2 size={16} />
            <span>{saving ? 'Saving...' : 'Save Path'}</span>
          </button>
          <button className="settings-explorer-btn" onClick={onOpenFolder}>
            <ExternalLink size={16} />
            <span>Open in Explorer</span>
          </button>
        </div>

        {message && (
          <div className={`settings-msg ${message.kind === 'ok' ? 'ok' : 'err'}`}>
            {message.text}
          </div>
        )}

        <div className="settings-divider" />

        <div className="settings-pref-row">
          <div className="settings-pref-text">
            <strong>Max Simultaneous Downloads</strong>
            <span>Number of videos downloading at the same time</span>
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

        <div className="settings-pref-row">
          <div className="settings-pref-text">
            <strong>Default Playback Speed</strong>
            <span>Applied automatically to direct & offline videos</span>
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

        <div className="settings-pref-row">
          <div className="settings-pref-text">
            <strong>App Updates</strong>
            <span>Installed version v{appVersion}</span>
          </div>
          <button
            className="settings-update-btn"
            disabled={checkingUpdate}
            onClick={onCheckUpdate}
          >
            <RefreshCw size={13} className={checkingUpdate ? 'spin' : ''} />
            <span>{updateNote || (checkingUpdate ? 'Checking...' : 'Check Updates')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
