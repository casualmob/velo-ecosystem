import React from 'react';
import type { VeloModuleId } from '../../packages/shared/src/types';
import veloEssIcon from '../assets/icons/velo-ess.webp?inline';
import veloFlowIcon from '../assets/icons/velo-flow.webp?inline';
import veloHrisIcon from '../assets/icons/velo-hris.webp?inline';
import veloHubIcon from '../assets/icons/velo-hub.webp?inline';
import veloPosIcon from '../assets/icons/velo-pos.webp?inline';
import veloSubsIcon from '../assets/icons/velo-subs.webp?inline';

export const VELO_ICON_SOURCES = {
  hris: veloHrisIcon,
  ess: veloEssIcon,
  pos: veloPosIcon,
  flow: veloFlowIcon,
  hub: veloHubIcon,
  subs: veloSubsIcon,
} as const;

export function VeloHubLogo({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <img
      src={VELO_ICON_SOURCES.hub}
      alt="Velo Hub"
      loading="eager"
      decoding="sync"
      draggable={false}
      className={`object-contain select-none shrink-0 ${className}`}
    />
  );
}

export function VeloSubsLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <img
      src={VELO_ICON_SOURCES.subs}
      alt="Velo Subs"
      loading="eager"
      decoding="sync"
      draggable={false}
      className={`object-contain select-none shrink-0 ${className}`}
    />
  );
}

const MODULE_LABELS: Record<VeloModuleId, string> = {
  pos: 'Velo POS',
  flow: 'Velo Flow',
  hris: 'Velo HRIS',
  ess: 'Velo ESS',
};

export function VeloAppIcon({
  moduleId,
  className = 'w-12 h-12',
}: {
  moduleId: VeloModuleId;
  className?: string;
}) {
  return (
    <img
      src={VELO_ICON_SOURCES[moduleId]}
      alt={MODULE_LABELS[moduleId]}
      loading="eager"
      decoding="sync"
      draggable={false}
      className={`object-contain select-none shrink-0 ${className}`}
    />
  );
}
