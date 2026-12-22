import { prioritizePlayer } from "@/downloads/downloads";
import { useDownloadedSource } from "@/downloads/useDownloadedSource";
import { Offline } from "@/downloads/native";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppState, BackHandler, StatusBar, Pressable, Share, View, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import * as ScreenOrientation from "expo-screen-orientation";
import { useKeepAwake } from "expo-keep-awake";
import { useQueryClient } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { SubtitleTrack } from "expo-video";
import { VideoPlayer, type VideoPlayerHandle } from "@/video/VideoPlayer";
import { ChromeButton, PlayerControls } from "@/components/player/PlayerControls";
import { AdLoadingPill, PrerollAdPlayer } from "@/components/player/PrerollAdPlayer";
import { CornerAd } from "@/components/player/CornerAd";
import { PlayerSettingsSheet, type SettingsTab } from "@/components/player/PlayerSettingsSheet";
import { SubtitleOverlay } from "@/components/player/SubtitleOverlay";
import { EpisodeSheet } from "@/components/player/EpisodeSheet";
import { LockedOverlay } from "@/components/player/LockedOverlay";
import { EpisodesSection } from "@/components/player/EpisodesSection";
import { MoviePortraitDetails } from "@/components/player/MoviePortraitDetails";
import { BufferingDots } from "@/components/player/BufferingDots";
import { PlayerGlyph } from "@/components/player/PlayerGlyph";
import { PlayerLoading } from "@/components/player/PlayerLoading";
import { SeekFlash } from "@/components/player/SeekFlash";
import { describeEpisode, episodeTag, findNextEpisode } from "@/components/player/episodeOrder";
import { ThemedText } from "@/components/ui/ThemedText";
import { Button } from "@/components/ui/Button";
import { TopBar } from "@/components/layout/TopBar";
import { useResumePosition, useStreamInfo } from "@/hooks/useVideo";
import { useMovie, useMovies } from "@/hooks/useMovies";
import { usePlayerEpisodes } from "@/hooks/useSeries";
import { useIsInWatchlist, useToggleWatchlist } from "@/hooks/useWatchlist";
import type { StreamAccessResult } from "@/services/video.service";
import { useSubscriptionStatus } from "@/hooks/useSubscription";
import { useAdSession } from "@/hooks/useAdSession";
import { useWatchProgressReporter } from "@/video/useWatchProgressReporter";
import { useSubtitleCues } from "@/video/useSubtitleCues";
import { cueLinesAt, type SubtitleCue } from "@/video/subtitleCues";
import { useLanguage } from "@/localization/LanguageProvider";
import { usePlayerPrefsStore } from "@/store/playerPrefsStore";
import {
  findSubtitleTrackByLanguage,
  type SubtitleLike,
  isSameSubtitleTrackList,
  subtitleTrackKey,
  subtitleTrackTag,
} from "@/video/subtitleTracks";
import { getQualityOptions, resolvePlaybackSource, type PlaybackSource } from "@/video/qualityOptions";
import {
  createMidrollState,
  midrollDecisionUsable,
  midrollMarkers,
  midrollNoteSeek,
  midrollRebase,
  midrollStart,
  midrollTick,
  MIDROLL_DECISION_BACKSTOP_MS,
  MIDROLL_OFF,
  type MidrollAction,
  type MidrollState,
} from "@/video/midroll";
import {
  cornerDismiss,
  cornerFail,
  cornerNearEnd,
  cornerTick,
  createCornerState,
  CORNER_OFF,
  type CornerState,
} from "@/video/corner";
import { adsApi } from "@/api/ads.api";
import { clamp } from "@/utils/format";
import { hasAccess, movieAccessType } from "@/utils/access";
import { theme } from "@/theme";
import type { RootStackParamList } from "@/navigation/types";
import type { Movie } from "@/types/movie";
import type { StreamQuality } from "@/types/video";
import type { AdPlaybackEvent, CornerAd as CornerAdPlan, VideoAd } from "@/types/ads";

type VideoProgress = { currentTime: number; bufferedSeconds: number };
type VideoLoad = { durationSeconds: number };
/** The latest-render handlers behind Player's stable video callbacks. */
interface VideoEvents {
  onProgress: (data: VideoProgress) => void;
  onLoad: (data: VideoLoad) => void;
  onError: (message: string | undefined) => void;
}

type Props = NativeStackScreenProps<RootStackParamList, "Player">;

const CONTROLS_HIDE_DELAY_MS = 3000;
const NO_QUALITIES: StreamQuality[] = [];
type PlaybackTier = "loading" | "free" | "premium";
/** Two taps on the same side within this window count as a double-tap seek. */
const DOUBLE_TAP_MS = 280;
const SEEK_FLASH_MS = 600;
const SKIP_SECONDS = 10;
/**
 * How long a quality switch waits for the new source to report a duration
 * before it gives up on restoring the position. A backstop in the same spirit
 * as VideoPlayer's own SEEK_SETTLE_MS: the resume holds every progress tick
 * until it fires the seek, so a source that never loads would otherwise freeze
 * the scrub bar and the captions for the rest of the sitting. Losing the place
 * is the lesser failure, and generous enough that a slow rendition still lands.
 */
const RESUME_LOAD_TIMEOUT_MS = 15000;
/**
 * How long the film waits for the pre-roll decision before playing without
 * one. The request itself gives up at 4 s (ads.api.ts); this is the backstop
 * behind it, for an answer that never comes at all — the query paused with
 * the network off, say — so the stage can never stay black over an ad.
 */
const AD_DECISION_BACKSTOP_MS = 8000;

/** Module scope, so "no cues" and "no caption" are the SAME array every tick. */
const EMPTY_LINES: string[] = [];
const EMPTY_CUES: SubtitleCue[] = [];
/** Same rule for "no recommendations": one array, so the memoized rail never sees a fresh empty one. */
const EMPTY_MOVIES: Movie[] = [];

type TapZone = "left" | "center" | "right";
/** Where the pre-roll ad stands between opening a title and its film — see "PRE-ROLL AD" in the screen. */
type AdStage = "deciding" | "playing" | "done";

/** "No break ticks" — one frozen array, so the seek line never sees a fresh empty one. */
const NO_MARKERS: readonly number[] = Object.freeze([]);
type BreakAction = Extract<MidrollAction, { kind: "break" }>;
/** The ad break on the stage — see "IN-MOVIE ADS" in the screen. `ad` is null while it is being decided. */
interface BreakSession {
  token: number;
  ad: VideoAd | null;
}
/** One `/ads/midroll` question, asked ahead of its break (or as it fires). */
interface BreakDecision {
  breakIndex: number;
  askedAt: number;
  /** Never rejects: any failure is "no ad at this break". */
  promise: Promise<VideoAd | null>;
  abort: AbortController;
}
/** What the corner ad has told the server this viewing, and whether this showing's picture has painted. */
interface CornerLedger {
  impression: boolean;
  /** The last showing reported as seen (0 = none). */
  showing: number;
  pictureReady: boolean;
}
const freshCornerLedger = (): CornerLedger => ({ impression: false, showing: 0, pictureReady: false });

function sameSeconds(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((seconds, i) => seconds === b[i]);
}

