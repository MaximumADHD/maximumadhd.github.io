import { animated, useSpring } from '@react-spring/web';
import type { ReactNode } from 'react';

interface BusySpinnerProps {
    label: string;
}

export function BusySpinner({ label }: BusySpinnerProps): ReactNode {
    const style = useSpring({
        from: { opacity: 0 },
        to: { opacity: 1 },
        config: { tension: 800, friction: 30, clamp: true },
    });

    return <div role="status" aria-label={label}>
        <animated.div className="dump-blur" aria-hidden="true" style={style} />
        <animated.div className="dump-spinner" aria-hidden="true" style={style} />
    </div>;
}
