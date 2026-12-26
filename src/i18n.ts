import type { UiLang } from './types';

export interface Translations {
  // Dock & Navigation
  home: string;
  movies: string;
  series: string;
  docs: string;
  documentary: string;
  anime: string;
  history: string;
  watchlist: string;
  saved: string;
  offline: string;
  offlineLibrary: string;
  settings: string;
  activeDownloads: string;
  savedFiles: string;
  all: string;
  sortLargest: string;
  sortSmallest: string;
  showInExplorer: string;
  confirmBtn: string;
  refresh: string;
  emptyDownloads: string;
  watchHistoryEmpty: string;
  watchlistEmpty: string;
  savedForLater: string;
  episodes: string;
  deleteFile: string;
  deleteFolder: string;

  // Topbar & Dropdowns
  searchPlaceholder: string;
  searchFilterLibrary: string;
  searchFilterHistory: string;
  searchFilterWatchlist: string;
  searchTitle: string;
  browseCollections: string;
  topRated: string;
  comingSoon: string;
  topSeries: string;
  downloads: string;
  openFolder: string;
  changeFolder: string;
  cancelAll: string;
  clear: string;
  retryAll: string;
  retry: string;
  noActiveDownloads: string;
  savedOfflineSuffix: string;
  queuedWaiting: string;
  starting: string;
  savedToLibrary: string;

  // Hero
  featured: string;
  play: string;
  movie: string;
  addWatchlist: string;
  removeWatchlist: string;
  moreDetails: string;

  // Rows & Browse
  continueWatching: string;
  becauseYouWatched: string;
  seeAll: string;
  loadingTrending: string;
  fetchingFeatured: string;
  loadingCollection: string;
  backHome: string;
  available: string;
  sortDefault: string;
  sortRating: string;
  sortYear: string;
  sortTitle: string;
  allRegions: string;
  clearHistory: string;
  watchHistory: string;
  resume: string;
  watchedPct: string;

  // Settings
  tabGeneral: string;
  tabAppearance: string;
  tabHistory: string;
  tabDiscord: string;
  tabAbout: string;
  defaultRegion: string;
  generalSub: string;
  appearanceSub: string;
  historySub: string;
  discordSub: string;
  aboutSub: string;
  catalogOnline: string;
  catalogOffline: string;
  checking: string;
  filesSavedOffline: string;
  downloadFolder: string;
  downloadFolderDesc: string;
  resetDefault: string;
  browse: string;
  savePath: string;
  saving: string;
  maxConcurrent: string;
  maxConcurrentDesc: string;
  defaultSpeed: string;
  defaultSpeedDesc: string;
  appUpdates: string;
  checkUpdates: string;
  checkingBtn: string;
  installedVersion: string;
  uiLanguage: string;
  uiLanguageDesc: string;
  accentColor: string;
  accentColorDesc: string;
  posterCardSize: string;
  posterCardSizeDesc: string;
  compact: string;
  standard: string;
  large: string;
  dockStyle: string;
  dockStyleDesc: string;
  iconsOnly: string;
  withLabels: string;
  heroAutoPlay: string;
  heroAutoPlayDesc: string;
  on: string;
  off: string;
  savedWatchlist: string;
  clearHistoryBtn: string;
  clearWatchlistBtn: string;
  clickConfirm: string;
  backupRestore: string;
  backupRestoreDesc: string;
  exportBackup: string;
  importBackup: string;
  enableRpc: string;
  enableRpcDesc: string;
  discordClientId: string;
  discordClientIdHint: string;
  testConnection: string;
  connecting: string;
  clearPresence: string;
  whyTitle: string;
  features: string;
  keyboardShortcuts: string;
  checkForUpdates: string;

  // Shortcuts
  scFocusSearch: string;
  scQuickSearch: string;
  scPlayPause: string;
  scFullscreen: string;
  scMute: string;
  scSeek: string;
  scClose: string;
  scShortcuts: string;
}

