import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';

/** Small live counter for tabs and coach cards. */
export const TrainingBubble: React.FC<{ count: number; className?: string }> = ({ count, className = '' }) => (
  <AnimatePresence initial={false}>
    {count > 0 && <motion.span key={count} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}
      data-testid="cap125-training-bubble" aria-label={`${count} verbe${count > 1 ? 's' : ''} dans le training`}
      className={`inline-flex min-w-[18px] items-center justify-center rounded-full bg-cyan-500 px-1.5 text-[10px] font-black leading-[18px] text-white ${className}`}>{count}</motion.span>}
  </AnimatePresence>
);

