import type { Transition } from 'framer-motion';

export const springSnappy: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 34,
  mass: 0.75,
};

export const springGentle: Transition = {
  type: 'spring',
  stiffness: 300,
  damping: 30,
  mass: 0.9,
};

export const springSheet: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 36,
  mass: 0.85,
};

export const easeGallery = [0.22, 1, 0.36, 1] as const;
