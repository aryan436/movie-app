import { useCallback, useEffect, useState } from 'react';
import { getSocket } from './lib/socket';
import { Home } from './pages/Home';
import { Room } from './pages/Room';

function getRoomIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/room\/([a-zA-Z0-9_-]+)\/?$/);
  return match?.[1] ?? null;
}

export function App() {
  const [roomId, setRoomId] = useState<string | null>(() =>
    getRoomIdFromPath(window.location.pathname),
  );
  const [connected, setConnected] = useState(() => getSocket().connected);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => {
      setConnected(true);
      setConnectionError(null);
    };
    const onDisconnect = () => setConnected(false);
    const onConnectError = (err: Error) => {
      setConnected(false);
      setConnectionError(err.message);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);

    setConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
    };
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoomId(getRoomIdFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToRoom = useCallback((nextRoomId: string) => {
    const nextPath = `/room/${encodeURIComponent(nextRoomId)}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setRoomId(nextRoomId);
  }, []);

  const navigateHome = useCallback(() => {
    if (window.location.pathname !== '/') {
      window.history.pushState(null, '', '/');
    }
    setRoomId(null);
  }, []);

  if (roomId) {
    return <Room roomId={roomId} connected={connected} onLeave={navigateHome} />;
  }

  return (
    <Home
      connected={connected}
      connectionError={connectionError}
      onEnterRoom={navigateToRoom}
    />
  );
}
