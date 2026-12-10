import { create } from 'zustand';
import type { ThrowLevel } from './throw-charge.js';

export const useThrowMeter = create<{ level: ThrowLevel | null }>(() => ({ level: null }));
