import {
    useCallback,
    useEffect,
    useRef,
    useState
} from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from './authContext';
import { SESSION_ENDED_EVENT } from './authEvents';

const INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;
const ACTIVITY_STORAGE_KEY = 'digitaltrace:lastActivity';
const SESSION_EVENT_STORAGE_KEY = 'digitaltrace:sessionEvent';
const MIN_POINTER_MOVEMENT_PX = 8;
const ACTIVITY_WRITE_INTERVAL_MS = 250;

function getToken() {
    return localStorage.getItem('token') || sessionStorage.getItem('token');
}

function getLastActivity() {
    const storedActivity = Number(localStorage.getItem(ACTIVITY_STORAGE_KEY));

    return Number.isFinite(storedActivity) &&
        storedActivity > 0 &&
        storedActivity <= Date.now()
        ? storedActivity
        : null;
}

function getInitialSession() {
    const token = getToken();
    const lastActivity = getLastActivity();
    const legacy = Boolean(token && !lastActivity);
    const expired = Boolean(
        token &&
        (legacy || Date.now() - lastActivity >= INACTIVITY_TIMEOUT_MS)
    );

    return {
        authenticated: Boolean(token) && !expired,
        lastActivity: lastActivity || 0,
        expired,
        legacy
    };
}

function getExpirationMessage() {
    return 'Your session expired after 15 minutes of inactivity. Please sign in again.';
}

