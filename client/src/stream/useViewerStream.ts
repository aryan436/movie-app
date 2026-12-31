import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type RtcIcePayload,
  type RtcSdpPayload,
  type StreamTimePayload,
} from '@watchroom/shared';
import { getSocket } from '../lib/socket';
import {
  fetchRtcConfig,
  readVideoStats,
  shouldViewerAutoPlay,
  type StatsCursor,
  type StreamConnectionState,
  type StreamStats,
} from './rtcHelpers';

type UseViewerStreamOptions = {
  videoRef: RefObject<HTMLVideoElement | null>;
  hostConnected: boolean;
  connected: boolean;
  isReconnect: boolean;
  playbackPlaying: boolean;
  playbackSeq: number;
  playbackHasLastAction: boolean;
};

export type ViewerStreamResult = {
  connectionState: StreamConnectionState;
  error: string | null;
  autoplayBlocked: boolean;
  hasStream: boolean;
  stats: StreamStats | null;
  hostTime: number;
  hostDuration: number;
  tapToJoin: () => void;
  retryConnection: () => void;
  requestPlay: () => void;
  requestPause: () => void;
  requestSeek: (position: number) => void;
};

export function useViewerStream({
  videoRef,
  hostConnected,
  connected,
  isReconnect,
  playbackPlaying,
  playbackSeq,
  playbackHasLastAction,
}: UseViewerStreamOptions): ViewerStreamResult {
  const [connectionState, setConnectionState] = useState<StreamConnectionState>('waiting-for-host');
  const [error, setError] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [hasStream, setHasStream] = useState(false);
  const [stats, setStats] = useState<StreamStats | null>(null);
  const [hostTime, setHostTime] = useState(0);
  const [hostDuration, setHostDuration] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RtcIcePayload['candidate'][]>([]);
  const statsCursorRef = useRef<StatsCursor | null>(null);
  const hostTimeRef = useRef(0);
  const isReconnectRef = useRef(isReconnect);
  const playbackPlayingRef = useRef(playbackPlaying);
  const playbackSeqRef = useRef(playbackSeq);
  const playbackHasLastActionRef = useRef(playbackHasLastAction);
  const hasJoinedOnceRef = useRef(false);

  hostTimeRef.current = hostTime;
  isReconnectRef.current = isReconnect;
  playbackPlayingRef.current = playbackPlaying;
  playbackSeqRef.current = playbackSeq;
  playbackHasLastActionRef.current = playbackHasLastAction;

  const closePeerConnection = useCallback(() => {
    const pc = pcRef.current;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    statsCursorRef.current = null;
    remoteStreamRef.current = null;
    setHasStream(false);
    setStats(null);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [videoRef]);

  const tryPlayRemote = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.srcObject) {
      return;
    }
    void video
      .play()
      .then(() => {
        setAutoplayBlocked(false);
        getSocket().emit(CLIENT_EVENTS.MEMBER_READY, { ready: true });
        const allowAutoPlay = shouldViewerAutoPlay({
          isReconnect: isReconnectRef.current,
          hasStartedOnce: hasJoinedOnceRef.current,
          playbackPlaying: playbackPlayingRef.current,
          playbackSeq: playbackSeqRef.current,
          hasLastAction: playbackHasLastActionRef.current,
        });
        if (!hasJoinedOnceRef.current) {
          hasJoinedOnceRef.current = true;
        }
        if (allowAutoPlay) {
          getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
            action: 'play',
            position: hostTimeRef.current,
          });
        }
      })
      .catch(() => {
        setAutoplayBlocked(true);
      });
  }, [videoRef]);

  const retryConnection = useCallback(() => {
    setError(null);
    setConnectionState('connecting');
    hasJoinedOnceRef.current = true;
    getSocket().emit(CLIENT_EVENTS.RTC_RENEGOTIATE);
  }, []);

  // Automatically request renegotiation when connected to a live host (e.g. after refresh/reconnect)
  useEffect(() => {
    if (!connected || !hostConnected) {
      return;
    }
    getSocket().emit(CLIENT_EVENTS.RTC_RENEGOTIATE);
  }, [connected, hostConnected]);

  const tapToJoin = useCallback(() => {
    setAutoplayBlocked(false);
    tryPlayRemote();
  }, [tryPlayRemote]);

  useEffect(() => {
    const socket = getSocket();

    const onOffer = async (payload: RtcSdpPayload) => {
      if (payload.sdp.type !== 'offer') {
        return;
      }

      setError(null);
      setConnectionState('connecting');

      try {
        const { iceServers } = await fetchRtcConfig(socket);
        closePeerConnection();

        const pc = new RTCPeerConnection({ iceServers });
        pcRef.current = pc;

        const stream = new MediaStream();
        remoteStreamRef.current = stream;

        pc.ontrack = (event) => {
          stream.addTrack(event.track);
          const video = videoRef.current;
          if (video && video.srcObject !== stream) {
            video.srcObject = stream;
          }
          setHasStream(true);
          tryPlayRemote();
        };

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
            case 'connected':
              setConnectionState('connected');
              setError(null);
              break;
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

        await pc.setRemoteDescription(payload.sdp);
        const queued = pendingIceRef.current.splice(0);
        for (const candidate of queued) {
          await pc.addIceCandidate(candidate);
        }

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (answer.sdp) {
          socket.emit(CLIENT_EVENTS.RTC_ANSWER, {
            sdp: { type: 'answer', sdp: answer.sdp },
          });
        }
      } catch (err) {
        setConnectionState('failed');
        setError(err instanceof Error ? err.message : 'Failed to connect to host stream.');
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

    const onStreamTime = (payload: StreamTimePayload) => {
      setHostTime(payload.currentTime);
      if (payload.duration > 0) {
        setHostDuration(payload.duration);
      }
    };

    socket.on(SERVER_EVENTS.RTC_OFFER, (payload) => void onOffer(payload));
    socket.on(SERVER_EVENTS.RTC_ICE, (payload) => void onIce(payload));
    socket.on(SERVER_EVENTS.STREAM_TIME, onStreamTime);

    return () => {
      socket.off(SERVER_EVENTS.RTC_OFFER);
      socket.off(SERVER_EVENTS.RTC_ICE);
      socket.off(SERVER_EVENTS.STREAM_TIME, onStreamTime);
      closePeerConnection();
    };
  }, [closePeerConnection, tryPlayRemote, videoRef]);

  // Poll inbound video stats (actual received resolution + bitrate)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState !== 'connected') {
        return;
      }
      void readVideoStats(pc, 'inbound', statsCursorRef.current).then((result) => {
        statsCursorRef.current = result.cursor;
        if (result.stats) {
          setStats(result.stats);
        }
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!hostConnected) {
      closePeerConnection();
      setConnectionState('waiting-for-host');
    }
  }, [hostConnected, closePeerConnection]);

  const requestPlay = useCallback(() => {
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
      action: 'play',
      position: hostTimeRef.current,
    });
  }, []);

  const requestPause = useCallback(() => {
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
      action: 'pause',
      position: hostTimeRef.current,
    });
  }, []);

  const requestSeek = useCallback((position: number) => {
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
      action: 'seek',
      position: Math.max(0, position),
    });
  }, []);

  return {
    connectionState,
    error,
    autoplayBlocked,
    hasStream,
    stats,
    hostTime,
    hostDuration,
    tapToJoin,
    retryConnection,
    requestPlay,
    requestPause,
    requestSeek,
  };
}
