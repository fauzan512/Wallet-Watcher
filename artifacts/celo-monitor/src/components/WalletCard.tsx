import React from "react";
import { formatAddress, formatCurrency } from "@/lib/utils";
import type { WalletInfo } from "@workspace/api-client-react";
import { Wallet, ExternalLink, ArrowUpRight, Copy } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface WalletCardProps {
  type: "depo" | "usa" | "eropa";
  data?: WalletInfo;
  isLoading: boolean;
}

export function WalletCard({ type, data, isLoading }: WalletCardProps) {
  const getThemeConfig = () => {
    switch (type) {
      case "depo":
        return {
          title: "Depo Wallet",
          colorClass: "text-purple-400",
          bgClass: "from-purple-500/10 to-transparent",
          borderClass: "group-hover:border-purple-500/30",
          iconBg: "bg-purple-500/20",
          iconColor: "text-purple-400",
          glowClass: "shadow-purple-900/5",
        };
      case "usa":
        return {
          title: "USA Wallet",
          colorClass: "text-blue-400",
          bgClass: "from-blue-500/10 to-transparent",
          borderClass: "group-hover:border-blue-500/30",
          iconBg: "bg-blue-500/20",
          iconColor: "text-blue-400",
          glowClass: "shadow-blue-900/5",
        };
      case "eropa":
        return {
          title: "Eropa Wallet",
          colorClass: "text-green-400",
          bgClass: "from-green-500/10 to-transparent",
          borderClass: "group-hover:border-green-500/30",
          iconBg: "bg-green-500/20",
          iconColor: "text-green-400",
          glowClass: "shadow-green-900/5",
        };
    }
  };

  const theme = getThemeConfig();

  return (
    <div className={`
      relative overflow-hidden rounded-3xl p-6 group
      bg-card border border-border shadow-xl ${theme.glowClass}
      transition-all duration-500 hover:-translate-y-1 hover:shadow-2xl
      ${theme.borderClass}
    `}>
      {/* Subtle Background Gradient */}
      <div className={`absolute top-0 right-0 bottom-0 left-1/2 bg-gradient-to-l ${theme.bgClass} opacity-50 pointer-events-none transition-opacity group-hover:opacity-100`} />
      
      <div className="relative z-10 flex flex-col h-full justify-between gap-8">
        
        {/* Header */}
        <div className="flex justify-between items-start">
          <div className="flex items-center gap-4">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${theme.iconBg} ${theme.iconColor}`}>
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display font-bold text-xl text-foreground">{theme.title}</h2>
              <div className="flex items-center gap-2 mt-1">
                <span className="font-mono text-sm text-muted-foreground">
                  {isLoading ? "Loading..." : data?.address ? formatAddress(data.address) : "Unknown"}
                </span>
                {data?.address && (
                  <button 
                    onClick={() => navigator.clipboard.writeText(data.address)}
                    className="text-muted-foreground hover:text-foreground transition-colors p-1"
                    title="Copy Address"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
          
          {data?.address && (
            <a 
              href={`https://celoscan.io/address/${data.address}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-full bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
              title="View on CeloScan"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
        </div>

        {/* Balance Display */}
        <div className="mt-4">
          <p className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-2">Total Balance (USD)</p>
          <div className="flex items-baseline gap-2">
            {isLoading ? (
              <div className="h-12 bg-muted animate-pulse rounded-lg w-48" />
            ) : (
              <h3 className={`font-display font-extrabold text-4xl lg:text-5xl tracking-tight ${theme.colorClass}`}>
                {formatCurrency(data?.balanceUSD || 0)}
              </h3>
            )}
          </div>
          {/* Show raw CELO/USDC if desired, using a subtle UI */}
          {!isLoading && data?.balanceRaw && (
             <p className="text-xs font-mono text-muted-foreground mt-2 opacity-60">
               Raw: {data.balanceRaw}
             </p>
          )}
        </div>
        
        {/* Footer info */}
        <div className="pt-4 border-t border-border/50 flex justify-between items-center text-xs text-muted-foreground font-medium">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${isLoading ? 'bg-yellow-500' : 'bg-green-500'}`} />
            {isLoading ? "Fetching..." : "Live Sync"}
          </div>
          <div>
            {data?.lastUpdated ? (
              <span>Updated {formatDistanceToNow(new Date(data.lastUpdated), { addSuffix: true })}</span>
            ) : (
              <span>Awaiting sync</span>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