export function AuthProvider({ children }) {
    const navigate = useNavigate();
    const [session, setSession] = useState(getInitialSession);
    const sessionRef = useRef(session);
    const lastActivityRef = useRef(session.lastActivity);
    const lastPersistedActivityRef = useRef(session.lastActivity);
    const pointerAnchorRef = useRef(null);
    const expiredCleanupHandled = useRef(false);

    const updateSession = useCallback((nextSession) => {
        sessionRef.current = nextSession;
        lastActivityRef.current = nextSession.lastActivity;
        lastPersistedActivityRef.current = nextSession.lastActivity;
        setSession(nextSession);
    }, []);

    const endSession = useCallback((reason = 'logout', options = {}) => {
        const { broadcast = true, redirect = true } = options;
        const expired = reason === 'expired';

        localStorage.removeItem('token');
        sessionStorage.removeItem('token');
        localStorage.removeItem(ACTIVITY_STORAGE_KEY);
        updateSession({
            authenticated: false,
            lastActivity: Date.now(),
            expired: false,
            legacy: false
        });

        if (broadcast) {
            localStorage.setItem(
                SESSION_EVENT_STORAGE_KEY,
                JSON.stringify({ reason, at: Date.now(), nonce: Math.random() })
            );
        }

        if (redirect) {
            navigate('/login', {
                replace: true,
                state: expired ? { message: getExpirationMessage() } : undefined
            });
        }
    }, [navigate, updateSession]);

    const login = useCallback((token, remember) => {
        const target = remember ? localStorage : sessionStorage;
        const other = remember ? sessionStorage : localStorage;
        const now = Date.now();

        other.removeItem('token');
        target.setItem('token', token);
        localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
        updateSession({
            authenticated: true,
            lastActivity: now,
            expired: false,
            legacy: false
        });
    }, [updateSession]);

    useEffect(() => {
        if (session.expired && !expiredCleanupHandled.current) {
            expiredCleanupHandled.current = true;
            localStorage.removeItem('token');
            sessionStorage.removeItem('token');
            localStorage.removeItem(ACTIVITY_STORAGE_KEY);
            localStorage.setItem(
                SESSION_EVENT_STORAGE_KEY,
                JSON.stringify({
                    reason: 'expired',
                    at: Date.now(),
                    nonce: Math.random()
                })
            );
        }
    }, [session.expired]);

    useEffect(() => {
        if (!session.authenticated) {
            return undefined;
        }

        const recordActivity = (event) => {
            if (!event.isTrusted || (event.type === 'keydown' && event.repeat)) {
                return;
            }

            if (event.type === 'pointermove') {
                const position = {
                    x: event.clientX,
                    y: event.clientY
                };
                const anchor = pointerAnchorRef.current;

                if (!anchor) {
                    pointerAnchorRef.current = position;
                    return;
                }

                const distanceX = position.x - anchor.x;
                const distanceY = position.y - anchor.y;

                if (
                    distanceX * distanceX + distanceY * distanceY <
                    MIN_POINTER_MOVEMENT_PX * MIN_POINTER_MOVEMENT_PX
                ) {
                    return;
                }

                pointerAnchorRef.current = position;
            }

            const now = Date.now();
            lastActivityRef.current = now;
            setSession((current) => {
                const nextSession = {
                    ...current,
                    lastActivity: now
                };
                sessionRef.current = nextSession;
                return nextSession;
            });

            const shouldThrottleStorageWrite =
                event.type === 'pointermove' ||
                event.type === 'scroll' ||
                event.type === 'wheel';

            if (
                !shouldThrottleStorageWrite ||
                now - lastPersistedActivityRef.current >= ACTIVITY_WRITE_INTERVAL_MS
            ) {
                localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
                lastPersistedActivityRef.current = now;
            }
        };

        const checkSharedActivity = () => {
            const sharedActivity = getLastActivity();

            if (!sharedActivity) {
                return;
            }

            if (Date.now() - sharedActivity >= INACTIVITY_TIMEOUT_MS) {
                endSession('expired');
            } else if (sharedActivity > lastActivityRef.current) {
                updateSession({
                    authenticated: true,
                    lastActivity: sharedActivity,
                    expired: false,
                    legacy: false
                });
            }
        };

        const handleStorage = (event) => {
            if (event.key === ACTIVITY_STORAGE_KEY && event.newValue) {
                const sharedActivity = Number(event.newValue);

                if (
                    Number.isFinite(sharedActivity) &&
                    sharedActivity <= Date.now() &&
                    sharedActivity > lastActivityRef.current
                ) {
                    updateSession({
                        authenticated: true,
                        lastActivity: sharedActivity,
                        expired: false,
                        legacy: false
                    });
                }
            }

            if (event.key === SESSION_EVENT_STORAGE_KEY && event.newValue) {
                let eventReason;

                try {
                    eventReason = JSON.parse(event.newValue).reason || 'logout';
                } catch {
                    eventReason = 'logout';
                }

                endSession(eventReason, { broadcast: false });
            }
        };

        const handleSessionEnded = (event) => {
            endSession(event.detail?.reason || 'expired');
        };

        document.addEventListener('pointermove', recordActivity, { passive: true });
        document.addEventListener('pointerdown', recordActivity, { passive: true });
        document.addEventListener('click', recordActivity);
        document.addEventListener('keydown', recordActivity);
        document.addEventListener('scroll', recordActivity, { passive: true });
        document.addEventListener('wheel', recordActivity, { passive: true });
        document.addEventListener('touchstart', recordActivity, { passive: true });
        document.addEventListener('visibilitychange', checkSharedActivity);
        window.addEventListener('storage', handleStorage);
        window.addEventListener(SESSION_ENDED_EVENT, handleSessionEnded);

        return () => {
            document.removeEventListener('pointermove', recordActivity);
            document.removeEventListener('pointerdown', recordActivity);
            document.removeEventListener('click', recordActivity);
            document.removeEventListener('keydown', recordActivity);
            document.removeEventListener('scroll', recordActivity);
            document.removeEventListener('wheel', recordActivity);
            document.removeEventListener('touchstart', recordActivity);
            document.removeEventListener('visibilitychange', checkSharedActivity);
            window.removeEventListener('storage', handleStorage);
            window.removeEventListener(SESSION_ENDED_EVENT, handleSessionEnded);
        };
    }, [endSession, session.authenticated, updateSession]);

    useEffect(() => {
        if (!session.authenticated) {
            return undefined;
        }

        const delay = Math.max(
            0,
            INACTIVITY_TIMEOUT_MS - (Date.now() - session.lastActivity)
        );
        const timer = window.setTimeout(() => {
            const sharedActivity = getLastActivity();
            const latestActivity = Math.max(
                sessionRef.current.lastActivity,
                sharedActivity || 0
            );

            if (Date.now() - latestActivity >= INACTIVITY_TIMEOUT_MS) {
                endSession('expired');
            } else if (latestActivity > lastActivityRef.current) {
                updateSession({
                    authenticated: true,
                    lastActivity: latestActivity,
                    expired: false,
                    legacy: false
                });
            }
        }, delay);

        return () => window.clearTimeout(timer);
    }, [endSession, session.authenticated, session.lastActivity, updateSession]);

    const value = {
        isAuthenticated: session.authenticated,
        sessionExpired: session.expired && !session.legacy,
        legacySession: session.legacy,
        login,
        logout: () => endSession('logout')
    };

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}
