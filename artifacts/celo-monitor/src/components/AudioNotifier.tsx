import React, { useEffect, useRef, useState } from "react";
import { useGetRecentTransactions } from "@workspace/api-client-react";
import type { Transaction } from "@workspace/api-client-react";
import { AnimatePresence, motion } from "framer-motion";
import { Volume2, VolumeX, AlertCircle, X, DollarSign } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface AudioNotifierProps {
  hasInteracted: boolean;
}

type Notification = Transaction & { id: string };

export function AudioNotifier({ hasInteracted }: AudioNotifierProps) {
  // Poll every 30 seconds
  const { data } = useGetRecentTransactions({
    query: {
      refetchInterval: 30000,
    }
  });

  const seenHashes = useRef<Set<string>>(new Set());
  const [queue, setQueue] = useState<Notification[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // 1. Process incoming data to queue new large transactions
  useEffect(() => {
    if (!data?.transactions) return;

    let newNotifs: Notification[] = [];
    
    data.transactions.forEach(tx => {
      if (!seenHashes.current.has(tx.hash)) {
        seenHashes.current.add(tx.hash);
        
        // Ensure only transactions >= $1000 trigger audio
        if (tx.amountUSD >= 1000) {
          const w = tx.wallet.toLowerCase();
          if (w === "usa" || w === "eropa") {
            newNotifs.push({ ...tx, id: tx.hash });
          }
        }
      }
    });

    if (newNotifs.length > 0) {
      setQueue(prev => [...prev, ...newNotifs]);
    }
  }, [data]);

  // 2. Manage audio playback based on queue
  useEffect(() => {
    // Only attempt to play if user has interacted, we aren't currently playing something, and queue has items
    if (hasInteracted && !playingId && queue.length > 0) {
      const next = queue[0];
      setPlayingId(next.id);
      
      const isUSA = next.wallet.toLowerCase() === "usa";
      const audioSrc = isUSA 
        ? `${import.meta.env.BASE_URL}USA.mp3` 
        : `${import.meta.env.BASE_URL}EROPA.mp3`;

      const audio = new Audio(audioSrc);
      audio.loop = true;
      audio.volume = 0.8;
      
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch(e => console.error("[AudioNotifier] Auto-play prevented:", e));
      }
      
      audioRef.current = audio;
    }
  }, [queue, playingId, hasInteracted]);

  // 3. Cleanup on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const handleStop = (id: string) => {
    // If the one being stopped is the currently playing one, stop the audio
    if (playingId === id && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
      setPlayingId(null);
    }
    
    // Remove from queue
    setQueue(prev => prev.filter(n => n.id !== id));
  };

  const handleDismissAll = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingId(null);
    setQueue([]);
  };

  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col items-end gap-3 pointer-events-none">
      {queue.length > 1 && (
        <motion.button
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="pointer-events-auto text-xs font-semibold text-muted-foreground hover:text-foreground bg-background/50 backdrop-blur-md px-3 py-1.5 rounded-full border border-border transition-colors mr-1 mb-1"
          onClick={handleDismissAll}
        >
          Dismiss All
        </motion.button>
      )}

      <AnimatePresence>
        {queue.map((notif) => {
          const isUSA = notif.wallet.toLowerCase() === "usa";
          const isPlaying = playingId === notif.id;
          
          return (
            <motion.div
              key={notif.id}
              layout
              initial={{ opacity: 0, x: 100, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9, x: 50 }}
              transition={{ type: "spring", stiffness: 400, damping: 30 }}
              className="pointer-events-auto"
            >
              <div className={`
                flex items-center gap-4 p-4 rounded-2xl shadow-2xl backdrop-blur-xl border-2
                w-[380px] sm:w-[420px] max-w-[90vw] overflow-hidden relative group
                ${isUSA 
                  ? 'bg-blue-950/40 border-blue-500/30 shadow-blue-900/20' 
                  : 'bg-green-950/40 border-green-500/30 shadow-green-900/20'}
              `}>
                
                {/* Decorative glow behind the card */}
                <div className={`absolute inset-0 opacity-20 bg-gradient-to-r ${isUSA ? 'from-blue-500/30 to-transparent' : 'from-green-500/30 to-transparent'}`} />

                {/* Animated indicator */}
                <div className="relative z-10 flex-shrink-0">
                  <div className={`absolute inset-0 rounded-full animate-ping opacity-50 ${isUSA ? 'bg-blue-400' : 'bg-green-400'}`} />
                  <div className={`relative flex items-center justify-center w-12 h-12 rounded-full border border-white/10 ${isUSA ? 'bg-blue-600/20 text-blue-400' : 'bg-green-600/20 text-green-400'}`}>
                    <DollarSign className="w-6 h-6" />
                  </div>
                </div>

                <div className="flex-1 min-w-0 z-10">
                  <h4 className="font-display font-bold text-lg text-foreground truncate flex items-center gap-2">
                    {isUSA ? 'USA Wallet' : 'Eropa Wallet'}
                    {isPlaying && <Volume2 className="w-4 h-4 text-foreground/70 animate-pulse" />}
                  </h4>
                  <p className="font-mono text-xl font-bold mt-1 tracking-tight" style={{ color: isUSA ? 'hsl(var(--usa-accent))' : 'hsl(var(--eropa-accent))' }}>
                    +{formatCurrency(notif.amountUSD)}
                  </p>
                  <p className="text-xs text-muted-foreground truncate mt-1">
                    Hash: {notif.hash.slice(0, 8)}...{notif.hash.slice(-6)}
                  </p>
                </div>

                <button
                  onClick={() => handleStop(notif.id)}
                  className={`
                    relative z-10 flex-shrink-0 flex items-center justify-center
                    w-12 h-12 rounded-xl transition-all duration-200
                    hover:scale-105 active:scale-95
                    ${isUSA 
                      ? 'bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30' 
                      : 'bg-green-500/10 hover:bg-green-500/20 text-green-300 border border-green-500/30'}
                  `}
                  title="Stop Alarm"
                >
                  <VolumeX className="w-5 h-5" />
                </button>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
