import { SupportedBrokerType, SymbolMarket } from '../types/trading';

export const ALL_BROKERS: readonly SupportedBrokerType[] = ['CAPITAL_COM', 'EXNESS', 'DHAN'] as const;

export function resolvePortfolioBroker(raw?: string | null): SupportedBrokerType {
  if (raw === 'EXNESS') return 'EXNESS';
  if (raw === 'DHAN') return 'DHAN';
  return 'CAPITAL_COM';
}

export function getSymbolBroker(sym?: SymbolMarket | null): SupportedBrokerType {
  if (!sym) return 'CAPITAL_COM';
  if (sym.ownerBroker === 'DHAN' || sym.ownerBroker === 'EXNESS' || sym.ownerBroker === 'CAPITAL_COM') {
    return sym.ownerBroker;
  }
  if (sym.dataSource === 'DHAN' || Boolean(sym.dhanSecurityId)) return 'DHAN';
  if (sym.dataSource === 'EXNESS' || (sym.name || '').includes('· Exness')) return 'EXNESS';
  if (sym.epic?.startsWith('DHAN_')) return 'DHAN';
  if (sym.epic?.startsWith('EXN_')) return 'EXNESS';
  return 'CAPITAL_COM';
}

export function getCleanTicker(sym?: SymbolMarket | null, fallbackEpic?: string): string {
  if (!sym) {
    return String(fallbackEpic || '').replace(/^(EXN_|DHAN_|CAP_)/, '');
  }
  if (sym.epic.startsWith('EXN_') || sym.epic.startsWith('DHAN_') || sym.epic.startsWith('CAP_')) {
    return sym.brokerEpic || sym.epic.replace(/^(EXN_|DHAN_|CAP_)/, '');
  }
  return sym.epic;
}

export function getBrokerDisplayLabel(broker: SupportedBrokerType): string {
  if (broker === 'EXNESS') return 'Exness';
  if (broker === 'DHAN') return 'Dhan India';
  return 'Capital.com';
}

export function getBrokerShortLabel(broker: SupportedBrokerType): string {
  if (broker === 'EXNESS') return 'Exness';
  if (broker === 'DHAN') return 'Dhan';
  return 'Capital';
}

export function getBrokerLiveLabel(broker: SupportedBrokerType): string {
  if (broker === 'EXNESS') return 'Exness LIVE';
  if (broker === 'DHAN') return 'Dhan LIVE';
  return 'Capital.com LIVE';
}

export function getBrokerCurrencySymbol(broker: SupportedBrokerType): string {
  return broker === 'DHAN' ? '₹' : '$';
}

export function getBrokerCurrencyCode(broker: SupportedBrokerType): string {
  return broker === 'DHAN' ? 'INR' : 'USD';
}
