import { motion, useReducedMotion } from "framer-motion";

const EASE = [0.22, 1, 0.36, 1];

/**
 * Section reveal: rises 20px, once, when it enters the viewport. Pass `index`
 * for siblings so they arrive 80ms apart.
 */
export default function Reveal({ children, delay = 0, index = 0, className = "" }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 20 }}
      animate={reduce ? { opacity: 1, y: 0 } : undefined}
      whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={reduce ? { duration: 0 } : { duration: 0.5, ease: EASE, delay: delay + index * 0.08 }}
    >
      {children}
    </motion.div>
  );
}
