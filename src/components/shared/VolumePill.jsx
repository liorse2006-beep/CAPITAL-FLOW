import React from 'react';
import { formatRatio } from '../../utils/format';

// One amber pill for a volume ratio in every table, so the same figure never
// shows up in two different colors. The shade deepens as the ratio grows.
export default function VolumePill({ value }) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return <span className="vol-hero">—</span>;
  const tier = number >= 5 ? ' vol-extreme' : number >= 3 ? ' vol-high' : number >= 2 ? ' vol-moderate' : '';
  return (
    <span className={'vol-hero' + tier}>
      <bdi dir="ltr">{formatRatio(number)}</bdi>
    </span>
  );
}
