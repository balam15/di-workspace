import { useSSE } from '@workspace/lib/sse';
import type { ReactNode } from 'react';

type SSEProviderProps = {
    children: ReactNode;
};

export function SSEProvider({ children }: SSEProviderProps) {
    // Global event stream is intentionally not exposed in DI Workspace.

    return <>{children}</>;
}
