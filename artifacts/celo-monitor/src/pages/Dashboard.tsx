import React, { useState } from "react";
import { useGetWalletBalances, useRefreshWallets } from "@workspace/api-client-react";
import { WalletCard } from "@/components/WalletCard";
import { AudioNotifier } from "@/components/AudioNotifier";
import { Activity, ShieldCheck, Power, AlertCircle, RefreshCw } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { format } from "date-fns";

export function Dashboard() {
  const [hasInteracted, setHasInteracted] = useState(false);

  const { data, isLoading, isError, refetch } = useGetWalletBalances({
    query: {
      refetchInterval: 30000,
    }
  });

  const refreshMutation = useRefreshWallets({
    mutation: {
      onSuccess: () => {
        refetch();
      }
    }
  });

  const handleManualRefresh = () => {
    refreshMutation.mutate({});
  };

  const isRefreshing = refreshMutation.isPending;

  return (
    <div className="min-h-screen bg-background relative overflow-x-hidden">
      
      {/* Interaction Overlay (Required for Audio Autoplay) */}
      <AnimatePresence>
        {!hasInteracted && (
          <motion.div 
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, backdropFilter: "blur(0px)" }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-card border border-border shadow-2xl rounded-3xl p-10 max-w-md text-center mx-4"
            >
              <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-6">
                <Power className="w-10 h-10 text-primary" />
              </div>
              <h2 className="font-display text-2xl font-bold text-foreground mb-4">Initialize Monitor</h2>
              <p className="text-muted-foreground mb-8">
                Untuk mengaktifkan pemantauan real-time dan notifikasi suara saat ada transaksi masuk besar, klik mulai.
              </p>
              <button
                onClick={() => setHasInteracted(true)}
                className="w-full py-4 px-6 rounded-2xl bg-primary text-primary-foreground font-bold text-lg
                  shadow-lg shadow-primary/25 hover:shadow-primary/40 hover:-translate-y-1 transition-all duration-300"
              >
                Mulai Monitoring
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global Audio Notifier */}
      <AudioNotifier hasInteracted={hasInteracted} />

      {/* Header */}
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-xl border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-20">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center border border-primary/30">
                <Activity className="w-5 h-5 text-primary" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold text-foreground tracking-tight">CELO Watch</h1>
                <p className="text-xs text-muted-foreground font-medium uppercase tracking-widest">Real-time Wallet Monitor</p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              {/* Status */}
              <div className="hidden md:flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Status:</span>
                {isLoading ? (
                  <span className="text-yellow-500 font-medium">Connecting...</span>
                ) : isError ? (
                  <span className="text-destructive font-medium">Offline</span>
                ) : (
                  <span className="text-green-500 font-medium flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4" /> Secure & Polling
                  </span>
                )}
              </div>

              {/* Live Indicator */}
              <div className="flex items-center gap-3 px-4 py-2 rounded-full bg-secondary border border-border">
                <div className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-green-500"></span>
                </div>
                <span className="text-sm font-bold text-foreground">LIVE</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        
        <div className="flex flex-col md:flex-row justify-between items-end mb-8 gap-4">
          <div>
            <h2 className="font-display text-3xl font-bold text-foreground">Wallet Balances</h2>
            <p className="text-muted-foreground mt-2">
              Memantau 3 wallet di jaringan CELO. Update otomatis setiap 30 detik.
            </p>
          </div>
          
          <div className="flex items-center gap-3">
            {data?.lastPolled && (
              <div className="text-sm font-mono text-muted-foreground bg-secondary/50 px-3 py-1.5 rounded-lg border border-border">
                Poll: {format(new Date(data.lastPolled), 'HH:mm:ss')}
              </div>
            )}
            {/* Manual Refresh Button */}
            <button
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary/10 hover:bg-primary/20 
                border border-primary/30 text-primary font-semibold text-sm
                transition-all duration-200 hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
              title="Refresh sekarang"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>

        {isError && (
          <div className="mb-8 p-6 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive flex items-start gap-4">
            <AlertCircle className="w-6 h-6 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-lg">Connection Error</h3>
              <p className="text-sm opacity-90 mt-1">Gagal mengambil data wallet. Server mungkin tidak tersedia. Akan dicoba ulang otomatis.</p>
            </div>
          </div>
        )}

        {/* Dashboard Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
          <WalletCard type="depo" data={data?.depo} isLoading={isLoading || isRefreshing} />
          <WalletCard type="usa" data={data?.usa} isLoading={isLoading || isRefreshing} />
          <WalletCard type="eropa" data={data?.eropa} isLoading={isLoading || isRefreshing} />
        </div>

      </main>
    </div>
  );
}