export function PlayerScreen({ route, navigation }: Props) {
  const { movieId: routeMovieId, offlineOnly = false } = route.params;
  const { t } = useLanguage();
  useKeepAwake();

  /**
   * WHAT IS PLAYING — state, seeded from the route, not read off it every
   * render. Picking the next episode used to `navigation.replace`, which tore
   * this screen down and built a fresh one: the video surface, the episode rail
   * and every query starting from nothing. That teardown is the "refresh" a
   * viewer sees when they only asked for the next episode. One mounted screen
   * now lasts a whole sitting and the episode is swapped inside it; the route
   * is kept in step below so a state restore or a deep link still names what is
   * actually playing.
   */
  const [movieId, setMovieId] = useState(routeMovieId);
  /**
   * The same value, readable from a promise that was started before the
   * viewer changed episode. Anything that resolves late must check this
   * rather than the id it closed over, or it acts on the previous episode.
   */
  const movieIdRef = useRef(movieId);
  movieIdRef.current = movieId;

  const download = useDownloadedSource(movieId);
  const localUri = download.uri;
  const canStream = !offlineOnly && !localUri && !download.checking;
  useEffect(() => {
    if (!canStream) return;
    prioritizePlayer(true);
    return () => prioritizePlayer(false);
  }, [canStream]);
  // Saved video cannot be screenshotted or screen-recorded.
  useEffect(() => {
    if (!localUri) return;
    void Offline?.setSecure(true);
    return () => void Offline?.setSecure(false);
  }, [localUri]);

  const movieQuery = useMovie(offlineOnly ? undefined : movieId);
  const streamQuery = useStreamInfo(canStream ? movieId : undefined);
  const subscriptionQuery = useSubscriptionStatus({ enabled: canStream });
  const subscription = subscriptionQuery.data;
  const isSubscribed = !!subscription?.isActive &&
    (!subscription.expiresAt || Date.parse(subscription.expiresAt) > Date.now());
  const playbackTier: PlaybackTier = subscriptionQuery.isPending
    ? "loading"
    : isSubscribed ? "premium" : "free";
  const playbackTierRef = useRef(playbackTier);
  playbackTierRef.current = playbackTier;
  /** Where this title was left off — applied once per title, see "RESUME" below. */
  const resumeQuery = useResumePosition(canStream ? movieId : undefined);
  const preferredSpeed = usePlayerPrefsStore((s) => s.preferredSpeed);
  const setPreferredSpeed = usePlayerPrefsStore((s) => s.setPreferredSpeed);
  const preferredSubtitleLanguage = usePlayerPrefsStore((s) => s.preferredSubtitleLanguage);
  const setPreferredSubtitleLanguage = usePlayerPrefsStore((s) => s.setPreferredSubtitleLanguage);
  const subtitleSize = usePlayerPrefsStore((s) => s.subtitleSize);
  const subtitleBackground = usePlayerPrefsStore((s) => s.subtitleBackground);
  const preferredQuality = usePlayerPrefsStore((s) => s.preferredQuality);
  const setPreferredQuality = usePlayerPrefsStore((s) => s.setPreferredQuality);
  const insets = useSafeAreaInsets();

  const videoRef = useRef<VideoPlayerHandle>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [position, setPosition] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  /**
   * Which tab of the settings panel is open, or null when it is closed. Speed,
   * quality and subtitles used to be three sheets with a flag each; they are
   * one tabbed panel now (PlayerSettings.dc.html), opened on the tab the
   * control that was tapped stands for.
   */
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [episodeSheetOpen, setEpisodeSheetOpen] = useState(false);
  /**
   * How far up from the stage's bottom the control bar reaches, as the bar
   * measured itself — the caption lifts clear of exactly that. Only a layout
   * change moves it, never the playback tick. One value PER LAYOUT: the
   * portrait bar and the (wrapping) fullscreen bar differ, and a single value
   * carried the old layout's height into the first frames after a toggle, so
   * the caption jumped. A layout not yet measured reads 0, which is
   * SubtitleOverlay's documented fallback rule.
   */
  const [controlsClearance, setControlsClearance] = useState({ inline: 0, full: 0 });
  const reduceMotion = useReducedMotion();
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([]);
  /**
   * The stage's measured size, which the caption overlay needs because the web
   * design sizes and positions the caption in percentages of the video box.
   * Measured rather than derived: `onLayout` is right in portrait (16:9 of the
   * screen) and in fullscreen (the whole frame) without a second formula.
   */
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [seekFlash, setSeekFlash] = useState<TapZone | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [isBuffering, setIsBuffering] = useState(false);
  /** One fresh-link attempt per playback failure — see VideoPlayer's onError below. */
  const playbackRecoveryTriedRef = useRef(false);
  /**
   * Whether the source currently pinned has ever reported a duration, i.e. ever
   * actually opened. This is what tells the two kinds of playback failure apart,
   * and they want opposite cures: a rendition missing from storage fails on its
   * FIRST load and wants a different rung, while an expired signed link fails
   * after the picture has been running for hours and wants a fresh link for the
   * SAME rung. Reset below whenever the pin changes, set in `onLoad`.
   */
  const sourceEverLoadedRef = useRef(false);
  /**
   * The second to seek to as soon as the NEXT source finishes loading, or null
   * when there is nothing to restore. Changing quality replaces the player's
   * source, and a fresh player always opens at 0:00 — this is what carries the
   * viewer's place across that rebuild.
   */
  const pendingResumeRef = useRef<number | null>(null);
  const resumeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * One drop-to-Auto per pinned link, for a rendition listed in the database
   * whose folder never reached storage: it 404s forever, so retrying it would
   * burn the signed-link recovery attempt on a file that cannot exist. Re-armed
   * by an explicit pick and by a successful refetch, both of which give the
   * ladder a link it has not already failed on.
   */
  const qualityFallbackTriedRef = useRef(false);
  /**
   * Every link this EPISODE has already failed on. Both cures above re-arm each
   * other on a successful refetch, and with a ladder there are now two links
   * that can be swapped between — so without a memory of what has already been
   * tried, a title that cannot play AT ALL (cache server down, token rejected)
   * ping-pongs forever: the rung fails, the drop pins the master, the master
   * fails, the refetch resolves the rung again, and because that link differs
   * from the pinned master the old "the refetch handed back the very same URL"
   * test never fires. This is that test generalised from one link to all of
   * them, and it is what makes the error eventually reach the viewer instead of
   * a buffering pill that never clears.
   *
   * A link is only ever equal to itself within one signing hour, so a genuinely
   * newly signed link is never blocked by this — it is not in the set, and it
   * gets the fresh try it deserves.
   */
  const failedSourcesRef = useRef<Set<string>>(new Set());
  /** The subtitle link a fresh response has already been asked for — see below. */
  const cueRecoveryUrlRef = useRef<string | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; zone: TapZone } | null>(null);
  const seekFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { updatePosition, reportNow } = useWatchProgressReporter(movieId, duration, canStream, download.item?.userId);

  /** Stable, and a no-op for an unchanged size — the bar reports on every layout. */
  const handleControlsClearance = useCallback((clearance: number, fullscreen: boolean) => {
    const key = fullscreen ? "full" : "inline";
    setControlsClearance((current) => (current[key] === clearance ? current : { ...current, [key]: clearance }));
  }, []);

  const scheduleHide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_HIDE_DELAY_MS);
  }, []);

  useEffect(() => {
    scheduleHide();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [scheduleHide]);

  useEffect(() => {
    return () => {
      if (seekFlashTimer.current) clearTimeout(seekFlashTimer.current);
      if (singleTapTimer.current) clearTimeout(singleTapTimer.current);
      if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
    };
  }, []);

  // Always restore portrait + orientation auto-unlock on leaving the player,
  // regardless of whether the user toggled fullscreen.
  useEffect(() => {
    return () => {
      ScreenOrientation.unlockAsync().catch(() => {});
    };
  }, []);

  /**
   * The ONE watch-history refetch per sitting. Every progress report only
   * marks the list stale now (useReportWatchProgress), because reporting runs
   * every 15s and the Watch-history screen is still mounted underneath this
   * modal. Leaving the player is the moment a new resume point is worth a
   * request, so it is spent here.
   *
   * Known and accepted: the reporter's own unmount flush is registered above
   * this one and its PATCH is still in flight when this refetch goes out, so
   * the list can come back holding the position from a few seconds earlier.
   * It stays marked stale by that flush, so the next visit shows the truth.
   */
  const queryClient = useQueryClient();
  useEffect(
    () => () => {
      queryClient.invalidateQueries({ queryKey: ["watch-history"] });
    },
    [queryClient],
  );

  const exitFullscreen = useCallback(async () => {
    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    setIsFullscreen(false);
    scheduleHide();
  }, [scheduleHide]);

  /** A callback, so the memoised ad player keeps its props from one tick to the next. */
  const toggleFullscreen = useCallback(async () => {
    if (isFullscreen) {
      await exitFullscreen();
    } else {
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
      setIsFullscreen(true);
      scheduleHide();
    }
  }, [isFullscreen, exitFullscreen, scheduleHide]);

  /**
   * Android's back button means "leave fullscreen" here, not "close the
   * player". Without this it popped the whole screen — losing the video
   * surface, the buffer and the rail — for what the viewer meant as a
   * one-tap return to portrait. Returning false in portrait lets the normal
   * back action through untouched, on this screen and on every other one:
   * this is the app's only hardware-back listener and it only claims the
   * event while fullscreen is actually on.
   */
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!isFullscreen) return false;
      void exitFullscreen();
      return true;
    });
    return () => subscription.remove();
  }, [isFullscreen, exitFullscreen]);

  const toggleControls = () => {
    setControlsVisible((visible) => {
      const next = !visible;
      if (next) scheduleHide();
      return next;
    });
  };

  const handleTogglePlay = () => {
    // Inert until the film is what the stage holds. Before the pre-roll
    // decision lands the disc is already there, showing its buffering dots,
    // and a tap on it would park `isPlaying` at false with nothing to pause
    // — the film would then mount paused after the ad. (`adStage` is
    // declared under "PRE-ROLL AD" below; this closure only runs after the
    // render that declares it.)
    if (adStage !== "done") return;
    // Nor while an ad break holds the stage: the film waits paused under it
    // and the break itself starts it again (see "IN-MOVIE ADS").
    if (activeBreakRef.current) return;
    setIsPlaying((playing) => {
      const next = !playing;
      if (!next) reportNow();
      return next;
    });
    scheduleHide();
  };

  /** Shared by the film's chrome and the ad's: one mute for the whole sitting. */
  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  /**
   * Both seek paths tell the break schedule first (see "IN-MOVIE ADS"): a
   * seek the viewer makes is decided once it settles — one ad for a jump over
   * unplayed breaks — where a jump nobody declared is only a rebase. Inert
   * while a break holds the stage.
   */
  const handleSkip = (delta: number) => {
    if (activeBreakRef.current) return;
    const target = clamp(position + delta, 0, duration);
    commitMidroll(midrollNoteSeek(midrollRef.current, position, target, Date.now()));
    videoRef.current?.seek(target);
    setPosition(target);
    updatePosition(target);
    reportNow();
    scheduleHide();
  };

  const handleSeek = (seconds: number) => {
    if (activeBreakRef.current) return;
    commitMidroll(midrollNoteSeek(midrollRef.current, position, seconds, Date.now()));
    videoRef.current?.seek(seconds);
    setPosition(seconds);
    updatePosition(seconds);
    reportNow();
    scheduleHide();
  };

  /** Stable for the same reason as `toggleFullscreen`: the ad player takes it. */
  const handleBack = useCallback(() => {
    reportNow();
    navigation.goBack();
  }, [reportNow, navigation]);

  const handleSelectSpeed = (speed: number) => {
    setPreferredSpeed(speed);
  };

  /**
   * Which subtitle is showing is DERIVED, never a second piece of state: a
   * language is the single source of truth, resolved against whatever this
   * particular title offers. So there is nothing to keep in sync when the list
   * arrives late, and a title without that language just plays without
   * subtitles instead of silently clearing the preference.
   *
   * Which language depends on whether the viewer has ever chosen. `undefined`
   * means they have not, and then the title's own default wins — matching the
   * web client, where hls.js auto-selects it. Only an explicit `null` ("Off")
   * suppresses it. Conflating the two is what made a fresh install turn the
   * default track off.
   */
  const localSubtitles = download.subtitles;
  const defaultSubtitleLanguage = localUri
    ? (localSubtitles.find((track) => track.isDefault) ?? localSubtitles[0])?.language ?? null
    : streamQuery.data?.status === "ready" ? streamQuery.data.defaultSubtitleLanguage : null;
  const subtitleLanguage =
    preferredSubtitleLanguage === undefined ? defaultSubtitleLanguage : preferredSubtitleLanguage;

  const streamSubtitles = useMemo(
    () => (streamQuery.data?.status === "ready" ? streamQuery.data.subtitles : []),
    [streamQuery.data],
  );

  const remoteSubtitle = useMemo(
    () => findSubtitleTrackByLanguage(streamSubtitles, subtitleLanguage),
    [streamSubtitles, subtitleLanguage],
  );
  const localSubtitle = localUri ? findSubtitleTrackByLanguage(localSubtitles, subtitleLanguage) : null;
  const activeSubtitle = localUri ? localSubtitle : remoteSubtitle;
  const availableSubtitles = localUri ? localSubtitles : streamSubtitles;

  /**
   * The captions are drawn by this screen, from the subtitle file itself —
   * expo-video reports no cues at all, and its own renderer cannot be styled
   * or moved clear of the control bar. See SubtitleOverlay.
   */
  const cuesQuery = useSubtitleCues(activeSubtitle);
  /**
   * The tick moves 4x/s; the caption changes every few seconds. Holding the
   * previous array whenever the visible text is identical lets the memoized
   * overlay re-render once per caption instead of once per tick. Writing the
   * ref during render is impure, but the value it holds is equality-preserving
   * — the same lines either way — so nothing downstream can observe the order.
   */
  const linesRef = useRef<string[]>(EMPTY_LINES);
  const subtitleLines = useMemo(() => {
    const next = cueLinesAt(cuesQuery.data ?? EMPTY_CUES, position);
    const prev = linesRef.current;
    if (prev.length === next.length && prev.every((line, i) => line === next[i])) return prev;
    linesRef.current = next;
    return next;
  }, [cuesQuery.data, position]);

  /**
   * The one case where the native renderer is allowed to paint: the cue file
   * could not be read (dead link, unreadable file), so rather than let the
   * subtitles simply vanish, the matching manifest rendition is switched on
   * and the overlay stands down. An ASS subtitle has no rendition to fall back
   * to — it is deliberately kept out of the manifest — so that one really does
   * go quiet until a fresh link parses.
   *
   * IT IS UNAVAILABLE WHILE A NAMED QUALITY IS PINNED, and knowingly so: a
   * rendition's own playlist is a MEDIA playlist, and `#EXT-X-MEDIA:TYPE=
   * SUBTITLES` lines live only in the master, so `subtitleTracks` is empty and
   * this resolves to null. Captions themselves are unaffected — the overlay
   * reads the API's subtitle rows, which are per-MOVIE and have nothing to do
   * with which playlist is mounted — but a cue file that cannot be read has
   * nothing left to cover for it. Accepted rather than engineered around: it is
   * a fallback of a fallback, and the cure is one tap, Auto, which brings the
   * manifest's text renditions back.
   */
  const nativeFallbackTrack = useMemo(
    () => (cuesQuery.isError ? findSubtitleTrackByLanguage(subtitleTracks, subtitleLanguage) : null),
    [cuesQuery.isError, subtitleTracks, subtitleLanguage],
  );

  /**
   * Only fullscreen needs these: there the stage is edge-to-edge, so the
   * caption has to clear the home indicator and the cutout the same way
   * PlayerControls insets itself. In portrait the stage sits inside the layout
   * already and the website had nothing to clear at all.
   */
  const captionInsets = useMemo(
    () =>
      isFullscreen
        ? { bottom: insets.bottom, left: insets.left, right: insets.right }
        : { bottom: 0, left: 0, right: 0 },
    [isFullscreen, insets.bottom, insets.left, insets.right],
  );

  /**
   * The renditions are reported more than once — `sourceLoad` fires before the
   * player has finished parsing the master playlist, then
   * `availableSubtitleTracksChange` fires (possibly repeatedly) as they appear
   * — and every report allocates new objects. Dropping the equal ones stops a
   * pointless re-render of the whole player on top of the progress tick.
   *
   * The list is still tracked even though the picker no longer shows it: it is
   * what `subtitleTracksReady` is derived from (VideoPlayer can only assert a
   * selection once the tracks exist, including the `null` that keeps the
   * native renderer off), and it is what the fallback above matches against.
   */
  const handleSubtitleTracksChange = useCallback((tracks: SubtitleTrack[]) => {
    setSubtitleTracks((current) => (isSameSubtitleTrackList(current, tracks) ? current : tracks));
  }, []);

  const handleSelectSubtitle = (track: SubtitleLike | null) => {
    setPreferredSubtitleLanguage(track ? subtitleTrackKey(track) : null);
  };

  /**
   * The link the video is MOUNTED on, pinned here instead of read straight off
   * the query. `playlistUrl` is expo-video's source, so replacing it rebuilds
   * the player and the film starts again at 0:00 — the price of recovering
   * playback that has already stopped, and far too high for anything else.
   * A dead caption link refetches the same stream response, and once the
   * signing hour has rolled over that response carries a different playlist
   * URL; without this pin, a subtitle file that would not load would throw a
   * perfectly healthy picture back to the beginning. Only the playback-error
   * path below adopts what a refetch returns.
   *
   * It pins against a REFETCH of the episode being watched, never against the
   * sitting: switching episodes clears it (see `resetEpisodeState`) and the
   * effect then pins the new episode's link the moment its response lands.
   * Starting the new episode at 0:00 is the point there, not the price.
   */
  const [pinnedSource, setPinnedSource] = useState<(PlaybackSource & { tier: PlaybackTier }) | null>(null);
  const currentPin = pinnedSource?.tier === playbackTier ? pinnedSource : null;
  const pinnedPlaylistUrl = currentPin?.url ?? null;
  const pinPlaylist = useCallback((source: PlaybackSource) => {
    setPinnedSource({ ...source, tier: playbackTier });
  }, [playbackTier]);

  const streamResult = streamQuery.data;
  const stream: Extract<StreamAccessResult, { status: "ready" }> | null =
    streamResult?.status === "ready" ? streamResult : null;
  const readyPlaylistUrl = stream?.playlistUrl ?? null;
  const allowAuto = isSubscribed || stream?.maxVideoHeight === 480;
  const streamQualities = stream?.qualities ?? NO_QUALITIES;
  const { qualities, upgradeQuality } = useMemo(
    () => getQualityOptions(streamQualities, isSubscribed),
    [streamQualities, isSubscribed],
  );
  const offeredUpgrade = playbackTier === "free" && subscription !== undefined
    ? (stream?.upgradeQuality ?? upgradeQuality)
    : null;

  // A legacy backend’s master is unrestricted. A capped master enables Auto
  // for free viewers while a saved higher-quality preference stays in the store.
  const [unplayableQuality, setUnplayableQuality] = useState<string | null>(null);
  const playableQualities = useMemo(
    () => qualities.filter(({ label }) => label !== unplayableQuality),
    [qualities, unplayableQuality],
  );
  const effectiveQuality = preferredQuality === unplayableQuality ? null : preferredQuality;
  const desiredSource = useMemo(
    () => playbackTier === "loading"
      ? null
      : resolvePlaybackSource(readyPlaylistUrl, playableQualities, effectiveQuality, allowAuto),
    [playbackTier, readyPlaylistUrl, playableQualities, effectiveQuality, allowAuto],
  );
  const activeQualityLabel = (currentPin ?? desiredSource)?.qualityLabel ?? null;
  const activeQuality = qualities.find((quality) => quality.label === activeQualityLabel);

  // A new source has not opened yet, by definition. Keyed on the pin so it
  // covers every route that swaps the source — the viewer's pick, the drop to
  // Auto, and the freshly signed link recovery adopts.
  useEffect(() => {
    sourceEverLoadedRef.current = false;
  }, [pinnedPlaylistUrl]);

  /** Stop waiting for the next source to load — the resume is off. */
  const clearResumeWait = useCallback(() => {
    pendingResumeRef.current = null;
    if (resumeTimeoutRef.current) {
      clearTimeout(resumeTimeoutRef.current);
      resumeTimeoutRef.current = null;
    }
  }, []);

  /**
   * Remembers the second the NEXT player should open at, because a source
   * change always starts a fresh one at 0:00. Nothing is remembered from the
   * first second of a film, or from a source that never reported a duration —
   * there is no place to lose there.
   *
   * The position comes from React state — the last SETTLED tick — never from
   * the player, so a switch made mid-buffer still lands where the viewer was
   * looking, and one made mid-seek lands on the seek TARGET the scrub handler
   * already wrote optimistically.
   *
   * Declared above the recovery path below because that path captures too: a
   * link that expired mid-film is the one case where the viewer was deep into
   * something and would most resent starting over.
   */
  const captureResume = useCallback(() => {
    clearResumeWait();
    if (duration <= 0 || position < 1) return;
    pendingResumeRef.current = position;
    resumeTimeoutRef.current = setTimeout(clearResumeWait, RESUME_LOAD_TIMEOUT_MS);
  }, [duration, position, clearResumeWait]);

  useEffect(() => {
    if (!desiredSource || pinnedPlaylistUrl) return;
    if (pinnedSource) {
      captureResume();
      setPlaybackError(null);
      setIsBuffering(true);
      setSubtitleTracks([]);
      playbackRecoveryTriedRef.current = false;
      qualityFallbackTriedRef.current = false;
    }
    pinPlaylist(desiredSource);
  }, [desiredSource, pinnedPlaylistUrl, pinnedSource, captureResume, pinPlaylist]);

  /**
   * PRE-ROLL AD (2026-11-03). Before the film, the backend may hand a title
   * an advertisement: `useAdSession` asks once per title, beside the stream
   * request (the same answer carries the in-movie ads — see "IN-MOVIE ADS"
   * below), and PrerollAdPlayer plays it in the stage on a player of
   * its own. Everything the film owns waits behind `adStage`: the resume
   * timer below is armed only once the ad is over, and `sourceUrl` stays null
   * so the film is not even mounted — the ad is the only thing decoding, and
   * the film autoplays the moment it mounts after (`isPlaying` starts true).
   *
   * The phase is keyed on the EPISODE, so a swap mid-ad abandons the ad (its
   * player unmounts and is released) and the incoming episode is decided
   * afresh, with nothing for `resetEpisodeState` to clear. "done" is also the
   * answer whenever there is no ad to play — none eligible (the server's
   * "Same movie again" minutes included), a decision that failed or timed
   * out — and once reached it is latched
   * for the episode, so no late answer can put an ad over a film already
   * playing.
   *
   * The watch-progress reporter never sees the ad: PrerollAdPlayer feeds
   * nothing into `videoEventsRef`, `updatePosition` or `reportNow`, and the
   * film's `duration` is still 0 while it plays, which keeps every flush
   * (back, backgrounding) inert — see useWatchProgressReporter.
   */
  const { preroll: prerollAd, breaks, corner, decided: prerollDecided } = useAdSession(canStream ? movieId : "");
  const [adPhase, setAdPhase] = useState<{ movieId: string; done: boolean }>({ movieId, done: false });
  const adDone = adPhase.movieId === movieId && adPhase.done;
  const adStage: AdStage = localUri || adDone ? "done" : !prerollDecided ? "deciding" : prerollAd ? "playing" : "done";
  // The latch: "done" reached by any route is remembered against the episode.
  // The film autoplays from here whichever route it was, so `isPlaying` is
  // put back to true as well — the toggle above is inert until now, but a
  // false parked there by any other path would mount the film paused.
  useEffect(() => {
    if (adStage !== "done" || adDone) return;
    setAdPhase({ movieId, done: true });
    setIsPlaying(true);
  }, [adStage, adDone, movieId]);
  // The backstop behind the request's own timeout — see AD_DECISION_BACKSTOP_MS.
  useEffect(() => {
    if (!canStream || adStage !== "deciding") return;
    const timer = setTimeout(() => setAdPhase({ movieId, done: true }), AD_DECISION_BACKSTOP_MS);
    return () => clearTimeout(timer);
  }, [adStage, movieId, canStream]);
  const handleAdFinished = useCallback(() => {
    setAdPhase({ movieId: movieIdRef.current, done: true });
    // The film mounts on this very commit, so its buffering pill is there
    // with it rather than a `statusChange` later (as handleSelectQuality
    // does), and the chrome shows as it does on a fresh open — the ad hid it.
    setIsBuffering(true);
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  /**
   * IN-MOVIE ADS (2026-11-04): ad breaks and the corner picture, both from the
   * same `useAdSession` answer as the pre-roll.
   * docs/in-movie-ads-2026-11-04/PLAYER-DESIGN.md.
   *
   * BREAKS — every N minutes of FILM position the film stops for one ad and
   * then carries on from the same second. The schedule is the pure
   * `@/video/midroll` (the website runs the same file), held in a ref: started
   * once per title at the real start point (see "RESUME"), rebased before
   * every seek this screen makes on its own (`onLoad`), told about every seek
   * the VIEWER makes (`handleSkip` / `handleSeek`; a drag on the seek line
   * counts once released, see `scrubbingRef`), and ticked from the film's
   * `onProgress`. React state changes only when a break starts or ends and
   * when the seek line's ticks change — never per tick.
   *
   * A break never touches the film's player: `isPlaying` goes false, so the
   * film pauses under the `paused` prop with its source, buffer, quality and
   * position intact, and the ad plays on PrerollAdPlayer's own player in a
   * black layer above it. Never through `sourceUrl`, which would unmount the
   * film. Only the decision is asked ahead (~20 s, JSON) — the MP4 loads when
   * the break starts — with the request's 4 s timeout and an 8 s backstop
   * behind it. A break is used up the moment it fires, so a null answer, a
   * failure or a stall resumes the film and is never retried.
   *
   * CORNER — `@/video/corner`, also in a ref and ticked from the same
   * `onProgress`; `cornerShowing` flips only when a showing starts or ends,
   * and CornerAd is mounted only for a showing. Its time on screen counts
   * only once the picture has painted (`pictureReady`).
   *
   * Everything here is per episode and cleared in `resetEpisodeState`.
   */
  const [breakSession, setBreakSession] = useState<BreakSession | null>(null);
  const [breakMarkers, setBreakMarkers] = useState<readonly number[]>(NO_MARKERS);
  const [cornerShowing, setCornerShowing] = useState(false);
  const midrollRef = useRef<MidrollState>(MIDROLL_OFF);
  const cornerRef = useRef<CornerState>(CORNER_OFF);
  /** The corner ad this viewing started with — its play is what the corner events are filed under. */
  const viewingCornerRef = useRef<CornerAdPlan | null>(null);
  const cornerLedgerRef = useRef<CornerLedger>(freshCornerLedger());
  const breakTokenRef = useRef(0);
  /**
   * The break holding the stage — the synchronous twin of `breakSession`,
   * which the tick and the late-landing promises read (state would be a
   * render behind). `backstop` is the 8 s give-up while the ad is decided.
   */
  const activeBreakRef = useRef<{ token: number; backstop: ReturnType<typeof setTimeout> | null } | null>(null);
  const breakDecisionRef = useRef<BreakDecision | null>(null);
  /** An ad decided while the app was in the background, mounted when the viewer comes back. */
  const pendingBreakAdRef = useRef<BreakSession | null>(null);
  /**
   * A finger is on the seek line (ProgressBar reports it, both layouts). A
   * break the film plays across meanwhile is OWED, not fired — firing would
   * take the controls, and the seek being dragged, away from under the
   * finger — and the release reaches the schedule through `handleSeek` as one
   * jump. A ref, never state: the drag must not re-render the screen.
   */
  const scrubbingRef = useRef(false);
  const handleScrubChange = useCallback(
    (dragging: boolean) => {
      scrubbingRef.current = dragging;
      // The controls stay up for the whole drag (the auto-hide would unmount
      // the bar under the finger and drop the seek); the usual 3 s count
      // starts again when the finger lifts.
      if (dragging) {
        if (hideTimer.current) clearTimeout(hideTimer.current);
      } else {
        scheduleHide();
      }
    },
    [scheduleHide],
  );

  /**
   * The film's length as the schedule sees it: the player's own once it has
   * loaded, the catalogue runtime until then (no break is placed while both
   * are unknown). Mirrored into a ref for the stable callbacks below.
   */
  const breakDuration = duration > 0 ? duration : (movieQuery.data?.duration ?? 0) * 60;
  const breakDurationRef = useRef(breakDuration);
  breakDurationRef.current = breakDuration;

  /** Re-derives the seek line's ticks, keeping the same array when nothing moved. */
  const refreshBreakMarkers = useCallback(() => {
    const next = midrollMarkers(midrollRef.current, breakDurationRef.current);
    setBreakMarkers((current) => (sameSeconds(current, next) ? current : next));
  }, []);

  /**
   * The one way the schedule is written. The scheduler hands back the SAME
   * object when nothing changed, so most ticks stop at the first line, and
   * the ticks are only re-derived when a break was used up or forgiven, the
   * quiet gap moved, or the plan itself changed.
   */
  const commitMidroll = useCallback(
    (next: MidrollState) => {
      const prev = midrollRef.current;
      if (next === prev) return;
      midrollRef.current = next;
      if (next.done !== prev.done || next.quietUntil !== prev.quietUntil || next.interval !== prev.interval) {
        refreshBreakMarkers();
      }
    },
    [refreshBreakMarkers],
  );

  // The ticks also move when the length becomes known (or changes source).
  useEffect(() => {
    refreshBreakMarkers();
  }, [breakDuration, refreshBreakMarkers]);

  /**
   * Asks `/ads/midroll` for one break, replacing (and cancelling) any earlier
   * question. Asked of the episode on screen; every answer is checked against
   * the episode and the break still on screen before it is used.
   */
  const askBreak = useCallback((breakIndex: number, breakAtSeconds: number): BreakDecision => {
    breakDecisionRef.current?.abort.abort();
    const abort = new AbortController();
    const decision: BreakDecision = {
      breakIndex,
      askedAt: Date.now(),
      // A timeout, a 4xx, the abort above: all of them mean "no ad here".
      promise: adsApi.getMidroll(movieIdRef.current, breakAtSeconds, { signal: abort.signal }).catch(() => null),
      abort,
    };
    breakDecisionRef.current = decision;
    return decision;
  }, []);

  /**
   * Gives the stage back to the film, from the very second it stopped — it
   * never moved, so there is nothing to seek. A stale token (a backstop or an
   * answer for a break already over) changes nothing. Not in the background:
   * a film started under a locked screen is a film the viewer never sees, so
   * it waits paused, Play showing, for their return.
   */
  const endBreak = useCallback((token: number) => {
    const active = activeBreakRef.current;
    if (!active || active.token !== token) return;
    if (active.backstop) clearTimeout(active.backstop);
    activeBreakRef.current = null;
    pendingBreakAdRef.current = null;
    setBreakSession(null);
    if (AppState.currentState === "active") setIsPlaying(true);
    else setControlsVisible(true);
  }, []);

  /**
   * A break fired: the film pauses where it is (its position is saved now),
   * the chrome goes down and a black stage says "Loading ad" while the
   * decision is settled — the one asked ahead if it still serves, else a
   * fresh one. No ad, or no answer within the backstop, and the film simply
   * carries on.
   */
  const beginBreak = useCallback(
    (action: BreakAction) => {
      const token = ++breakTokenRef.current;
      activeBreakRef.current = {
        token,
        backstop: setTimeout(() => endBreak(token), MIDROLL_DECISION_BACKSTOP_MS),
      };
      setIsPlaying(false);
      reportNow();
      setControlsVisible(false);
      setBreakSession({ token, ad: null });

      const forMovie = movieIdRef.current;
      const cached = breakDecisionRef.current;
      // The answer asked ahead serves only the break that fires — the LAST
      // one crossed — and only while fresh. One asked for an earlier break
      // (a jump over several) never plays here: `askBreak` cancels it and
      // asks for this break's second, which moves the server's open row there.
      const decision =
        cached && midrollDecisionUsable(cached, action.consumed, Date.now())
          ? cached
          : askBreak(action.breakIndex, action.breakAtSeconds);
      void decision.promise.then((ad) => {
        const active = activeBreakRef.current;
        if (!active || active.token !== token || movieIdRef.current !== forMovie) return;
        if (!ad) {
          endBreak(token);
          return;
        }
        // From here the ad player's own stall watch is the backstop.
        if (active.backstop) {
          clearTimeout(active.backstop);
          active.backstop = null;
        }
        if (AppState.currentState !== "active") {
          pendingBreakAdRef.current = { token, ad };
          return;
        }
        setBreakSession({ token, ad });
      });
    },
    [askBreak, endBreak, reportNow],
  );

  /** However the break's ad ends — completed, skipped, failed, stalled — the film resumes. */
  const handleBreakFinished = useCallback(() => {
    const active = activeBreakRef.current;
    if (active) endBreak(active.token);
  }, [endBreak]);

  /**
   * An ad decided while the app was away is parked rather than started
   * under a locked screen; this mounts it on the way back. Listening only
   * while a break is open, which is the only time anything can be parked.
   */
  const breakOpen = breakSession !== null;
  useEffect(() => {
    if (!breakOpen) return;
    const subscription = AppState.addEventListener("change", (state) => {
      const parked = pendingBreakAdRef.current;
      if (state !== "active" || !parked) return;
      pendingBreakAdRef.current = null;
      if (activeBreakRef.current?.token === parked.token) setBreakSession(parked);
    });
    return () => subscription.remove();
  }, [breakOpen]);

  // Leaving the player: nothing may land on a screen that is gone.
  useEffect(
    () => () => {
      breakDecisionRef.current?.abort.abort();
      const active = activeBreakRef.current;
      if (active?.backstop) clearTimeout(active.backstop);
    },
    [],
  );

  /** Fire and forget, like the video ads' events: the film never waits on the answer. */
  const sendCornerEvent = useCallback((event: AdPlaybackEvent) => {
    const ad = viewingCornerRef.current;
    if (ad) adsApi.sendPlaybackEvent(ad.playbackId, event).catch(() => {});
  }, []);

  /**
   * The corner is on screen with its picture painted. The first time this
   * viewing that is the impression (`started`); each later showing is a
   * `shown`; seen again within the same showing (after the controls went
   * down, say) it is nothing new.
   */
  const handleCornerVisible = useCallback(() => {
    const state = cornerRef.current;
    if (state.phase !== "showing") return;
    const ledger = cornerLedgerRef.current;
    ledger.pictureReady = true;
    if (ledger.showing === state.showings) return;
    ledger.showing = state.showings;
    sendCornerEvent(ledger.impression ? "shown" : "started");
    ledger.impression = true;
  }, [sendCornerEvent]);

  /** A tap on the linked picture: the film pauses (Play showing for the return) before the browser opens. */
  const handleCornerOpen = useCallback(() => {
    setIsPlaying(false);
    reportNow();
    setControlsVisible(true);
    sendCornerEvent("clicked");
  }, [reportNow, sendCornerEvent]);

  /** ✕ — gone for the rest of this viewing. */
  const handleCornerClose = useCallback(() => {
    const next = cornerDismiss(cornerRef.current);
    if (next === cornerRef.current) return;
    cornerRef.current = next;
    sendCornerEvent("skipped");
    setCornerShowing(false);
  }, [sendCornerEvent]);

  /** The picture would not load: no corner ad for the rest of this viewing. */
  const handleCornerError = useCallback(() => {
    const next = cornerFail(cornerRef.current);
    if (next === cornerRef.current) return;
    cornerRef.current = next;
    sendCornerEvent("failed");
    setCornerShowing(false);
  }, [sendCornerEvent]);

  /**
   * RESUME (audit H-27): a title opens at the second the viewer left it, not at
   * 0:00 — "Continue watching" and the history grid used to restart every film
   * although the position had been saved all along.
   *
   * The lookup runs beside the stream request, and until it answers the video
   * is not mounted (`sourceUrl` below waits for it), so the picture never
   * starts at the top and then jumps. The answer rides into the player on the
   * same pending-resume the quality switch uses: `onLoad` seeks to it, the
   * progress gate holds the 0:00 ticks until then, and RESUME_LOAD_TIMEOUT_MS
   * gives up quietly if the source never opens. A failed lookup, a finished
   * title (95%+) or one barely started all mean 0:00.
   *
   * Applied ONCE per title: an episode swap re-keys the lookup and gets its own
   * resume, while a refetch landing mid-film changes nothing.
   *
   * And only once the pre-roll ad is over (`adStage`): the give-up timer is
   * armed here, and a 20 s ad would run it out before the film was so much
   * as mounted — the viewer would start from 0:00 for having watched the ad.
   *
   * The in-movie ads start here too, on the same once-per-title latch and at
   * the same second: breaks at or before it are forgiven, none comes in the
   * quiet gap after it, and the corner starts counting watched time.
   */
  const resumeSettled = !resumeQuery.isLoading;
  const savedPosition = resumeQuery.data ?? null;
  const resumeAppliedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!resumeSettled || adStage !== "done" || resumeAppliedForRef.current === movieId) return;
    resumeAppliedForRef.current = movieId;
    commitMidroll(midrollStart(createMidrollState(breaks), savedPosition ?? 0));
    cornerRef.current = createCornerState(corner);
    viewingCornerRef.current = corner;
    cornerLedgerRef.current = freshCornerLedger();
    if (savedPosition === null) return;
    clearResumeWait();
    pendingResumeRef.current = savedPosition;
    resumeTimeoutRef.current = setTimeout(clearResumeWait, RESUME_LOAD_TIMEOUT_MS);
    // The reporter sends from its own ref, which still says 0 here: a flush
    // before the seek lands (back, pause, backgrounding) would otherwise write
    // 0:00 over the very position being restored.
    updatePosition(savedPosition);
  }, [
    resumeSettled,
    adStage,
    movieId,
    savedPosition,
    clearResumeWait,
    updatePosition,
    breaks,
    corner,
    commitMidroll,
  ]);

  /**
   * The playlist URL carries a signed token that expires (the cache server
   * answers 410 past it), so a fresh link is worth one try before the error
   * reaches the viewer. A link this episode has ALREADY failed on coming back
   * means this was not an expiry at all, and the caller decides what to show
   * for it — see `failedSourcesRef`.
   */
  const refetchStream = streamQuery.refetch;
  const recoverPlayback = useCallback(
    (onGiveUp: () => void) => {
      if (playbackRecoveryTriedRef.current) {
        onGiveUp();
        return;
      }
      playbackRecoveryTriedRef.current = true;
      // The episode this attempt belongs to. The screen now survives an
      // episode change, so a refetch started for the outgoing episode can
      // still settle after the viewer has moved on — and without this check
      // its freshly signed link would be pinned as the source for, or its
      // failure shown over, the episode now playing.
      const recoveringId = movieId;
      // Captured NOW rather than when the response lands, so the second that is
      // restored is the one the picture died on.
      const resumeFrom = duration > 0 && position >= 1 ? position : null;
      // Which rung the fresh response should be resolved against, decided HERE
      // while the ref still describes the source that just died.
      //
      // Normally the STORED label, so a rung the drop to Auto below suspended
      // is reinstated: reaching this path at all means the master failed too,
      // and an outage that takes down every link says nothing about a rung. A
      // viewer watching 720p when the token expired comes back on 720p.
      //
      // The exception is a source that HAD been playing. Then the master was
      // working right up to this failure, so a suspension standing against a
      // rung was earned by that rung alone, and the master's own expiry must
      // not smuggle the broken rung back in behind a fresh link.
      const recoverLabel = sourceEverLoadedRef.current ? effectiveQuality : preferredQuality;
      refetchStream()
        .then((result) => {
          if (recoveringId !== movieIdRef.current || playbackTier !== playbackTierRef.current) return;
          // Resolved against the FRESH response's own ladder — the rung URLs
          // and the master are signed together and expire together, so the
          // whole ladder is renewed by this one refetch.
          const refreshed = result.data;
          const freshQualities = refreshed?.status === "ready"
            ? getQualityOptions(refreshed.qualities, isSubscribed).qualities.filter(
              (quality) => !failedSourcesRef.current.has(quality.url),
            )
            : NO_QUALITIES;
          const fresh = refreshed?.status === "ready"
            ? resolvePlaybackSource(
              refreshed.playlistUrl,
              freshQualities,
              recoverLabel,
              isSubscribed || refreshed.maxVideoHeight === 480,
            )
            : null;
          // A link already known not to open is not a recovery, whether it is
          // the one still pinned (a refetch inside the same signing hour hands
          // back the very same URL) or the other rung this failure has been
          // alternating with.
          if (!fresh || failedSourcesRef.current.has(fresh.url)) {
            onGiveUp();
            return;
          }
          // Playback had already stopped, so rebuilding the player on the new
          // link is the only way back — but not from 0:00 any more: the same
          // pending-resume the quality switch uses carries the place across
          // this rebuild too, and gives up quietly after RESUME_LOAD_TIMEOUT_MS
          // if the new link cannot open either.
          if (resumeFrom !== null) {
            clearResumeWait();
            pendingResumeRef.current = resumeFrom;
            resumeTimeoutRef.current = setTimeout(clearResumeWait, RESUME_LOAD_TIMEOUT_MS);
          }
          // Only lifted when the rung is what was actually reinstated. Lifting
          // it while mounting the master would leave the badge claiming a
          // quality that is not playing — the one thing the suspension exists
          // to prevent.
          if (fresh.qualityLabel === recoverLabel && recoverLabel === preferredQuality) {
            setUnplayableQuality(null);
          }
          pinPlaylist(fresh);
          // Arm one more attempt of each so the NEXT expiry in a long sitting
          // recovers the same way rather than surfacing the error, and so a
          // freshly signed rung is judged on its own merits rather than on a
          // verdict reached against an expired link. Re-arming cannot loop:
          // every cure now refuses a link already in `failedSourcesRef`.
          playbackRecoveryTriedRef.current = false;
          qualityFallbackTriedRef.current = false;
        })
        .catch(() => {
          if (recoveringId !== movieIdRef.current || playbackTier !== playbackTierRef.current) return;
          onGiveUp();
        });
    },
    [
      refetchStream,
      movieId,
      preferredQuality,
      effectiveQuality,
      duration,
      position,
      clearResumeWait,
      playbackTier,
      isSubscribed,
      pinPlaylist,
    ],
  );

  /**
   * Changing quality means changing the playlist the player is mounted on —
   * "Auto" is the master, a named rung is that rendition's own media playlist.
   * There is no other way: expo-video cannot be told to hold a video track.
   */
  const handleSelectQuality = (label: string | null) => {
    if (label !== null && !qualities.some((quality) => quality.label === label)) return;
    const next = resolvePlaybackSource(readyPlaylistUrl, qualities, label, allowAuto);
    // Picking what is already playing changes nothing on the player — and the
    // preference is only written when the viewer actually chose something
    // else. Tapping the checked Auto row on a title whose remembered rung is
    // missing or broken would otherwise throw that rung away everywhere, which
    // is not what "Auto is already selected here" means.
    if (!next || next.url === pinnedPlaylistUrl) {
      if (label !== (activeQuality?.label ?? null)) setPreferredQuality(label);
      return;
    }
    // First, while the reporter still holds a true position — the same ordering
    // an episode change uses.
    reportNow();
    captureResume();
    setPreferredQuality(label);
    // An explicit pick retires whatever verdict this episode reached on its
    // own: the viewer is asking for this rung now, and if it is still the
    // broken one the drop below will simply say so again.
    setUnplayableQuality(null);
    // REPLACED, never cleared: `sourceUrl` therefore never goes null, so the
    // stage, the controls, the rail and the caption overlay all stay mounted,
    // and only the picture goes away while the new rendition opens.
    pinPlaylist(next);
    // On the same commit as the swap, so the buffering pill is already there
    // rather than arriving a `statusChange` later.
    setIsBuffering(true);
    // The list belongs to the manifest being discarded. A single rendition's
    // playlist declares no text renditions at all, so a track left over from
    // the master would be a selection asserted onto a player that has none.
    setSubtitleTracks([]);
    // A different rung is worth its own drop-to-Auto below, and only that: a
    // deliberate switch is not a failure, so the signed-link recovery
    // bookkeeping is left alone — it neither spends an attempt nor gains one.
    qualityFallbackTriedRef.current = false;
  };

  /** Try another allowed rendition when a selected playlist never opens. */
  const dropToFallbackAfterError = useCallback(() => {
    if (qualityFallbackTriedRef.current || sourceEverLoadedRef.current || !activeQuality) return false;
    const alternatives = qualities.filter((quality) =>
      quality.label !== activeQuality.label && !failedSourcesRef.current.has(quality.url)
    );
    const fallback = resolvePlaybackSource(readyPlaylistUrl, alternatives, null, allowAuto);
    if (!fallback || fallback.url === pinnedPlaylistUrl || failedSourcesRef.current.has(fallback.url)) return false;

    qualityFallbackTriedRef.current = true;
    captureResume();
    setUnplayableQuality(activeQuality.label);
    pinPlaylist(fallback);
    setIsBuffering(true);
    setSubtitleTracks([]);
    return true;
  }, [activeQuality, allowAuto, readyPlaylistUrl, qualities, pinnedPlaylistUrl, captureResume, pinPlaylist]);

  /**
   * A caption link dies on the same ~12h schedule and gets the same cure — ask
   * the API once for a fresh response — but with its OWN bookkeeping, never
   * the playback attempt above. Sharing one flag meant a cue fetch that failed
   * (they share a network blip, and the cue query does not retry) spent the
   * single playback try, leaving a later genuine expiry to give up instantly
   * and show an error without ever asking for a fresh link.
   *
   * Tracked per LINK rather than per screen: each newly signed URL is worth an
   * attempt of its own, and a URL already known to fail is never asked about
   * twice — a refetch inside the same signing hour hands back the very same
   * link. Silent by design, too: the video is playing, so nothing here may
   * surface `playbackError`, and on the master the native rendition covers for
   * the overlay meanwhile — though on a pinned rendition there is no such cover
   * to be had; see `nativeFallbackTrack`.
   */
  const activeSubtitleUrl = localUri ? null : remoteSubtitle?.url ?? null;
  useEffect(() => {
    if (!cuesQuery.isError || !activeSubtitleUrl) return;
    if (cueRecoveryUrlRef.current === activeSubtitleUrl) return;
    cueRecoveryUrlRef.current = activeSubtitleUrl;
    refetchStream().catch(() => {});
  }, [cuesQuery.isError, activeSubtitleUrl, refetchStream]);

  /**
   * `popTo`, NOT `navigate`. The player is a root-level fullScreenModal above
   * the tab shell, and in react-navigation 7 `navigate("Main", …)` from here
   * PUSHES a second MainTabNavigator — a tab bar drawn over a video that keeps
   * playing, because this screen is never unmounted and nothing pauses it on
   * blur. `popTo` closes the player, returns to the tab shell already
   * underneath, and pushes Subscribe there; one back press then returns to
   * whatever that tab was showing. Watch position is still flushed by
   * useWatchProgressReporter's unmount effect.
   *
   * Where Subscribe opens depends on what is under the player. Opened from a
   * page reached through Profile (the root "Profile" stack, above the tabs),
   * it is pushed on THAT stack, so Back returns to Profile's page instead of
   * dropping the viewer on Home (owner, 2026-10-07: Profile is not a tab).
   * Otherwise it is pushed on the HOME stack, so a locked title opened from
   * the Media tab finishes on Home rather than back where it was opened —
   * accepted: registering Subscribe on the root stack would lose the floating
   * tab bar it is padded for (theme.layout.tabBarClearance).
   */
  const openedFromProfile = useCallback(() => {
    const { routes } = navigation.getState();
    const at = routes.findIndex((r) => r.key === route.key);
    return at > 0 && routes[at - 1]?.name === "Profile";
  }, [navigation, route.key]);
  const handleSubscribe = () => {
    if (openedFromProfile()) navigation.popTo("Profile", { screen: "Subscribe" });
    else navigation.popTo("Main", { screen: "HomeTab", params: { screen: "Subscribe" } });
  };

  /**
   * Whether this sitting has ever had a picture. Until it has, waiting is
   * allowed to own the screen. After it, an episode swap keeps the screen, its
   * chrome and the rail exactly where they are and waits behind the buffering
   * treatment instead — dropping back to a full-screen spinner is the same
   * "reload" that switching in place set out to remove.
   */
  const [hasStage, setHasStage] = useState(false);

  /**
   * The series outlives the episode, so it is remembered rather than read fresh
   * every time. `useMovie` is keyed on the EPISODE, so for the renders between
   * a swap and the new episode's details landing there is no `seriesId` at all
   * — and letting the rail fall out of the tree for those renders unmounts it,
   * losing its scroll position and flashing exactly the blank the swap avoids.
   * Cleared only when the route sends this screen to a different title.
   */
  const [sessionSeriesId, setSessionSeriesId] = useState<string | null>(null);
  const loadedSeriesId = movieQuery.data?.seriesId ?? null;
  useEffect(() => {
    if (loadedSeriesId) setSessionSeriesId(loadedSeriesId);
  }, [loadedSeriesId]);

  /**
   * The portrait panel under a film — favourite, share and the recommended
   * rail. All of it is the wiring MovieDetails already has, keyed on what is
   * PLAYING rather than on the route, so an in-place swap re-derives it.
   */
  const isFavorite = useIsInWatchlist(offlineOnly ? undefined : movieId);
  const toggleWatchlist = useToggleWatchlist();
  const { mutate: toggleWatchlistMutate } = toggleWatchlist;
  const handleToggleFavorite = useCallback(() => toggleWatchlistMutate(movieId), [toggleWatchlistMutate, movieId]);
  // The title alone, not the record: a refetch hands back a structurally new
  // record with the same title, and this handler need not change for it.
  const movieTitle = movieQuery.data?.title;
  const handleShare = useCallback(() => {
    if (movieTitle) Share.share({ message: movieTitle }).catch(() => {});
  }, [movieTitle]);

  // Not asked until the film's own category is known, and never for an
  // episode — the series rail takes that space. See MovieDetails for why the
  // key must not start category-less.
  const similarCategoryId = movieQuery.data?.categories[0]?.id;
  const similarQuery = useMovies(
    { categoryId: similarCategoryId, limit: 10 },
    { enabled: !!similarCategoryId && !loadedSeriesId },
  );
  /**
   * Memoized, and never a fresh empty array: this feeds the memoized rail
   * through a memoized panel, and a new reference per tick would re-render
   * both four times a second. The placeholder guard is MovieDetails' — while
   * a swap's new key loads, `keepPreviousData` would hold the OLD film's
   * category under a "Recommended" heading, and a held-over list with tappable
   * cards is a wrong list, not a slow one. Re-derived on the new film: the
   * key follows its category and the filter its id.
   */
  const similarMovies = useMemo(() => {
    if (similarQuery.isPlaceholderData) return EMPTY_MOVIES;
    const items = similarQuery.data?.items;
    if (!items || items.length === 0) return EMPTY_MOVIES;
    return items.filter((m) => m.id !== movieId);
  }, [similarQuery.isPlaceholderData, similarQuery.data, movieId]);

  /**
   * Everything that belongs to ONE episode, cleared in ONE place. Anything left
   * behind here is shown by the new episode as if it were its own: the old
   * progress bar and duration, the old captions, the old playback error, a
   * recovery attempt already spent. The pinned link goes too — see its comment
   * above — so the incoming episode's stream is what gets mounted.
   */
  const resetEpisodeState = useCallback(() => {
    setIsPlaying(true);
    setPosition(0);
    setBuffered(0);
    setDuration(0);
    setSubtitleTracks([]);
    setPinnedSource(null);
    setPlaybackError(null);
    setIsBuffering(true);
    setSeekFlash(null);
    if (seekFlashTimer.current) clearTimeout(seekFlashTimer.current);
    // Tap bookkeeping belongs to the episode that was on screen: a pending
    // single-tap would otherwise toggle the controls, and a remembered first
    // tap would pair with a tap on the new episode into a phantom seek.
    if (singleTapTimer.current) clearTimeout(singleTapTimer.current);
    lastTapRef.current = null;
    playbackRecoveryTriedRef.current = false;
    cueRecoveryUrlRef.current = null;
    // A resume left pending by a quality switch belongs to the episode going
    // off — honouring it would seek the NEW episode to the OLD one's second.
    // The new episode resumes from ITS OWN saved position instead (see
    // "RESUME" above — the lookup is keyed on the episode), or starts at 0:00;
    // the remembered quality still applies to it, through the pin effect above.
    clearResumeWait();
    qualityFallbackTriedRef.current = false;
    // Links are per-episode (the movie id is in the path), so nothing here
    // could ever match the incoming episode's — but the set would otherwise
    // grow for the whole of a series sitting, and this is the one place
    // episode-scoped bookkeeping is dropped.
    failedSourcesRef.current.clear();
    // A rung the OUTGOING episode could not play says nothing about this one:
    // each episode is transcoded on its own, so the remembered quality gets a
    // clean hearing here.
    setUnplayableQuality(null);
    // The pre-roll ad needs nothing here: its phase is keyed on the episode
    // (see "PRE-ROLL AD" above), so the swap alone retires the outgoing
    // episode's ad — its player unmounts and is released — and lets the
    // incoming episode be decided afresh.
    //
    // The in-movie ads do (see "IN-MOVIE ADS"): a break on the stage is
    // dropped — its ad player unmounts and is released, with no event, as a
    // pre-roll abandoned by a swap — the question in flight is cancelled, and
    // both schedules stop until the incoming episode's own session starts
    // them again from "RESUME".
    breakDecisionRef.current?.abort.abort();
    breakDecisionRef.current = null;
    if (activeBreakRef.current?.backstop) clearTimeout(activeBreakRef.current.backstop);
    activeBreakRef.current = null;
    pendingBreakAdRef.current = null;
    setBreakSession(null);
    midrollRef.current = MIDROLL_OFF;
    scrubbingRef.current = false;
    setBreakMarkers(NO_MARKERS);
    cornerRef.current = CORNER_OFF;
    viewingCornerRef.current = null;
    setCornerShowing(false);
    // The reporter is about to be re-keyed to the new episode, and it reports
    // from a ref the video ticks into. Zeroing it is what stops the outgoing
    // episode's seconds being written against the incoming episode's id by the
    // next 15s tick, before the new picture has reported a position of its own.
    updatePosition(0);
  }, [updatePosition, clearResumeWait]);

  const playEpisode = useCallback(
    (episodeId: string) => {
      setMovieId(episodeId);
      resetEpisodeState();
      setEpisodeSheetOpen(false);
    },
    [resetEpisodeState],
  );

  /**
   * The route is FOLLOWED, not owned. `setParams` below echoes straight back
   * through `route.params`, and adopting that echo would reset the episode a
   * second time — so the last value this screen itself wrote is remembered, and
   * only a value it did not write (a deep link, a state restore, a fresh
   * navigate onto the already-mounted Player) counts as a request to switch.
   */
  const routeEpisodeRef = useRef(routeMovieId);

  /**
   * The in-place swap itself, shared by the episode rail and the recommended
   * rail below: the mounted screen keeps its stage, chrome and lists, and only
   * what is playing changes. Deliberately keyed on nothing that moves with
   * playback, so the handlers built on it stay stable across the tick.
   */
  const switchTitle = useCallback(
    (nextId: string) => {
      // First, while the reporter is still keyed to the outgoing title.
      reportNow();
      playEpisode(nextId);
      routeEpisodeRef.current = nextId;
      // `setParams` rewrites the params of the route already on screen: no new
      // screen, no teardown, no transition. That is the whole difference from
      // the `navigation.replace` this used to do.
      navigation.setParams({ movieId: nextId });
    },
    [reportNow, playEpisode, navigation],
  );

  /**
   * Memoized because the rail below renders it: this screen re-renders four
   * times a second off the playback tick, and a fresh callback each time would
   * rebuild every episode row along with it.
   */
  const handleSelectEpisode = useCallback(
    (episodeId: string) => {
      if (episodeId === movieId) {
        setEpisodeSheetOpen(false);
        return;
      }
      switchTitle(episodeId);
    },
    [movieId, switchTitle],
  );

  /**
   * A recommended film plays IN PLACE — the episode swap above, applied to a
   * standalone film. No navigation: `navigation.replace` was the "refresh"
   * the `movieId` state exists to remove, and a push would stack a second
   * player over a video that keeps playing underneath.
   *
   * The rail already excludes the playing film, so the same-id case cannot
   * arise from a tap; the guard is for a card tapped in the render between a
   * swap and the rail catching up. The cache is seeded from the card's record
   * first — the catalogue list and the detail endpoint serve the same shape —
   * so the panel shows the new film's details on the very next render instead
   * of falling out of the tree until its request lands. (`useMovie` does not
   * refetch on the swap itself: the seed stamps a fresh dataUpdatedAt and the
   * app-wide staleTime floor applies; it refetches on a later mount once stale.)
   *
   * Route unavailable titles to their details page. Swapping first would
   * tear down the current film before the stream request returns an error.
   */
  const handlePlaySimilar = useCallback(
    (next: Movie) => {
      if (next.id === movieId) return;
      if (!hasAccess(movieAccessType(next), isSubscribed) || next.status !== "PUBLISHED") {
        // popTo, not navigate: the same reasoning as handleSubscribe above —
        // from this root modal, navigate("Main") would push a second tab
        // shell over a video that keeps playing underneath. Like Subscribe,
        // it lands on Profile's stack when the player was opened from there.
        if (openedFromProfile()) {
          navigation.popTo("Profile", { screen: "MovieDetails", params: { movieId: next.id } });
        } else {
          navigation.popTo("Main", {
            screen: "HomeTab",
            params: { screen: "MovieDetails", params: { movieId: next.id } },
          });
        }
        return;
      }
      queryClient.setQueryData<Movie>(["movie", next.id], (current) => current ?? next);
      switchTitle(next.id);
    },
    [movieId, isSubscribed, navigation, queryClient, switchTitle, openedFromProfile],
  );

  /**
   * NEXT EPISODE (owner decision 2026-10-02). The episode after the one
   * playing, in the order the episode list already returns — the same query
   * and cache the rail reads, so no request of its own — played through the
   * very handler a tap on the rail uses: reportNow, the in-place swap, the
   * route kept in step. Null on the last episode, for an episode the list does
   * not carry, and for every film (no series, the query never runs), which is
   * what hides the control.
   */
  const playingSeriesId = loadedSeriesId ?? sessionSeriesId;
  const playerEpisodesQuery = usePlayerEpisodes(playingSeriesId ?? undefined);
  const nextEpisode = useMemo(
    () => (playingSeriesId ? findNextEpisode(playerEpisodesQuery.data?.seasons, movieId) : null),
    [playingSeriesId, playerEpisodesQuery.data, movieId],
  );
  const nextEpisodeId = nextEpisode?.episode.id ?? null;
  const handleNextEpisode = useCallback(() => {
    if (nextEpisodeId) handleSelectEpisode(nextEpisodeId);
  }, [nextEpisodeId, handleSelectEpisode]);
  const nextEpisodeLabel = nextEpisode
    ? t.player.nextEpisodeLabel.replace("{title}", describeEpisode(nextEpisode, t.series.episodeFallbackTitle))
    : undefined;

  useEffect(() => {
    if (routeMovieId === routeEpisodeRef.current) return;
    routeEpisodeRef.current = routeMovieId;
    reportNow();
    playEpisode(routeMovieId);
    // A route change can point anywhere, including a standalone film, so the
    // remembered series may no longer be true of what is playing.
    setSessionSeriesId(null);
  }, [routeMovieId, playEpisode, reportNow]);

  const flashSeek = (zone: TapZone) => {
    setSeekFlash(zone);
    if (seekFlashTimer.current) clearTimeout(seekFlashTimer.current);
    seekFlashTimer.current = setTimeout(() => setSeekFlash(null), SEEK_FLASH_MS);
  };

  const cancelPendingSingleTap = () => {
    if (singleTapTimer.current) {
      clearTimeout(singleTapTimer.current);
      singleTapTimer.current = null;
    }
  };

  /**
   * Single tap and double tap are mutually exclusive: on the side zones the
   * controls toggle is held for the double-tap window, so a seek never flashes
   * the controls on its way past. The centre zone can never start a seek, so it
   * toggles immediately. The seek itself is the same `handleSkip` the skip
   * buttons call — no new playback path.
   */
  const handleZoneTap = (zone: TapZone) => {
    if (zone === "center") {
      cancelPendingSingleTap();
      lastTapRef.current = null;
      toggleControls();
      return;
    }

    const now = Date.now();
    const last = lastTapRef.current;
    if (last && last.zone === zone && now - last.time < DOUBLE_TAP_MS) {
      cancelPendingSingleTap();
      lastTapRef.current = null;
      handleSkip(zone === "left" ? -SKIP_SECONDS : SKIP_SECONDS);
      flashSeek(zone);
      return;
    }

    cancelPendingSingleTap();
    lastTapRef.current = { time: now, zone };
    singleTapTimer.current = setTimeout(() => {
      singleTapTimer.current = null;
      lastTapRef.current = null;
      toggleControls();
    }, DOUBLE_TAP_MS);
  };

  /**
   * The video's three event handlers, kept STABLE across renders. This screen
   * re-renders on every playback tick (4×/s); inline arrows gave VideoPlayer
   * new props each time, so it re-rendered with it. These wrappers never
   * change and call whatever the latest COMMITTED render put in
   * `videoEventsRef` (the layout effect below) — so the handlers still see
   * current state, exactly as the inline arrows did. Native events only
   * arrive after a render has committed, so the ref is always current.
   */
  const videoEventsRef = useRef<VideoEvents | null>(null);
  const handleVideoProgress = useCallback((data: VideoProgress) => videoEventsRef.current?.onProgress(data), []);
  const handleVideoLoad = useCallback((data: VideoLoad) => videoEventsRef.current?.onLoad(data), []);
  const handleVideoError = useCallback((message: string | undefined) => videoEventsRef.current?.onError(message), []);
  const closeEpisodeSheet = useCallback(() => setEpisodeSheetOpen(false), []);

  /**
   * Null only while an episode swap waits for its stream: the stage, and every
   * layer over it, stays mounted with no video in it rather than the screen
   * going away. The old episode's player is gone by then — nothing plays under
   * the spinner. Null, too, for as long as a pre-roll ad holds the stage: the
   * ad's own player is what is mounted there, and the film's only opens once
   * it has gone.
   */
  const sourceUrl = localUri ?? (
    !canStream || !resumeSettled || adStage !== "done"
      ? // Held back until the resume lookup answers and the pre-roll ad is
        // over — see "RESUME" and "PRE-ROLL AD" above. The buffering
        // treatment covers the first wait, exactly as it covers a swap; the
        // ad is its own cover for the second.
        null
      : (pinnedPlaylistUrl ?? (pinnedSource ? null : (desiredSource?.url ?? null))));

  const adPlaying = adStage === "playing";
  // Not while an ad holds the stage — the pre-roll or a break: each covers
  // its own waits, and the film's "no source yet" IS the pre-roll. Before
  // the decision lands the pill shows as it would for a swap.
  const showBuffering = !playbackError && !adPlaying && !breakSession && (isBuffering || !sourceUrl);
  /**
   * When the corner picture may be seen: the film playing on a clear stage —
   * controls down, no rebuffer, no ad, no error, no sheet. The last two
   * minutes are the schedule's own rule (`cornerNearEnd`).
   */
  const cornerCanShow =
    !controlsVisible &&
    isPlaying &&
    !showBuffering &&
    !breakSession &&
    !adPlaying &&
    !playbackError &&
    settingsTab === null &&
    !episodeSheetOpen;

  // The bodies behind the stable handlers above. Set after commit, never
  // during render, so a render React throws away cannot leave its handlers
  // here. No dependency list: every committed render refreshes them.
  useLayoutEffect(() => {
    videoEventsRef.current = {
      onProgress: ({ currentTime, bufferedSeconds }) => {
        // A player rebuilt for a quality switch ticks 0:00 before it has
        // been seeked back. Letting those through would rewind the scrub
        // bar and the caption clock to the start — and, worse, write a
        // zero into the watch-progress reporter for the film being
        // watched. The gate closes at the switch and reopens in `onLoad`,
        // the moment the seek is issued.
        if (pendingResumeRef.current !== null) return;
        setBuffered(bufferedSeconds);
        setPosition(currentTime);
        updatePosition(currentTime);

        // IN-MOVIE ADS. Nothing is scheduled while a break holds the stage;
        // the film's paused ticks (Android keeps sending them) are its own.
        if (activeBreakRef.current) return;
        const step = midrollTick(midrollRef.current, {
          position: currentTime,
          duration: breakDuration,
          playing: isPlaying,
          nowMs: Date.now(),
          scrubbing: scrubbingRef.current,
          // A break crossed under an open sheet, mid-drag on the seek line,
          // or with the app away, is owed and plays on the first tick that
          // may interrupt.
          canInterrupt:
            !scrubbingRef.current &&
            settingsTab === null &&
            !episodeSheetOpen &&
            AppState.currentState === "active",
        });
        commitMidroll(step.state);
        if (step.action.kind === "break") {
          beginBreak(step.action);
          return;
        }
        if (step.action.kind === "prefetch") askBreak(step.action.breakIndex, step.action.breakAtSeconds);

        const cornerBefore = cornerRef.current;
        const cornerAfter = cornerTick(cornerBefore, {
          position: currentTime,
          duration: breakDuration,
          playing: isPlaying,
          rate: preferredSpeed,
          canShow: cornerCanShow && cornerLedgerRef.current.pictureReady,
        });
        if (cornerAfter !== cornerBefore) {
          cornerRef.current = cornerAfter;
          const showing = cornerAfter.phase === "showing";
          if (showing !== (cornerBefore.phase === "showing")) {
            // Each showing mounts the picture afresh; its time counts once painted.
            cornerLedgerRef.current.pictureReady = false;
            setCornerShowing(showing);
          }
        }
      },
      onLoad: ({ durationSeconds }) => {
        setDuration(durationSeconds);
        // This source opened, so any later failure of it is an expiry and
        // not a rung missing from storage — see `dropToFallbackAfterError`.
        sourceEverLoadedRef.current = true;
        const resumeAt = pendingResumeRef.current;
        if (resumeAt === null) return;
        // Cleared BEFORE the seek: from here VideoPlayer's own
        // pendingSeekRef holds the ticks until the reported time is
        // actually near the target, so the resume needs no settling
        // machinery of its own. Clearing first also makes a second,
        // spurious `sourceLoad` mid-playback a no-op, and it retires the
        // give-up backstop the switch armed.
        clearResumeWait();
        // Issued here rather than from the switch, because a seek into a
        // player that has not parsed its manifest yet is unreliable —
        // this is the first moment the new source has a duration.
        // Declared to the break schedule first: a seek this screen makes on
        // its own (resume, quality switch, drop to Auto, recovery) crosses
        // nothing — see "IN-MOVIE ADS".
        commitMidroll(midrollRebase(midrollRef.current, resumeAt));
        videoRef.current?.seek(resumeAt);
      },
      onError: (message) => {
        // The video is only mounted while there is a source (see the stage
        // below), so this never fires without one; the check is for the type.
        if (!sourceUrl) return;
        if (localUri) {
          setPlaybackError(message ?? t.movie.playbackError);
          return;
        }
        // Recorded BEFORE either cure runs, so neither can hand this very
        // link back as the recovery — that is what bounds the two of them
        // when nothing plays at all. See `failedSourcesRef`.
        failedSourcesRef.current.add(sourceUrl);
        // The ladder gets the first word, but only for a source that
        // never opened: a rung that was never uploaded must not cost the
        // stream its one fresh-link attempt, and an expiry mid-film must
        // not be mistaken for one.
        if (dropToFallbackAfterError()) return;
        recoverPlayback(() => setPlaybackError(message ?? t.movie.playbackError));
      },
    };
  });

  /**
   * A full-screen gate is only ever right for a screen with nothing to show.
   * Before the first picture that is still true, so waiting owns the screen as
   * it always did. During an episode swap the queries are loading again — but
   * taking the screen away then would blank the chrome and the rail, which is
   * the reload the viewer complained about, so the render carries on and the
   * buffering treatment over the stage covers the wait instead.
   *
   * A genuine failure still gets its gate: the two below run only once the
   * stream query has settled on an answer, so they cannot fire mid-swap.
   */
  if (download.checking && !hasStage) return <PlayerLoading />;

  if (offlineOnly && !localUri) {
    return (
      <View style={styles.center} accessibilityRole="alert">
        <ThemedText>
          {download.clockChanged
            ? t.downloads.clockChanged
            : download.expired
              ? t.downloads.expired
              : t.downloads.unavailable}
        </ThemedText>
        <Button title={t.common.back} variant="secondary" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  if (canStream && (movieQuery.isLoading || streamQuery.isLoading || playbackTier === "loading") && !hasStage) {
    // The shape of the screen about to land, pulsing — never a spinner.
    return <PlayerLoading />;
  }

  if (canStream && !streamQuery.isLoading && streamQuery.data?.status === "forbidden") {
    return (
      <View style={styles.gate}>
        <StatusBar hidden={false} />
        <LockedOverlay onSubscribe={handleSubscribe} />
        <TopBar transparent onBack={() => navigation.goBack()} />
      </View>
    );
  }

  const qualityUnavailable = playbackTier === "free" && !!readyPlaylistUrl && !allowAuto && qualities.length === 0;
  if (canStream && !streamQuery.isLoading && (streamQuery.data?.status !== "ready" || qualityUnavailable)) {
    const message = qualityUnavailable
      ? t.player.freeQualityUnavailable
      : streamQuery.isError ? t.common.somethingWentWrong : t.movie.notReady;
    return (
      <View style={styles.center} accessibilityRole="alert">
        <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(320)} style={styles.messageBlock}>
          <View style={styles.messageTile}>
            <PlayerGlyph name="alert" size={28} color={theme.colors.textMuted} />
          </View>
          <ThemedText weight="bold" style={[styles.centerText, styles.messageText]}>
            {message}
          </ThemedText>
          {qualityUnavailable && offeredUpgrade && (
            <Button title={t.player.qualityUpgrade.replace("{quality}", offeredUpgrade)} onPress={handleSubscribe} />
          )}
          <Button
            title={t.common.back}
            variant="secondary"
            icon="chevron-back"
            onPress={() => navigation.goBack()}
            style={styles.messageButton}
          />
        </Animated.View>
      </View>
    );
  }

  const movie = movieQuery.data;
  const seriesId = loadedSeriesId ?? sessionSeriesId;
  const showEpisodesRail = !!seriesId && !isFullscreen;
  const episodeLabel = episodeTag(movie?.seasonNumber, movie?.episodeNumber) ?? undefined;

  return (
    <View style={styles.container}>
      <StatusBar hidden />

      {/* Hiding the status bar does not move the physical cutout: in portrait
          the stage starts at y=0, so without this spacer the controls' back
          button and title sit under the notch / Dynamic Island. Fullscreen
          keeps the frame edge-to-edge — its controls inset themselves. */}
      {!isFullscreen && <View style={[styles.cutout, { height: insets.top }]} />}

      <View
        style={isFullscreen ? styles.stageFull : styles.stage}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setStageSize((current) => (current.width === width && current.height === height ? current : { width, height }));
          // Latched HERE, from the stage existing, rather than from the stream
          // response landing: the two queries race on a first open, and
          // latching on the faster one released the waiting screen while the
          // title and the episode rail were still missing, so they popped in
          // afterwards and shifted the layout. The stage can only lay out once
          // the gate below has already released, which keeps a first open
          // exactly as it was while still protecting an episode swap.
          setHasStage(true);
        }}
      >
        {/* The ad holds the stage before the film — see "PRE-ROLL AD". The
            two are never mounted together: `sourceUrl` is null until the ad
            is over, so the film's player only ever opens onto a free stage. */}
        {adPlaying && prerollAd && (
          <PrerollAdPlayer
            // Keyed on the PLAY, not the episode: a different decision for the
            // same episode would be a different file and a different impression.
            key={prerollAd.playbackId}
            ad={prerollAd}
            muted={muted}
            onToggleMute={toggleMute}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
            onBack={handleBack}
            onFinished={handleAdFinished}
          />
        )}

        {sourceUrl && (
          <VideoPlayer
            ref={videoRef}
            // Keyed on the EPISODE, not the link: a fresh signed link for the
            // same episode must keep this instance, because that is the
            // recovery path above doing its work. A different episode is a
            // different sitting for the player and gets a clean one, with none
            // of the previous episode's in-flight seek or subtitle bookkeeping.
            key={movieId}
            playlistUrl={sourceUrl}
            paused={!isPlaying}
            rate={preferredSpeed}
            volume={1}
            muted={muted}
            subtitleTrack={localUri ? null : nativeFallbackTrack}
            subtitleTracksReady={subtitleTracks.length > 0}
            onSubtitleTracksChange={handleSubtitleTracksChange}
            onProgress={handleVideoProgress}
            onLoad={handleVideoLoad}
            onBufferingChange={setIsBuffering}
            onEnd={reportNow}
            onError={handleVideoError}
          />
        )}

        {/* Directly above the picture and below every other layer, so the
            buffering and error scrims dim the caption the way they dim the
            video, and the controls always paint over it. Not during an ad
            (the pre-roll or a break): the caption clock is the film's, and a
            cue would otherwise sit over the advertisement. */}
        {!adPlaying && !breakSession && (
          <SubtitleOverlay
            lines={subtitleLines}
            size={subtitleSize}
            background={subtitleBackground}
            // The same boolean the control bar's own visibility uses — the
            // caption steps up exactly while the bar is there.
            liftForControls={controlsVisible}
            stageWidth={stageSize.width}
            stageHeight={stageSize.height}
            edgeInsets={captionInsets}
            controlsClearance={isFullscreen ? controlsClearance.full : controlsClearance.inline}
          />
        )}

        {/* Waiting is three pulsing dots in a dark pill over a 40% dim —
            never a spinner (Marquee). While the controls show, the dots move
            into the play disc instead and the pill steps aside, so the two
            never stack in the middle of the picture; the disc then reports
            itself busy to screen readers. */}
        {showBuffering && (
          <View style={[StyleSheet.absoluteFill, styles.bufferingOverlay]} pointerEvents="none">
            {!controlsVisible && (
              <View
                style={[styles.bufferingPill, isFullscreen && styles.bufferingPillFull]}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={t.player.buffering}
              >
                <BufferingDots size={isFullscreen ? 7 : 6} />
                <ThemedText
                  variant="caption"
                  weight="bold"
                  color={theme.colors.text}
                  maxFontSizeMultiplier={1.6}
                  style={isFullscreen ? styles.bufferingTextFull : undefined}
                >
                  {t.player.buffering}
                </ThemedText>
              </View>
            )}
          </View>
        )}

        {/*
         * Separate siblings (not a parent wrapping VideoPlayer) so the native
         * video surface never sits between this backdrop and PlayerControls'
         * buttons in the touch-dispatch tree — wrapping Video inside a
         * Pressable let taps on the buttons rendered "on top" fall through to
         * this backdrop instead, since the video surface's own touch handling
         * won responder priority over the later PlayerControls sibling.
         * Three zones instead of one so a double tap on the left/right third
         * can seek; the container itself never becomes a responder.
         *
         * Not during an ad (the pre-roll or a break): it cannot be seeked,
         * and its chrome is always showing, so there is nothing for a tap to
         * toggle — and these zones would sit over that chrome and take its
         * touches.
         */}
        {!adPlaying && !breakSession && (
          <View style={[StyleSheet.absoluteFill, styles.tapZones]} pointerEvents="box-none">
            <Pressable style={styles.tapZone} onPress={() => handleZoneTap("left")} />
            <Pressable style={styles.tapZone} onPress={() => handleZoneTap("center")} />
            <Pressable style={styles.tapZone} onPress={() => handleZoneTap("right")} />
          </View>
        )}

        {/* The corner picture — see "IN-MOVIE ADS". After the tap zones, so
            its link and ✕ take their own touches; it only shows while the
            controls are down, so the top-right is free. Mounted for a
            showing only, faded in and out as its gate opens and closes. */}
        {cornerShowing && corner && (
          <CornerAd
            imageUrl={corner.imageUrl}
            imageWidth={corner.imageWidth}
            imageHeight={corner.imageHeight}
            title={corner.title}
            linkUrl={corner.linkUrl}
            // "Until closed" always gets its ✕ — the schedule's own rule.
            closable={corner.closable || corner.showSeconds === null}
            visible={cornerCanShow && !cornerNearEnd(position, breakDuration)}
            isFullscreen={isFullscreen}
            stageWidth={stageSize.width}
            stageHeight={stageSize.height}
            onOpen={handleCornerOpen}
            onClose={handleCornerClose}
            onVisibleLoaded={handleCornerVisible}
            onError={handleCornerError}
          />
        )}

        {seekFlash && seekFlash !== "center" && <SeekFlash side={seekFlash} seconds={SKIP_SECONDS} />}

        {/* No Retry, as before: playback errors offer Back only (AREA-NOTES). */}
        {playbackError && (
          <Animated.View
            entering={reduceMotion ? undefined : FadeIn.duration(200)}
            style={[StyleSheet.absoluteFill, styles.errorOverlay]}
            pointerEvents="none"
            accessibilityRole="alert"
          >
            <View style={styles.errorDisc}>
              <PlayerGlyph name="warning" size={24} color={theme.colors.danger} />
            </View>
            <ThemedText weight="bold" color={theme.colors.text} style={styles.centerText}>
              {playbackError}
            </ThemedText>
          </Animated.View>
        )}

        <PlayerControls
          // An ad carries its own chrome; the film's stays down until it ends.
          visible={controlsVisible && !adPlaying && !breakSession}
          title={movie?.title ?? ""}
          subtitle={episodeLabel}
          isPlaying={isPlaying}
          onTogglePlay={handleTogglePlay}
          onSkip={handleSkip}
          positionSeconds={position}
          durationSeconds={duration}
          bufferedSeconds={buffered}
          onSeek={handleSeek}
          muted={muted}
          onToggleMute={toggleMute}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onOpenSpeed={() => setSettingsTab("speed")}
          onBack={handleBack}
          speed={preferredSpeed}
          isBuffering={showBuffering}
          onOpenEpisodes={seriesId ? () => setEpisodeSheetOpen(true) : undefined}
          // Undefined hides the control outright: a title with no subtitles at
          // all gets no button, rather than a menu whose only row is "Off".
          onOpenSubtitles={availableSubtitles.length > 0 ? () => setSettingsTab("subtitles") : undefined}
          subtitleTag={activeSubtitle ? subtitleTrackTag(activeSubtitle) : undefined}
          // Same rule as the subtitle control: a title with no ladder to choose
          // from gets no button at all rather than a sheet whose only row is
          // "Auto".
          onOpenQuality={qualities.length > 0 ? () => setSettingsTab("quality") : undefined}
          // The label verbatim, and nothing on Auto — so the badge means "you
          // have left the adaptive default", exactly as the speed control stays
          // bare at 1x. `activeQuality` rather than the stored label, because a
          // title lacking that rung really is playing Auto.
          qualityTag={localUri ? download.item?.quality : activeQuality?.label}
          // Series only, hidden on the last episode — see NEXT EPISODE above.
          onNextEpisode={nextEpisode ? handleNextEpisode : undefined}
          nextEpisodeLabel={nextEpisodeLabel}
          onBottomClearance={handleControlsClearance}
          breakMarkers={breakMarkers}
          onScrubChange={handleScrubChange}
        />

        {/* An ad break — see "IN-MOVIE ADS". Over everything in the stage,
            the film paused and still mounted underneath: black with the
            loading pill (and Back) while the break's ad is decided, then the
            ad on its own player, keyed on the play like the pre-roll. */}
        {breakSession && (
          <View style={[StyleSheet.absoluteFill, styles.breakStage]}>
            {breakSession.ad ? (
              <PrerollAdPlayer
                key={breakSession.ad.playbackId}
                ad={breakSession.ad}
                muted={muted}
                onToggleMute={toggleMute}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                onBack={handleBack}
                onFinished={handleBreakFinished}
                note={t.player.adBreakNote}
              />
            ) : (
              <>
                <AdLoadingPill isFullscreen={isFullscreen} />
                <View
                  style={[
                    styles.breakBack,
                    isFullscreen
                      ? { top: 14 + insets.top, left: Math.max(36, insets.left, insets.right) }
                      : { top: 4, left: 4 },
                  ]}
                >
                  <ChromeButton glyph="back" glyphSize={24} label={t.common.back} onPress={handleBack} />
                </View>
              </>
            )}
          </View>
        )}
      </View>

      {/* Memoized like the film panel below: every prop is state, a
          structurally shared record or a useCallback. */}
      {showEpisodesRail && seriesId && (
        <EpisodesSection
          seriesId={seriesId}
          currentEpisodeId={movieId}
          onSelectEpisode={handleSelectEpisode}
          episode={movie}
          nextEpisode={nextEpisode}
          onNextEpisode={handleNextEpisode}
          bottomInset={insets.bottom}
        />
      )}

      {/* One memoized subtree, so the 4x/s playback tick stops at this line:
          every prop is state, a structurally shared query record, a useMemo
          or a useCallback — nothing here is built per render. */}
      {!isFullscreen && !seriesId && movie && (
        <MoviePortraitDetails
          movie={movie}
          isFavorite={isFavorite}
          onToggleFavorite={handleToggleFavorite}
          onShare={handleShare}
          similarMovies={similarMovies}
          onPlaySimilar={handlePlaySimilar}
          bottomInset={insets.bottom}
        />
      )}

      {/* Mounted only while open: this screen renders four times a second
          off the playback tick, and a closed panel's whole element tree would
          be built on every one of them. Its only state is the tab, seeded from
          the control that opened it, so a fresh mount opens exactly where it
          should. Fullscreen gets the board's right-side panel, portrait a
          bottom sheet with the same tabs and rows. */}
      {settingsTab && (
        <PlayerSettingsSheet
          initialTab={settingsTab}
          layout={isFullscreen ? "panel" : "sheet"}
          onClose={() => setSettingsTab(null)}
          speed={preferredSpeed}
          onSelectSpeed={handleSelectSpeed}
          qualities={qualities}
          showAutoQuality={allowAuto}
          cappedAutoQuality={stream?.maxVideoHeight === 480}
          upgradeQuality={offeredUpgrade}
          onUpgradeQuality={handleSubscribe}
          // What is PLAYING, not what is merely remembered — see `activeQuality`.
          qualityValue={activeQuality?.label ?? null}
          onSelectQuality={handleSelectQuality}
          tracks={availableSubtitles}
          subtitleValue={activeSubtitle}
          onSelectSubtitle={handleSelectSubtitle}
        />
      )}

      {seriesId && (
        <EpisodeSheet
          visible={episodeSheetOpen}
          onClose={closeEpisodeSheet}
          seriesId={seriesId}
          currentEpisodeId={movieId}
          onSelectEpisode={handleSelectEpisode}
          isFullscreen={isFullscreen}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  gate: { flex: 1, backgroundColor: theme.colors.background },
  /** The strip under the cutout reads as part of the black stage, as on the board. */
  cutout: { backgroundColor: "#000" },
  stage: { width: "100%", aspectRatio: 16 / 9, backgroundColor: "#000" },
  stageFull: { flex: 1, backgroundColor: "#000" },
  center: {
    flex: 1,
    backgroundColor: theme.colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing.lg,
  },
  centerText: { textAlign: "center" },
  messageBlock: { alignItems: "center", maxWidth: 420 },
  messageTile: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surfaceElevated,
  },
  messageText: { marginTop: 20, fontSize: 17 },
  messageButton: { marginTop: theme.spacing.lg },
  errorOverlay: {
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: theme.spacing.lg,
    backgroundColor: "rgba(8,8,11,0.8)",
  },
  errorDisc: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.dangerSoft,
  },
  bufferingOverlay: { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(8,8,11,0.4)" },
  bufferingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 40,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: theme.colors.artBadge,
  },
  bufferingPillFull: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22 },
  bufferingTextFull: { fontSize: 14 },
  tapZones: { flexDirection: "row" },
  tapZone: { flex: 1 },
  breakStage: { backgroundColor: "#000" },
  // Where PlayerControls' Back sits, so it is under the viewer's thumb.
  breakBack: { position: "absolute" },
});
