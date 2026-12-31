import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type Playback,
  type RtcIcePayload,
  type RtcSdpPayload,
} from '@watchroom/shared';
import { getSocket } from '../lib/socket';
import {
  DEFAULT_STREAM_QUALITY_BPS,
  applyMaxVideoBitrate,
  fetchRtcConfig,
  getEffectiveBitrateBps,
  isSupportedStreamHostBrowser,
  readVideoStats,
  type CaptureVideoElement,
  type StatsCursor,
  type StreamConnectionState,
  type StreamStats,
} from './rtcHelpers';

const STREAM_TIME_INTERVAL_MS = 500;
const ECHO_SUPPRESS_MS = 350;
const SEEK_BUFFER_GRACE_MS = 1_500;
const HOST_BUFFER_DEBOUNCE_MS = 800;

type HostAudioGraph = {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  hostGain: GainNode;
  streamDest: MediaStreamAudioDestinationNode;
  videoEl: HTMLVideoElement;
};

type UseHostStreamOptions = {
  videoRef: RefObject<HTMLVideoElement | null>;
  src: string | null;
  viewerConnected: boolean;
  playback: Playback;
  hostVolume: number;
  hostMuted: boolean;
};

export type HostStreamResult = {
  supported: boolean;
  connectionState: StreamConnectionState;
  error: string | null;
  stats: StreamStats | null;
  selectedQualityBps: number;
  serverMaxBitrateBps: number;
  appliedBitrateBps: number | null;
  setQualityBps: (bps: number) => void;
  startStreaming: (forceNewConnection?: boolean) => Promise<void>;
  requestPlay: () => void;
  requestPause: () => void;
  requestSeek: (position: number) => void;
  notifyMetadata: (duration: number) => void;
};

