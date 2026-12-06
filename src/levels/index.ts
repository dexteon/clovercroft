// Campaign index. Owned by the lead. Each world file is owned by one levels subagent.
import type { Level } from '../engine/types';
import { WORLD1 } from './world1';
import { WORLD2 } from './world2';
import { WORLD3 } from './world3';
import { WORLD4 } from './world4';
import { WORLD5 } from './world5';

export const LEVELS: Level[] = [...WORLD1, ...WORLD2, ...WORLD3, ...WORLD4, ...WORLD5];
