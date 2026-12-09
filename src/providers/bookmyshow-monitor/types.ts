export type BmsMethod = 'monitor_api' | 'feed' | 'manual' | 'disabled';

export type BmsConnectionStatus =
  | 'disabled'
  | 'configured'
  | 'connected'
  | 'blocked'
  | 'unauthorized'
  | 'error'
  | 'manual_only';

export type BmsCategoryRaw = {
  name?: string;
  priceDesc?: string;
  price?: string | number;
  curPrice?: string | number;
  status?: string;
  availStatus?: string;
  label?: string;
};

/** Flat show entry returned by BookMyShow-Monitor GET /api/v1/dataset */
export type BmsMonitorDatasetItem = {
  watch_id?: number;
  movie?: string;
  movieName?: string;
  event_code?: string;
  eventCode?: string;
  city?: string;
  district?: string;
  checked_at?: string;
  source_updated_at?: string;
  venue_code?: string;
  venueCode?: string;
  venue_name?: string;
  venueName?: string;
  theatre?: string;
  theatreName?: string;
  session_id?: string;
  sessionId?: string;
  date_code?: string;
  dateCode?: string;
  date?: string;
  showDate?: string;
  time?: string;
  showTime?: string;
  time_code?: string;
  screen_attr?: string;
  format?: string;
  screen?: string;
  language?: string;
  categories?: BmsCategoryRaw[];
  price?: number | string | null;
  available?: boolean;
  booking_url?: string;
  bookingUrl?: string;
  poster_url?: string;
  posterUrl?: string;
};

/** Response returned by BookMyShow-Monitor POST /api/v1/run-sync */
export type BmsMonitorRunSyncResponse = {
  status: 'open' | 'not_open' | 'blocked' | 'error';
  detail?: string;
  via?: string;
  movie_name?: string;
  language?: string;
  dates?: Array<{ date_code: string; status: string }>;
  shows?: BmsMonitorDatasetItem[];
  all_venues?: string[];
  formats?: string[];
  scanned?: string[];
  booking_url?: string;
  movie?: {
    title?: string;
    event_code?: string;
    city?: string;
    url?: string;
  };
};

export type BmsMonitorWatch = {
  id: number;
  title: string;
  event_code: string;
  city: string;
  slug?: string;
  theatre?: string;
  dates?: string;
  periods?: string;
  region?: string;
  interval_sec?: number;
  active?: number | boolean;
  status?: string;
  status_detail?: string;
  last_checked?: string | null;
  last_result?: {
    status?: string;
    detail?: string;
    via?: string;
    movie_name?: string;
    language?: string;
    shows?: BmsMonitorDatasetItem[];
    booking_url?: string;
  } | null;
};

export type NormalizedAvailability = {
  status: 'selling' | 'fast_filling' | 'sold_out' | 'cancelled';
  label: string;
  available: boolean;
  availableSeats: null;
  categories: Array<{
    name: string;
    priceInr: number | null;
    pricePaise: number | null;
    status: 'selling' | 'fast_filling' | 'sold_out';
    label: string;
  }>;
};

export type NormalizedBmsShow = {
  id: string;
  provider: 'bookmyshow';
  source: 'bookmyshow';
  sourceType: 'monitor_api' | 'authorized_feed' | 'manual_import';
  sourceUpdatedAt: string;
  fetchedAt: string;
  externalMovieId: string;
  externalTheatreId: string;
  externalShowId: string;
  movieTitle: string;
  normalizedMovieTitle: string;
  language: string;
  posterUrl: string | null;
  theatreName: string;
  normalizedTheatreName: string;
  city: string;
  citySlug: string;
  district: string;
  districtSlug: string;
  districtConfidence: 'exact_city' | 'alias' | 'venue_hint' | 'unassigned';
  showDate: string; // YYYY-MM-DD
  showTime: string; // HH:MM (24h IST)
  displayTime: string; // 7:30 PM
  startsAt: string; // ISO IST +05:30
  format: string;
  formatRaw: string;
  screen: string | null;
  priceInr: number | null;
  priceFromPaise: number;
  currency: 'INR';
  availability: NormalizedAvailability;
  bookingUrl: string | null;
  expiresAtMs: number;
};

export type NormalizedBmsMovie = {
  id: string;
  slug: string;
  title: string;
  externalMovieId: string;
  languages: string[];
  posterUrl: string | null;
  formats: string[];
  source: 'bookmyshow';
  sourceUpdatedAt: string;
  fetchedAt: string;
};