export function useHostStream({
  videoRef,
  src,
  viewerConnected,
  playback,
  hostVolume,
  hostMuted,
}: UseHostStreamOptions): HostStreamResult {
  const [supported] = useState(() => isSupportedStreamHostBrowser());
  const [connectionState, setConnectionState] = useState<StreamConnectionState>(
    viewerConnected ? 'waiting-for-file' : 'waiting-for-viewer',
  );
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<StreamStats | null>(null);
  const [selectedQualityBps, setSelectedQualityBps] = useState<number>(DEFAULT_STREAM_QUALITY_BPS);
  const [serverMaxBitrateBps, setServerMaxBitrateBps] = useState<number>(DEFAULT_STREAM_QUALITY_BPS);
  const [appliedBitrateBps, setAppliedBitrateBps] = useState<number | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RtcIcePayload['candidate'][]>([]);
  const audioGraphRef = useRef<HostAudioGraph | null>(null);
  const capturedStreamRef = useRef<MediaStream | null>(null);
  const statsCursorRef = useRef<StatsCursor | null>(null);
  const maxBitrateRef = useRef<number>(DEFAULT_STREAM_QUALITY_BPS);
  const selectedQualityRef = useRef<number>(DEFAULT_STREAM_QUALITY_BPS);
  const hostVolumeRef = useRef(hostVolume);
  const hostMutedRef = useRef(hostMuted);
  const playbackRef = useRef(playback);
  const hasStreamedOnceRef = useRef(false);
  const appliedSeqRef = useRef(-1);
  const suppressEchoUntilRef = useRef(0);
  const suppressBufferUntilRef = useRef(0);
  const bufferDebounceRef = useRef<number | null>(null);
  const isBufferingSentRef = useRef(false);

  hostVolumeRef.current = hostVolume;
  hostMutedRef.current = hostMuted;
  playbackRef.current = playback;
  selectedQualityRef.current = selectedQualityBps;

  // Fetch server's upper bitrate limit immediately so quality options reflect STREAM_MAX_VIDEO_BITRATE_BPS
  useEffect(() => {
    let cancelled = false;
    void fetchRtcConfig(getSocket())
      .then(({ maxVideoBitrateBps }) => {
        if (cancelled) {
          return;
        }
        maxBitrateRef.current = maxVideoBitrateBps;
        setServerMaxBitrateBps(maxVideoBitrateBps);
        setSelectedQualityBps((prev) => getEffectiveBitrateBps(prev, maxVideoBitrateBps));
      })
      .catch(() => {
        // Keep default 6 Mbps limit if config fetch fails before start
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setQualityBps = useCallback((bps: number) => {
    const effective = getEffectiveBitrateBps(bps, maxBitrateRef.current);
    selectedQualityRef.current = effective;
    setSelectedQualityBps(effective);

    const pc = pcRef.current;
    if (pc && pc.connectionState !== 'closed') {
      void applyMaxVideoBitrate(pc, effective)
        .then((applied) => {
          if (applied) {
            setAppliedBitrateBps(effective);
          }
        })
        .catch(() => {
          // Some browsers/codecs may reject parameter changes transiently
        });
    }
  }, []);

  // Keep host local speaker gain strictly decoupled from the WebRTC audio track
  useEffect(() => {
    const graph = audioGraphRef.current;
    if (!graph) {
      return;
    }
    graph.hostGain.gain.value = hostMuted ? 0 : hostVolume;
  }, [hostVolume, hostMuted]);

  const emitStreamTime = useCallback((video: HTMLVideoElement | null) => {
    if (!video) {
      return;
    }
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const currentTime = Number.isFinite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : 0;
    getSocket().emit(CLIENT_EVENTS.STREAM_TIME, { currentTime, duration });
  }, []);

  const clearBufferDebounce = useCallback(() => {
    if (bufferDebounceRef.current !== null) {
      window.clearTimeout(bufferDebounceRef.current);
      bufferDebounceRef.current = null;
    }
  }, []);

  const suppressEcho = useCallback((durationMs: number = ECHO_SUPPRESS_MS) => {
    suppressEchoUntilRef.current = Math.max(
      suppressEchoUntilRef.current,
      performance.now() + durationMs,
    );
  }, []);

  const ensureAudioGraph = useCallback((video: HTMLVideoElement): HostAudioGraph | null => {
    if (audioGraphRef.current && audioGraphRef.current.videoEl === video) {
      return audioGraphRef.current;
    }
    if (typeof AudioContext === 'undefined') {
      return null;
    }

    // Ensure the HTMLMediaElement itself always outputs full unmuted audio to Web Audio
    video.muted = false;
    video.volume = 1;

    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(video);
    const hostGain = ctx.createGain();
    hostGain.gain.value = hostMutedRef.current ? 0 : hostVolumeRef.current;
    const streamDest = ctx.createMediaStreamDestination();

    // Local speakers go through hostGain; WebRTC stream taps raw source pre-gain
    source.connect(hostGain);
    hostGain.connect(ctx.destination);
    source.connect(streamDest);

    const graph: HostAudioGraph = { ctx, source, hostGain, streamDest, videoEl: video };
    audioGraphRef.current = graph;
    return graph;
  }, []);

  const ensureVideoTrackAlive = useCallback(() => {
    const pc = pcRef.current;
    const video = videoRef.current as CaptureVideoElement | null;
    if (!pc || !video || typeof video.captureStream !== 'function') {
      return;
    }
    const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (!videoSender) {
      return;
    }
    if (videoSender.track && videoSender.track.readyState === 'live') {
      return;
    }
    // Recapture and swap in-place so the peer connection never tears down
    const fresh = video.captureStream();
    const freshTrack = fresh.getVideoTracks()[0];
    if (freshTrack) {
      capturedStreamRef.current = fresh;
      void videoSender.replaceTrack(freshTrack);
    }
  }, [videoRef]);

  const closePeerConnection = useCallback(() => {
    const pc = pcRef.current;
    if (pc) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    statsCursorRef.current = null;
    setStats(null);
  }, []);

  const startStreaming = useCallback(async (forceNewConnection: boolean = false) => {
    if (!supported) {
      setError(
        'Streaming requires desktop Chrome or Edge. Firefox, Safari, and mobile browsers cannot host a stream.',
      );
      return;
    }

    const video = videoRef.current as CaptureVideoElement | null;
    if (!video || !src) {
      setError('Pick a movie file first.');
      return;
    }
    if (!viewerConnected) {
      setConnectionState('waiting-for-viewer');
      return;
    }
    if (typeof video.captureStream !== 'function') {
      setError('This browser does not support video.captureStream(). Use desktop Chrome or Edge.');
      return;
    }

    setError(null);
    setConnectionState('connecting');

    try {
      const socket = getSocket();
      const { iceServers, maxVideoBitrateBps } = await fetchRtcConfig(socket);
      maxBitrateRef.current = maxVideoBitrateBps;
      setServerMaxBitrateBps(maxVideoBitrateBps);
      const targetBitrate = getEffectiveBitrateBps(selectedQualityRef.current, maxVideoBitrateBps);
      selectedQualityRef.current = targetBitrate;
      setSelectedQualityBps(targetBitrate);

      // Route audio through Web Audio before capturing so host mute/volume never affects viewer
      const graph = ensureAudioGraph(video);
      if (graph && graph.ctx.state === 'suspended') {
        await graph.ctx.resume();
      }

      // Ensure video element has full unmuted audio internally while hostGain controls speakers
      video.muted = false;
      video.volume = 1;

      const captured = video.captureStream();
      capturedStreamRef.current = captured;
      const videoTracks = captured.getVideoTracks();
      if (videoTracks.length === 0) {
        throw new Error('Could not capture a video track from the selected file.');
      }

      const outgoingStream = new MediaStream();
      for (const track of videoTracks) {
        outgoingStream.addTrack(track);
      }
      if (graph) {
        for (const audioTrack of graph.streamDest.stream.getAudioTracks()) {
          outgoingStream.addTrack(audioTrack);
        }
      } else {
        for (const audioTrack of captured.getAudioTracks()) {
          outgoingStream.addTrack(audioTrack);
        }
      }

      // Mark host ready so either peer can control play/pause/seek
      socket.emit(CLIENT_EVENTS.MEMBER_READY, { ready: true });
      emitStreamTime(video);

      // If an active PC already exists (e.g. changing movie file), replace tracks in-place
      if (
        !forceNewConnection &&
        pcRef.current &&
        pcRef.current.connectionState === 'connected'
      ) {
        const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        const nextVideoTrack = videoTracks[0];
        if (videoSender && nextVideoTrack) {
          await videoSender.replaceTrack(nextVideoTrack);
          setConnectionState('connected');
          return;
        }
      }

      hasStreamedOnceRef.current = true;
      closePeerConnection();
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      for (const track of outgoingStream.getTracks()) {
        pc.addTrack(track, outgoingStream);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const json = event.candidate.toJSON();
          socket.emit(CLIENT_EVENTS.RTC_ICE, {
            candidate: {
              candidate: json.candidate ?? '',
              sdpMid: json.sdpMid ?? null,
              sdpMLineIndex: json.sdpMLineIndex ?? null,
              usernameFragment: json.usernameFragment ?? null,
            },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        switch (pc.connectionState) {
          case 'connected': {
            setConnectionState('connected');
            setError(null);
            const target = getEffectiveBitrateBps(selectedQualityRef.current, maxBitrateRef.current);
            void applyMaxVideoBitrate(pc, target)
              .then((applied) => {
                if (applied) {
                  setAppliedBitrateBps(target);
                }
              })
              .catch(() => {
                // Some codecs/browsers reject maxBitrate tuning silently
              });
            break;
          }
          case 'connecting':
          case 'new':
            setConnectionState('connecting');
            break;
          case 'disconnected':
            setConnectionState('reconnecting');
            break;
          case 'failed':
            setConnectionState('failed');
            setError(
              'Peer-to-peer connection failed. A strict network or firewall may require a TURN server.',
            );
            break;
          case 'closed':
            break;
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const initialTarget = getEffectiveBitrateBps(selectedQualityRef.current, maxBitrateRef.current);
      await applyMaxVideoBitrate(pc, initialTarget)
        .then((applied) => {
          if (applied) {
            setAppliedBitrateBps(initialTarget);
          }
        })
        .catch(() => {
          // Retry once connected
        });

      if (offer.sdp) {
        socket.emit(CLIENT_EVENTS.RTC_OFFER, {
          sdp: { type: 'offer', sdp: offer.sdp },
        });
      }
    } catch (err) {
      setConnectionState('failed');
      setError(err instanceof Error ? err.message : 'Failed to start WebRTC stream.');
    }
  }, [closePeerConnection, emitStreamTime, ensureAudioGraph, src, supported, videoRef, viewerConnected]);

  // Apply authoritative server playback state to the host <video> (no drift correction)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) {
      return;
    }
    if (playback.seq <= appliedSeqRef.current) {
      return;
    }
    appliedSeqRef.current = playback.seq;

    if (!playback.playing) {
      suppressEcho();
      if (!video.paused) {
        video.pause();
      }
      if (Math.abs(video.currentTime - playback.position) > 0.15) {
        suppressBufferUntilRef.current = performance.now() + SEEK_BUFFER_GRACE_MS;
        clearBufferDebounce();
        video.currentTime = playback.position;
      }
      emitStreamTime(video);
      return;
    }

    // Playing: seek if significantly different, then play (keeping PC & senders intact)
    if (Math.abs(video.currentTime - playback.position) > 0.35) {
      suppressEcho();
      suppressBufferUntilRef.current = performance.now() + SEEK_BUFFER_GRACE_MS;
      clearBufferDebounce();
      video.currentTime = playback.position;
    }
    if (video.paused) {
      suppressEcho();
      void video.play().catch(() => {
        setError('Could not resume host playback. Click Play again.');
      });
    }
    ensureVideoTrackAlive();
    emitStreamTime(video);
  }, [playback, src, clearBufferDebounce, emitStreamTime, ensureVideoTrackAlive, suppressEcho, videoRef]);

  // Periodically send host time & duration to viewer while playing
  useEffect(() => {
    if (!src || !viewerConnected) {
      return;
    }
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (video) {
        emitStreamTime(video);
      }
    }, STREAM_TIME_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [src, viewerConnected, emitStreamTime, videoRef]);

  // Listen for external pause, seeking, buffering (with seek grace & debounce), and track liveness
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) {
      return;
    }

    const clearBuffering = () => {
      clearBufferDebounce();
      if (isBufferingSentRef.current) {
        isBufferingSentRef.current = false;
        getSocket().emit(CLIENT_EVENTS.MEMBER_BUFFERING, { buffering: false });
      }
    };

    const onPause = () => {
      if (performance.now() < suppressEchoUntilRef.current || video.ended) {
        return;
      }
      if (playbackRef.current.playing) {
        getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
          action: 'pause',
          position: video.currentTime,
        });
      }
    };

    const onSeeking = () => {
      suppressBufferUntilRef.current = performance.now() + SEEK_BUFFER_GRACE_MS;
      clearBufferDebounce();
    };

    const onSeeked = () => {
      suppressBufferUntilRef.current = performance.now() + SEEK_BUFFER_GRACE_MS;
      clearBuffering();
      ensureVideoTrackAlive();
      emitStreamTime(video);
    };

    const onWaiting = () => {
      // Short host buffers during a seek must never pause the room
      if (
        video.seeking ||
        performance.now() < suppressBufferUntilRef.current ||
        !playbackRef.current.playing
      ) {
        return;
      }
      if (bufferDebounceRef.current !== null || isBufferingSentRef.current) {
        return;
      }
      bufferDebounceRef.current = window.setTimeout(() => {
        bufferDebounceRef.current = null;
        if (
          !video.seeking &&
          performance.now() >= suppressBufferUntilRef.current &&
          playbackRef.current.playing &&
          video.readyState < 3
        ) {
          isBufferingSentRef.current = true;
          getSocket().emit(CLIENT_EVENTS.MEMBER_BUFFERING, { buffering: true });
        }
      }, HOST_BUFFER_DEBOUNCE_MS);
    };

    const onPlaying = () => {
      clearBuffering();
      ensureVideoTrackAlive();
      emitStreamTime(video);
    };

    const onEnded = () => {
      clearBuffering();
      if (playbackRef.current.playing) {
        const dur = Number.isFinite(video.duration) ? video.duration : video.currentTime;
        getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
          action: 'pause',
          position: dur,
        });
      }
    };

    video.addEventListener('pause', onPause);
    video.addEventListener('seeking', onSeeking);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('canplay', clearBuffering);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);

    return () => {
      video.removeEventListener('pause', onPause);
      video.removeEventListener('seeking', onSeeking);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('canplay', clearBuffering);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnded);
      clearBuffering();
    };
  }, [src, clearBufferDebounce, emitStreamTime, ensureVideoTrackAlive, videoRef]);

  // Listen for viewer SDP answers and ICE candidates
  useEffect(() => {
    const socket = getSocket();

    const onAnswer = async (payload: RtcSdpPayload) => {
      const pc = pcRef.current;
      if (!pc || payload.sdp.type !== 'answer') {
        return;
      }
      try {
        await pc.setRemoteDescription(payload.sdp);
        const queued = pendingIceRef.current.splice(0);
        for (const candidate of queued) {
          await pc.addIceCandidate(candidate);
        }
      } catch (err) {
        setConnectionState('failed');
        setError(err instanceof Error ? err.message : 'Failed to apply viewer answer.');
      }
    };

    const onIce = async (payload: RtcIcePayload) => {
      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) {
        pendingIceRef.current.push(payload.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(payload.candidate);
      } catch {
        // Ignore stale ICE candidates
      }
    };

    const onRenegotiate = () => {
      // Viewer reconnected or clicked Retry: create a fresh peer connection and offer
      if (viewerConnected && src && hasStreamedOnceRef.current) {
        void startStreaming(true);
      }
    };

    socket.on(SERVER_EVENTS.RTC_ANSWER, (payload) => void onAnswer(payload));
    socket.on(SERVER_EVENTS.RTC_ICE, (payload) => void onIce(payload));
    socket.on(SERVER_EVENTS.RTC_RENEGOTIATE, onRenegotiate);

    return () => {
      socket.off(SERVER_EVENTS.RTC_ANSWER);
      socket.off(SERVER_EVENTS.RTC_ICE);
      socket.off(SERVER_EVENTS.RTC_RENEGOTIATE, onRenegotiate);
    };
  }, [src, startStreaming, viewerConnected]);

  // Poll outbound video stats (resolution + actual bitrate)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState !== 'connected') {
        return;
      }
      void readVideoStats(pc, 'outbound', statsCursorRef.current).then((result) => {
        statsCursorRef.current = result.cursor;
        if (result.stats) {
          setStats(result.stats);
        }
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  // Update waiting state cleanly when viewer or file changes.
  // Also pause host local preview if viewer disconnects before the server reports playing.
  useEffect(() => {
    if (!viewerConnected) {
      closePeerConnection();
      setConnectionState('waiting-for-viewer');
      const video = videoRef.current;
      if (video && !video.paused) {
        suppressEcho();
        video.pause();
        emitStreamTime(video);
      }
      return;
    }
    if (!src) {
      closePeerConnection();
      setConnectionState('waiting-for-file');
      getSocket().emit(CLIENT_EVENTS.MEMBER_READY, { ready: false });
    }
  }, [viewerConnected, src, closePeerConnection, emitStreamTime, suppressEcho, videoRef]);

  // Clean up peer connection and AudioContext on unmount
  useEffect(() => {
    return () => {
      clearBufferDebounce();
      closePeerConnection();
      const graph = audioGraphRef.current;
      if (graph) {
        void graph.ctx.close();
        audioGraphRef.current = null;
      }
    };
  }, [clearBufferDebounce, closePeerConnection]);

  const requestPlay = useCallback(() => {
    const position = videoRef.current?.currentTime ?? playbackRef.current.position;
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, { action: 'play', position });
  }, [videoRef]);

  const requestPause = useCallback(() => {
    const position = videoRef.current?.currentTime ?? playbackRef.current.position;
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, { action: 'pause', position });
  }, [videoRef]);

  const requestSeek = useCallback((position: number) => {
    suppressBufferUntilRef.current = performance.now() + SEEK_BUFFER_GRACE_MS;
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
      action: 'seek',
      position: Math.max(0, position),
    });
  }, []);

  const notifyMetadata = useCallback((duration: number) => {
    const video = videoRef.current;
    if (video) {
      getSocket().emit(CLIENT_EVENTS.FILE_SET, {
        size: 0,
        duration: Math.max(0.1, duration),
        hash: '0'.repeat(64),
      });
      emitStreamTime(video);
    }
  }, [emitStreamTime, videoRef]);

  return {
    supported,
    connectionState,
    error,
    stats,
    selectedQualityBps,
    serverMaxBitrateBps,
    appliedBitrateBps,
    setQualityBps,
    startStreaming,
    requestPlay,
    requestPause,
    requestSeek,
    notifyMetadata,
  };
}