export const TRANSLATIONS: Record<UiLang, Translations> = {
  en: {
    home: 'Home',
    movies: 'Movies',
    series: 'Series',
    docs: 'Docs',
    documentary: 'Documentary',
    anime: 'Anime',
    history: 'History',
    watchlist: 'Watchlist',
    saved: 'Saved',
    offline: 'Downloads',
    offlineLibrary: 'Downloads',
    settings: 'Settings',
    activeDownloads: 'Active Queue',
    savedFiles: 'Downloaded',
    all: 'All',
    sortLargest: 'Largest First',
    sortSmallest: 'Smallest First',
    showInExplorer: 'Show in Explorer',
    confirmBtn: 'Confirm?',
    refresh: 'Refresh',
    emptyDownloads: 'No downloads yet. Click the download icon on any title to download it.',
    watchHistoryEmpty: 'No watch history yet. Play any title to track your progress here.',
    watchlistEmpty: 'Your watchlist is empty. Click the bookmark icon on any title to save it here.',
    savedForLater: 'Saved for later',
    episodes: 'episodes',
    deleteFile: 'Delete file',
    deleteFolder: 'Delete Folder',

    searchPlaceholder: 'Search or paste link...',
    searchFilterLibrary: 'Filter library...',
    searchFilterHistory: 'Filter history...',
    searchFilterWatchlist: 'Filter watchlist...',
    searchTitle: 'Search titles or paste link (/)',
    browseCollections: 'Browse & Collections',
    topRated: 'Top Rated',
    comingSoon: 'Coming Soon',
    topSeries: 'Top Series',
    downloads: 'Downloads',
    openFolder: 'Open Folder',
    changeFolder: 'Change Folder',
    cancelAll: 'Cancel All',
    clear: 'Clear',
    retryAll: 'Retry All',
    retry: 'Retry',
    noActiveDownloads: 'No active downloads',
    savedOfflineSuffix: 'downloaded',
    queuedWaiting: 'Queued (waiting slot)...',
    starting: 'Starting...',
    savedToLibrary: 'Saved to Downloads',

    featured: 'FEATURED',
    play: 'Play',
    movie: 'MOVIE',
    addWatchlist: 'Add to Watchlist',
    removeWatchlist: 'Remove from Watchlist',
    moreDetails: 'More details & trailer',

    continueWatching: 'Continue Watching',
    becauseYouWatched: 'Because You Watched',
    seeAll: 'See All',
    loadingTrending: 'Loading Trending...',
    fetchingFeatured: 'Fetching featured titles',
    loadingCollection: 'Loading Collection...',
    backHome: 'Back to Home',
    available: 'available',
    sortDefault: 'Sort: Default',
    sortRating: 'Top Rated',
    sortYear: 'Newest',
    sortTitle: 'A–Z',
    allRegions: 'All Regions',
    clearHistory: 'Clear History',
    watchHistory: 'Watch History',
    resume: 'Resume',
    watchedPct: 'watched',

    tabGeneral: 'General',
    tabAppearance: 'Appearance',
    tabHistory: 'Watch history',
    tabDiscord: 'Discord',
    tabAbout: 'About',
    defaultRegion: 'Default Region',
    generalSub: 'Downloads, storage, and playback defaults',
    appearanceSub: 'Language, accent colors, grid density, and navigation dock',
    historySub: 'All history and watchlist data is stored locally on this device',
    discordSub: 'Show the title you are watching on your Discord profile (optional)',
    aboutSub: 'A fast desktop movie, series & documentary app powered by TMDB.',
    catalogOnline: 'Catalog Online',
    catalogOffline: 'Catalog Disconnected',
    checking: 'Checking...',
    filesSavedOffline: 'downloaded files',
    downloadFolder: 'Download Folder',
    downloadFolderDesc: 'Series automatically create subfolders by title inside this folder.',
    resetDefault: 'Reset Default',
    browse: 'Browse...',
    savePath: 'Save Path',
    saving: 'Saving...',
    maxConcurrent: 'Max Simultaneous Downloads',
    maxConcurrentDesc: 'Number of videos downloading at the same time',
    defaultSpeed: 'Default Playback Speed',
    defaultSpeedDesc: 'Applied automatically to direct & downloaded videos',
    appUpdates: 'App Updates',
    checkUpdates: 'Check Updates',
    checkingBtn: 'Checking...',
    installedVersion: 'Installed version',
    uiLanguage: 'Interface Language',
    uiLanguageDesc: 'Switch app interface between English and Khmer',
    accentColor: 'Accent Color',
    accentColorDesc: 'Applied to highlights, active controls, and progress bars',
    posterCardSize: 'Poster Card Size',
    posterCardSizeDesc: 'Adjust grid density for Browse, Watchlist & Library',
    compact: 'Compact',
    standard: 'Standard',
    large: 'Large',
    dockStyle: 'Bottom Navigation Dock',
    dockStyleDesc: 'Show icon-only dock or include short labels',
    iconsOnly: 'Icons',
    withLabels: 'Labels',
    heroAutoPlay: 'Featured Hero Auto-Play',
    heroAutoPlayDesc: 'Automatically rotate featured titles every 7 seconds',
    on: 'On',
    off: 'Off',
    savedWatchlist: 'Saved Watchlist',
    clearHistoryBtn: 'Clear History',
    clearWatchlistBtn: 'Clear Watchlist',
    clickConfirm: 'Click to Confirm',
    backupRestore: 'Backup & Restore',
    backupRestoreDesc: 'Export or merge your Watchlist, Watch History, and UI preferences as JSON',
    exportBackup: 'Export Backup (.json)',
    importBackup: 'Import Backup (.json)',
    enableRpc: 'Enable Rich Presence',
    enableRpcDesc: 'Updates automatically while playing a movie or series',
    discordClientId: 'Discord Application Client ID',
    discordClientIdHint: 'Create a free app at discord.com/developers/applications and copy its Client ID.',
    testConnection: 'Test Connection',
    connecting: 'Connecting...',
    clearPresence: 'Clear Presence',
    whyTitle: 'Why Film Download?',
    features: 'Features',
    keyboardShortcuts: 'Keyboard Shortcuts',
    checkForUpdates: 'Check for Updates',

    scFocusSearch: 'Focus search bar',
    scQuickSearch: 'Quick search / paste link',
    scPlayPause: 'Play / Pause video',
    scFullscreen: 'Toggle fullscreen (Direct player)',
    scMute: 'Mute / Unmute audio',
    scSeek: 'Seek backward / forward 10s',
    scClose: 'Close modal, menu, or player',
    scShortcuts: 'Show keyboard shortcuts',
  },
  km: {
    home: 'ទំព័រដើម',
    movies: 'ភាពយន្ត',
    series: 'ស៊េរី',
    docs: 'ឯកសារ',
    documentary: 'ភាពយន្តឯកសារ',
    anime: 'Anime',
    history: 'ប្រវត្តិមើល',
    watchlist: 'រក្សាទុក',
    saved: 'រក្សាទុក',
    offline: 'ទាញយក',
    offlineLibrary: 'ទាញយក',
    settings: 'ការកំណត់',
    activeDownloads: 'កំពុងទាញយក / ជួរ',
    savedFiles: 'ឯកសារបានរក្សាទុក',
    all: 'ទាំងអស់',
    sortLargest: 'ធំជាងគេមុន',
    sortSmallest: 'តូចជាងគេមុន',
    showInExplorer: 'បង្ហាញក្នុង Explorer',
    confirmBtn: 'បញ្ជាក់?',
    refresh: 'ផ្ទុកឡើងវិញ',
    emptyDownloads: 'មិនទាន់មានឯកសារទាញយកទេ។ ចុចរូបទាញយកលើរឿងណាមួយដើម្បីទាញយក។',
    watchHistoryEmpty: 'មិនទាន់មានប្រវត្តិមើលទេ។ ចាក់រឿងណាមួយដើម្បីកត់ត្រាវឌ្ឍនភាពនៅទីនេះ។',
    watchlistEmpty: 'បញ្ជីរក្សាទុកទទេ។ ចុចរូប bookmark លើរឿងណាមួយដើម្បីរក្សាទុកនៅទីនេះ។',
    savedForLater: 'រក្សាទុកមើលពេលក្រោយ',
    episodes: 'ភាគ',
    deleteFile: 'លុបឯកសារ',
    deleteFolder: 'លុប Folder',

    searchPlaceholder: 'ស្វែងរក ឬ paste link...',
    searchFilterLibrary: 'ច្រោះបណ្ណាល័យ...',
    searchFilterHistory: 'ច្រោះប្រវត្តិមើល...',
    searchFilterWatchlist: 'ច្រោះបញ្ជីរក្សាទុក...',
    searchTitle: 'ស្វែងរករឿង ឬ paste link (/)',
    browseCollections: 'ប្រភេទ និង បណ្តុំរឿង',
    topRated: 'ពិន្ទុខ្ពស់',
    comingSoon: 'ចេញឆាប់ៗ',
    topSeries: 'ស៊េរីល្អបំផុត',
    downloads: 'ទាញយក',
    openFolder: 'បើក Folder',
    changeFolder: 'ប្តូរ Folder',
    cancelAll: 'បោះបង់ទាំងអស់',
    clear: 'សម្អាត',
    retryAll: 'សាកម្ដងទៀតទាំងអស់',
    retry: 'សាកម្ដងទៀត',
    noActiveDownloads: 'មិនមានការទាញយកកំពុងដំណើរការ',
    savedOfflineSuffix: 'បានទាញយក',
    queuedWaiting: 'កំពុងរង់ចាំជួរ...',
    starting: 'កំពុងចាប់ផ្ដើម...',
    savedToLibrary: 'បានរក្សាទុកក្នុង Downloads',

    featured: 'ពិសេស',
    play: 'ចាក់មើល',
    movie: 'ភាពយន្ត',
    addWatchlist: 'បន្ថែមទៅបញ្ជីរក្សាទុក',
    removeWatchlist: 'ដកចេញពីបញ្ជីរក្សាទុក',
    moreDetails: 'ព័ត៌មានលម្អិត និង Trailer',

    continueWatching: 'បន្តការទស្សនា',
    becauseYouWatched: 'ដោយសារអ្នកបានមើល',
    seeAll: 'មើលទាំងអស់',
    loadingTrending: 'កំពុងទាញយករឿងពេញនិយម...',
    fetchingFeatured: 'កំពុងទាញយករឿងពិសេស',
    loadingCollection: 'កំពុងទាញយកបណ្តុំរឿង...',
    backHome: 'ត្រឡប់ទំព័រដើម',
    available: 'មាន',
    sortDefault: 'តម្រៀប៖ ដើម',
    sortRating: 'ពិន្ទុខ្ពស់',
    sortYear: 'ថ្មីបំផុត',
    sortTitle: 'A–Z',
    allRegions: 'គ្រប់តំបន់',
    clearHistory: 'សម្អាតប្រវត្តិ',
    watchHistory: 'ប្រវត្តិមើល',
    resume: 'មើលបន្ត',
    watchedPct: 'បានមើល',

    tabGeneral: 'ទូទៅ',
    tabAppearance: 'រូបរាង',
    tabHistory: 'ប្រវត្តិមើល',
    tabDiscord: 'Discord',
    tabAbout: 'អំពីកម្មវិធី',
    defaultRegion: 'តំបន់លំនាំដើម',
    generalSub: 'ការទាញយក កន្លែងផ្ទុក និងការចាក់វីដេអូលំនាំដើម',
    appearanceSub: 'ភាសា ពណ៌ រូបរាងប័ណ្ណ និង navigation dock',
    historySub: 'ទិន្នន័យប្រវត្តិមើល និងបញ្ជីរក្សាទុកទាំងអស់ស្ថិតលើម៉ាស៊ីននេះ',
    discordSub: 'បង្ហាញឈ្មោះរឿងកំពុងមើលលើ Discord (ជាជម្រើស)',
    aboutSub: 'កម្មវិធីភាពយន្ត ស៊េរី និងឯកសារ លើ Desktop ប្រើទិន្នន័យ TMDB។',
    catalogOnline: 'Catalog ដំណើរការ',
    catalogOffline: 'Catalog ដាច់',
    checking: 'កំពុងពិនិត្យ...',
    filesSavedOffline: 'ឯកសារបានទាញយក',
    downloadFolder: 'ទីតាំងទាញយក (Folder)',
    downloadFolderDesc: 'ស៊េរីនឹងបង្កើត subfolder តាមឈ្មោះរឿងស្វ័យប្រវត្តិ។',
    resetDefault: 'ត្រឡប់លំនាំដើម',
    browse: 'ជ្រើស...',
    savePath: 'រក្សាទុកទីតាំង',
    saving: 'កំពុងរក្សាទុក...',
    maxConcurrent: 'ទាញយកព្រមគ្នាអតិបរមា',
    maxConcurrentDesc: 'ចំនួនវីដេអូទាញយកក្នុងពេលតែមួយ',
    defaultSpeed: 'ល្បឿនចាក់វីដេអូលំនាំដើម',
    defaultSpeedDesc: 'អនុវត្តស្វ័យប្រវត្តិលើ Direct & Downloaded player',
    appUpdates: 'អាប់ដេតកម្មវិធី',
    checkUpdates: 'ពិនិត្យអាប់ដេត',
    checkingBtn: 'កំពុងពិនិត្យ...',
    installedVersion: 'កំណែបច្ចុប្បន្ន',
    uiLanguage: 'ភាសាកម្មវិធី',
    uiLanguageDesc: 'ប្តូរភាសារវាង English និង ភាសាខ្មែរ',
    accentColor: 'ពណ៌ចម្បង (Accent)',
    accentColorDesc: 'ប្រើលើប៊ូតុងសកម្ម និងរបារវឌ្ឍនភាព',
    posterCardSize: 'ទំហំ Poster',
    posterCardSizeDesc: 'កែទំហំប័ណ្ណក្នុង Browse, Watchlist និង Library',
    compact: 'តូច',
    standard: 'មធ្យម',
    large: 'ធំ',
    dockStyle: 'Bottom Navigation Dock',
    dockStyleDesc: 'បង្ហាញតែរូប icon ឬមានអក្សរខ្លីៗ',
    iconsOnly: 'Icon',
    withLabels: 'មានអក្សរ',
    heroAutoPlay: 'ប្តូររឿង Hero ស្វ័យប្រវត្តិ',
    heroAutoPlayDesc: 'ប្តូររឿងពិសេសរៀងរាល់ 7 វិនាទី',
    on: 'បើក',
    off: 'បិទ',
    savedWatchlist: 'បញ្ជីរក្សាទុក',
    clearHistoryBtn: 'លុបប្រវត្តិមើល',
    clearWatchlistBtn: 'លុបបញ្ជីរក្សាទុក',
    clickConfirm: 'ចុចម្តងទៀតដើម្បីបញ្ជាក់',
    backupRestore: 'Backup & Restore',
    backupRestoreDesc: 'នាំចេញ ឬនាំចូល Watchlist, ប្រវត្តិមើល និងការកំណត់ជា JSON',
    exportBackup: 'នាំចេញ Backup (.json)',
    importBackup: 'នាំចូល Backup (.json)',
    enableRpc: 'បើក Discord Rich Presence',
    enableRpcDesc: 'អាប់ដេតស្វ័យប្រវត្តិពេលកំពុងចាក់ភាពយន្ត ឬស៊េរី',
    discordClientId: 'Discord Application Client ID',
    discordClientIdHint: 'បង្កើត app ឥតគិតថ្លៃនៅ discord.com/developers/applications ហើយ copy Client ID។',
    testConnection: 'សាកភ្ជាប់',
    connecting: 'កំពុងភ្ជាប់...',
    clearPresence: 'សម្អាតស្ថានភាព',
    whyTitle: 'ហេតុអ្វី Film Download?',
    features: 'មុខងារ',
    keyboardShortcuts: 'ផ្លូវកាត់ក្តារចុច',
    checkForUpdates: 'ពិនិត្យកំណែថ្មី',

    scFocusSearch: 'បើកប្រអប់ស្វែងរក',
    scQuickSearch: 'ស្វែងរករហ័ស / paste link',
    scPlayPause: 'ចាក់ / ផ្អាកវីដេអូ',
    scFullscreen: 'ពេញអេក្រង់ (Direct player)',
    scMute: 'បិទ / បើកសំឡេង',
    scSeek: 'ថយ / ទៅមុខ 10 វិនាទី',
    scClose: 'បិទ modal, menu ឬ player',
    scShortcuts: 'បង្ហាញផ្លូវកាត់ក្តារចុច',
  },
};

export function getShortcutRows(t: Translations): ReadonlyArray<{ keys: string[]; label: string }> {
  return [
    { keys: ['/'], label: t.scFocusSearch },
    { keys: ['Ctrl', 'K'], label: t.scQuickSearch },
    { keys: ['Space', 'K'], label: t.scPlayPause },
    { keys: ['F'], label: t.scFullscreen },
    { keys: ['M'], label: t.scMute },
    { keys: ['←', '→'], label: t.scSeek },
    { keys: ['Esc'], label: t.scClose },
    { keys: ['?'], label: t.scShortcuts },
  ];
}