export type NormalizedBmsTheatre = {
  id: string;
  slug: string;
  name: string;
  normalizedName: string;
  externalTheatreId: string;
  city: string;
  district: string;
  districtSlug: string;
  formats: string[];
  source: 'bookmyshow';
  sourceUpdatedAt: string;
  lastUpdatedAt: string;
};

export type BmsDatasetSnapshot = {
  provider: 'bookmyshow';
  sourceType: 'monitor_api' | 'authorized_feed' | 'manual_import';
  fetchedAt: string;
  sourceUpdatedAt: string;
  snapshotHash: string;
  movies: NormalizedBmsMovie[];
  theatres: NormalizedBmsTheatre[];
  shows: NormalizedBmsShow[];
  expiredRemoved: number;
  rejectedCount: number;
  rejectedReasons: string[];
};

export type BmsConfig = {
  enabled: boolean;
  method: BmsMethod;
  apiUrl: string;
  apiKey: string;
  refreshIntervalSec: number;
  timeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
};

export type BmsDistrictOperationalStatus =
  | 'operational'
  | 'partially_operational'
  | 'no_data'
  | 'source_unavailable'
  | 'not_tested';

export type BmsDistrictCoverageEntry = {
  district: string;
  slug: string;
  nativeBmsSupport: boolean;
  operationalStatus: BmsDistrictOperationalStatus;
  theatresCount: number;
  moviesCount: number;
  showtimesCount: number;
};

export type BmsProviderStatus = {
  enabled: boolean;
  method: BmsMethod;
  connectionStatus: BmsConnectionStatus;
  sourceAttribution: string;
  sourceType: 'monitor_api' | 'authorized_feed' | 'manual_import' | null;
  apiUrlConfigured: boolean;
  apiKeyConfigured: boolean;
  refreshIntervalSec: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  sourceUpdatedAt: string | null;
  dataFreshnessMinutes: number | null;
  moviesCount: number;
  theatresCount: number;
  showtimesCount: number;
  operationalDistrictsCount: number;
  partialDistrictsCount: number;
  unavailableDistrictsCount: number;
  noDataDistrictsCount: number;
  notTestedDistrictsCount: number;
  movieDiscoveryStatus: string;
  theatreDiscoveryStatus: string;
  failedRequests: number;
  consecutiveFailures: number;
  duplicateSkips: number;
  expiredCleaned: number;
  lastError: string | null;
  recentErrors: Array<{ at: string; stage: string; message: string }>;
  districtCoverage: BmsDistrictCoverageEntry[];
  nativeKeralaCities: string[];
  syncInProgress: boolean;
};

export type BmsCompareSlotMatch = {
  showDate: string;
  showTime: string;
  format: string;
  language: string;
  availabilityMode: 'both' | 'district_only' | 'bookmyshow_only';
  districtShow: {
    id: string;
    startsAt: string;
    priceFromPaise: number;
    status: string;
    bookingUrl: string | null;
    lastUpdatedAt: string;
  } | null;
  bmsShow: {
    id: string;
    startsAt: string;
    priceFromPaise: number;
    status: string;
    availabilityLabel: string;
    bookingUrl: string | null;
    sourceUpdatedAt: string;
    fetchedAt: string;
  } | null;
  priceDiffPaise: number | null; // positive => District cheaper; negative => BMS cheaper; 0 => equal
  cheaperProvider: 'district' | 'bookmyshow' | 'same' | null;
};

export type BmsCrossPlatformTheatreComparison = {
  canonicalName: string;
  normalizedName: string;
  district: string;
  districtSlug: string;
  presence: 'common' | 'district_only' | 'bookmyshow_only';
  districtTheatreId: string | null;
  districtTheatreName: string | null;
  bmsTheatreId: string | null;
  bmsTheatreName: string | null;
  slots: BmsCompareSlotMatch[];
};

export type BmsCompareReport = {
  generatedAt: string;
  providers: {
    district: { active: boolean; source: string; lastUpdatedAt: string | null };
    bookmyshow: {
      active: boolean;
      status: BmsConnectionStatus;
      source: string;
      sourceType?: 'monitor_api' | 'authorized_feed' | 'manual_import' | null;
      lastUpdatedAt: string | null;
      sourceUpdatedAt?: string | null;
    };
  };
  summary: {
    commonTheatresCount: number;
    districtOnlyTheatresCount: number;
    bmsOnlyTheatresCount: number;
    commonMoviesCount: number;
    bothSlotsCount: number;
    districtOnlySlotsCount: number;
    bmsOnlySlotsCount: number;
  };
  commonMovies: Array<{
    title: string;
    districtMovieId: string | null;
    bmsEventCode: string | null;
  }>;
  theatres: BmsCrossPlatformTheatreComparison[];
};
