import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import { getBaseUrl } from '../api';

const ScannerContext = createContext({
  socket: null,
  scannerConnected: false,
  scannerCount: 0,
});

export function ScannerProvider({ children }) {
  const [socket, setSocket] = useState(null);
  const [scannerConnected, setScannerConnected] = useState(false);
  const [scannerCount, setScannerCount] = useState(0);
  const prevConnectedRef = useRef(null);

  useEffect(() => {
    let active = true;
    let sock = null;

    async function connect() {
      let targetUrl = getBaseUrl() || window.location.origin;
      if (window.electronAPI?.getServerPort) {
        try {
          const port = await window.electronAPI.getServerPort();
          if (port) targetUrl = `http://127.0.0.1:${port}`;
        } catch {}
      }

      if (!active) return;

      sock = io(targetUrl, {
        auth: { role: 'desktop' },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1500,
      });

      sock.on('scanner-status', (status) => {
        const connected = Boolean(status?.connected);
        const count = Number(status?.count || 0);
        setScannerConnected(connected);
        setScannerCount(count);

        if (prevConnectedRef.current !== null && prevConnectedRef.current !== connected) {
          if (connected) {
            toast.success('HP Scanner terhubung', { duration: 2500 });
          } else {
            toast('HP Scanner terputus', { icon: '📱', duration: 2500 });
          }
        }
        prevConnectedRef.current = connected;
      });

      setSocket(sock);
    }

    connect();

    return () => {
      active = false;
      if (sock) {
        sock.disconnect();
      }
    };
  }, []);

  return (
    <ScannerContext.Provider value={{ socket, scannerConnected, scannerCount }}>
      {children}
    </ScannerContext.Provider>
  );
}

export const useScanner = () => useContext(ScannerContext);
